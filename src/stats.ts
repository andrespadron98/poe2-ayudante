/**
 * Lee las estadísticas de un texto del juego, línea por línea: sirve para los objetos copiados
 * (español o inglés) y para los nodos del árbol de pasivas (inglés). Junta lo de hechizos y lo de
 * ataques por separado; power.ts usa lo que corresponde a tu perfil. Lo de esbirros o aliados, y lo
 * que depende de una condición ("mientras...", "si has..."), no cuenta.
 */
import type { ParsedItem } from "./item.ts";
import { addRes, resistancesFromText, zeroRes, type Resistances } from "./resistances.ts";
import { appliesTo, type WeaponType } from "./weapons.ts";

export const DAMAGE_TYPES = ["rayo", "hielo", "fuego", "caos", "fisico"] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];
export type ByType = Record<DamageType, number>;
export const isElemental = (t: DamageType) => t === "rayo" || t === "hielo" || t === "fuego";

/** Lo que solo sirve a los ataques. */
export interface AttackBonuses {
  /** Daño medio que anillos, guantes y otros agregan a cada ataque. */
  flat: ByType;
  /** % aumentado: daño de ataques, y daño con tu clase de arma. */
  inc: number;
  incElemental: number;
  incMelee: number;
  incProjectile: number;
  /** % del daño físico que se gana como daño extra de otro tipo. */
  physAs: ByType;
  speed: number;
  critChance: number;
  critBonus: number;
  /** Niveles de más: habilidades de ataque y cuerpo a cuerpo. */
  levels: number;
  levelsMelee: number;
}

/** Lo que solo sirve a los hechizos. */
export interface SpellBonuses {
  /** % más de daño de hechizos. */
  more: number;
  inc: number;
  speed: number;
  critChance: number;
  critBonus: number;
  /** Niveles de más para los hechizos de un tipo. */
  levelsType: ByType;
}

export interface Bonuses {
  res: Resistances;
  life: number;
  lifeInc: number;
  /** Escudo de energía plano: el de la pieza, o el que suma un anillo, un amuleto o el árbol. */
  es: number;
  /** Escudo de energía máximo aumentado (árbol, amuletos): multiplica todo el escudo plano. */
  esInc: number;
  armour: number;
  armourInc: number;
  evasion: number;
  evasionInc: number;
  /** Probabilidad de bloqueo (%) del escudo, y cuánto la aumentan las pasivas. */
  block: number;
  blockInc: number;
  spirit: number;
  moveSpeed: number;
  attr: { str: number; dex: number; int: number };
  /** % aumentado de todo el daño, elemental (rayo, hielo y fuego) y de cada tipo. */
  incAll: number;
  incElemental: number;
  incType: ByType;
  /** % del daño que se gana como daño extra de cada tipo. */
  extra: ByType;
  critChance: number;
  critBonus: number;
  /** Niveles de más para todas las habilidades, y para las de proyectiles. */
  levels: number;
  levelsProjectile: number;
  spell: SpellBonuses;
  attack: AttackBonuses;
}

const zeroTypes = (): ByType => ({ rayo: 0, hielo: 0, fuego: 0, caos: 0, fisico: 0 });

export const zeroBonuses = (): Bonuses => ({
  res: zeroRes(),
  life: 0,
  lifeInc: 0,
  es: 0,
  esInc: 0,
  armour: 0,
  armourInc: 0,
  evasion: 0,
  evasionInc: 0,
  block: 0,
  blockInc: 0,
  spirit: 0,
  moveSpeed: 0,
  attr: { str: 0, dex: 0, int: 0 },
  incAll: 0,
  incElemental: 0,
  incType: zeroTypes(),
  extra: zeroTypes(),
  critChance: 0,
  critBonus: 0,
  levels: 0,
  levelsProjectile: 0,
  spell: { more: 0, inc: 0, speed: 0, critChance: 0, critBonus: 0, levelsType: zeroTypes() },
  attack: {
    flat: zeroTypes(),
    inc: 0,
    incElemental: 0,
    incMelee: 0,
    incProjectile: 0,
    physAs: zeroTypes(),
    speed: 0,
    critChance: 0,
    critBonus: 0,
    levels: 0,
    levelsMelee: 0,
  },
});

