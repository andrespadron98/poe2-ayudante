/**
 * Build de referencia (archivo .build que exporta poe.ninja o el Planificador de builds del juego),
 * árbol de pasivas (nombres y estadísticas) y pasivas que el log dice que tomaste.
 *
 * Límites conocidos:
 * - El .build no guarda qué atributo se eligió en los nodos "Atributo" (Fuerza/Destreza/Inteligencia).
 * - El log no dice si una pasiva se tomó con punto normal o con punto de set de armas.
 * - El log mezcla todos tus personajes: si juegas con varios, las pasivas se suman.
 */
import fs from "node:fs";
import path from "node:path";

export interface BuildPassive {
  id: string;
  /** 0 = punto normal, 1 = Set de armas I, 2 = Set de armas II. */
  weaponSet: 0 | 1 | 2;
}

export interface BuildSkill {
  /** Id de la gema sin la ruta, como "SkillGemSpark". El nombre sale del glosario. */
  gem: string;
  supports: string[];
}

export interface BuildFile {
  file: string;
  modified: Date;
  name: string;
  ascendancy?: string;
  passives: BuildPassive[];
  skills: BuildSkill[];
}

export interface TreeNode {
  name: string;
  notable?: boolean;
  keystone?: boolean;
  jewel?: boolean;
  /** Nombre de la ascendencia si es un nodo de ascendencia (p. ej. "Stormweaver"). */
  asc?: string;
  ascId?: string;
  stats: string[];
}

export type PassiveTree = Record<string, TreeNode>;

/** Los nodos "QuestFlagReward..." son recompensas de misión: no cuestan puntos ni aparecen en el log. */
export const isQuestReward = (id: string) => id.startsWith("QuestFlagReward");

export function parseBuild(text: string, file = "", modified = new Date(0)): BuildFile {
  const json = JSON.parse(text) as {
    name?: string;
    ascendancy?: string;
    passives?: { id: string; weapon_set?: number }[];
    skills?: { id: string; support_skills?: { id: string }[] }[];
  };
  return {
    file,
    modified,
    name: json.name ?? "(sin nombre)",
    ascendancy: json.ascendancy,
    passives: (json.passives ?? []).map((p) => ({
      id: p.id,
      weaponSet: p.weapon_set === 1 || p.weapon_set === 2 ? p.weapon_set : 0,
    })),
    skills: (json.skills ?? []).map((s) => ({
      gem: gemId(s.id),
      supports: (s.support_skills ?? []).map((x) => gemId(x.id)),
    })),
  };
}

export function loadBuild(file: string): BuildFile {
  return parseBuild(fs.readFileSync(file, "utf8"), file, fs.statSync(file).mtime);
}

/** El .build más reciente de las carpetas dadas (por fecha de modificación). */
export function findNewestBuild(dirs: string[]): string | undefined {
  let best: { file: string; time: number } | undefined;
  for (const dir of dirs) {
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const n of names) {
      if (!n.toLowerCase().endsWith(".build")) continue;
      const file = path.join(dir, n);
      const time = fs.statSync(file).mtimeMs;
      if (!best || time > best.time) best = { file, time };
    }
  }
  return best?.file;
}

/** "Metadata/Items/Gems/SupportGemPierceThree" -> "SupportGemPierceThree". */
const gemId = (id: string) => id.split("/").pop() ?? id;

const NUMBER_SUFFIX: Record<string, string> = { Two: "II", Three: "III", Four: "IV", Five: "V" };

/**
 * "SupportGemPierceThree" -> "Pierce III", para una gema que todavía no está en el glosario. Es lo
 * único que se puede sacar del id, y puede ser un nombre antiguo: "InspirationTwo" hoy es "Efficiency II".
 */
export function gemName(id: string): string {
  const [, name, version] = /^(?:SkillGemAscendancy|SkillGem|SupportGem)?(.*?)(Two|Three|Four|Five)?$/.exec(id)!;
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/ Of /g, " of ");
  return version ? `${words} ${NUMBER_SUFFIX[version]}` : words;
}

export function loadTree(file: string): PassiveTree | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as PassiveTree;
  } catch {
    return undefined;
  }
}

/** Convierte el tree.json completo (formato de poe2-mcp) al archivo chico que usa este servidor. */
export function slimTree(full: { nodes: Record<string, Record<string, unknown>> }): PassiveTree {
  const out: PassiveTree = {};
  for (const [id, n] of Object.entries(full.nodes)) {
    const node: TreeNode = { name: String(n.name ?? id), stats: Array.isArray(n.stats) ? (n.stats as string[]) : [] };
    if (n.is_notable) node.notable = true;
    if (n.is_keystone) node.keystone = true;
    if (n.is_jewel_socket) node.jewel = true;
    if (n.ascendancy) node.asc = String(n.ascendancy);
    if (n.ascendancy_id) node.ascId = String(n.ascendancy_id);
    out[id] = node;
  }
  return out;
}

export interface LogPassives {
  /** Pasivas tomadas, según el último evento de cada una: id -> nombre como lo escribe el juego. */
  allocated: Map<string, string>;
  /**
   * El último evento dice "devuelta", pero se tomaron más veces de las que se devolvieron: suelen
   * seguir puestas (pasa al probar un nodo con el otro set de armas). resolvePassives lo decide.
   */
  doubtful: Map<string, string>;
  /** Puntos de pasivas recibidos por misiones (aparte de uno por nivel). */
  questPoints: number;
  /** Puntos de set de armas recibidos. */
  weaponSetPoints: number;
}

const RE_ALLOC = /Successfully (allocated|unallocated) passive skill id: ([^,]+), name: (.*)$/;
const RE_POINTS = /^(?:Has recibido|You have received) (\d+) (.+?)\.?$/;

