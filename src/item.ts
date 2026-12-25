/**
 * Lee el texto que el juego copia al apretar Ctrl+C sobre un objeto.
 * Sirve con el cliente en español o en inglés. El texto original siempre se
 * conserva completo: el análisis es solo una ayuda para ordenar y comparar.
 */

export type Slot =
  | "arma"
  | "segunda_mano"
  | "casco"
  | "armadura"
  | "guantes"
  | "botas"
  | "cinturon"
  | "amuleto"
  | "anillo_1"
  | "anillo_2"
  | "frasco_vida"
  | "frasco_mana";

export const SLOTS: readonly Slot[] = [
  "arma",
  "segunda_mano",
  "casco",
  "armadura",
  "guantes",
  "botas",
  "cinturon",
  "amuleto",
  "anillo_1",
  "anillo_2",
  "frasco_vida",
  "frasco_mana",
];

const SLOT_NAMES: Partial<Record<Slot, string>> = {
  cinturon: "cinturón",
  frasco_vida: "frasco de vida",
  frasco_mana: "frasco de maná",
};

/** El espacio como se lee: "segunda_mano" -> "segunda mano". */
export const slotName = (s: Slot) => SLOT_NAMES[s] ?? s.replace("_", " ");

export interface ParsedItem {
  itemClass?: string;
  rarity?: string;
  name?: string;
  baseType?: string;
  itemLevel?: number;
  /** Tipo de espacio donde se equipa. "anillo" cabe en anillo_1 o anillo_2. */
  slotKind?: Exclude<Slot, "anillo_1" | "anillo_2"> | "anillo" | "otro";
  /** Bloques separados por "--------", sin el encabezado. */
  sections: string[][];
  raw: string;
}

const RE_CLASS = /^(?:Item Class|Clase de (?:objeto|ítem|item))\s*:\s*(.+)$/i;
const RE_RARITY = /^(?:Rarity|Rareza)\s*:\s*(.+)$/i;
const RE_ILVL = /^(?:Item Level|Nivel de (?:objeto|ítem|item))\s*:\s*(\d+)/i;
const SEPARATOR = /^-{6,}$/;

/** ¿Este texto parece un objeto copiado del juego? Todo lo demás se ignora. */
export function looksLikeItem(text: string): boolean {
  if (!text || text.length > 20000) return false;
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const hasHeader = lines.slice(0, 3).some((l) => RE_CLASS.test(l) || RE_RARITY.test(l));
  return hasHeader && lines.some((l) => SEPARATOR.test(l));
}

export function parseItem(text: string): ParsedItem {
  const raw = text.replace(/\r\n/g, "\n").trim();
  const blocks: string[][] = [[]];
  for (const line of raw.split("\n").map((l) => l.trim())) {
    if (SEPARATOR.test(line)) blocks.push([]);
    else if (line) blocks[blocks.length - 1].push(line);
  }
  const [header, ...rest] = blocks;
  const item: ParsedItem = { sections: rest.filter((b) => b.length > 0), raw };

  const names: string[] = [];
  for (const line of header) {
    let m: RegExpExecArray | null;
    if ((m = RE_CLASS.exec(line))) item.itemClass = m[1].trim();
    else if ((m = RE_RARITY.exec(line))) item.rarity = m[1].trim();
    else names.push(line);
  }
  if (names.length >= 2) {
    item.name = names[0];
    item.baseType = names[names.length - 1];
  } else if (names.length === 1) {
    item.name = names[0];
    item.baseType = names[0];
  }
  for (const block of item.sections) {
    for (const line of block) {
      const m = RE_ILVL.exec(line);
      if (m) item.itemLevel = Number(m[1]);
    }
  }
  item.slotKind = slotKindFor(item.itemClass);
  // Cualquier cosa con velocidad de ataque es un arma (por ejemplo los talismanes del druida).
  if (item.slotKind === "otro" && /^(Ataques por segundo|Attacks per Second):/im.test(text)) item.slotKind = "arma";
  return item;
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

/** Deduce el espacio de equipo a partir de la clase del objeto (español o inglés). */
export function slotKindFor(itemClass?: string): ParsedItem["slotKind"] {
  if (!itemClass) return undefined;
  const c = normalize(itemClass);
  if (/anillo|ring/.test(c)) return "anillo";
  if (/amulet/.test(c)) return "amuleto";
  if (/cinturon|belt/.test(c)) return "cinturon";
  if (/bota|boot/.test(c)) return "botas";
  if (/guante|glove|gauntlet/.test(c)) return "guantes";
  if (/casco|helmet|helm/.test(c)) return "casco";
  if (/armadura|body armour|body armor/.test(c)) return "armadura";
  if (/foco|foci|focus|escudo|shield|broquel|buckler|carcaj|quiver/.test(c)) return "segunda_mano";
  if (/frascos? de vida|life flask/.test(c)) return "frasco_vida";
  if (/frascos? de mana|mana flask/.test(c)) return "frasco_mana";
  if (/frasco|flask|talisman|charm|gema|gem|joya|jewel|moneda|currency|mapa|map|tablilla|tablet|fragment|reliquia|relic|runa|rune|nucleo|core/.test(c))
    return "otro";
  if (
    /baculo|baston|staff|stave|varita|wand|cetro|sceptre|arco|bow|ballesta|crossbow|maza|mace|lanza|spear|espada|sword|daga|dagger|garra|claw|hacha|axe|mayal|flail|arma|weapon/.test(
      c,
    )
  )
    return "arma";
  return "otro";
}

/** Las cargas de un frasco cambian mientras juegas: no lo hacen otro objeto. */
const RE_CHARGES = /^(?:Actualmente tiene|Currently has) .*$/gim;
export const sameItem = (a: ParsedItem, b: ParsedItem): boolean => a.raw.replace(RE_CHARGES, "") === b.raw.replace(RE_CHARGES, "");

/** Resumen corto en una línea, para listas. */
export function itemLabel(item: ParsedItem): string {
  const parts = [item.name];
  if (item.baseType && item.baseType !== item.name) parts.push(`(${item.baseType})`);
  if (item.rarity) parts.push(`[${item.rarity}]`);
  if (item.itemLevel) parts.push(`nv. objeto ${item.itemLevel}`);
  return parts.filter(Boolean).join(" ");
}