type Numbers = { [key: string]: number | Numbers };
const SHAPE = zeroBonuses() as unknown as Numbers;

/** Suma (o resta, con sign = -1) dos grupos de estadísticas. */
export function addBonuses(a: Bonuses, b: Bonuses, sign = 1): Bonuses {
  const sum = (shape: Numbers, x: Numbers, y: Numbers): Numbers => {
    const out: Numbers = {};
    for (const k of Object.keys(shape)) {
      const s = shape[k];
      out[k] = typeof s === "number" ? (x[k] as number) + sign * (y[k] as number) : sum(s, x[k] as Numbers, y[k] as Numbers);
    }
    return out;
  };
  return sum(SHAPE, a as unknown as Numbers, b as unknown as Numbers) as unknown as Bonuses;
}

/** Quita el rango "(22-25)" y las marcas del final: "24(22-25)% más... (rune)" -> "24% más...". */
export function cleanLine(raw: string): string {
  return raw
    .trim()
    .replace(/\((?=[-–—.\d\s]*\d)[-–—.\d\s]+\)/g, "")
    .replace(/\s*—\s*(?:Valor fijo|Unscalable Value)$/i, "")
    .replace(/(?:\s*\((?:rune|runa|implicit|implícito|fractured|fracturado|augmented|crafted|desecrated|enchant)\))+$/i, "")
    .trim();
}

const TYPE_WORDS: [DamageType, RegExp][] = [
  ["rayo", /\b(?:rayo|lightning)\b/i],
  ["hielo", /\b(?:hielo|cold)\b/i],
  ["fuego", /\b(?:fuego|fire)\b/i],
  ["caos", /\b(?:caos|chaos)\b/i],
  ["fisico", /\b(?:físicos?|physical)\b/i],
];
const typeOf = (s: string): DamageType | undefined => TYPE_WORDS.find(([, re]) => re.test(s))?.[0];

const N = String.raw`(\d+(?:\.\d+)?)`;
const INC_ES = String.raw`(aumentad[oa]s?|reducid[oa]s?) un ${N}%`;
const INC_EN = String.raw`${N}% (increased|reduced)`;
const re = (s: string) => new RegExp(`^${s}$`, "i");

/** "X aumentado un N% [resto]" o "N% increased X", con signo según aumentado o reducido. */
function inc(line: string, es: string, en: string, esTail = ""): number | undefined {
  let m = re(`${es} ${INC_ES}${esTail}`).exec(line);
  if (m) return /^reduc/i.test(m[1]) ? -Number(m[2]) : Number(m[2]);
  m = re(`${INC_EN} ${en}`).exec(line);
  return m ? (m[2].toLowerCase() === "reduced" ? -Number(m[1]) : Number(m[1])) : undefined;
}

const plus = (line: string, es: string, en: string, unit = ""): number | undefined => {
  const m = new RegExp(`^\\+${N}${unit} (?:${es}|${en})$`, "i").exec(line);
  return m ? Number(m[1]) : undefined;
};

/** Suma a `b` lo que dice una línea ya limpia. Devuelve true si la entendió. */
export function readStatLine(line: string, b: Bonuses, weapon?: WeaponType): boolean {
  return readDefence(line, b) || readDamage(line, b, weapon);
}

