/** Clases de armas: cuáles son para hechizos, cuáles para ataques, y cuáles ocupan las dos manos. */
import type { ParsedItem } from "./item.ts";

export type WeaponFamily =
  | "espada"
  | "hacha"
  | "maza"
  | "mayal"
  | "lanza"
  | "daga"
  | "garra"
  | "bastón"
  | "arco"
  | "ballesta"
  | "talismán";

export interface WeaponType {
  kind: "baculo" | "varita" | "cetro" | "foco" | "carcaj" | "escudo" | "ataque";
  /** Solo en armas de ataque: las habilidades de una familia no se usan con otra. */
  family?: WeaponFamily;
  twoHanded: boolean;
}

/** [familia, clase del objeto en español o inglés, nombre en las pasivas (inglés)] */
const FAMILIES: [WeaponFamily, RegExp, RegExp][] = [
  ["ballesta", /ballesta|crossbow/i, /\bcrossbows?\b/i],
  ["arco", /\barcos?\b|\bbows?\b/i, /\bbows?\b/i],
  ["bastón", /bast[oó]n|quarterstaff|quarterstaves/i, /\bquartersta(?:ff|ves)\b/i],
  ["espada", /espada|sword/i, /\bswords?\b/i],
  ["hacha", /hacha|\baxes?\b/i, /\baxes?\b/i],
  ["maza", /\bmazas?\b|\bmaces?\b/i, /\bmaces?\b/i],
  ["mayal", /mayal|flail/i, /\bflails?\b/i],
  ["lanza", /lanza|spear/i, /\bspears?\b/i],
  ["daga", /daga|dagger/i, /\bdaggers?\b/i],
  ["garra", /garra|claw/i, /\bclaws?\b/i],
  ["talismán", /talism[aá]n/i, /\btalismans?\b/i],
];
const ALWAYS_TWO_HANDED: WeaponFamily[] = ["arco", "ballesta", "bastón", "talismán"];

/** undefined si el objeto no va en las manos. */
export function weaponType(item?: ParsedItem): WeaponType | undefined {
  const c = item?.itemClass?.trim() ?? "";
  if (!c) return undefined;
  if (/^(báculos?|staves|staff)$/i.test(c)) return { kind: "baculo", twoHanded: true };
  if (/varita|wand/i.test(c)) return { kind: "varita", twoHanded: false };
  if (/cetro|sceptre/i.test(c)) return { kind: "cetro", twoHanded: false };
  if (/foco|foci|focus/i.test(c)) return { kind: "foco", twoHanded: false };
  if (/carcaj|quiver/i.test(c)) return { kind: "carcaj", twoHanded: false };
  if (/escudo|shield|broquel|buckler/i.test(c)) return { kind: "escudo", twoHanded: false };
  const family = FAMILIES.find(([, re]) => re.test(c))?.[0];
  if (!family && !/^(Ataques por segundo|Attacks per Second):/im.test(item!.raw)) return undefined;
  return { kind: "ataque", family, twoHanded: /dos manos|two hand/i.test(c) || (family !== undefined && ALWAYS_TWO_HANDED.includes(family)) };
}

/** Cuánto le sirve a tu arma lo que dice "cuerpo a cuerpo" y lo que dice "proyectiles". La lanza usa los dos. */
export function reach(w?: WeaponType): { melee: number; projectile: number } {
  if (w?.family === "arco" || w?.family === "ballesta") return { melee: 0, projectile: 1 };
  if (w?.family === "lanza") return { melee: 0.5, projectile: 0.5 };
  return { melee: 1, projectile: 0 };
}

/** ¿Una pasiva "with Swords", "with One Handed Melee Weapons"... sirve con esta arma? */
export function appliesTo(text: string, w?: WeaponType): boolean {
  if (w?.kind !== "ataque") return false;
  if (/melee/i.test(text) && reach(w).melee === 0) return false;
  if (/one handed/i.test(text)) return !w.twoHanded;
  if (/two handed/i.test(text)) return w.twoHanded;
  return FAMILIES.some(([f, , re]) => f === w.family && re.test(text));
}
