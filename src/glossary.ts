/**
 * Glosario inglés -> español de pasivas y gemas (recursos/glosario.json, generado con `npm run glosario`).
 * Los datos del árbol y del .build vienen en inglés; el juego del usuario está en español.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface Glossary {
  fuente: string;
  generado: string;
  terminos: Record<string, { en: string; es: string; seccion: string }>;
}

export const glossaryFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "recursos", "glosario.json");

/** Clave de búsqueda: sin mayúsculas, apóstrofos, espacios ni signos ("Vilenta's Propulsion" = "Vilentas_Propulsion"). */
export function glossaryKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]/g, "");
}

let cache: Glossary | null | undefined;

export function loadGlossary(file = glossaryFile): Glossary | undefined {
  if (cache === undefined || file !== glossaryFile) {
    try {
      const g = JSON.parse(fs.readFileSync(file, "utf8")) as Glossary;
      if (file !== glossaryFile) return g;
      cache = g;
    } catch {
      cache = null;
    }
  }
  return cache ?? undefined;
}

/**
 * Los ids del .build a veces no son el nombre que muestra el juego.
 * Solo están los casos comprobados; lo demás queda en inglés.
 */
const ALIASES: Record<string, string> = {
  "Concentrated Effect": "Concentrated Area",
  "Magnified Effect": "Magnified Area",
};

/** Términos fijos que no son notables ni gemas. */
const FIXED: Record<string, string> = { "Jewel Socket": "Engarce de joya" };

/** Nombre en español, o undefined si no está en el glosario. */
export function toSpanish(english: string, glossary = loadGlossary()): string | undefined {
  if (FIXED[english]) return FIXED[english];
  const roman = /^(.*?)( (?:I|II|III|IV|V))?$/.exec(english)!;
  const base = ALIASES[roman[1]] ?? roman[1];
  const suffix = roman[2] ?? "";
  // "Overabundance" en el .build es "Overabundance I" en el juego.
  const candidates = suffix ? [base + suffix] : [base, base + " I"];
  for (const c of candidates) {
    const t = glossary?.terminos[glossaryKey(c)];
    if (t && t.es !== t.en) return suffix || c === base ? t.es : t.es.replace(/ I$/, "");
  }
  return undefined;
}

/** "Fusión (Melding)" si hay traducción; si no, el nombre en inglés tal cual. */
export function bilingual(english: string, glossary = loadGlossary()): string {
  const es = toSpanish(english, glossary);
  return es ? `${es} (${english})` : english;
}