function readDefence(line: string, b: Bonuses): boolean {
  let v: number | undefined;
  let m: RegExpExecArray | null;
  if ((v = plus(line, "a la vida máxima", "to maximum Life")) !== undefined) return (b.life += v), true;
  if ((v = inc(line, "Vida máxima", "maximum Life")) !== undefined) return (b.lifeInc += v), true;
  if ((v = plus(line, "al escudo de energía máximo", "to maximum Energy Shield")) !== undefined) return (b.es += v), true;
  if ((v = inc(line, "Escudo de energía máximo", "maximum Energy Shield")) !== undefined) return (b.esInc += v), true;
  if ((v = inc(line, "Armadura, evasión y escudo de energía(?: globales)?", "(?:Global )?Armour, Evasion and Energy Shield")) !== undefined) {
    return (b.esInc += v), (b.armourInc += v), (b.evasionInc += v), true;
  }
  if ((v = inc(line, "Armadura y evasión", "Armour and Evasion Rating")) !== undefined) return (b.armourInc += v), (b.evasionInc += v), true;
  if ((v = plus(line, "a la armadura", "to Armour")) !== undefined) return (b.armour += v), true;
  if ((v = inc(line, "Armadura(?: global)?", "(?:Global )?Armour")) !== undefined) return (b.armourInc += v), true;
  if ((v = plus(line, "a la evasión", "to Evasion Rating")) !== undefined) return (b.evasion += v), true;
  if ((v = inc(line, "Evasión(?: global)?", "(?:Global )?Evasion Rating")) !== undefined) return (b.evasionInc += v), true;
  if ((v = plus(line, "a la probabilidad de bloqueo", "to Block chance", "%")) !== undefined) return (b.block += v), true;
  if ((v = inc(line, "Probabilidad de bloqueo", "Block chance")) !== undefined) return (b.blockInc += v), true;
  if ((v = plus(line, "al espíritu", "to Spirit")) !== undefined) return (b.spirit += v), true;
  if ((v = inc(line, "Velocidad de movimiento", "Movement Speed")) !== undefined) return (b.moveSpeed += v), true;
  if ((m = new RegExp(`^\\+${N} (?:a |to )(.+)$`, "i").exec(line)) && /fuerza|destreza|inteligencia|atributos|strength|dexterity|intelligence|attributes/i.test(m[2])) {
    // "a la fuerza y a la inteligencia" suma a las dos; en "fuerza, destreza o inteligencia" se elige una.
    const all = /todos los atributos|all attributes/i.test(m[2]);
    if (!all && / o | or |any attribute/i.test(m[2])) return true;
    const n = Number(m[1]);
    if (all || /fuerza|strength/i.test(m[2])) b.attr.str += n;
    if (all || /destreza|dexterity/i.test(m[2])) b.attr.dex += n;
    if (all || /inteligencia|intelligence/i.test(m[2])) b.attr.int += n;
    return true;
  }
  return false;
}

