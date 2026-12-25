/**
 * Biblioteca de dibujos: cómo se ve cada objeto del juego y cómo se llama en español.
 * La genera `npm run iconos` (scripts/iconos.ts) en data/, que no se sube a git: los dibujos son del
 * juego y aquí no se redistribuyen.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { resample, type Image } from "./image.ts";

/** Píxeles por casilla de cada miniatura. */
export const ICON_SIZE = 32;

export interface IconInfo {
  /** Nombres que comparten este dibujo, del que aparece primero en el juego al último. */
  nombres: { es: string; en: string; desde: number }[];
  /** Clase interna del juego: "StackableCurrency", "SoulCore", "Staff"... */
  clase: string;
  /** Casillas que ocupa. */
  w: number;
  h: number;
  unico?: boolean;
  /** Cuántos caben en una pila. */
  pila?: number;
  /** Qué hace, con las palabras del juego. */
  hace?: string;
}

export interface Icon extends IconInfo {
  /** RGBA premultiplicado, w*ICON_SIZE por h*ICON_SIZE. */
  data: Uint8Array;
}

export interface IconLibrary {
  /** Versión del juego de la que salieron los datos. */
  version: string;
  icons: Icon[];
}

interface Index {
  version: string;
  lado: number;
  iconos: IconInfo[];
}

const indexFile = (dataDir: string) => path.join(dataDir, "iconos.json");
const pixelFile = (dataDir: string) => path.join(dataDir, "iconos.bin");

/**
 * Miniatura de un dibujo. Los del juego miden 104 (o 78) píxeles por casilla más un borde de 2 que
 * sobresale; si el dibujo es más angosto que su espacio, va centrado.
 */
export function thumbnail(img: Image, w: number, h: number): Uint8Array {
  const near = (size: number, want: number) => Math.abs(size - want) <= 6;
  const scale =
    [104, 78].find((s) => img.width <= s * w + 6 && img.height <= s * h + 6 && (near(img.width, s * w) || near(img.height, s * h))) ??
    Math.max(img.width / w, img.height / h);
  const x = (img.width - scale * w) / 2;
  const y = (img.height - scale * h) / 2;
  return Uint8Array.from(resample(img, x, y, x + scale * w, y + scale * h, w * ICON_SIZE, h * ICON_SIZE), Math.round);
}

export function saveIcons(dataDir: string, lib: IconLibrary): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(pixelFile(dataDir), zlib.deflateSync(Buffer.concat(lib.icons.map((i) => i.data)), { level: 6 }));
  const index: Index = { version: lib.version, lado: ICON_SIZE, iconos: lib.icons.map(({ data: _, ...info }) => info) };
  // El índice va al final: si algo se corta antes, la biblioteca no se da por lista.
  fs.writeFileSync(indexFile(dataDir), JSON.stringify(index));
}

let cache: { key: string; lib: IconLibrary } | undefined;

/** undefined si todavía no se ha bajado, o si es de una versión anterior del programa. */
export function loadIcons(dataDir: string): IconLibrary | undefined {
  try {
    const key = `${indexFile(dataDir)}:${fs.statSync(indexFile(dataDir)).mtimeMs}`;
    if (cache?.key === key) return cache.lib;
    const index = JSON.parse(fs.readFileSync(indexFile(dataDir), "utf8")) as Index;
    if (index.lado !== ICON_SIZE) return undefined;
    const pixels = zlib.inflateSync(fs.readFileSync(pixelFile(dataDir)));
    let at = 0;
    const icons = index.iconos.map((info): Icon => {
      const size = info.w * info.h * ICON_SIZE * ICON_SIZE * 4;
      const data = pixels.subarray(at, at + size);
      at += size;
      return { ...info, data };
    });
    if (at !== pixels.length) return undefined;
    cache = { key, lib: { version: index.version, icons } };
    return cache.lib;
  } catch {
    return undefined;
  }
}
