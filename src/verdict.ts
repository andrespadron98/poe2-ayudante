/**
 * Veredicto rápido para un objeto copiado, sin IA: calcula cómo quedaría tu personaje con esa pieza
 * en vez de la que llevas (aguante, daño, movimiento y espíritu) y dice MEJORA, REVISA o DESECHA.
 * El daño es de hechizos o de ataques según tu perfil. Es una ayuda para decidir sin salir del juego: no mide todo (ver README).
 */
import type { ParsedItem, Slot } from "./item.ts";
import { slotName, itemLabel } from "./item.ts";
import { powerOf, spellLevels, type Character, type Play } from "./power.ts";
import { addRes, RES_CAP, RES_KEYS, type Resistances } from "./resistances.ts";
import { addBonuses, itemStats, unmeasured, zeroBonuses, type Bonuses, type DamageType, type ItemStats, type WeaponStats } from "./stats.ts";
import { weaponType, type WeaponType } from "./weapons.ts";

export { itemStats } from "./stats.ts";
export type { Character } from "./power.ts";

export type Verdict = "MEJORA" | "REVISA" | "DESECHA" | "SIN_COMPARAR" | "NO_APLICA";

export interface VerdictResult {
  verdict: Verdict;
  title: string;
  body: string;
  /** Es la misma pieza que llevas en este espacio, pero cambiada (calidad, engarce, runa, orbe). */
  sameItemSlot?: Slot;
}

export type Gear = Partial<Record<Slot, { item: ParsedItem }>>;

// Símbolos simples: el aviso sobre el juego no dibuja emoji de color.
export const ICON: Record<Verdict, string> = { MEJORA: "✔", REVISA: "⚠", DESECHA: "✖", SIN_COMPARAR: "?", NO_APLICA: "" };
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const ATTR = { str: "Fuerza", dex: "Destreza", int: "Inteligencia" } as const;
const ATTR_KEYS = ["str", "dex", "int"] as const;

const DEFAULT_LEVEL = 30;

interface Change {
  against?: ParsedItem;
  /** Cambios en %, con signo. */
  toughness: number;
  damage: number;
  /** Puntos de velocidad de movimiento. */
  move: number;
  /** Lo que falta de espíritu para lo que ya usas (0 si alcanza). */
  spiritShort: number;
  /** Suma ponderada de todo: > 0 es mejor que lo que llevas. */
  score: number;
  /** Línea por línea, lo que cambia. */
  details: string[];
  notes: string[];
  blockers: string[];
}

const pct = (after: number, before: number) => (before > 0 ? (after / before - 1) * 100 : 0);
const elementOf = (ch: Character): DamageType => ch.element ?? "rayo";