function readDamage(line: string, b: Bonuses, weapon?: WeaponType): boolean {
  const { spell, attack } = b;
  let v: number | undefined;
  let m: RegExpExecArray | null;

  // Daño aumentado: de todo, de hechizos, de ataques, o de un tipo
  if ((m = re(`${N}% (?:más de daño de hechizos|more Spell Damage)`).exec(line))) return (spell.more += Number(m[1])), true;
  if ((m = re(`${N}% (?:menos de daño de hechizos|less Spell Damage)`).exec(line))) return (spell.more -= Number(m[1])), true;
  if ((v = inc(line, "Daño de hechizos", "Spell Damage(?: while wielding a Staff)?")) !== undefined) return (spell.inc += v), true;
  if ((v = inc(line, "Daño", "Damage")) !== undefined) return (b.incAll += v), true;
  if ((v = inc(line, "Daño (?:de|con) (?:los )?ataques", "Attack Damage")) !== undefined) return (attack.inc += v), true;
  if ((v = inc(line, "Daño cuerpo a cuerpo", "Melee Damage")) !== undefined) return (attack.incMelee += v), true;
  if ((v = inc(line, "Daño de proyectiles", "Projectile Damage")) !== undefined) return (attack.incProjectile += v), true;
  if ((v = inc(line, "Daño elemental", "Elemental Damage with Attack(?:s| Skills)", " con (?:los |habilidades de )?ataques?")) !== undefined)
    return (attack.incElemental += v), true;
  if ((v = inc(line, "Daño elemental", "Elemental Damage")) !== undefined) return (b.incElemental += v), true;
  for (const [t, es, en] of [
    ["rayo", "de rayo", "Lightning"],
    ["hielo", "de hielo", "Cold"],
    ["fuego", "de fuego", "Fire"],
    ["caos", "de caos", "Chaos"],
    ["fisico", "físico(?: global)?", "(?:Global )?Physical"],
  ] as const) {
    if ((v = inc(line, `Daño ${es}`, `${en} Damage`)) !== undefined) return (b.incType[t] += v), true;
  }
  // Pasivas "with Swords", "with One Handed Melee Weapons": solo si es lo que llevas en la mano.
  if ((m = re(`${INC_EN} (Damage|Attack Speed|Critical Damage Bonus|Critical Hit Chance) with (.+)`).exec(line)) && appliesTo(m[4], weapon)) {
    const n = /reduced/i.test(m[2]) ? -Number(m[1]) : Number(m[1]);
    if (/^damage$/i.test(m[3])) attack.inc += n;
    else if (/speed/i.test(m[3])) attack.speed += n;
    else if (/bonus/i.test(m[3])) attack.critBonus += n;
    else attack.critChance += n;
    return true;
  }

  // "Agrega de 1 a 14 de daño de rayo a los ataques"
  m =
    re(`Agrega de ${N} a ${N} de daño (.+?) a los ataques`).exec(line) ?? re(`Adds ${N} to ${N} (.+?) Damage to Attacks`).exec(line);
  if (m) {
    const t = typeOf(m[3]);
    if (!t) return false;
    attack.flat[t] += (Number(m[1]) + Number(m[2])) / 2;
    return true;
  }

  // "Ganas el 24% del daño como daño de rayo extra"
  m =
    re(`(?:Ganas|Los hechizos ganan) el ${N}% del daño(?: elemental)? como daño (.+?)(?: con los hechizos)?`).exec(line) ??
    re(`(?:Spells )?Gain ${N}% of (?:Elemental )?Damage as Extra (.+?) ?(?:Damage)?(?: with Spells)?`).exec(line);
  if (m) {
    if (/por cada|mientras|\bper\b|while/i.test(m[2])) return false;
    const n = Number(m[1]);
    if (/todos los elementos|all elements/i.test(m[2])) for (const t of ["rayo", "hielo", "fuego"] as const) b.extra[t] += n;
    else if (/elemento aleatorio|random element/i.test(m[2])) for (const t of ["rayo", "hielo", "fuego"] as const) b.extra[t] += n / 3;
    else {
      const t = typeOf(m[2]);
      if (!t) return false;
      b.extra[t] += n;
    }
    return true;
  }
  // Los hechizos de la build son elementales: el extra sobre el daño físico solo cuenta para ataques.
  m = re(`Ganas el ${N}% del daño físico como daño de (rayo|hielo|fuego|caos) extra`).exec(line) ?? re(`Gain ${N}% of Physical Damage as Extra (Lightning|Cold|Fire|Chaos) Damage`).exec(line);
  if (m) return (attack.physAs[typeOf(m[2])!] += Number(m[1])), true;

  // Velocidad y críticos
  if ((v = inc(line, "Velocidad de lanzamiento de hechizos", "Cast Speed")) !== undefined) return (spell.speed += v), true;
  if ((v = inc(line, "Velocidad de ataque", "(?:Melee )?Attack Speed")) !== undefined) return (attack.speed += v), true;
  if ((v = inc(line, "Velocidad de ataque y (?:de )?lanzamiento de hechizos", "Attack and Cast Speed")) !== undefined)
    return (spell.speed += v), (attack.speed += v), true;
  if ((v = inc(line, "Probabilidad de impacto crítico", "Critical Hit Chance")) !== undefined) return (b.critChance += v), true;
  if ((v = inc(line, "Probabilidad de impacto crítico de los hechizos", "Critical Hit Chance for Spells")) !== undefined) return (spell.critChance += v), true;
  if ((v = inc(line, "Probabilidad de impacto crítico de los ataques", "(?:Critical Hit Chance for Attacks|Attack Critical Hit Chance)")) !== undefined)
    return (attack.critChance += v), true;
  if ((v = inc(line, "Bonificación de daño crítico", "Critical Damage Bonus")) !== undefined) return (b.critBonus += v), true;
  if ((v = inc(line, "Bonificación de daño crítico de los hechizos", "Critical Spell Damage Bonus")) !== undefined) return (spell.critBonus += v), true;
  if ((v = inc(line, "Bonificación de daño crítico (?:del daño )?de los ataques", "Critical Damage Bonus for Attack Damage")) !== undefined)
    return (attack.critBonus += v), true;

  // "+1 al nivel de todas las habilidades de hechizos de rayo"
  m =
    re(String.raw`\+${N} al nivel de todas las (?:gemas de )?habilidad(?:es)?(?: de)?(.*)`).exec(line) ??
    re(String.raw`\+${N} to Level of all ?(.*?) ?Skills`).exec(line);
  if (m) {
    const what = m[2].trim();
    const n = Number(m[1]);
    const t = typeOf(what);
    if (t) spell.levelsType[t] += n;
    else if (/^(hechizos|spell|elementales|elemental)$/i.test(what)) for (const k of DAMAGE_TYPES) spell.levelsType[k] += n;
    else if (what === "") b.levels += n;
    else if (/^(proyectiles|projectile)$/i.test(what)) b.levelsProjectile += n;
    else if (/^(ataques?|attack)$/i.test(what)) attack.levels += n;
    else if (/^(cuerpo a cuerpo|melee)$/i.test(what)) attack.levelsMelee += n;
    else return false;
    return true;
  }
  // La precisión no la mido, pero tampoco es un misterio: no hace falta avisar.
  return /^\+\d+ (?:a la precisión|to Accuracy Rating)$/i.test(line) || inc(line, "Precisión", "Accuracy Rating") !== undefined;
}

