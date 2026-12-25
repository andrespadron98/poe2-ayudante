import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_LOG, findClientLog, readSettings } from "./settings.ts";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = process.env.POE2_DATA_DIR ?? path.join(root, "data");
/** Lo que guardó instalar.cmd. Las variables de entorno mandan sobre esto. */
const settings = readSettings(dataDir);

export const config = {
  /** Log que el juego escribe mientras corre. Se busca solo; se puede fijar con POE2_CLIENT_LOG. */
  clientLog: process.env.POE2_CLIENT_LOG ?? settings.clientLog ?? findClientLog() ?? DEFAULT_LOG,
  /** Nombre del personaje propio, para separar tus muertes de las del grupo. Si no se da, se toma de la última subida de nivel del log. */
  characterName: process.env.POE2_CHARACTER || settings.personaje || undefined,
  /** Carpeta local donde se guardan el equipo y el historial de objetos copiados. */
  dataDir,
  /** Archivo .build fijo de la build de referencia. Si no se da, se usa el más reciente de buildDirs. */
  buildFile: process.env.POE2_BUILD || undefined,
  /** Dónde buscar el .build: la carpeta del Planificador de builds del juego y Descargas. */
  buildDirs: (process.env.POE2_BUILD_DIRS?.split(";") ?? [
    path.join(os.homedir(), "Documents", "My Games", "Path of Exile 2", "BuildPlanner"),
    path.join(os.homedir(), "Downloads"),
  ]).filter(Boolean),
  /** Cuánto del final del log se lee al arrancar para reconstruir el estado. */
  bootstrapBytes: 8 * 1024 * 1024,
  logPollMs: 1000,
  clipboardPollMs: 400,
  historySize: 300,
  /** Aviso al copiar: "overlay" (sobre el juego), "toast" (esquina de Windows), "ambos" u "off". */
  notify: process.env.POE2_NOTIFY || "overlay",
};

/** Árbol de pasivas reducido que genera `npm run arbol`. */
export const treeFile = path.join(config.dataDir, "arbol.json");

export const toolPaths = {
  clientLog: config.clientLog,
  buildFile: config.buildFile,
  buildDirs: config.buildDirs,
  treeFile,
  iconsDir: config.dataDir,
};
