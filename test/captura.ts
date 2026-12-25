/** Dibujos y capturas inventados para las pruebas: formas de colores, nada del juego. */
import zlib from "node:zlib";
import { ICON_SIZE, type Icon, type IconInfo } from "../src/icons.ts";
import type { Image } from "../src/image.ts";
import { digits, DIGITS_TOP, NUMBER_SIZE, roman, ROMAN_TOP, type Glyph } from "../src/numbers.ts";

type Rgb = [number, number, number];
/** Color en cada punto (0 a 1 a lo ancho y a lo alto del objeto); undefined donde es transparente. */
type Paint = (u: number, v: number) => Rgb | undefined;

export function icon(es: string, paint: Paint, extra: Partial<IconInfo> = {}): Icon {
  const info: IconInfo = { nombres: [{ es, en: es, desde: 0 }], clase: "StackableCurrency", w: 1, h: 1, ...extra };
  const W = info.w * ICON_SIZE;
  const H = info.h * ICON_SIZE;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = paint((x + 0.5) / W, (y + 0.5) / H);
      if (c) data.set([...c.map((v) => Math.max(0, Math.min(255, Math.round(v)))), 255], (y * W + x) * 4);
    }
  }
  return { ...info, data };
}

/** Números al azar, pero siempre los mismos. */
export function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const r = (u: number, v: number) => Math.hypot(u - 0.5, v - 0.5);
const crystal = (tint: Rgb): Paint => (u, v) => {
  if (Math.abs(u - 0.5) * 1.4 + Math.abs(v - 0.55) > 0.42) return undefined;
  const light = 45 + 70 * Math.abs(Math.sin(u * 14)) * (1 - v) + 40 * v;
  return [light * tint[0], light * tint[1], light * tint[2]];
};

export const shapes = {
  disc: icon("Disco", (u, v) => (r(u, v) < 0.4 ? ([210 - 120 * v, 60 + 80 * u, 40].map((c) => c * (0.5 + 0.7 * Math.abs(Math.sin(9 * u + 6 * v)))) as Rgb) : undefined), { pila: 20, hace: "Da vueltas" }),
  diamond: icon("Rombo", (u, v) => (Math.abs(u - 0.5) + Math.abs(v - 0.5) < 0.44 ? [40, 60 + 160 * v, 90] : undefined), { pila: 20 }),
  hoop: icon("Aro", (u, v) => (r(u, v) > 0.22 && r(u, v) < 0.42 ? [225, 190, 60 + 120 * v] : undefined), { clase: "Jewel" }),
  cross: icon("Cruz", (u, v) => (Math.abs(u - 0.5) < 0.12 || Math.abs(v - 0.55) < 0.1 ? [150, 150, 90 + 120 * u] : undefined), { clase: "SoulCore", pila: 10 }),
  // El mismo dibujo con dos tintes muy parecidos.
  pink: icon("Cristal rosado", crystal([1.1, 0.9, 0.86]), { pila: 10 }),
  brown: icon("Cristal café", crystal([1, 0.9, 0.86]), { pila: 10 }),
  gem: icon("Gema sin tallar", (u, v) => (r(u, v) < 0.4 ? [150 - 90 * v, 140 - 70 * u, 160 - 100 * v * u] : undefined), { clase: "UncutSkillGemStackable", pila: 1 }),
  helmet: icon(
    "Casco inventado",
    (u, v) => (Math.hypot((u - 0.5) * 1.1, v - 0.5) > 0.45 ? undefined : v > 0.45 && v < 0.6 && Math.abs(u - 0.5) < 0.3 ? [12, 10, 10] : [150 - 80 * v, 130 - 70 * v, 70 + 40 * u]),
    { clase: "Helmet", w: 2, h: 2 },
  ),
  boots: icon("Botas inventadas", (u, v) => (Math.abs(Math.abs(u - 0.5) - 0.24) < 0.11 && v > 0.12 && v < 0.88 ? [130 - 60 * v, 84, 40 + 60 * u] : undefined), { clase: "Boots", w: 2, h: 2 }),
  staff: icon(
    "Palo inventado",
    (u, v) => (v < 0.2 && Math.hypot(u - 0.7, (v - 0.1) * 4) < 0.28 ? [230, 120, 60 + 90 * u] : Math.abs(u - 0.75 + 0.5 * v) < 0.09 ? [110, 90 - 30 * v, 60] : undefined),
    { clase: "Staff", w: 1, h: 4 },
  ),
};

/** Las de arriba más otras 60 manchas al azar, para que haya con qué equivocarse. */
export function library(): Icon[] {
  const next = random(7);
  const blobs = Array.from({ length: 60 }, (_, n) => {
    const spots = Array.from({ length: 4 }, () => ({ u: 0.2 + 0.6 * next(), v: 0.2 + 0.6 * next(), r: 0.1 + 0.2 * next(), c: [next() * 230, next() * 230, next() * 230] as Rgb }));
    const paint: Paint = (u, v) => spots.find((s) => Math.hypot(u - s.u, v - s.v) < s.r)?.c.map((c) => c * (0.6 + 0.4 * v)) as Rgb | undefined;
    const size = n % 6 === 0 ? { w: 2, h: 2, clase: "Helmet" } : {};
    return icon(`Mancha ${n + 1}`, paint, size);
  });
  return [...Object.values(shapes), ...blobs];
}

export interface Placed {
  /** Desde 1, como se cuentan en el juego. */
  row: number;
  col: number;
  icon: Icon;
  count?: number;
  level?: number;
  red?: boolean;
  /** Qué parte se tapa, desde la izquierda (0 a 1). */
  covered?: number;
}

