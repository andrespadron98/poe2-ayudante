import {
  comparePassives,
  findNewestBuild,
  gemName,
  loadBuild,
  loadTree,
  PassiveLog,
  resolvePassives,
  type BuildFile,
  type LogPassives,
  type PassivePoints,
  type PassiveTree,
  type TreeNode,
} from "./build.ts";
import type { ClientLog } from "./clientLog.ts";
import { charmVerdict, flaskVerdict, isCharm, isFlaskSlot, otherNote, uncutGemNote } from "./consumables.ts";
import { bilingual, earlierVersions, loadGlossary } from "./glossary.ts";
import { readClipboardItemOnce } from "./clipboard.ts";
import fs from "node:fs";
import path from "node:path";
import { loadIcons } from "./icons.ts";
import { readImages } from "./image.ts";
import { itemLabel, parseItem, slotName, SLOTS, type ParsedItem, type Slot } from "./item.ts";
import { powerOf, type Character } from "./power.ts";
import { addRes, formatRes, itemResistances, RES_CAP, RES_KEYS, zeroRes, type Resistances } from "./resistances.ts";
import { describeProfile, styleOf, type Settings } from "./settings.ts";
import { readStash } from "./stash.ts";
import { describeGrid, gridKind, isGear } from "./stashText.ts";
import { addBonuses, itemStats, statsFromLines, type Bonuses } from "./stats.ts";
import type { CharacterStats, CopiedItem, Store } from "./store.ts";
import { jewelNote, verdictFor, type VerdictResult } from "./verdict.ts";
import { weaponType } from "./weapons.ts";

export interface ToolPaths {
  /** Client.txt completo, para reconstruir las pasivas. */
  clientLog: string;
  /** Archivo .build fijo (si no, el más reciente de buildDirs). */
  buildFile?: string;
  /** Carpetas donde buscar el .build más reciente. */
  buildDirs: string[];
  /** Árbol de pasivas reducido (data/arbol.json), para nombres y estadísticas. */
  treeFile: string;
  /** Carpeta de la biblioteca de dibujos (iconos.json e iconos.bin). */
  iconsDir: string;
}

const SET_LABEL = ["puntos normales", "Set de armas I (nodos rojos)", "Set de armas II (nodos verdes)"] as const;

/**
 * Lógica de las herramientas, separada del protocolo MCP para poder usarla
 * también desde la línea de comandos (scripts/cli.ts).
 */

function localTime(iso: string): string {
  return new Date(iso).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "medium" });
}

function block(item: ParsedItem): string {
  return "```\n" + item.raw + "\n```";
}

/** ¿Cabe en ese espacio? Un arma de una mano también va en la segunda mano. */
function fits(item: ParsedItem, slot: Slot): boolean {
  const type = weaponType(item);
  return slotsFor(item).includes(slot) || (slot === "segunda_mano" && type?.kind === "ataque" && !type.twoHanded);
}

function slotsFor(item: ParsedItem): Slot[] {
  // Se vuelve a leer del texto: el historial guarda lo que se dedujo con versiones anteriores.
  const kind = parseItem(item.raw).slotKind;
  if (kind === "anillo") return ["anillo_1", "anillo_2"];
  if (!kind || kind === "otro") return [];
  return [kind];
}

export class Tools {
  private readonly store: Store;
  private readonly clientLog: ClientLog;
  private readonly clipboardError: () => string | undefined;
  private readonly paths?: ToolPaths;
  private readonly passiveLog?: PassiveLog;
  private treeCache?: { mtime: number; tree?: PassiveTree };
  private bonusCache?: { key: string; bonuses: Bonuses };

  constructor(
    store: Store,
    clientLog: ClientLog,
    clipboardError: () => string | undefined = () => undefined,
    paths?: ToolPaths,
  ) {
    this.store = store;
    this.clientLog = clientLog;
    this.clipboardError = clipboardError;
    this.paths = paths;
    if (paths) this.passiveLog = new PassiveLog(paths.clientLog);
  }

  /** Pasivas del log, cuadradas con los puntos que has recibido. undefined si no se puede leer. */
  private passives(): (PassivePoints & { log: LogPassives }) | undefined {
    if (!this.passiveLog) return undefined;
    try {
      const log = this.passiveLog.read();
      return { ...resolvePassives(log, this.clientLog.state.level, this.tree()), log };
    } catch {
      return undefined;
    }
  }