/** Cómo cambia tu personaje si `item` reemplaza lo que llevas en `slot`. Sin `slot`, se suma a todo lo tuyo. */
function compareTo(item: ItemStats, slot: Slot | undefined, gear: Gear, ch: Character, alsoRemove: Slot[] = []): Change {
  const equipped = slot && gear[slot]?.item;
  const old = equipped ? itemStats(equipped) : undefined;
  const level = ch.level ?? DEFAULT_LEVEL;

  let before: Bonuses = ch.tree ?? zeroBonuses();
  let removed: Bonuses = zeroBonuses();
  const weaponsBefore: WeaponStats[] = [];
  const weaponsAfter: WeaponStats[] = item.weapon ? [item.weapon] : [];
  for (const [s, g] of Object.entries(gear) as [Slot, { item: ParsedItem }][]) {
    const st = itemStats(g.item);
    const goes = s === slot || alsoRemove.includes(s);
    before = addBonuses(before, st);
    if (goes) removed = addBonuses(removed, st);
    if (st.weapon) weaponsBefore.push(st.weapon);
    if (st.weapon && !goes) weaponsAfter.push(st.weapon);
  }
  const after = addBonuses(addBonuses(before, removed, -1), item);
  const str = ch.attributes?.str ?? 15;
  const resBefore = ch.res ?? before.res;
  const resAfter = addRes(resBefore, addRes(item.res, removed.res, -1));
  const play: Play = { style: ch.style ?? "hechizos", element: elementOf(ch), weaponType: weaponType(gear.arma?.item) };
  const a = powerOf(before, resBefore, level, str, { ...play, weapons: weaponsBefore });
  const b = powerOf(after, resAfter, level, str + item.attr.str - removed.attr.str, { ...play, weapons: weaponsAfter });

  const toughness = pct(b.toughness, a.toughness);
  const damage = pct(b.damage, a.damage);
  const move = slot === "botas" ? item.moveSpeed - removed.moveSpeed : 0;

  const details: string[] = [];
  const life = Math.round(b.life - a.life);
  if (Math.abs(life) >= 5) details.push(`vida ${signed(life)}`);
  const es = Math.round(b.es - a.es);
  if (Math.abs(es) >= 8) details.push(`ES ${signed(es)}`);
  const armour = Math.round(b.armour - a.armour);
  if (Math.abs(armour) >= 40) details.push(`armadura ${signed(armour)}`);
  // Con poca evasión no se evade nada: solo se nombra cuando cambia algo.
  const evade = Math.round((b.evade - a.evade) * 100);
  if (evade !== 0) details.push(`evadir ${signed(evade)}%`);
  const block = Math.round((b.block - a.block) * 100);
  if (block !== 0) details.push(`bloqueo ${signed(block)}%`);
  details.push(...resistanceChanges(resBefore, resAfter, ch.res !== undefined));

  const notes: string[] = [];
  let score = toughness + damage + move * 0.6;

  // El espíritu que no usas casi no vale; quedar por debajo de lo que usas te apaga gemas.
  const spiritDelta = item.spirit - removed.spirit;
  let spiritShort = 0;
  if (spiritDelta !== 0) {
    details.push(`espíritu ${signed(spiritDelta)}`);
    if (ch.spirit) {
      const left = ch.spirit.max + spiritDelta;
      const used = ch.spirit.used ?? ch.spirit.max;
      spiritShort = Math.max(0, used - left);
      if (spiritDelta < 0) {
        notes.push(spiritShort > 0 ? `Quedarías con ${left} de espíritu y usas ${used}: se te apagaría una gema.` : `Te quedan ${left} de espíritu y usas ${used}.`);
      }
    } else if (spiritDelta < 0) spiritShort = -spiritDelta;
    score += spiritDelta * 0.05 - spiritShort;
  }

  const charms = item.charmSlots - (old?.charmSlots ?? 0);
  if (charms !== 0) {
    details.push(`espacios de vial ${signed(charms)}`);
    score += charms * 2;
  }
  const sockets = item.freeSockets - (old?.freeSockets ?? 0);
  if (item.freeSockets > 0 && sockets > 0) {
    notes.push(item.freeSockets === 1 ? "Trae 1 engarce libre para una runa." : `Trae ${item.freeSockets} engarces libres para runas.`);
    score += sockets * 2;
  }

  return { against: equipped, toughness, damage, move, spiritShort, score, details, notes, blockers: requirementsMissing(item, removed, gear, slot, ch) };
}

/** Solo las que cambian algo hoy: con el panel anotado, lo que ya pasa de 75% no se nombra. */
function resistanceChanges(before: Resistances, after: Resistances, known: boolean): string[] {
  const out: string[] = [];
  for (const k of RES_KEYS) {
    const effective = known ? Math.min(RES_CAP, after[k]) - Math.min(RES_CAP, before[k]) : after[k] - before[k];
    if (effective !== 0) out.push(`${k} ${signed(after[k] - before[k])}%`);
  }
  return out;
}