const LETTERS = "IVX";
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
export const toRoman = (n: number) => (n === 20 ? "XX" : (n >= 10 ? "X" : "") + ROMAN[n % 10]);

/** Los moldes de un número en su lugar dentro de la casilla (en 64 píxeles por lado). */
function written(count?: number, level?: number): { glyph: Glyph; x: number; y: number }[] {
  const out: { glyph: Glyph; x: number; y: number }[] = [];
  let x = 6;
  for (const d of count === undefined ? "" : String(count)) {
    out.push({ glyph: digits[Number(d)], x, y: DIGITS_TOP });
    x += digits[Number(d)].width - 1;
  }
  let right = NUMBER_SIZE - 6;
  for (const c of [...(level === undefined ? "" : toRoman(level))].reverse()) {
    const glyph = roman[LETTERS.indexOf(c)];
    right -= glyph.width;
    out.push({ glyph, x: right, y: ROMAN_TOP });
  }
  return out;
}

/** Una captura con una cuadrícula y estos objetos. `cell`: píxeles por casilla. */
export function screenshot(cell: number, cols: number, rows: number, items: Placed[], left = 37.4, top = 21.7): Image {
  const next = random(3);
  const width = Math.ceil(left + cols * cell + 45);
  const height = Math.ceil(top + rows * cell + 33);
  const data = new Uint8Array(width * height * 4);
  const put = (x: number, y: number, c: readonly number[], alpha = 1) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 4;
    for (let k = 0; k < 3; k++) data[i + k] = Math.round(data[i + k] * (1 - alpha) + c[k] * alpha);
    data[i + 3] = 255;
  };
  const box = (x0: number, y0: number, x1: number, y1: number, use: (x: number, y: number) => void) => {
    for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) use(x, y);
  };
  box(0, 0, width, height, (x, y) => put(x, y, [30 + 20 * next(), 26 + 16 * next(), 20 + 10 * next()]));
  box(left, top, left + cols * cell, top + rows * cell, (x, y) => put(x, y, [2 * next(), 2 * next(), 4 * next()]));
  const corner = (p: Placed) => [left + (p.col - 1) * cell, top + (p.row - 1) * cell] as const;
  for (const p of items) {
    const [x0, y0] = corner(p);
    box(x0, y0, x0 + p.icon.w * cell, y0 + p.icon.h * cell, (x, y) => put(x, y, p.red ? [43, 4, 3] : [0, 0, 28]));
  }
  // Las líneas: una fila de píxeles clara y una sombra al lado.
  for (let k = 0; k <= cols; k++) box(left + k * cell, top, left + k * cell + 1, top + rows * cell, (x, y) => (put(x, y, [58, 52, 49]), put(x + 1, y, [17, 12, 12], 0.7)));
  for (let k = 0; k <= rows; k++) box(left, top + k * cell, left + cols * cell, top + k * cell + 1, (x, y) => (put(x, y, [58, 52, 49]), put(x, y + 1, [17, 12, 12], 0.7)));
  for (const p of items) {
    const [x0, y0] = corner(p);
    const W = p.icon.w * ICON_SIZE;
    box(x0, y0, x0 + p.icon.w * cell, y0 + p.icon.h * cell, (x, y) => {
      const u = Math.min(W - 1, Math.max(0, Math.floor(((x + 0.5 - x0) / cell) * ICON_SIZE)));
      const v = Math.min(p.icon.h * ICON_SIZE - 1, Math.max(0, Math.floor(((y + 0.5 - y0) / cell) * ICON_SIZE)));
      const i = (v * W + u) * 4;
      // La pantalla muestra los colores un poco más claros que el dibujo.
      put(x, y, [p.icon.data[i] + 5, p.icon.data[i + 1] + 5, p.icon.data[i + 2] + 7], p.icon.data[i + 3] / 255);
    });
    // Las letras se miden desde el centro de la línea.
    for (const { glyph, x: gx, y: gy } of written(p.count, p.level)) {
      const z = cell / NUMBER_SIZE;
      const [lx, ly] = [x0 + 0.5, y0 + 0.5];
      const ink = (x: number, y: number) => {
        const u = Math.floor((x - lx) / z - gx);
        const v = Math.floor((y - ly) / z - gy);
        return u >= 0 && u < glyph.width && v >= 0 && v < glyph.height ? glyph.ink[v * glyph.width + u] / 9 : 0;
      };
      const parts = [0.125, 0.375, 0.625, 0.875];
      box(lx + gx * z - 1, ly + gy * z - 1, lx + (gx + glyph.width) * z + 1, ly + (gy + glyph.height) * z + 1, (x, y) => {
        // Cada píxel promedia lo que cubre: el borde queda suave, como en la pantalla.
        put(x, y, [255, 255, 255], parts.reduce((t, a) => t + parts.reduce((s, b) => s + ink(x + a, y + b), 0), 0) / 16);
      });
    }
    if (p.covered) box(x0, y0, x0 + p.covered * cell, y0 + cell, (x, y) => put(x, y, [88, 101, 242]));
  }
  for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) data[i + k] = Math.max(0, Math.min(255, data[i + k] + Math.round(4 * next() - 2)));
  return { width, height, data };
}

/** PNG sin librerías, para probar la lectura de archivos. */
export function png(img: Image): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, body: Buffer) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, "latin1");
    body.copy(out, 8);
    let c = 0xffffffff;
    for (const b of out.subarray(4, 8 + body.length)) c = table[(c ^ b) & 255] ^ (c >>> 8);
    out.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(img.width, 0);
  head.writeUInt32BE(img.height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const line = img.width * 4;
  const raw = Buffer.alloc(img.height * (line + 1));
  for (let y = 0; y < img.height; y++) raw.set(img.data.subarray(y * line, (y + 1) * line), y * (line + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