  /** Lo que suman tus pasivas (daño de hechizos, escudo de energía, resistencias...). */
  private treeBonuses(): Bonuses | undefined {
    const tree = this.tree();
    if (!tree) return undefined;
    const nodes = this.passives()?.nodes;
    if (!nodes?.size) return undefined;
    // Algunas pasivas solo sirven con cierta clase de arma.
    const weapon = weaponType(this.store.gear.arma?.item);
    const key = [weapon?.family, weapon?.twoHanded, ...nodes.keys()].join(",");
    if (this.bonusCache?.key !== key) {
      this.bonusCache = { key, bonuses: statsFromLines([...nodes.keys()].flatMap((id) => tree[id]?.stats ?? []), weapon) };
    }
    return this.bonusCache.bonuses;
  }

  /** Lo que se sabe de tu personaje: nivel (log), panel anotado, árbol y perfil. */
  character(): Character {
    const stats = this.store.readStats();
    const settings = this.store.readSettings();
    return {
      style: styleOf(settings, this.store.gear),
      element: settings.elemento,
      level: this.clientLog.state.level,
      res: stats?.resistencias,
      attributes: stats?.atributos,
      spirit: stats?.espiritu && { max: stats.espiritu.max, used: stats.espiritu.usado },
      tree: this.treeBonuses(),
    };
  }

  /** "Vida 551, escudo de energía 351..." calculado con tu nivel, equipo y árbol. */
  private characterSummary(): string | undefined {
    const ch = this.character();
    if (!ch.level || !ch.tree || !Object.keys(this.store.gear).length) return undefined;
    let total = ch.tree;
    for (const g of Object.values(this.store.gear)) total = addBonuses(total, itemStats(g.item));
    const p = powerOf(total, ch.res ?? total.res, ch.level, ch.attributes?.str ?? 15);
    const n = (x: number) => x.toLocaleString("es-CL", { maximumFractionDigits: 2 });
    const pc = (x: number) => `${Math.round(x * 100)}%`;
    return (
      `Calculado con tu nivel, equipo guardado y árbol: vida ${Math.round(p.life)}` +
      (p.es ? `, escudo de energía ${Math.round(p.es)} (cada punto de escudo en una pieza rinde ${n(1 + total.esInc / 100)})` : "") +
      (p.armour ? `, armadura ${Math.round(p.armour)}` : "") +
      (p.evade ? `, evasión ${Math.round(p.evasion)} (evades ~${pc(p.evade)})` : "") +
      (p.block ? `, bloqueo ${pc(p.block)}` : "") +
      (ch.spirit ? `, espíritu ${ch.spirit.max}${ch.spirit.used !== undefined ? ` (usas ${ch.spirit.used})` : ""}` : "") +
      ". Si no coincide con tu panel (tecla C), falta guardar alguna pieza."
    );
  }

  private describeCopied(entry: CopiedItem, index: number): string {
    const { item } = entry;
    const out = [`### ${index}. ${itemLabel(item)}`, `Copiado: ${localTime(entry.copiedAt)}`];
    if (item.itemClass) out.push(`Clase: ${item.itemClass}`);
    out.push(block(item));
    const slots = slotsFor(item);
    if (slots.length === 0) out.push("_No es una pieza de equipo con espacio fijo (o no reconocí la clase)._");
    for (const slot of slots) {
      const eq = this.store.gear[slot];
      if (eq) {
        out.push(`**Lo que tienes puesto en ${slot}** (guardado ${localTime(eq.savedAt)}): ${itemLabel(eq.item)}`, block(eq.item));
      } else {
        out.push(`**${slot}:** no tengo guardado lo que tienes puesto. Haz Ctrl+C sobre tu pieza equipada y usa guardar_equipado.`);
      }
    }
    return out.join("\n");
  }

  async ultimoItemCopiado(cantidad: number): Promise<string> {
    this.store.reload();
    if (this.store.history.length === 0) {
      const once = await readClipboardItemOnce();
      if (once) this.store.addCopied(once);
    }
    if (this.store.history.length === 0) {
      const err = this.clipboardError();
      return (
        "Todavía no hay objetos copiados. En el juego, pasa el mouse sobre el objeto y aprieta Ctrl+C (con el juego en primer plano)." +
        (err ? `\nAviso: ${err}` : "")
      );
    }
    return this.store.history
      .slice(0, cantidad)
      .map((e, i) => this.describeCopied(e, i + 1))
      .join("\n\n---\n\n");
  }