/** Requisitos que no cumples: los que el juego marca "(unmet)" y los que perderías al sacarte la pieza actual. */
function requirementsMissing(item: ItemStats, removed: Bonuses, gear: Gear, slot: Slot | undefined, ch: Character): string[] {
  const out: string[] = [];
  const { req } = item;
  if (req.unmet.includes("level") || (ch.level && req.level > ch.level)) out.push(`pide nivel ${req.level}`);
  for (const k of ATTR_KEYS) {
    const have = ch.attributes?.[k];
    if (req.unmet.includes(k)) out.push(`pide ${req[k]} de ${ATTR[k]}${have !== undefined && have < req[k] ? ` (tienes ${have})` : ""}`);
    else if (have !== undefined && removed.attr[k] > 0 && have - removed.attr[k] < req[k]) {
      out.push(`pide ${req[k]} de ${ATTR[k]} y al cambiar la pieza quedas con ${have - removed.attr[k]}`);
    }
  }
  if (!ch.attributes) return out;
  // Otra pieza tuya puede depender de los atributos que da la que te sacas.
  for (const [s, g] of Object.entries(gear) as [Slot, { item: ParsedItem }][]) {
    if (s === slot) continue;
    const other = itemStats(g.item);
    for (const k of ATTR_KEYS) {
      const left = ch.attributes[k] + item.attr[k] - removed.attr[k];
      if (item.attr[k] < removed.attr[k] && left < other.req[k] && ch.attributes[k] >= other.req[k]) {
        out.push(`te quedarías sin ${ATTR[k]} para tu ${g.item.name ?? slotName(s)}`);
      }
    }
  }
  return out;
}

/** "Aguante +14%, daño -3%, movimiento -15%." */
function headline(c: Change): string {
  const parts: string[] = [];
  const t = Math.round(c.toughness);
  const d = Math.round(c.damage);
  if (t !== 0) parts.push(`aguante ${signed(t)}%`);
  if (d !== 0) parts.push(`daño ${signed(d)}%`);
  if (c.move !== 0) parts.push(`movimiento ${signed(c.move)}%`);
  if (!parts.length) return "Casi igual a lo tuyo.";
  const s = parts.join(", ");
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}

function decide(c: Change): Verdict {
  const biggestGain = Math.max(c.toughness, c.damage, c.move * 0.6);
  const cleanWin = c.toughness > -3 && c.damage > -3 && c.move >= 0 && c.spiritShort === 0;
  if (c.score >= 3 && cleanWin) return "MEJORA";
  if (c.score < 2 && biggestGain < 8) return "DESECHA";
  // Mucho de una cosa a cambio de más de otra: solo vale la pena mirarlo si no pierde de lejos.
  return c.score > -10 ? "REVISA" : "DESECHA";
}

/**
 * @param slots espacios donde cabe el objeto (en anillos, los dos)
 * @param gear lo que tienes guardado como equipado
 */
