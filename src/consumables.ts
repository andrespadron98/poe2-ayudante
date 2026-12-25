/** Lo que no es una pieza de equipo: frascos, viales, gemas sin tallar y lo demás que copies. */
import { sameItem, type ParsedItem, type Slot } from "./item.ts";
import { damagePerGemLevel, type Character } from "./power.ts";
import { itemResistances, RES_CAP, RES_KEYS } from "./resistances.ts";
import { itemStats } from "./stats.ts";
import { ICON, type Gear, type Verdict, type VerdictResult } from "./verdict.ts";

const titled = (verdict: Verdict, name: string, body: string): VerdictResult => ({
  verdict,
  title: `${ICON[verdict]} ${verdict === "SIN_COMPARAR" ? "Sin comparar" : verdict} — ${name}`,
  body,
});

export interface FlaskStats {
  amount: number;
  seconds: number;
  uses: number;
  /** % de lo recuperado que se resta de la vida (frascos de maná con ese modificador). */
  lifeCost: number;
}

export function flaskStats(item: ParsedItem): FlaskStats | undefined {
  const aug = String.raw`(?:\s*\([^)]*\))?`;
  const num = (s: string) => Number(s.replace(",", "."));
  const r = new RegExp(String.raw`^(?:Recupera|Recovers) (\d+)${aug}(?: de)? (?:vida|maná|Life|Mana) (?:en|over) ([\d.,]+)${aug} (?:segundos?|Seconds?)`, "im").exec(item.raw);
  const c = new RegExp(String.raw`^(?:Consume|Consumes) (\d+)${aug} (?:de|of) (\d+)${aug}`, "im").exec(item.raw);
  if (!r || !c) return undefined;
  const cost = /^Elimina el (\d+)% del maná recuperado de la vida|^Removes (\d+)% of Mana Recovered from Life/im.exec(item.raw);
  return { amount: num(r[1]), seconds: num(r[2]), uses: Math.floor(num(c[2]) / num(c[1])), lifeCost: cost ? num(cost[1] ?? cost[2]) : 0 };
}

export const isFlaskSlot = (s?: Slot) => s === "frasco_vida" || s === "frasco_mana";

/** Compara un frasco con el tuyo por lo que recupera y cuántos usos tiene. */
export function flaskVerdict(item: ParsedItem, slot: Slot, gear: Gear, ch: Character): VerdictResult {
  const name = item.name ?? "Frasco";
  const what = slot === "frasco_vida" ? "vida" : "maná";
  const mine = gear[slot]?.item;
  if (mine && sameItem(mine, item)) return { verdict: "NO_APLICA", title: `✔ Ya lo llevas puesto — ${name}`, body: `Es tu frasco de ${what} guardado.` };
  const out = (verdict: Verdict, body: string) => titled(verdict, name, body);
  const st = itemStats(item);
  if (st.unidentified) return out("REVISA", "Identifícalo y vuelve a copiarlo.");
  const a = flaskStats(item);
  const b = mine && flaskStats(mine);
  if (!a) return out("REVISA", "No pude leer cuánto recupera: compáralo a mano con el tuyo.");
  if (!b) return out("SIN_COMPARAR", `Recupera ${a.amount} de ${what}, ${a.uses} usos. No tengo guardado el tuyo: cópialo y guárdalo como equipado.`);

  const total = (a.amount * a.uses) / (b.amount * b.uses);
  const each = a.amount / b.amount;
  const cost = a.lifeCost !== b.lifeCost ? (a.lifeCost ? ` Ojo: te quita vida (${a.lifeCost}% de lo que recupera).` : " Y no te quita vida al usarlo, como el tuyo.") : "";
  const body = `Recupera ${a.amount} de ${what} (tuyo ${b.amount}), ${a.uses} usos (tuyo ${b.uses}).${cost}`;
  if (ch.level && st.req.level > ch.level) return out(each > 1 ? "REVISA" : "DESECHA", `${body}\nPide nivel ${st.req.level}: guárdalo hasta entonces.`);
  if (each >= 1.05 && total >= 0.9 && a.lifeCost <= b.lifeCost) return out("MEJORA", body);
  if (each > 1.05 || total > 1.1 || (a.lifeCost < b.lifeCost && each > 0.85)) return out("REVISA", body);
  return out("DESECHA", body);
}

export const isCharm = (item: ParsedItem) => /^(Viales|Charms)$/i.test(item.itemClass ?? "");

/** Con menos que esto, la resistencia de un vial casi no se nota. */
const CHARM_WORTH = 5;
const anyOf = new Intl.ListFormat("es", { type: "disjunction" });

/**
 * Un vial se activa solo, por unos segundos: vale lo que te cubre hoy. Los que llevas puestos no se
 * guardan, así que no los compara: dice qué te da este y si te sirve con tus resistencias.
 */
