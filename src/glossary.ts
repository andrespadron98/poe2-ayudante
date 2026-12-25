/**
 * Glosario inglés -> español de pasivas y gemas (recursos/glosario.json, generado con `npm run glosario`).
 * Los datos del árbol vienen en inglés y el .build trae ids; el juego del usuario está en español.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface Gem {
  en: string;
  es: string;
  /** Qué gema sin tallar la crea. Las de linaje no se tallan: se encuentran o se compran. */
  tipo: "habilidad" | "espíritu" | "asistencia" | "linaje";
  /** Nivel de la gema sin tallar que pide. Falta en las que no se tallan. */
  nivel?: number;
}

export interface Glossary {
  fuente: string;
  generado: string;
  /** Pasivas, por glossaryKey de su nombre en inglés. */
  terminos: Record<string, { en: string; es: string; seccion: string }>;
  /** Gemas, por su id ("SupportGemInspirationTwo"): el id conserva nombres que el juego ya cambió. */
  gemas: Record<string, Gem>;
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

/** Términos fijos que no son notables. */
const FIXED: Record<string, string> = { "Jewel Socket": "Engarce de joya" };

/** Nombre de una pasiva en español, o undefined si no está en el glosario. */
export function toSpanish(english: string, glossary = loadGlossary()): string | undefined {
  if (FIXED[english]) return FIXED[english];
  const t = glossary?.terminos[glossaryKey(english)];
  return t && t.es !== t.en ? t.es : undefined;
}

/** "Fusión (Melding)" si hay traducción; si no, el nombre en inglés tal cual. */
export function bilingual(english: string, glossary = loadGlossary()): string {
  const es = toSpanish(english, glossary);
  return es ? `${es} (${english})` : english;
}

const VERSIONS = ["", "Two", "Three", "Four", "Five"];
const withoutNumeral = (name: string) => name.replace(/ (?:I|II|III|IV|V)$/, "");

/**
 * Versiones anteriores de una gema de asistencia, que piden una gema sin tallar de menos nivel:
 * Eficiencia I para Eficiencia II, o Esquirlas salvajes I y II para la de linaje Temperamento de Sione.
 */
export function earlierVersions(id: string, gems: Record<string, Gem>): Gem[] {
  const gem = gems[id];
  const [, family, version = ""] = /^(.*?)(Two|Three|Four|Five)?$/.exec(id)!;
  if (!gem) return [];
  return VERSIONS.slice(0, VERSIONS.indexOf(version))
    .map((v) => gems[family + v])
    .filter((g) => g?.nivel && g.nivel < (gem.nivel ?? Infinity))
    // El id también junta gemas distintas ("Aceleración de proyectiles" y "Traspasar"): esas no se reemplazan.
    .filter((g) => gem.tipo === "linaje" || withoutNumeral(g.en) === withoutNumeral(gem.en));
}