export function verdictFor(item: ParsedItem, slots: Slot[], gear: Gear, ch: Character = {}): VerdictResult {
  const name = (item.name ?? "Objeto").replace(/\s+/g, " ");
  const type = weaponType(item);
  // Con un arma en cada mano, una de una mano puede reemplazar a cualquiera de las dos.
  if (slots[0] === "arma" && type?.kind === "ataque" && !type.twoHanded && weaponType(gear.segunda_mano?.item)?.kind === "ataque") {
    slots = ["arma", "segunda_mano"];
  }

  const wearing = slots.find((s) => gear[s]?.item.raw === item.raw);
  if (wearing) {
    return { verdict: "NO_APLICA", title: `✔ Ya lo llevas puesto — ${name}`, body: `Es lo que tienes guardado en ${slotName(wearing)}.` };
  }

  // Mismo nombre y misma base que lo que llevas: es tu pieza después de mejorarla.
  const changed = slots.find((s) => {
    const g = gear[s]?.item;
    return g && g.name && g.name === item.name && g.baseType === item.baseType;
  });
  if (changed) {
    return {
      verdict: "NO_APLICA",
      title: `✔ Tu ${name}, actualizado`,
      body: `Es lo que llevas en ${slotName(changed)}, con cambios: lo guardo así.`,
      sameItemSlot: changed,
    };
  }

  const st = itemStats(item);
  const build = (verdict: Verdict, lines: (string | undefined)[], blockers: string[] = []): VerdictResult => ({
    verdict,
    title: `${ICON[verdict]} ${verdict === "SIN_COMPARAR" ? "Sin comparar" : verdict} — ${name}`,
    body: [...lines, blockers.length ? `No lo puedes usar todavía: ${blockers.join(", ")}.` : undefined].filter(Boolean).join("\n"),
  });

  const weapon = slots[0] === "arma" || slots[0] === "segunda_mano";
  if (weapon) {
    // Primero lo que no puedes usar: ahí da igual si está sin identificar.
    const early = weaponRules(item, st, slots[0], gear, ch);
    if (early) return build(early.verdict, early.lines);
  }
  if (st.unidentified) {
    const v = build("REVISA", ["Identifícalo y vuelve a copiarlo."], requirementsMissing(st, zeroBonuses(), {}, slots[0], ch));
    return { ...v, title: `⚠ Sin identificar — ${name}` };
  }

  // Un arma de dos manos también saca lo de la segunda mano (menos el carcaj de un arco).
  const keepsQuiver = type?.family === "arco" && weaponType(gear.segunda_mano?.item)?.kind === "carcaj";
  const alsoRemove: Slot[] = weapon && type?.twoHanded && !keepsQuiver ? ["segunda_mano"] : [];
  const options = slots.map((s) => ({ ...compareTo(st, s, gear, ch, alsoRemove), slot: s }));
  const best = options.reduce((a, b) => (b.score > a.score ? b : a));
  if (!best.against) {
    return build(
      "SIN_COMPARAR",
      [`No tengo guardado lo que llevas en ${slotName(best.slot)}: haz Ctrl+C sobre lo tuyo y guárdalo como equipado.`],
      best.blockers,
    );
  }

  let verdict = decide(best);
  const notes = [...best.notes];
  if (st.unique) {
    if (verdict !== "REVISA") notes.unshift("Es único: puede tener efectos que no sé medir. Léelo antes de decidir.");
    verdict = "REVISA";
  } else if (verdict === "MEJORA" && itemStats(best.against).unique) {
    verdict = "REVISA";
    notes.unshift("La tuya es única: perderías sus efectos propios, que no sé medir.");
  } else if (verdict === "DESECHA" && best.score > -10) {
    const [unknown] = unmeasured(st, ch.style);
    if (unknown) {
      verdict = "REVISA";
      notes.unshift(`No sé medir: ${unknown}.`);
    }
  }
  if (type?.kind === "ataque" && !type.twoHanded && weaponType(best.against)?.twoHanded) {
    // Una de dos manos siempre pega más: no se bota por perder un poco si te deja poner un escudo.
    if (verdict === "DESECHA" && best.damage > -30) verdict = "REVISA";
    notes.push("Es de una mano: te deja la otra libre para un escudo u otra arma.");
  }
  // Con runas como las tuyas podría ganar: se avisa en vez de descartarlo.
  const runes = verdict === "MEJORA" ? undefined : withYourRunes(st, best, gear, ch, alsoRemove);
  if (runes) {
    if (verdict === "DESECHA") verdict = "REVISA";
    notes.unshift(runes);
  }
  if (verdict === "MEJORA" && best.blockers.length) verdict = "REVISA";

  const where = slots.length > 1 ? ` (${slotName(best.slot)})` : "";
  const vs = `vs ${best.against.name ?? itemLabel(best.against)}${where}`;
  const details = weapon ? [...weaponSummary(st, best.against, ch), ...best.details] : best.details;
  const lines = [headline(best), `${vs}: ${details.length ? details.join(", ") : "nada importante cambia"}.`];
  // Si es para vender, lo demás sobra.
  return verdict === "DESECHA" ? build(verdict, lines) : build(verdict, [...lines, ...notes], best.blockers);
}