  estadoActual(eventos: number): string {
    this.clientLog.poll();
    const s = this.clientLog.state;
    const lines: string[] = [];
    if (this.clientLog.error) lines.push(`⚠️ ${this.clientLog.error}`);
    lines.push(
      `Personaje: ${s.character ?? "?"}${s.className ? ` (${s.className})` : ""}, nivel ${s.level ?? "?"}`,
      `Zona: ${s.zone ?? "?"}${s.act ? ` — ${s.act}` : ""}${s.areaLevel ? `, nivel de área ${s.areaLevel}` : ""}${s.inTown ? " (pueblo)" : ""}` +
        (s.zoneSince ? `, desde ${s.zoneSince}` : ""),
      `Muertes: ${s.deathsSession} en esta sesión, ${s.deathsToday} hoy${s.lastDeath ? ` (última: ${s.lastDeath})` : ""}`,
      `Subidas de nivel en esta sesión: ${s.levelUpsSession}`,
      `Sesión de juego desde: ${s.sessionStart ?? "?"}`,
      `Grupo en el área: ${s.partyMembers.length ? s.partyMembers.join(", ") : "nadie más"}`,
    );
    lines.push(`Perfil para los veredictos: ${describeProfile(this.store.readSettings(), this.store.gear)}`);
    const summary = this.characterSummary();
    if (summary) lines.push(summary);
    if (s.areaLevel && s.level && !s.inTown) {
      const diff = s.areaLevel - s.level;
      if (diff >= 3) lines.push(`Ojo: el área es ${diff} niveles más alta que el personaje.`);
    }
    if (eventos > 0 && s.events.length > 0) {
      lines.push("", "Eventos recientes (más nuevo al final):");
      for (const e of s.events.slice(-eventos)) lines.push(`- ${e.time} [${e.kind}] ${e.text}`);
    }
    return lines.join("\n");
  }

  miEquipo(): string {
    this.store.reload();
    const out: string[] = [];
    const missing: Slot[] = [];
    for (const slot of SLOTS) {
      const eq = this.store.gear[slot];
      if (!eq) {
        missing.push(slot);
        continue;
      }
      out.push(`### ${slot}: ${itemLabel(eq.item)}`, `Guardado: ${localTime(eq.savedAt)}`, block(eq.item));
    }
    if (out.length === 0) {
      return (
        "No hay equipo guardado. Para cargarlo: en el juego, Ctrl+C sobre cada pieza equipada y después guardar_equipado (una vez por pieza; " +
        "con varias copiadas seguidas se puede usar el parámetro numero)."
      );
    }
    if (missing.length) out.push(`Faltan: ${missing.join(", ")}`);
    out.push("", this.gearResistanceSummary());
    return out.join("\n");
  }

  /** Resistencias que da cada pieza guardada y el total del equipo. */
  private gearResistanceSummary(): string {
    let total = zeroRes();
    const rows: string[] = [];
    for (const slot of SLOTS) {
      const eq = this.store.gear[slot];
      if (!eq) continue;
      const r = itemResistances(eq.item);
      total = addRes(total, r);
      if (RES_KEYS.some((k) => r[k] !== 0)) rows.push(`- ${slot}: ${formatRes(r)}`);
    }
    return [
      "**Resistencias que da tu equipo guardado** (sin pasivas ni otros bonos, por eso no coincide exacto con tu panel):",
      ...rows,
      `- **Total del equipo:** ${formatRes(total)}`,
    ].join("\n");
  }

