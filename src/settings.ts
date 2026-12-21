/**
 * Ajustes de cada persona (data/ajustes.json): dónde está el log del juego, qué personaje es el tuyo
 * y con qué pega. Los escribe instalar.cmd, el menú de vigilar.cmd o Claude. No van al repositorio.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Style } from "./power.ts";
import type { DamageType } from "./stats.ts";
import type { Gear } from "./verdict.ts";
import { weaponType } from "./weapons.ts";

export interface Settings {
  /** Ruta de Client.txt, si no está en un lugar conocido. */
  clientLog?: string;
  /** Nombre de tu personaje, si el log tiene varios. */
  personaje?: string;
  /** "auto" lo deduce del arma que llevas puesta. */
  estilo?: "auto" | Style;
  /** Tipo de daño de tus hechizos principales. */
  elemento?: DamageType;
}

export const settingsFile = (dataDir: string) => path.join(dataDir, "ajustes.json");

export function readSettings(dataDir: string): Settings {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(dataDir), "utf8")) as Settings;
  } catch {
    return {};
  }
}

/** Con qué pega tu personaje. undefined = está en automático y todavía no guardas tu arma. */
export function styleOf(settings: Settings, gear: Gear): Style | undefined {
  if (settings.estilo && settings.estilo !== "auto") return settings.estilo;
  const kind = weaponType(gear.arma?.item)?.kind;
  return kind && (kind === "ataque" ? "ataques" : "hechizos");
}

const ELEMENT_NAME: Record<DamageType, string> = { rayo: "de rayo", hielo: "de hielo", fuego: "de fuego", caos: "de caos", fisico: "físicos" };

/** "hechizos de rayo (automático, por tu arma)" */
export function describeProfile(settings: Settings, gear: Gear): string {
  const style = styleOf(settings, gear);
  if (!style) return "automático: guarda tu arma como equipada y lo deduzco de ella";
  const what = style === "hechizos" ? `hechizos ${ELEMENT_NAME[settings.elemento ?? "rayo"]}` : "ataques con tu arma";
  return settings.estilo && settings.estilo !== "auto" ? what : `${what} (automático, por tu arma)`;
}

// ---------------------------------------------------------------- dónde está el juego

const IN_LIBRARY = path.join("steamapps", "common", "Path of Exile 2", "logs", "Client.txt");
const OTHER_INSTALLS = [
  "C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt",
  "C:\\Program Files\\Epic Games\\PathOfExile2\\logs\\Client.txt",
];
export const DEFAULT_LOG = path.join("C:\\Program Files (x86)\\Steam", IN_LIBRARY);

/** Carpetas de juegos de Steam: la principal y las de otros discos. */
export function steamLibraries(steamRoot: string): string[] {
  try {
    const vdf = fs.readFileSync(path.join(steamRoot, "steamapps", "libraryfolders.vdf"), "utf8");
    return [steamRoot, ...[...vdf.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, "\\"))];
  } catch {
    return [steamRoot];
  }
}

function steamRoot(): string | undefined {
  try {
    const out = execFileSync("reg", ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    return /SteamPath\s+REG_SZ\s+(.+)/.exec(out)?.[1].trim();
  } catch {
    return undefined;
  }
}

/** Busca Client.txt en Steam (cualquier disco), en el instalador propio del juego y en Epic. */
export function findClientLog(steam: string | undefined = undefined): string | undefined {
  if (!steam && fs.existsSync(DEFAULT_LOG)) return DEFAULT_LOG;
  const root = steam ?? steamRoot();
  const candidates = [...(root ? steamLibraries(root).map((l) => path.join(l, IN_LIBRARY)) : []), ...OTHER_INSTALLS];
  return candidates.find((f) => fs.existsSync(f));
}

/** Acepta la ruta del log, la carpeta logs o la carpeta del juego. */
export function clientLogFrom(typed: string): string | undefined {
  const p = typed.trim().replace(/^"|"$/g, "");
  if (!p) return undefined;
  return [p, path.join(p, "Client.txt"), path.join(p, "logs", "Client.txt")].find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
}