/** Una joya no reemplaza nada de lo que llevas: dice cuánto te suma en un engarce libre del árbol. */
export function jewelNote(item: ParsedItem, gear: Gear, ch: Character): VerdictResult | undefined {
  if (!/^(Joyas|Jewels)$/i.test(item.itemClass ?? "")) return undefined;
  const name = item.name ?? "Joya";
  const st = itemStats(item);
  if (st.unidentified) return { verdict: "REVISA", title: `⚠ Sin identificar — ${name}`, body: "Identifícala y vuelve a copiarla." };
  const c = compareTo(st, undefined, gear, ch);
  const gains = Math.round(c.toughness) !== 0 || Math.round(c.damage) !== 0;
  const [unknown] = unmeasured(st, ch.style);
  const lines = [
    `En un engarce de joya de tu árbol: ${gains ? headline(c).toLowerCase() : "casi no cambia nada de lo que sé medir."}`,
    c.details.length ? `${c.details.join(", ")}.` : undefined,
    unknown ? `No sé medir: ${unknown}.` : undefined,
  ];
  return { verdict: "NO_APLICA", title: `◆ ${name}`, body: lines.filter(Boolean).join("\n") };
}

/** Si tu pieza tiene runas y la nueva trae los engarces vacíos, cómo quedaría con las mismas runas. */
function withYourRunes(st: ItemStats, best: Change & { slot: Slot }, gear: Gear, ch: Character, alsoRemove: Slot[]): string | undefined {
  if (!st.freeSockets || !best.against) return undefined;
  const mine = itemStats(best.against);
  if (mine.freeSockets) return undefined;
  const filled: ItemStats = { ...st, ...addBonuses(st, mine.runes), freeSockets: 0 };
  const c = compareTo(filled, best.slot, gear, ch, alsoRemove);
  return decide(c) === "MEJORA" ? `Con runas como las tuyas: ${headline(c).toLowerCase()}` : undefined;
}

// ---------------------------------------------------------------- armas

type Early = { verdict: Verdict; lines: string[] };

/** Lo que se decide sin comparar números. undefined = hay que comparar. */
function weaponRules(item: ParsedItem, st: ItemStats, slot: Slot, gear: Gear, ch: Character): Early | undefined {
  const mine = weaponType(gear.arma?.item);
  const type = weaponType(item);
  if (!type) return undefined;
  if (ch.style === "ataques") return attackWeaponRules(st, type, mine, gear, ch);
  if (!ch.style && !mine) return noWeaponSaved;

  if (/^normal$/i.test(item.rarity ?? "")) {
    return { verdict: "DESECHA", lines: ["Es una pieza normal, sin modificadores: no le gana a la tuya."] };
  }
  if (type.kind === "ataque") return { verdict: "DESECHA", lines: ["Es un arma de ataque: no mejora tus hechizos."] };
  if (!mine) return noWeaponSaved;
  if (mine.kind !== "baculo" || (type.kind === "varita" && st.unidentified)) return undefined;

  if (type.kind === "foco") {
    return { verdict: "DESECHA", lines: ["Un foco va en la segunda mano y tu báculo usa las dos. Solo serviría junto a una varita."] };
  }
  if (slot === "segunda_mano") return { verdict: "DESECHA", lines: ["Va en la segunda mano y tu báculo usa las dos."] };
  if (type.kind === "cetro") {
    return { verdict: "DESECHA", lines: ["Un cetro da espíritu y ayuda a aliados, pero casi no sube el daño de tus hechizos."] };
  }
  if (type.kind === "varita") {
    const c = compareTo(st, "arma", gear, ch);
    const d = Math.round(c.damage);
    if (d >= 0) return { verdict: "REVISA", lines: [`Sola ya iguala a tu báculo (daño ${signed(d)}%) y deja una mano libre para un foco.`] };
    if (d > -20) return { verdict: "REVISA", lines: [`Sola da ${-d}% menos daño que tu báculo, pero con un buen foco lo puede pasar.`] };
    return { verdict: "DESECHA", lines: [`Sola da ${-d}% menos daño que tu báculo; ni con un foco lo alcanza.`] };
  }
  return undefined;
}

