import fs from "node:fs";
import path from "node:path";
import { parseItem, type ParsedItem, type Slot } from "./item.ts";
import type { Resistances } from "./resistances.ts";
import { readJson, writeJson } from "./files.ts";
import { readSettings, settingsFile, type Settings } from "./settings.ts";
import type { GridReading } from "./stash.ts";

export interface CopiedItem {
  copiedAt: string;
  item: ParsedItem;
}

/** Lo que el usuario dijo que ve en su panel de personaje (tecla C). */
export interface CharacterStats {
  savedAt: string;
  resistencias?: Resistances;
  /** Fuerza, Destreza e Inteligencia del panel, para avisar si un objeto pide más. */
  atributos?: { str: number; dex: number; int: number };
  /** Espíritu total del panel y cuánto usan las gemas activas. */
  espiritu?: { max: number; usado?: number };
  /** Acto más avanzado cuando se anotaron las resistencias: cada acto terminado les quita 10%. */
  acto?: number;
}

export interface EquippedItem {
  savedAt: string;
  item: ParsedItem;
}

/** Lo último que se leyó de una pestaña del alijo o de la bolsa, en una captura. */
export interface SavedStash extends GridReading {
  /** Cuándo se hizo la captura. */
  fecha: string;
}

/** Modo guardar: mientras dura, cada pieza copiada queda como puesta. */
interface Capture {
  desde: string;
  hasta: string;
}
const CAPTURE_MINUTES = 10;

/** Guarda en disco el historial de objetos copiados y el equipo que tienes puesto. */
export class Store {
  private readonly dataDir: string;
  private readonly captureFile: string;
  private readonly historyFile: string;
  private readonly gearFile: string;
  private readonly historySize: number;
  private readonly statsFile: string;
  private readonly stashFile: string;
  history: CopiedItem[] = [];
  gear: Partial<Record<Slot, EquippedItem>> = {};

  constructor(dataDir: string, historySize: number) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.dataDir = dataDir;
    this.captureFile = path.join(dataDir, "modo-guardar.json");
    this.historyFile = path.join(dataDir, "historial.json");
    this.gearFile = path.join(dataDir, "equipo.json");
    this.historySize = historySize;
    this.statsFile = path.join(dataDir, "personaje.json");
    this.stashFile = path.join(dataDir, "alijo.json");
    this.history = readJson<CopiedItem[]>(this.historyFile, []);
    this.gear = readJson<Partial<Record<Slot, EquippedItem>>>(this.gearFile, {});
  }

  /** Agrega un objeto al historial. Si es igual al último, no lo repite. Devuelve true si era nuevo. */
  addCopied(text: string): boolean {
    // Otro proceso (el vigilante o el servidor MCP) puede haber escrito: releer antes de agregar.
    this.reload();
    const item = parseItem(text);
    if (this.history[0]?.item.raw === item.raw) return false;
    this.history.unshift({ copiedAt: new Date().toISOString(), item });
    this.history.length = Math.min(this.history.length, this.historySize);
    writeJson(this.historyFile, this.history);
    return true;
  }

  /** Vuelve a leer historial y equipo desde disco. */
  reload(): void {
    this.history = readJson<CopiedItem[]>(this.historyFile, this.history);
    this.gear = readJson<Partial<Record<Slot, EquippedItem>>>(this.gearFile, this.gear);
  }

  equip(slot: Slot, item: ParsedItem): void {
    this.reload();
    this.gear[slot] = { savedAt: new Date().toISOString(), item };
    writeJson(this.gearFile, this.gear);
  }

  readStats(): CharacterStats | undefined {
    return readJson<CharacterStats | undefined>(this.statsFile, undefined);
  }

  /** Guarda lo nuevo del panel encima de lo anotado antes. */
  saveStats(update: Omit<CharacterStats, "savedAt">): CharacterStats {
    const next: CharacterStats = { ...this.readStats(), ...stripUndefined(update), savedAt: new Date().toISOString() };
    writeJson(this.statsFile, next);
    return next;
  }

  /** Lo leído en capturas, por nombre: "Pestaña 1 del alijo", "Bolsa"... */
  readStashes(): Record<string, SavedStash> {
    return readJson<Record<string, SavedStash>>(this.stashFile, {});
  }

  saveStash(name: string, reading: GridReading, date: Date): void {
    writeJson(this.stashFile, { ...this.readStashes(), [name]: { fecha: date.toISOString(), ...reading } });
  }

  readSettings(): Settings {
    return readSettings(this.dataDir);
  }

  saveSettings(update: Settings): Settings {
    const next = { ...this.readSettings(), ...stripUndefined(update) };
    writeJson(settingsFile(this.dataDir), next);
    return next;
  }

  /**
   * Prende el modo guardar. Va en un archivo porque el que vigila el portapapeles puede ser otro
   * proceso (Claude o vigilar.cmd). Se apaga solo a los 10 minutos.
   */
  startCapture(now = Date.now()): string {
    const c: Capture = { desde: new Date(now).toISOString(), hasta: new Date(now + CAPTURE_MINUTES * 60_000).toISOString() };
    writeJson(this.captureFile, c);
    return c.desde;
  }

  stopCapture(): void {
    fs.rmSync(this.captureFile, { force: true });
  }

  /** Desde cuándo está prendido el modo guardar, o undefined si está apagado. */
  captureSince(now = Date.now()): string | undefined {
    const c = readJson<Capture | undefined>(this.captureFile, undefined);
    return c && Date.parse(c.hasta) > now ? c.desde : undefined;
  }

  unequip(slot: Slot): boolean {
    this.reload();
    if (!this.gear[slot]) return false;
    delete this.gear[slot];
    writeJson(this.gearFile, this.gear);
    return true;
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