export interface Requirements {
  level: number;
  str: number;
  dex: number;
  int: number;
  /** Lo que el propio juego marca como "(unmet)": no lo cumplías al copiar el objeto. */
  unmet: ("level" | "str" | "dex" | "int")[];
}

/** Un arma de ataque, con sus propios modificadores ya sumados (es lo que muestra el objeto). */
export interface WeaponStats {
  /** Daño medio por golpe de cada tipo. */
  hit: ByType;
  /** Probabilidad de crítico, en %. */
  crit: number;
  critBonus: number;
  /** Ataques por segundo. */
  aps: number;
}

export interface ItemStats extends Bonuses {
  req: Requirements;
  unidentified: boolean;
  unique: boolean;
  /** Engarces sin runa. */
  freeSockets: number;
  /** Lo que aportan las runas ya puestas (también está sumado arriba). */
  runes: Bonuses;
  /** Espacios para viales (cinturones). */
  charmSlots: number;
  weapon?: WeaponStats;
  /** Modificadores con números que no sé convertir en estadísticas. */
  unknown: string[];
}

function readRequirements(text: string): Requirements {
  const out: Requirements = { level: 0, str: 0, dex: 0, int: 0, unmet: [] };
  const mark = String.raw`((?:\s*\([^)]*\))*)`;
  const take = (key: "level" | "str" | "dex" | "int", m: RegExpExecArray | null) => {
    if (!m) return;
    out[key] = Number(m[1]);
    if (/unmet/i.test(m[2])) out.unmet.push(key);
  };
  take("level", new RegExp(`(?:Nivel|Level):?\\s*(\\d+)${mark}`, "i").exec(text));
  // "28 (unmet) Fue" o "28 (unmet) Fuerza": el juego usa la forma corta o la larga.
  take("str", new RegExp(`(\\d+)${mark}\\s*(?:Fuerza|Fue|Strength|Str)\\b`, "i").exec(text));
  take("dex", new RegExp(`(\\d+)${mark}\\s*(?:Destreza|Des|Dexterity|Dex)\\b`, "i").exec(text));
  take("int", new RegExp(`(\\d+)${mark}\\s*(?:Inteligencia|Intelligence|Int)\\b`, "i").exec(text));
  return out;
}