export function charmVerdict(item: ParsedItem, ch: Character): VerdictResult | undefined {
  if (!isCharm(item)) return undefined;
  const name = item.name ?? "Vial";
  const st = itemStats(item);
  if (st.unidentified) return titled("REVISA", name, "Identifícalo y vuelve a copiarlo.");
  const notes: string[] = [];
  if (st.unique) notes.push("Es único: puede tener efectos que no sé medir. Léelo antes de decidir.");
  if (ch.level && st.req.level > ch.level) notes.push(`No lo puedes usar todavía: pide nivel ${st.req.level}.`);
  const out = (verdict: Verdict, body: string) => titled(verdict === "DESECHA" && st.unique ? "REVISA" : verdict, name, [body, ...notes].join("\n"));

  const gives = itemResistances(item);
  const key = RES_KEYS.find((k) => gives[k] > 0);
  if (key) {
    const have = ch.res?.[key];
    if (have === undefined) {
      return out("REVISA", `Da +${gives[key]}% de resistencia al ${key} cuando te pegan con ${key}. Sirve si la tuya está bajo ${RES_CAP}%: anota tu panel para saberlo.`);
    }
    const gain = (res: number) => Math.min(gives[key], Math.max(0, RES_CAP - res));
    if (gain(have) >= CHARM_WORTH) {
      return out("REVISA", `Te sirve: cuando te pegan con ${key}, tu resistencia sube de ${have}% a ${have + gain(have)}% por unos segundos.`);
    }
    const why = `tu resistencia al ${key} está en ${have}% y el tope es ${RES_CAP}%`;
    // Cada acto terminado baja las elementales 10%: ahí puede volver a servir.
    const later = key !== "caos" && (ch.level ?? 0) < 65 && gain(have - 10) >= CHARM_WORTH;
    return later ? out("REVISA", `Hoy casi no te sirve: ${why}. Guárdalo: al terminar el acto baja 10%.`) : out("DESECHA", `No te sirve: ${why}.`);
  }

  const effect = item.sections[0]?.filter((l) => !/^(Dura|Consume|Actualmente|Calidad|Lasts|Currently|Quality)/i.test(l)) ?? [];
  const trigger = /^(?:Se usa cuando|Used when) .*$/im.exec(item.raw)?.[0];
  const what = [...effect, trigger].filter(Boolean).join(". ") || "No pude leer qué hace";
  const full = ch.res && RES_KEYS.filter((k) => k !== "caos" && RES_CAP - ch.res![k] < CHARM_WORTH);
  const better = full?.length && !/rareza|rarity/i.test(what) ? ` Te cubre más que un vial de ${anyOf.format(full)}: ahí ya estás en el tope o casi.` : "";
  return out("REVISA", `${what}.${better}`);
}

/**
 * Lo que no se compara con tu equipo (orbes, runas, llaves...) también responde: si el aviso se queda
 * callado, parece que el bot no funciona.
 */
export function otherNote(item: ParsedItem): VerdictResult {
  const c = item.itemClass ?? "";
  const gemLevel = knownGemLevels([{ item }]).get(item.name ?? "");
  let body = "Leído. No es algo que te pongas, así que no hay nada que comparar.";
  if (gemLevel) body = `La tienes en nivel ${gemLevel}. Cuando copies una gema sin tallar más alta, te digo cuánto la sube.`;
  else if (/^(Mejora|Augment)/i.test(c)) body = "Va en un engarce vacío de tu equipo, o reemplaza una runa que ya tengas.";
  else if (/^Objetos ocultos$/i.test(c)) body = "Es al azar: cópialo de nuevo cuando lo compres.";
  return { verdict: "NO_APLICA", title: `◆ ${item.name ?? "Objeto"}`, body };
}

/** Nivel de personaje que pide cada nivel de gema de habilidad (tabla de poe2db, parche 1.0). */
const GEM_LEVEL_REQ = [0, 0, 3, 6, 10, 14, 18, 22, 26, 31, 36, 41, 46, 52, 58, 64, 66, 72, 78, 84, 90];

/** Último nivel copiado de cada gema de habilidad, para saber a cuál le sirve una gema sin tallar. */
export function knownGemLevels(history: { item: ParsedItem }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { item } of history) {
    if (!/^(Gemas de habilidad|Skill Gems)$/i.test(item.itemClass ?? "") || !item.name || out.has(item.name)) continue;
    const m = /^(?:Nivel|Level):\s*(\d+)/im.exec(item.raw);
    if (m) out.set(item.name, Number(m[1]));
  }
  return out;
}

/** Aviso para las gemas sin tallar: si ya la puedes usar y para qué sirve. */
export function uncutGemNote(item: ParsedItem, history: { item: ParsedItem }[], ch: Character): VerdictResult | undefined {
  const m = /^(Gema de (habilidad|espíritu) sin tallar|Uncut (Skill|Spirit) Gem).*?(\d+)\)?$/i.exec(item.name ?? "");
  if (!m) return undefined;
  const gem = Number(m[4]);
  const title = `◆ ${item.name}`;
  if (/esp[ií]ritu|spirit/i.test(m[2] ?? m[3])) {
    const free = ch.spirit?.used !== undefined ? ch.spirit.max - ch.spirit.used : undefined;
    return {
      verdict: "NO_APLICA",
      title,
      body: free === undefined ? "Crea una gema de espíritu o sube una tuya." : `Crea una gema de espíritu o sube una tuya. Tienes ${free} de espíritu sin usar.`,
    };
  }
  const need = GEM_LEVEL_REQ[gem] ?? 0;
  if (ch.level && need > ch.level) return { verdict: "NO_APLICA", title, body: `Guárdala: la podrás usar en el nivel ${need} (vas en ${ch.level}).` };
  const lower = [...knownGemLevels(history)].filter(([, lv]) => lv < gem);
  const growth = damagePerGemLevel(ch.level ?? 30, ch.style);
  const per = Math.round((growth - 1) * 100);
  const body = lower.length
    ? `Ya la puedes usar. Sube ${lower.map(([n, lv]) => `${n} (${lv} → ${gem}, ~+${Math.round((growth ** (gem - lv) - 1) * 100)}% de daño)`).join(" o ")}.`
    : `Ya la puedes usar: sube a ${gem} tu habilidad principal si está más abajo (~+${per}% de daño por nivel).`;
  return { verdict: "NO_APLICA", title, body };
}