  /**
   * Cuánto cambian tus resistencias si te pones el objeto copiado número `numero`.
   * Si se dan (o ya se anotaron) las resistencias de tu panel, calcula cómo quedarías.
   */
  compararResistencias(numero: number, espacio?: Slot, actuales?: Partial<Resistances>): string {
    this.store.reload();
    const entry = this.store.history[numero - 1];
    if (!entry) return `No hay un objeto número ${numero} en el historial (hay ${this.store.history.length}).`;
    const item = entry.item;
    const options = espacio ? [espacio] : slotsFor(item);
    if (options.length === 0 || (espacio && !slotsFor(item).includes(espacio))) {
      return `"${itemLabel(item)}" (clase: ${item.itemClass ?? "?"}) no es una pieza de equipo que pueda comparar${espacio ? ` en ${espacio}` : ""}.`;
    }

    // Resistencias del panel: las nuevas se guardan para la próxima vez.
    let panel: Resistances | undefined;
    let panelNote = "";
    const saved = this.store.readStats();
    if (actuales && RES_KEYS.some((k) => actuales[k] !== undefined)) {
      panel = { ...(saved?.resistencias ?? zeroRes()), ...stripUndefined(actuales) };
      this.store.saveStats({ resistencias: panel, acto: this.clientLog.state.maxAct });
      panelNote = "Anoté estas resistencias de tu panel para las próximas comparaciones.";
    } else if (saved?.resistencias) {
      panel = saved.resistencias;
      panelNote = `Uso las resistencias de tu panel que anoté el ${localTime(saved.savedAt)}; si cambiaron, pásame las nuevas.`;
    }

    const newRes = itemResistances(item);
    const out = [`### ${itemLabel(item)}`, `Resistencias del objeto: ${formatRes(newRes)}`];
    for (const slot of options) {
      const eq = this.store.gear[slot];
      if (!eq) {
        out.push("", `**En ${slot}:** no tengo guardado lo que llevas ahí; la diferencia es lo que da el objeto completo.`);
      }
      const oldRes = eq ? itemResistances(eq.item) : zeroRes();
      const delta = addRes(newRes, oldRes, -1);
      out.push("", `**Si reemplaza a ${eq ? itemLabel(eq.item) : "nada"} (${slot}):** ${formatRes(delta, true)}`);
      if (panel) {
        const rows = RES_KEYS.map((k) => {
          const after = panel[k] + delta[k];
          const mark = k === "caos" ? "" : after >= RES_CAP ? " ✅" : after < panel[k] ? " ⚠️ baja" : "";
          return `| ${k} | ${panel[k]}% | ${after}%${mark} |`;
        });
        out.push("| Resistencia | Ahora | Quedarías |", "|---|---|---|", ...rows);
      }
    }
    if (panelNote) out.push("", panelNote);
    else
      out.push(
        "",
        "Para calcular cómo quedarías, dime las resistencias de tu panel de personaje (tecla C): fuego, hielo, rayo y caos. " +
          "Si alguna pasa de 75%, usa el número entre paréntesis.",
      );
    out.push(
      "",
      "_Solo cuenta resistencias. El objeto puede ganar o perder otras cosas (vida, espíritu, daño): compáralo completo con ultimo_item_copiado._",
    );
    return out.join("\n");
  }

  private resolveBuild(archivo?: string): BuildFile | string {
    const file = archivo || this.paths?.buildFile || (this.paths ? findNewestBuild(this.paths.buildDirs) : undefined);
    if (!file) {
      return (
        "No encontré ningún archivo .build. Expórtalo desde poe.ninja (botón de descarga de la build) o desde el Planificador de builds del juego, " +
        `y déjalo en alguna de estas carpetas: ${this.paths?.buildDirs.join(" o ") ?? "(sin carpetas configuradas)"}.`
      );
    }
    try {
      return loadBuild(file);
    } catch (e) {
      return `No pude leer ${file}: ${(e as Error).message}`;
    }
  }