/** Daño, crítico y velocidad que muestra un arma de ataque. undefined si no es una. */
function readWeapon(raw: string): WeaponStats | undefined {
  const num = (s: string) => Number(s.replace(",", "."));
  const aps = /^(?:Ataques por segundo|Attacks per Second):\s*([\d.,]+)/im.exec(raw);
  if (!aps) return undefined;
  const crit = /^(?:Probabilidad de impacto crítico|Critical Hit Chance):\s*([\d.,]+)%/im.exec(raw);
  const bonus = /^\+(\d+)(?:\([^)]*\))?% (?:a la bonificación de daño crítico|to Critical Damage Bonus)/im.exec(raw);
  const w: WeaponStats = { hit: zeroTypes(), crit: crit ? num(crit[1]) : 5, critBonus: bonus ? num(bonus[1]) : 0, aps: num(aps[1]) };
  // "Daño físico: 26-55 (augmented)", "Daño elemental: 1-3 (fire), 1-17 (lightning)"
  for (const line of raw.matchAll(/^(Daño [^:\d]+|[A-Za-z]+ Damage):\s*(\d.*)$/gim)) {
    for (const part of line[2].matchAll(/(\d+)\s*[-–—]\s*(\d+)(?:\s*\(([^)]*)\))?/g)) {
      const t = typeOf(part[3] ?? "") ?? typeOf(line[1]);
      if (t) w.hit[t] += (Number(part[1]) + Number(part[2])) / 2;
    }
  }
  return w;
}

// Modificadores propios de la pieza: ya están dentro de lo que muestra arriba.
const RE_LOCAL_DEFENCE =
  /^(?:Armadura|Evasión|Escudo de energía)(?!.*(?:máximo|global))[^:]* aumentad[oa]s? un|^\d+(?:\.\d+)?% increased (?!.*(?:maximum|Global))(?:Armour|Evasion|Energy Shield)\b|^(?:\+\d+% (?:a la probabilidad de bloqueo|to Block chance)|Probabilidad de bloqueo aumentada|\d+% increased Block chance)/i;
const RE_LOCAL_WEAPON =
  /^Agrega de [\d.]+ a [\d.]+ de daño (?:físico|de \S+)$|^Adds [\d.]+ to [\d.]+ \w+ Damage$|^(?:Daño físico|Velocidad de ataque|Probabilidad de impacto crítico) (?:aumentad|reducid)[oa] un [\d.]+%$|^[\d.]+% (?:increased|reduced) (?:Physical Damage|Attack Speed|Critical Hit Chance)$|^\+[\d.]+% (?:a la (?:probabilidad de impacto|bonificación de daño) crítico|to Critical (?:Hit Chance|Damage Bonus))$/i;