/** Va sumando los eventos de pasivas del log, línea por línea. */
export class PassiveReader {
  private readonly nodes = new Map<string, { name: string; taken: number; last: boolean }>();
  private questPoints = 0;
  private weaponSetPoints = 0;

  addLine(line: string): void {
    const m = RE_ALLOC.exec(line);
    if (m) {
      const id = m[2].trim();
      const node = this.nodes.get(id) ?? { name: m[3].trim(), taken: 0, last: false };
      node.last = m[1] === "allocated";
      node.taken = Math.max(0, node.taken + (node.last ? 1 : -1));
      this.nodes.set(id, node);
      return;
    }
    // Solo mensajes del sistema (": " después del encabezado), nunca chat.
    const p = RE_POINTS.exec(/\] : (.*)$/.exec(line)?.[1] ?? "");
    if (!p) return;
    if (/set de armas|weapon set/i.test(p[2])) this.weaponSetPoints += Number(p[1]);
    else if (/habilidad(?:es)? pasivas?|passive skill points?/i.test(p[2])) this.questPoints += Number(p[1]);
  }

  result(): LogPassives {
    const allocated = new Map<string, string>();
    const doubtful = new Map<string, string>();
    for (const [id, n] of this.nodes) {
      if (n.last) allocated.set(id, n.name);
      else if (n.taken > 0) doubtful.set(id, n.name);
    }
    return { allocated, doubtful, questPoints: this.questPoints, weaponSetPoints: this.weaponSetPoints };
  }
}

export function readPassivesFromLines(lines: Iterable<string>): LogPassives {
  const r = new PassiveReader();
  for (const line of lines) r.addLine(line);
  return r.result();
}

/** Lee las pasivas de todo el Client.txt y después solo lo que se vaya agregando. */
export class PassiveLog {
  private readonly file: string;
  private offset = 0;
  private reader = new PassiveReader();

  constructor(file: string) {
    this.file = file;
  }

  /** Estado al día. Lanza un error si no se puede leer el log. */
  read(): LogPassives {
    const fd = fs.openSync(this.file, "r");
    try {
      const size = fs.fstatSync(fd).size;
      if (size < this.offset) {
        // El log se vació o se reemplazó.
        this.offset = 0;
        this.reader = new PassiveReader();
      }
      const buf = Buffer.alloc(size - this.offset);
      const read = fs.readSync(fd, buf, 0, buf.length, this.offset);
      // Hasta el último salto de línea: lo que quede a medias se lee la próxima vez.
      const end = buf.subarray(0, read).lastIndexOf(0x0a) + 1;
      for (const line of buf.toString("utf8", 0, end).split(/\r?\n/)) this.reader.addLine(line);
      this.offset += end;
    } finally {
      fs.closeSync(fd);
    }
    return this.reader.result();
  }
}

const isAscendancy = (id: string, tree?: PassiveTree) => Boolean(tree?.[id]?.asc) || /^Ascendancy/.test(id);

export interface PassivePoints {
  /** Las que tienes puestas, incluidas las dudosas que hacen cuadrar los puntos. */
  nodes: Map<string, string>;
  /** Dudosas que se dieron por puestas. */
  assumed: string[];
  /** Puntos gastados, sin contar ascendencia. */
  spent: number;
  /** Puntos recibidos: uno por nivel desde el 2, más los de misiones. undefined si no se sabe el nivel. */
  received?: number;
}

/** Cuadra las pasivas del log con los puntos que has recibido. */
export function resolvePassives(log: LogPassives, level?: number, tree?: PassiveTree): PassivePoints {
  const nodes = new Map(log.allocated);
  const assumed: string[] = [];
  let spent = [...nodes.keys()].filter((id) => !isAscendancy(id, tree)).length;
  const received = level ? level - 1 + log.questPoints : undefined;
  for (const [id, name] of log.doubtful) {
    if (received === undefined || spent >= received || isAscendancy(id, tree)) continue;
    nodes.set(id, name);
    assumed.push(name);
    spent++;
  }
  return { nodes, assumed, spent, received };
}

export interface PassiveComparison {
  /** Tuyas que la build también tiene (con el set de armas donde la build la pone). */
  inBuild: { id: string; name: string; weaponSet: 0 | 1 | 2 }[];
  /** Tuyas que la build no tiene. */
  offBuild: { id: string; name: string }[];
  /** De la build que te faltan (sin ascendencia ni recompensas de misión). */
  missing: { id: string; weaponSet: 0 | 1 | 2; node?: TreeNode }[];
  /** Nodos de ascendencia de la build y si ya los tienes. */
  ascendancy: { id: string; have: boolean; node?: TreeNode }[];
  buildPointCount: number;
}

export function comparePassives(build: BuildFile, mine: Map<string, string>, tree?: PassiveTree): PassiveComparison {
  const byId = new Map(build.passives.map((p) => [p.id, p]));
  const res: PassiveComparison = { inBuild: [], offBuild: [], missing: [], ascendancy: [], buildPointCount: 0 };
  for (const [id, name] of mine) {
    const b = byId.get(id);
    if (b) res.inBuild.push({ id, name, weaponSet: b.weaponSet });
    else res.offBuild.push({ id, name });
  }
  for (const p of build.passives) {
    if (isQuestReward(p.id)) continue;
    if (isAscendancy(p.id, tree)) {
      res.ascendancy.push({ id: p.id, have: mine.has(p.id), node: tree?.[p.id] });
      continue;
    }
    res.buildPointCount++;
    if (!mine.has(p.id)) res.missing.push({ id: p.id, weaponSet: p.weaponSet, node: tree?.[p.id] });
  }
  return res;
}
