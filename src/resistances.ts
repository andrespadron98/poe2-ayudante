/**
 * Suma las resistencias que da un objeto, leyendo su texto copiado (español o inglés).
 * Cuenta implícitos, modificadores y runas. Ignora resistencia máxima, penetración y
 * cualquier línea que hable de enemigos.
 */
import type { ParsedItem } from "./item.ts";

export const RES_KEYS = ["fuego", "hielo", "rayo", "caos"] as const;
export type ResKey = (typeof RES_KEYS)[number];
export type Resistances = Record<ResKey, number>;

export const zeroRes = (): Resistances => ({ fuego: 0, hielo: 0, rayo: 0, caos: 0 });

const WORDS: Record<ResKey, RegExp> = {
  fuego: /\b(fuego|fire)\b/i,
  hielo: /\b(hielo|frío|frio|cold)\b/i,
  rayo: /\b(rayo|lightning)\b/i,
  caos: /\b(caos|chaos)\b/i,
};

// "+20(16-20)% a la resistencia al hielo (rune)" o "+24% to Fire Resistance"
const RE_VALUE = /^([+-]?\d+(?:\.\d+)?)(?:\([^)]*\))?%/;
const RE_SKIP = /m[aá]xim|maximum|penetr|enemig|enem(y|ies)|ignor/i;
const RE_ALL_ELE = /todas las resistencias elementales|all elemental resistances/i;

export function itemResistances(item: ParsedItem): Resistances {
  return resistancesFromText(item.raw);
}

/** Lo mismo, desde cualquier texto (también sirve para los nodos del árbol, en inglés). */
export function resistancesFromText(text: string): Resistances {
  const out = zeroRes();
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!/resistenc|resistance/i.test(line)) continue;
    if (RE_SKIP.test(line)) continue;
    const m = RE_VALUE.exec(line);
    if (!m) continue;
    const value = Number(m[1]);
    if (RE_ALL_ELE.test(line)) {
      out.fuego += value;
      out.hielo += value;
      out.rayo += value;
      continue;
    }
    for (const k of RES_KEYS) if (WORDS[k].test(line)) out[k] += value;
  }
  return out;
}

export function addRes(a: Resistances, b: Resistances, sign = 1): Resistances {
  const out = zeroRes();
  for (const k of RES_KEYS) out[k] = a[k] + sign * b[k];
  return out;
}

const fmtSigned = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** "fuego +7, hielo +20" (sin los ceros). */
export function formatRes(r: Resistances, signed = false): string {
  const parts = RES_KEYS.filter((k) => r[k] !== 0).map((k) => `${k} ${signed ? fmtSigned(r[k]) : r[k]}%`);
  return parts.length ? parts.join(", ") : "ninguna";
}

/** Tope normal de resistencias elementales y de caos. */
export const RES_CAP = 75;