  private tree(): PassiveTree | undefined {
    if (!this.paths) return undefined;
    const mtime = fs.statSync(this.paths.treeFile, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (this.treeCache?.mtime !== mtime) this.treeCache = { mtime, tree: mtime ? loadTree(this.paths.treeFile) : undefined };
    return this.treeCache.tree;
  }

  /** Tus pasivas (según el log) contra la build de referencia. */
  compararPasivas(archivo?: string): string {
    if (!this.paths) return "No están configuradas las rutas del log y de la build.";
    const build = this.resolveBuild(archivo);
    if (typeof build === "string") return build;
    const tree = this.tree();
    const mine = this.passives();
    if (!mine) return `No pude leer el log del juego (${this.paths.clientLog}).`;
    const cmp = comparePassives(build, mine.nodes, tree);
    const nodeName = (id: string, node?: TreeNode) => (node ? bilingual(node.name) : id);
    const ascName = Object.values(tree ?? {}).find((n) => n.ascId && n.ascId === build.ascendancy)?.asc ?? build.ascendancy ?? "?";

    const out = [
      `## Tus pasivas vs. la build "${build.name}"`,
      `Archivo: ${build.file} (modificado ${localTime(build.modified.toISOString())}). Ascendencia: ${ascName}.`,
      "",
      `Tienes **${mine.spent}** pasivas tomadas según el log; la build usa **${cmp.buildPointCount}** (sin contar ascendencia ni recompensas de misión).`,
      pointsLine(mine),
      `Puntos de set de armas recibidos según el log: ${mine.log.weaponSetPoints}.`,
    ];
    if (mine.assumed.length) {
      out.push(`Doy por puesta ${mine.assumed.join(", ")}: el log la muestra devuelta, pero sin ella no cuadran tus puntos.`);
    }
    if (!tree) out.push("", "_Sin el archivo del árbol no puedo mostrar nombres ni estadísticas de lo que falta: corre `npm run arbol`._");

    out.push("", `**Fuera de la build (${cmp.offBuild.length}):** ${cmp.offBuild.length ? cmp.offBuild.map((p) => `${p.name} (${p.id})`).join(", ") : "ninguna 👍"}`);

    const inSet = cmp.inBuild.filter((p) => p.weaponSet !== 0);
    if (inSet.length) {
      out.push(
        "",
        `**Tuyas que la build toma con puntos de set de armas (${inSet.length}):** ` +
          inSet.map((p) => `${p.name} → ${SET_LABEL[p.weaponSet]}`).join("; ") +
          ". El log no dice con qué tipo de punto las tomaste: revísalo en el árbol.",
      );
    }

    for (const set of [0, 1, 2] as const) {
      const miss = cmp.missing.filter((m) => m.weaponSet === set);
      if (miss.length === 0) continue;
      const big = miss.filter((m) => m.node?.notable || m.node?.keystone || m.node?.jewel);
      const small = miss.length - big.length;
      out.push("", `### Te faltan con ${SET_LABEL[set]}: ${miss.length}`);
      for (const m of big) {
        const kind = m.node?.keystone ? "Clave" : m.node?.jewel ? "Engarce de joya" : "Notable";
        const stats = m.node?.stats.length ? ` — ${m.node.stats.join("; ")}` : "";
        out.push(`- **${nodeName(m.id, m.node)}** (${kind})${stats}`);
      }
      if (small) out.push(`- y ${small} nodos pequeños${tree ? "" : " o sin nombre"} del camino.`);
    }

    if (cmp.ascendancy.length) {
      out.push("", "### Ascendencia");
      for (const a of cmp.ascendancy) {
        const stats = a.node?.notable && a.node.stats.length ? ` — ${a.node.stats.join("; ")}` : "";
        out.push(`- ${a.have ? "✅" : "⬜"} ${nodeName(a.id, a.node)}${a.node?.notable ? " (Notable)" : ""}${stats}`);
      }
    }

    out.push(
      "",
      (loadGlossary()
        ? "_Nombres en español como en tu juego (inglés entre paréntesis): búscalos con la lupa del árbol. Las estadísticas siguen en inglés. "
        : "_Los nombres vienen en inglés (corre `npm run glosario` para tenerlos en español). ") +
        "El archivo .build no guarda qué atributo elegiste en los nodos \"Atributo\", y el log mezcla las pasivas de todos tus personajes._",
    );
    return out.join("\n");
  }

  /** Habilidades y soportes de la build de referencia, con la gema sin tallar que pide cada uno. */
  gemasBuild(archivo?: string): string {
    const build = this.resolveBuild(archivo);
    if (typeof build === "string") return build;
    const gems = loadGlossary()?.gemas ?? {};
    const name = (id: string) => (gems[id] ? `${gems[id].es} (${gems[id].en})` : gemName(id));
    const out = [`## Gemas de la build "${build.name}"`, `Archivo: ${build.file}`];
    for (const s of build.skills) {
      const gem = gems[s.gem];
      const from = !gem ? "" : gem.nivel ? `: gema de ${gem.tipo} de nivel ${gem.nivel}` : ": no se talla, la da un objeto o la ascendencia";
      out.push("", `### ${name(s.gem)}${from}`);
      for (const id of s.supports) {
        const { tipo, nivel } = gems[id] ?? {};
        // En las gemas que lanzan otras (Lanzahechizos, Blasfemia) lo que va adentro puede ser una habilidad.
        const kind = tipo === "asistencia" ? "" : `gema de ${tipo} de `;
        const need = tipo === "linaje" ? ": de linaje, no se talla" : nivel ? `: ${kind}nivel ${nivel}` : "";
        const earlier = earlierVersions(id, gems).map((g) => `${g.es} (nivel ${g.nivel})`);
        out.push(`- ${name(id)}${need}${earlier.length ? `. Mientras tanto: ${earlier.join(" o ")}` : ""}`);
      }
      if (!s.supports.length) out.push("- Sin soportes");
    }
    out.push(
      "",
      "_El nivel es el de la gema sin tallar que necesitas. Las de asistencia de nivel 2 salen desde zonas de nivel 16, " +
        "las de 3 desde 33, las de 4 desde 45 y las de 5 desde 55. " +
        "En la ventana de tallado, la pestaña con el nombre de la build marca con \"!\" las gemas de la build y esconde las demás: para ver todas, usa las otras pestañas._",
    );
    return out.join("\n");
  }

  guardarEquipado(numero: number, espacio?: Slot): string {
    this.store.reload();
    const entry = this.store.history[numero - 1];
    if (!entry) return `No hay un objeto número ${numero} en el historial (hay ${this.store.history.length}).`;
    const item = entry.item;
    let slot = espacio;
    if (slot) {
      // Con espacio explícito igual se valida: un error al copiar no debe pisar tu equipo con una gema u orbe.
      if (!fits(item, slot)) {
        return (
          `"${itemLabel(item)}" (clase: ${item.itemClass ?? "?"}) no va en ${slot}; no guardé nada. ` +
          `Seguramente la última copia no se registró: vuelve a hacer Ctrl+C sobre el objeto equipado.`
        );
      }
    } else {
      const options = slotsFor(item);
      const mine = this.store.gear.arma?.item;
      if (options[0] === "arma" && mine && mine.name !== item.name && fits(item, "segunda_mano") && weaponType(mine)?.twoHanded === false) {
        return "Es un arma de una mano y ya tienes una guardada: dime si reemplaza a arma o si va en segunda_mano.";
      }
      if (options.length === 1) slot = options[0];
      else if (item.slotKind === "anillo") {
        const free = options.find((s) => !this.store.gear[s]);
        if (free) slot = free;
        else return "Es un anillo y ya tienes los dos guardados: dime si reemplaza a anillo_1 o a anillo_2.";
      } else return `No sé en qué espacio va "${itemLabel(item)}" (clase: ${item.itemClass ?? "?"}). Indica el espacio.`;
    }
    return this.equipar(item, slot);
  }

  /** Guarda la pieza como puesta y ajusta lo anotado del panel con la diferencia. */
  equipar(item: ParsedItem, slot: Slot): string {
    this.store.reload();
    const previous = this.store.gear[slot];
    this.store.equip(slot, item);
    const lines = [`Guardado en ${slot}: ${itemLabel(item)}`];
    if (previous) lines.push(`Reemplaza a: ${itemLabel(previous.item)}`);
    const note = previous && this.adjustPanel(previous.item, item);
    if (note) lines.push(note);
    return lines.join("\n");
  }

  /**
   * Modo guardar: elige solo el espacio de la pieza copiada y la guarda como puesta. Los anillos y las
   * armas de una mano van llenando sus dos espacios en el orden en que los copias.
   */
  guardarPuesto(item: ParsedItem, since: string): { slot?: Slot; text: string } {
    this.store.reload();
    const options: Slot[] = slotsFor(item);
    if (!options.length) return { text: isCharm(item) ? "Los viales no se guardan: sigue con las demás piezas." : "No es una pieza de equipo: copia algo que lleves puesto." };
    if (fits(item, "segunda_mano") && options[0] === "arma") options.push("segunda_mano");
    const gear = this.store.gear;
    const savedNow = (s: Slot) => (gear[s]?.savedAt ?? "") >= since;
    // Copiada dos veces: se queda donde estaba.
    const same = options.find((s) => gear[s]?.item.raw === item.raw);
    const slot = same ?? options.find((s) => !savedNow(s)) ?? options.at(-1)!;
    this.equipar(item, slot);
    return { slot, text: `Guardado en ${slotName(slot)}.` };
  }

  /** Prende o apaga el modo guardar (lo usan Claude y el menú de vigilar.cmd). */
  modoGuardar(activar: boolean): string {
    if (activar) {
      this.store.startCapture();
      return (
        "Modo guardar encendido por 10 minutos: en el juego, abre el inventario y haz Ctrl+C sobre cada pieza que llevas PUESTA " +
        "(también los frascos). Cada una se guarda sola y sale un aviso con el espacio. Al terminar, apágalo para volver a los veredictos."
      );
    }
    const since = this.store.captureSince();
    this.store.stopCapture();
    this.store.reload();
    const saved = SLOTS.filter((s) => since && (this.store.gear[s]?.savedAt ?? "") >= since);
    const missing = SLOTS.filter((s) => !this.store.gear[s]);
    return [
      `Modo guardar apagado. ${saved.length ? `Guardé: ${saved.map((s) => `${slotName(s)} (${this.store.gear[s]!.item.name})`).join(", ")}.` : "No se copió ninguna pieza."}`,
      missing.length ? `Sin nada guardado: ${missing.map(slotName).join(", ")}.` : "Están todos los espacios.",
      `Perfil: ${describeProfile(this.store.readSettings(), this.store.gear)}.`,
    ].join("\n");
  }

  /** Guarda con qué pega tu personaje: cambia qué cuenta como daño en los veredictos. */
  configurarPerfil(update: Pick<Settings, "estilo" | "elemento">): string {
    if (update.estilo || update.elemento) this.store.saveSettings(update);
    this.store.reload();
    return `Perfil para los veredictos: ${describeProfile(this.store.readSettings(), this.store.gear)}.`;
  }

  private adjustPanel(from: ParsedItem, to: ParsedItem): string | undefined {
    const saved = this.store.readStats();
    if (!saved) return undefined;
    const d = addBonuses(itemStats(to), itemStats(from), -1);
    const update: Partial<CharacterStats> = {};
    const said: string[] = [];
    if (saved.resistencias && RES_KEYS.some((k) => d.res[k] !== 0)) {
      update.resistencias = addRes(saved.resistencias, d.res);
      said.push(`resistencias ${formatRes(update.resistencias)}`);
    }
    if (saved.atributos && (d.attr.str || d.attr.dex || d.attr.int)) {
      const a = saved.atributos;
      update.atributos = { str: a.str + d.attr.str, dex: a.dex + d.attr.dex, int: a.int + d.attr.int };
      said.push(`Fue ${update.atributos.str}, Des ${update.atributos.dex}, Int ${update.atributos.int}`);
    }
    if (saved.espiritu && d.spirit) {
      update.espiritu = { ...saved.espiritu, max: saved.espiritu.max + d.spirit };
      said.push(`espíritu ${update.espiritu.max}`);
    }
    if (!said.length) return undefined;
    this.store.saveStats(update);
    return `Ajusté lo anotado de tu panel: ${said.join("; ")}. Confírmalo con la tecla C.`;
  }

  /**
   * Al terminar cada acto las resistencias elementales bajan 10%. Si el log muestra un acto más
   * avanzado que cuando se anotó el panel, lo descuenta una vez y devuelve el aviso.
   */
  ajustarPorActo(): string | undefined {
    const act = this.clientLog.state.maxAct;
    const saved = this.store.readStats();
    if (!act || !saved?.resistencias) return undefined;
    const diff = act - (saved.acto ?? act);
    if (diff <= 0) {
      if (saved.acto === undefined) this.store.saveStats({ acto: act });
      return undefined;
    }
    const r = saved.resistencias;
    const next = { ...r, fuego: r.fuego - 10 * diff, hielo: r.hielo - 10 * diff, rayo: r.rayo - 10 * diff };
    this.store.saveStats({ resistencias: next, acto: act });
    return `Entraste al Acto ${act}: tus resistencias elementales bajan ${10 * diff}%. Calculo fuego ${next.fuego}%, hielo ${next.hielo}%, rayo ${next.rayo}%. Confírmalas con la tecla C.`;
  }

  /** Veredicto rápido (MEJORA / REVISA / DESECHA) de un objeto frente a tu equipo guardado. Siempre dice algo. */
  veredictoItem(item: ParsedItem): VerdictResult {
    this.store.reload();
    const ch = this.character();
    const { gear, history } = this.store;
    const slots = slotsFor(item);
    if (isFlaskSlot(slots[0])) return flaskVerdict(item, slots[0], gear, ch);
    if (slots.length) return verdictFor(item, slots, gear, ch);
    return uncutGemNote(item, history, ch) ?? charmVerdict(item, ch) ?? jewelNote(item, gear, ch) ?? otherNote(item);
  }

  veredicto(numero: number): string {
    this.store.reload();
    const entry = this.store.history[numero - 1];
    if (!entry) return `No hay un objeto número ${numero} en el historial (hay ${this.store.history.length}).`;
    const v = this.veredictoItem(entry.item);
    return `${v.title}\n${v.body}`;
  }

  /** Anota lo que se ve en el panel de personaje (tecla C). */
  anotarPanel(
    res: Partial<Resistances>,
    atributos?: { fue?: number; des?: number; int?: number },
    espiritu?: { max?: number; usado?: number },
  ): string {
    const saved = this.store.readStats();
    const resistencias = RES_KEYS.some((k) => typeof res[k] === "number")
      ? { ...(saved?.resistencias ?? zeroRes()), ...stripUndefined(res) }
      : undefined;
    const prevAttr = saved?.atributos ?? { str: 0, dex: 0, int: 0 };
    const attr =
      atributos && (atributos.fue ?? atributos.des ?? atributos.int) !== undefined
        ? { str: atributos.fue ?? prevAttr.str, dex: atributos.des ?? prevAttr.dex, int: atributos.int ?? prevAttr.int }
        : undefined;
    const prevSpirit = saved?.espiritu;
    const max = espiritu?.max ?? prevSpirit?.max;
    const gaveSpirit = espiritu?.max !== undefined || espiritu?.usado !== undefined;
    if (gaveSpirit && max === undefined) return "Para anotar el espíritu usado necesito también el total de tu panel.";
    const spirit = gaveSpirit ? { max: max!, usado: espiritu?.usado ?? prevSpirit?.usado } : undefined;
    if (!resistencias && !attr && !spirit) return "No me diste ningún valor del panel.";
    const next = this.store.saveStats({
      resistencias,
      atributos: attr,
      espiritu: spirit,
      acto: resistencias ? this.clientLog.state.maxAct : undefined,
    });
    const out = ["Anotado del panel:"];
    if (next.resistencias) out.push(`- Resistencias: ${RES_KEYS.map((k) => `${k} ${next.resistencias![k]}%`).join(", ")}`);
    if (next.atributos) out.push(`- Atributos: Fue ${next.atributos.str}, Des ${next.atributos.dex}, Int ${next.atributos.int}`);
    if (next.espiritu) out.push(`- Espíritu: ${next.espiritu.max}${next.espiritu.usado !== undefined ? `, usas ${next.espiritu.usado}` : ""}`);
    out.push("Los uso para los veredictos y las comparaciones. Cuando cambies equipo, se ajustan solos al guardarlo.");
    return out.join("\n");
  }

  /** Reconoce los objetos de una captura del alijo, la bolsa o una tienda. Sin `archivo`, lo último que se leyó. */
  async leerCaptura(archivo?: string, pestana?: string): Promise<string> {
    const level = this.clientLog.state.level;
    if (!archivo) {
      const saved = Object.entries(this.store.readStashes());
      if (!saved.length) return "Todavía no he leído ninguna captura. Pega una donde se vea el alijo o la bolsa, sin nada encima.";
      return saved.map(([name, g]) => describeGrid(g, `${name}, según la captura del ${localTime(g.fecha)}`, level)).join("\n\n");
    }
    const file = path.resolve(archivo.trim().replace(/^["']|["']$/g, ""));
    if (!fs.existsSync(file)) return `No encuentro la imagen ${file}.`;
    const lib = this.paths && loadIcons(this.paths.iconsDir);
    if (!lib) return "Me falta la biblioteca de dibujos del juego. Se baja una sola vez y toma cerca de un minuto: npm run iconos";
    const [img] = await readImages([file]);
    if (!img) {
      const codec = /\.webp$/i.test(file) ? " Si las WebP no se te abren en Windows, instala «Extensiones de imagen WebP» desde Microsoft Store." : "";
      return `No pude abrir esa imagen. Sirven PNG, JPG y WebP.${codec}`;
    }
    const grids = readStash(img, lib);
    if (!grids.length) return "No veo casillas en esta captura. Tiene que mostrar el alijo, la bolsa o una tienda, a tamaño normal y sin nada encima.";

    const out = grids.map((g) => {
      const kind = gridKind(g);
      const name = kind === "alijo" ? (pestana ? `Pestaña ${pestana} del alijo` : "Alijo") : kind === "bolsa" ? "Bolsa" : undefined;
      if (name) this.store.saveStash(name, g, fs.statSync(file).mtime);
      return describeGrid(g, name, level);
    });
    if (grids.some((g) => g.objetos.some((o) => isGear(o.icono)))) {
      out.push("Del equipo solo reconozco la base por su dibujo, no sus modificadores: para eso, Ctrl+C sobre la pieza.");
    }
    return out.join("\n\n");
  }

  quitarEquipado(espacio: Slot): string {
    return this.store.unequip(espacio) ? `Listo, ${espacio} quedó vacío.` : `${espacio} ya estaba vacío.`;
  }
}

/** "Puntos: recibiste 38 (30 por nivel y 8 de misiones) y usas 38: no te sobra ninguno." */
function pointsLine(p: PassivePoints & { log: LogPassives }): string {
  if (p.received === undefined) return `Puntos de misiones recibidos según el log: ${p.log.questPoints}.`;
  const free = p.received - p.spent;
  const levels = p.received - p.log.questPoints;
  return (
    `Puntos: recibiste ${p.received} (${levels} por nivel y ${p.log.questPoints} de misiones) y usas ${p.spent}: ` +
    (free > 0 ? `**te quedan ${free} sin usar**.` : free === 0 ? "no te sobra ninguno." : "los de más van con puntos de set de armas.")
  );
}

function stripUndefined(r: Partial<Resistances>): Partial<Resistances> {
  const out: Partial<Resistances> = {};
  for (const k of RES_KEYS) if (typeof r[k] === "number") out[k] = r[k];
  return out;
}