const noWeaponSaved: Early = { verdict: "REVISA", lines: ["No tengo guardada tu arma para comparar: cópiala y guárdala como equipada."] };

/** Las reglas de quien pega con el arma: las habilidades de una clase de arma no se usan con otra. */
function attackWeaponRules(st: ItemStats, type: WeaponType, mine: WeaponType | undefined, gear: Gear, ch: Character): Early | undefined {
  if (type.kind === "baculo" || type.kind === "varita" || type.kind === "cetro" || type.kind === "foco") {
    return { verdict: "DESECHA", lines: ["Es para hechizos: no mejora tus ataques."] };
  }
  if (!mine) return noWeaponSaved;
  if (type.kind === "carcaj" && mine.family !== "arco") return { verdict: "DESECHA", lines: ["Un carcaj solo sirve con un arco."] };
  if (type.kind === "escudo" && mine.twoHanded) return { verdict: "DESECHA", lines: ["Va en la segunda mano y tu arma usa las dos."] };
  if (type.kind === "ataque" && mine.family && type.family !== mine.family) {
    const d = st.unidentified ? 0 : Math.round(compareTo(st, "arma", gear, ch, type.twoHanded ? ["segunda_mano"] : []).damage);
    const why = `tus habilidades de ${mine.family} no se usan con ${type.family ? `un arma de clase ${type.family}` : "esta arma"}`;
    return d >= 40
      ? { verdict: "REVISA", lines: [`Pega ${d}% más que la tuya, pero ${why}.`] }
      : { verdict: "DESECHA", lines: [`Es otra clase de arma: ${why}.`] };
  }
  return undefined;
}

/** "más daño 80% (tuyo 74%)" o "DPS 57 (tuyo 43)": lo que explica el cambio de daño. */
function weaponSummary(st: ItemStats, against: ParsedItem, ch: Character): string[] {
  const mine = itemStats(against);
  const show = (rows: [string, number, number, string][]) =>
    rows
      .filter(([, x, y]) => x !== 0 || y !== 0)
      .map(([label, x, y, unit]) => `${label} ${num(x)}${unit} (tuyo ${num(y)}${unit})`);
  if (ch.style === "ataques") {
    if (!st.weapon) return [];
    const w = mine.weapon;
    return show([
      ["DPS", Math.round(dps(st.weapon)), w ? Math.round(dps(w)) : 0, ""],
      ["ataques/s", st.weapon.aps, w?.aps ?? 0, ""],
      ["crítico", st.weapon.crit, w?.crit ?? 0, "%"],
    ]);
  }
  const t = elementOf(ch);
  const sum = (o: Record<string, number>) => Math.round(Object.values(o).reduce((x, y) => x + y, 0));
  const increased = (b: Bonuses) => b.incAll + b.spell.inc + b.incElemental + b.incType[t];
  return show([
    ["más daño", st.spell.more, mine.spell.more, "%"],
    ["daño extra", sum(st.extra), sum(mine.extra), "%"],
    ["daño aumentado", increased(st), increased(mine), "%"],
    ["niveles de hechizos", spellLevels(st, t), spellLevels(mine, t), ""],
    ["vel. de lanzamiento", st.spell.speed, mine.spell.speed, "%"],
  ]);
}

const num = (n: number) => n.toLocaleString("es-CL", { maximumFractionDigits: 2, useGrouping: false });

/** Daño por segundo que muestra el arma sola, sin contar críticos. */
export const dps = (w: WeaponStats): number => Object.values(w.hit).reduce((x, y) => x + y, 0) * w.aps;
