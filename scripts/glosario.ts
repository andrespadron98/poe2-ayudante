/**
 * Genera el glosario inglés -> español con los nombres oficiales del cliente en español:
 * - pasivas (notables, también los de ascendencia, y claves), de las páginas en español de poe2db.tw;
 * - gemas, con el nivel de gema sin tallar que pide cada una, de las tablas de RePoE.
 * Escribe recursos/glosario.json (lo usa el servidor) y recursos/GLOSARIO.md (para leerlo).
 *   npm run glosario
 * Hace pocas peticiones, con pausa entre cada una. Vuelve a correrlo cuando salga un parche grande.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { glossaryKey, type Gem, type Glossary } from "../src/glossary.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "recursos");

const POE2DB = "https://poe2db.tw/sp/";
const REPOE = "https://repoe-fork.github.io/poe2/";

const PASSIVE_PAGES: { page: string; section: string }[] = [
  { page: "Notable", section: "Notables" },
  { page: "Keystone", section: "Claves" },
];
const GEM_SECTIONS: { tipo: Gem["tipo"]; section: string }[] = [
  { tipo: "habilidad", section: "Gemas de habilidad" },
  { tipo: "espíritu", section: "Gemas de espíritu" },
  { tipo: "asistencia", section: "Gemas de asistencia" },
  { tipo: "linaje", section: "Asistencias de linaje" },
];

/** Una gema en skill_gems.json de RePoE: el nombre viene en el idioma de la carpeta. */
interface GemRow {
  base_item?: { display_name?: string };
  gem_type: "active" | "spirit" | "support";
  crafting_level?: number;
  is_lineage?: boolean;
}

function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

/** Si algo no baja se detiene aquí, para no escribir un glosario incompleto encima del bueno. */
async function download(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible)" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  await new Promise((r) => setTimeout(r, 1500));
  return text;
}

/** Enlaces de una página de poe2db: el nombre en inglés sale de la dirección, y el español, del texto. */
function links(html: string, kind: RegExp): { en: string; es: string }[] {
  const found: { en: string; es: string }[] = [];
  // Los atributos pueden venir en cualquier orden.
  for (const [, attrs, text] of html.matchAll(/<a\b([^>]*)>([^<]+)<\/a>/g)) {
    const href = /\bhref="([^"]+)"/.exec(attrs)?.[1];
    if (!href || !kind.test(attrs)) continue;
    const en = decodeURIComponent(href.replace(/^\/sp\//, "")).replace(/_/g, " ").trim();
    const es = decode(text);
    if (en && es && !/[/#]/.test(en)) found.push({ en, es });
  }
  return found;
}

const glossary: Glossary = { fuente: `${POE2DB} (pasivas) y ${REPOE} (gemas)`, generado: new Date().toISOString(), terminos: {}, gemas: {} };

for (const { page, section } of PASSIVE_PAGES) {
  let added = 0;
  for (const { en, es } of links(await download(POE2DB + page), /\bclass="PassiveSkills"/)) {
    const key = glossaryKey(en);
    const prev = glossary.terminos[key];
    // Si una página trae el nombre sin traducir, se prefiere el que sí está en español.
    if (prev && (prev.es !== prev.en || es === en)) continue;
    if (!prev) added++;
    glossary.terminos[key] = { en, es, seccion: prev?.seccion ?? section };
  }
  console.log(`  ${page}: ${added} pasivas`);
}

// RePoE no dice cuáles se tallan con una gema de espíritu: eso sale de la lista de poe2db.
const spirit = new Set(links(await download(`${POE2DB}Spirit_Gems`), /\bclass="gem/).map((l) => glossaryKey(l.en)));
const english = JSON.parse(await download(`${REPOE}skill_gems.min.json`)) as Record<string, GemRow>;
const spanish = JSON.parse(await download(`${REPOE}Spanish/skill_gems.min.json`)) as Record<string, GemRow>;
for (const [id, row] of Object.entries(english)) {
  const en = row.base_item?.display_name?.trim();
  const es = spanish[id]?.base_item?.display_name?.trim();
  // Las que todavía no están en el juego vienen marcadas: "[DNT-UNUSED] Arcane Archery".
  if (!en || !es || /DNT|UNUSED|Coming Soon/.test(en)) continue;
  const active = row.gem_type === "spirit" || spirit.has(glossaryKey(en)) ? "espíritu" : "habilidad";
  const tipo = row.is_lineage ? "linaje" : row.gem_type === "support" ? "asistencia" : active;
  glossary.gemas[id.split("/").pop()!] = { en, es, tipo, ...(tipo !== "linaje" && row.crafting_level ? { nivel: row.crafting_level } : {}) };
}
console.log(`  Gemas: ${Object.keys(glossary.gemas).length}`);

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "glosario.json"), JSON.stringify(glossary, null, 1) + "\n");

const md = [
  "# Glosario Path of Exile 2: inglés → español",
  "",
  `Nombres oficiales del cliente en español al ${new Date().toLocaleDateString("es-CL")}: las pasivas, de [poe2db.tw/sp](${POE2DB}); las gemas, de [RePoE](${REPOE}). ` +
    "Se regenera con `npm run glosario`. Úsalo para buscar en el árbol de pasivas (la lupa) o en la ventana de tallado de gemas. " +
    "El nivel de cada gema es el de la gema sin tallar que pide.",
];
/** Una sección con sus filas ordenadas y sin repetir. */
function table(section: string, columns: string[], rows: string[][]): void {
  const lines = new Set(rows.sort((a, b) => a[0].localeCompare(b[0])).map((r) => `| ${r.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`));
  if (lines.size) md.push("", `## ${section} (${lines.size})`, "", `| ${columns.join(" | ")} |`, `|${"---|".repeat(columns.length)}`, ...lines);
}
for (const { section } of PASSIVE_PAGES) {
  table(section, ["Inglés", "Español"], Object.values(glossary.terminos).filter((t) => t.seccion === section).map((t) => [t.en, t.es]));
}
for (const { tipo, section } of GEM_SECTIONS) {
  const gems = Object.values(glossary.gemas).filter((g) => g.tipo === tipo);
  if (tipo === "linaje") table(section, ["Inglés", "Español"], gems.map((g) => [g.en, g.es]));
  // Las que no piden gema sin tallar las da un objeto, la ascendencia o un monstruo: aquí solo estorban.
  else table(section, ["Inglés", "Español", "Nivel"], gems.filter((g) => g.nivel).map((g) => [g.en, g.es, String(g.nivel)]));
}
fs.writeFileSync(path.join(outDir, "GLOSARIO.md"), md.join("\n") + "\n");
console.log(`Listo: ${Object.keys(glossary.terminos).length} pasivas y ${Object.keys(glossary.gemas).length} gemas en ${outDir}`);