/** Todo lo que se puede medir de un objeto copiado. */
export function itemStats(item: ParsedItem): ItemStats {
  const total = zeroBonuses();
  const runes = zeroBonuses();
  const weapon = readWeapon(item.raw);
  const armourPiece = /^(?:Escudo de energía|Energy Shield|Armadura|Armour|Evasión|Evasion Rating|Evasion|Probabilidad de bloqueo|Block chance):\s*\d/im.test(item.raw);
  const props: Partial<Record<"es" | "armour" | "evasion" | "block", number>> = {};
  let sockets = 0;
  let hasRune = false;
  let charmSlots = 0;
  let unidentified = false;
  const unknown: string[] = [];
  let req: Requirements = { level: 0, str: 0, dex: 0, int: 0, unmet: [] };

  for (const raw of item.raw.split("\n")) {
    const text = raw.trim();
    let m: RegExpExecArray | null;
    if (/^(Sin identificar|Unidentified)$/i.test(text)) unidentified = true;
    // Propiedades de la pieza: ya incluyen sus propios modificadores.
    else if ((m = /^(?:Escudo de energía|Energy Shield):\s*(\d+)/i.exec(text))) props.es = Number(m[1]);
    else if ((m = /^(?:Armadura|Armour):\s*(\d+)/i.exec(text))) props.armour = Number(m[1]);
    else if ((m = /^(?:Evasión|Evasion Rating|Evasion):\s*(\d+)/i.exec(text))) props.evasion = Number(m[1]);
    else if ((m = /^(?:Probabilidad de bloqueo|Block chance):\s*(\d+)/i.exec(text))) props.block = Number(m[1]);
    else if ((m = /^(?:Engarces|Sockets):\s*(.+)$/i.exec(text))) sockets = m[1].split(/\s+/).filter((s) => /^S$/i.test(s)).length;
    else if ((m = /^(?:Requiere|Requires):\s*(.+)$/i.exec(text))) req = readRequirements(m[1]);
    else if ((m = /^(?:Tiene|Has) (\d+)(?:\([^)]*\))? (?:espacios? para vial|Charm Slots?)/i.exec(text))) charmSlots += Number(m[1]);
    else {
      const line = cleanLine(text);
      if ((armourPiece && RE_LOCAL_DEFENCE.test(line)) || (weapon && RE_LOCAL_WEAPON.test(line))) continue;
      const known = readStatLine(line, total);
      if (!known && /\d/.test(line) && !text.startsWith("{") && !/^[^:]+:/.test(line)) unknown.push(line);
      if (/\((?:rune|runa)\)/i.test(text)) {
        hasRune = true;
        readStatLine(line, runes);
        runes.res = addRes(runes.res, resistancesFromText(text));
      }
    }
  }
  // En piezas de armadura, lo plano y lo aumentado ya está dentro de la propiedad.
  for (const k of ["es", "armour", "evasion", "block"] as const) if (props[k] !== undefined) total[k] = props[k];
  total.res = resistancesFromText(item.raw);
  return {
    ...total,
    req,
    unidentified,
    unique: /^(Único|Unique)$/i.test(item.rarity?.trim() ?? ""),
    freeSockets: hasRune ? 0 : sockets,
    runes,
    charmSlots,
    weapon,
    unknown,
  };
}

// Lo que no se midió, ¿le importa a la build? Habla de lo que usa...
const RELEVANT = {
  hechizos:
    /hechizo|lanzamiento|rayo|infusi[oó]n|sobrecarga arcana|proyectiles adicionales|electrocu|escudo de energía|spell|cast speed|lightning|infusion|arcane surge|additional projectiles|energy shield/i,
  ataques:
    /ataque|absorbe|proyectil(?:es)? adicional|golpe de gracia|furia|escudo de energía|desvío|attack|leech|additional projectile|culling|rage|energy shield|deflection/i,
};
// ...y no de otros, ni de algo que la pieza ya trae sumado.
const NOT_MINE =
  "esbirro|aliado|compañero|tótem|espinas|umbral|atraviesa|activados|electrocución reducid|resistencias? (?:al|elementales)|^(?:armadura|evasión|escudo de energía)(?:[ ,].*)? aumentad|^otorga la habilidad|^requi|minion|allies|companion|totem|thorns|threshold|triggered|resistance|^grants skill";
const IRRELEVANT = {
  hechizos: new RegExp(`ataque|attack|${NOT_MINE}`, "i"),
  ataques: new RegExp(`hechizo|spell|de impactos de ataques|contra ti|${NOT_MINE}`, "i"),
};

/** Modificadores que podrían servirle a la build pero que no sé convertir en números. */
export function unmeasured(st: ItemStats, style: "hechizos" | "ataques" = "hechizos"): string[] {
  return st.unknown.filter((l) => RELEVANT[style].test(l) && !IRRELEVANT[style].test(l));
}

/** Suma las estadísticas de varias líneas sueltas (nodos del árbol). `weapon`: lo que llevas en la mano. */
export function statsFromLines(lines: Iterable<string>, weapon?: WeaponType): Bonuses {
  const b = zeroBonuses();
  for (const raw of lines) {
    for (const l of raw.split("\n")) {
      const line = cleanLine(l);
      if (!readStatLine(line, b, weapon)) b.res = addRes(b.res, resistancesFromText(line));
    }
  }
  return b;
}
