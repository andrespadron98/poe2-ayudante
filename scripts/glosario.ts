/**
 * Genera el glosario inglés -> español (nombres oficiales del cliente en español) a partir de las
 * páginas en español de poe2db.tw: notables, claves, ascendencias y gemas.
 * Escribe recursos/glosario.json (lo usa el servidor) y recursos/GLOSARIO.md (para leerlo).
 *   npm run glosario
 * Hace pocas peticiones, con pausa entre cada una. Vuelve a correrlo cuando salga un parche grande.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { glossaryKey, type Glossary } from "../src/glossary.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "recursos");

const PAGES: { page: string; section: string }[] = [
  { page: "Notable", section: "Notables" },
  { page: "Keystone", section: "Claves" },
  { page: "Ascendancy_class", section: "Ascendencias" },
  { page: "Skill_Gems", section: "Gemas de habilidad" },
  { page: "Spirit_Gems", section: "Gemas de espíritu" },
  { page: "Support_Gems", section: "Gemas de asistencia" },
  { page: "Lineage_Supports", section: "Asistencias de linaje" },
];

// Enlaces a pasivas o gemas; los atributos pueden venir en cualquier orden.
const RE_LINK = /<a\b([^>]*)>([^<]+)<\/a>/g;
const RE_KIND = /\bclass="(?:PassiveSkills|gem_[a-z]+|gemitem)"/;
const RE_HREF = /\bhref="([^"]+)"/;

function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

const glossary: Glossary = { fuente: "https://poe2db.tw/sp/", generado: new Date().toISOString(), terminos: {} };

for (const { page, section } of PAGES) {
  const url = `https://poe2db.tw/sp/${page}`;
  const res = await fetch(url, { headers: { "User-Agent": "poe2-mcp-local (herramienta personal)" } });
  if (!res.ok) {
    console.log(`  ${page}: HTTP ${res.status}, la salto`);
    continue;
  }
  const html = await res.text();
  let added = 0;
  for (const m of html.matchAll(RE_LINK)) {
    const attrs = m[1];
    const href = RE_HREF.exec(attrs)?.[1];
    if (!href || !RE_KIND.test(attrs)) continue;
    const slug = decodeURIComponent(href.replace(/^\/sp\//, "")).replace(/_/g, " ").trim();
    const es = decode(m[2]);
    if (!slug || !es || slug.includes("/") || slug.includes("#")) continue;
    const key = glossaryKey(slug);
    const prev = glossary.terminos[key];
    // Si una página trae el nombre sin traducir, se prefiere el que sí está en español.
    if (prev && (prev.es !== prev.en || es === slug)) continue;
    if (!prev) added++;
    // Una gema enlazada desde una página de pasivas (p. ej. la que otorga una ascendencia) va con las gemas.
    const isGem = !/class="PassiveSkills"/.test(attrs);
    const sectionFor = isGem && !section.startsWith("Gemas") && !section.startsWith("Asistencias") ? "Gemas de habilidad" : section;
    glossary.terminos[key] = { en: slug, es, seccion: prev?.seccion ?? sectionFor };
  }
  console.log(`  ${page}: ${added} términos nuevos`);
  await new Promise((r) => setTimeout(r, 1500));
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "glosario.json"), JSON.stringify(glossary, null, 1) + "\n");

const md = [
  "# Glosario Path of Exile 2: inglés → español",
  "",
  `Nombres oficiales del cliente en español, sacados de [poe2db.tw/sp](https://poe2db.tw/sp/) el ${new Date().toLocaleDateString("es-CL")}. ` +
    "Se regenera con `npm run glosario`. Úsalo para buscar en el árbol de pasivas (la lupa) o en la ventana de tallado de gemas.",
];
for (const { section } of PAGES) {
  const rows = Object.values(glossary.terminos)
    .filter((t) => t.seccion === section)
    .sort((a, b) => a.en.localeCompare(b.en));
  if (!rows.length) continue;
  md.push("", `## ${section} (${rows.length})`, "", "| Inglés | Español |", "|---|---|");
  for (const t of rows) md.push(`| ${t.en.replace(/\|/g, "\\|")} | ${t.es.replace(/\|/g, "\\|")} |`);
}
fs.writeFileSync(path.join(outDir, "GLOSARIO.md"), md.join("\n") + "\n");
console.log(`Listo: ${Object.keys(glossary.terminos).length} términos en ${outDir}`);
