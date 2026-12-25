/**
 * Reconoce los objetos de una captura del alijo, de la bolsa o de una tienda: compara cada casilla
 * con la biblioteca de dibujos (icons.ts) y lee cuántos hay. Todo se hace en tu PC.
 */
import { findGrids, type Grid } from "./grid.ts";
import { ICON_SIZE, type Icon, type IconInfo, type IconLibrary } from "./icons.ts";
import { resample, type Image } from "./image.ts";
import { NUMBER_SIZE, readCount, readRoman } from "./numbers.ts";

export interface Found {
  /** Casilla de arriba a la izquierda, contando desde 1. */
  fila: number;
  columna: number;
  icono: IconInfo;
  /** Parecido con el dibujo: 1 es idéntico. */
  parecido: number;
  /** Cuántos hay en la pila. Sin este dato, hay un número que no se pudo leer. */
  cantidad?: number;
  /** Nivel de una gema sin tallar. */
  nivel?: number;
  /** Casilla en rojo: sin identificar, o tu personaje todavía no lo puede usar. */
  enRojo?: boolean;
  /** Algo lo tapa en parte (un aviso, un cartel): se reconoció por lo que se ve. */
  tapado?: boolean;
  /** Otros que se ven casi igual y no se pudieron descartar. */
  dudas?: IconInfo[];
}

export interface GridReading {
  columnas: number;
  filas: number;
  objetos: Found[];
  /** Casillas ocupadas por algo que no se reconoció. */
  desconocidas: { fila: number; columna: number }[];
}

type Rgb = [number, number, number];
const CHANNELS = [0, 1, 2] as const;

/** Cómo se mira un objeto de una casilla y uno más grande: detalle (píxeles por casilla), candidatos y corrimientos. */
const SINGLE = { rough: ICON_SIZE / 2, fine: ICON_SIZE, candidates: 16, shifts: [-0.03, -0.015, 0, 0.015, 0.03] };
const LARGE = { rough: ICON_SIZE / 4, fine: ICON_SIZE / 2, candidates: 8, shifts: [-0.02, 0, 0.02] };
/** En la mirada rápida, con menos que esto ni vale la pena seguir. */
const WORTH_A_LOOK = 0.55;
/** Bajo esto no es ese objeto: los equivocados llegan a 0,75 y los correctos parten en 0,83. */
const MIN_MATCH = 0.78;
/** Uno grande tiene más detalle que comparar: los equivocados quedan más lejos. */
const MIN_MATCH_LARGE = 0.7;
/** Con esto ya no hay duda de qué es. */
const SURE = 0.88;
/** Lo que sobresale del fondo tiene que calzar al menos así: los correctos pasan de 0,8 y los equivocados no llegan a 0,4. */
const MIN_STANDS_OUT = 0.6;

const isUncut = (i: IconInfo) => i.clase.startsWith("Uncut");
const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
/** Desviación estándar. */
function spread(a: Float32Array): number {
  const mean = a.reduce((s, v) => s + v, 0) / a.length;
  return a.length ? Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length) : 0;
}
const info = ({ data: _, ...rest }: Icon): IconInfo => rest;

/** Una cuadrícula de la captura, para sacarle pedazos medidos en casillas. */
class Board {
  readonly cols: number;
  readonly rows: number;
  private readonly img: Image;
  private readonly grid: Grid;
  private readonly whole = new Map<number, Float32Array>();

  constructor(img: Image, grid: Grid) {
    this.img = img;
    this.grid = grid;
    this.cols = grid.cols;
    this.rows = grid.rows;
  }

  /** Los colores (RGBA) de un pedazo, con `side` píxeles por casilla. */
  patch(x: number, y: number, w: number, h: number, side: number): Float32Array {
    const { img, grid: g } = this;
    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      return resample(img, g.x + x * g.cell, g.y + y * g.cell, g.x + (x + w) * g.cell, g.y + (y + h) * g.cell, w * side, h * side);
    }
    // Los pedazos parejos con las casillas salen de una sola copia achicada de toda la cuadrícula.
    let all = this.whole.get(side);
    if (!all) {
      all = resample(img, g.x, g.y, g.x + g.cols * g.cell, g.y + g.rows * g.cell, g.cols * side, g.rows * side);
      this.whole.set(side, all);
    }
    const line = w * side * 4;
    const out = new Float32Array(line * h * side);
    for (let v = 0; v < h * side; v++) {
      const from = ((y * side + v) * g.cols + x) * side * 4;
      out.set(all.subarray(from, from + line), v * line);
    }
    return out;
  }
}

/** Un pedazo de la cuadrícula, en casillas, con el color de su fondo. */
interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
  bg: Rgb;
}

/** El dibujo achicado a `side` píxeles por casilla. */
const shrunk = new WeakMap<Icon, Map<number, Float32Array>>();
function shrink(icon: Icon, side: number): Float32Array {
  let sizes = shrunk.get(icon);
  if (!sizes) shrunk.set(icon, (sizes = new Map()));
  let out = sizes.get(side);
  if (out) return out;
  const step = ICON_SIZE / side;
  const width = icon.w * ICON_SIZE;
  out = new Float32Array(icon.w * icon.h * side * side * 4);
  for (let y = 0; y < icon.h * ICON_SIZE; y++) {
    for (let x = 0; x < width; x++) {
      const o = (Math.floor(y / step) * icon.w * side + Math.floor(x / step)) * 4;
      const i = (y * width + x) * 4;
      for (let k = 0; k < 4; k++) out[o + k] += icon.data[i + k] / step ** 2;
    }
  }
  sizes.set(side, out);
  return out;
}

/** El dibujo sobre el color de fondo de su casilla (RGBA, como un pedazo de captura). */
function drawOn(icon: Icon, side: number, bg: Rgb): Float32Array {
  const out = shrink(icon, side).slice();
  for (let i = 0; i < out.length; i += 4) {
    const clear = 1 - out[i + 3] / 255;
    for (const k of CHANNELS) out[i + k] += clear * bg[k];
  }
  return out;
}

/** Posiciones que se comparan: todo menos el borde, la esquina del número y la del nivel (si lleva). */
function compared(w: number, h: number, side: number, level: boolean): Int32Array {
  const keep: number[] = [];
  for (let y = 1; y < h * side - 1; y++) {
    for (let x = 1; x < w * side - 1; x++) {
      if (x < side * 0.46 && y < side * 0.32) continue;
      if (level && x > side * 0.4 && y > side * 0.66) continue;
      keep.push((y * w * side + x) * 4);
    }
  }
  return Int32Array.from(keep);
}

/** Con promedio cero y largo uno: así el parecido entre dos es un simple producto punto. */
function unit(rgba: Float32Array, keep: Int32Array): Float32Array {
  const out = new Float32Array(keep.length * 3);
  let sum = 0;
  for (let i = 0; i < keep.length; i++) for (const k of CHANNELS) sum += out[i * 3 + k] = rgba[keep[i] + k];
  const mean = sum / out.length;
  let squares = 0;
  for (let i = 0; i < out.length; i++) squares += (out[i] -= mean) ** 2;
  const scale = squares > 1 ? 1 / Math.sqrt(squares) : 0;
  for (let i = 0; i < out.length; i++) out[i] *= scale;
  return out;
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/**
 * Cuánto calza lo que sobresale del fondo: 1 es idéntico. Si un cartel de un solo color tapa la
 * casilla, el color por sí solo se parece a muchos dibujos, pero nada sobresale y esto da casi 0.
 */
function standsOut(seen: Float32Array, drawn: Float32Array, keep: Int32Array, bg: Rgb): number {
  let ss = 0, dd = 0, sd = 0;
  for (const i of keep) {
    for (const k of CHANNELS) {
      const s = seen[i + k] - bg[k];
      const d = drawn[i + k] - bg[k];
      ss += s * s;
      dd += d * d;
      sd += s * d;
    }
  }
  return sd / Math.sqrt(ss * dd || 1);
}

interface Match {
  icon: Icon;
  score: number;
  /** Corrimiento con que calzó mejor: el dibujo no siempre está justo al centro. */
  dx: number;
  dy: number;
}

/** Busca un pedazo de captura entre los dibujos de su mismo tamaño. */
class Finder {
  private readonly bySize = new Map<string, Icon[]>();
  private readonly sheets = new Map<string, { keep: Int32Array; drawn: Float32Array[] }>();

  constructor(lib: IconLibrary) {
    for (const icon of lib.icons) {
      let ink = 0;
      for (let i = 3; i < icon.data.length; i += 4) ink += icon.data[i];
      // Un dibujo casi vacío calza con cualquier pedazo casi vacío de otro objeto.
      if (icon.w * icon.h === 1 && ink / 255 < ICON_SIZE ** 2 * 0.05) continue;
      const key = `${icon.w}x${icon.h}`;
      const list = this.bySize.get(key);
      if (list) list.push(icon);
      else this.bySize.set(key, [icon]);
    }
  }

  /** Tamaños de más de una casilla. */
  get largeSizes(): { w: number; h: number }[] {
    const sizes = [...this.bySize.keys()].map((k) => k.split("x").map(Number)).map(([w, h]) => ({ w, h }));
    return sizes.filter((s) => s.w * s.h > 1);
  }

  /** Primera mirada, borrosa y contra todos: los que más se parecen, del mejor al peor. */
  glance(board: Board, s: Spot): { icon: Icon; score: number }[] {
    const icons = this.bySize.get(`${s.w}x${s.h}`) ?? [];
    const { rough, candidates } = s.w * s.h === 1 ? SINGLE : LARGE;
    // El fondo casi siempre es el mismo, así que los dibujos se preparan una sola vez.
    const flat = s.bg.map((v) => Math.round(v / 10) * 10) as Rgb;
    const key = `${s.w}x${s.h}:${flat}`;
    let sheet = this.sheets.get(key);
    if (!sheet) {
      const keep = compared(s.w, s.h, rough, false);
      sheet = { keep, drawn: icons.map((i) => unit(drawOn(i, rough, flat), keep)) };
      this.sheets.set(key, sheet);
    }
    const seen = unit(board.patch(s.x, s.y, s.w, s.h, rough), sheet.keep);
    const best: { icon: Icon; score: number }[] = [];
    sheet.drawn.forEach((drawn, n) => {
      const score = dot(drawn, seen);
      if (best.length === candidates && score <= best[candidates - 1].score) return;
      let at = best.length;
      while (at > 0 && best[at - 1].score < score) at--;
      best.splice(at, 0, { icon: icons[n], score });
      best.length = Math.min(best.length, candidates);
    });
    return best;
  }

  /** Segunda mirada, con detalle: solo esos, y probando a correrlos un poco. Del mejor al peor. */
  study(board: Board, s: Spot, icons: Icon[]): Match[] {
    const { fine, shifts } = s.w * s.h === 1 ? SINGLE : LARGE;
    const views = shifts.flatMap((dx) => shifts.map((dy) => ({ dx, dy, rgba: board.patch(s.x + dx, s.y + dy, s.w, s.h, fine) })));
    const look = (level: boolean) => {
      const keep = compared(s.w, s.h, fine, level);
      return { keep, seen: views.map((v) => unit(v.rgba, keep)) };
    };
    const plain = look(false);
    const withLevel = icons.some(isUncut) ? look(true) : plain;
    return icons
      .map((icon): Match => {
        const { keep, seen } = isUncut(icon) ? withLevel : plain;
        const drawn = drawOn(icon, fine, s.bg);
        const flat = unit(drawn, keep);
        const scores = seen.map((v) => dot(v, flat));
        const top = scores.indexOf(Math.max(...scores));
        const { dx, dy, rgba } = views[top];
        return { icon, dx, dy, score: standsOut(rgba, drawn, keep, s.bg) < MIN_STANDS_OUT ? 0 : scores[top] };
      })
      .sort((a, b) => b.score - a.score);
  }

  /**
   * Una casilla medio tapada: qué dibujo tiene más partes que se ven tal cual. Solo responde si
   * uno se despega claramente del resto.
   */
  glimpse(board: Board, s: Spot): Icon | undefined {
    const side = SINGLE.rough;
    const keep = compared(1, 1, side, false);
    const views = [0, 0.015].map((d) => board.patch(s.x + d, s.y + d, 1, 1, side));
    const seen = (this.bySize.get("1x1") ?? []).map((icon) => {
      const alpha = shrink(icon, side);
      const drawn = drawOn(icon, side, s.bg);
      const solid = keep.filter((i) => alpha[i + 3] >= 230);
      // Lo que más se distingue del fondo es lo que más dice.
      const weigh = (i: number) => Math.max(...CHANNELS.map((k) => Math.abs(drawn[i + k] - s.bg[k])));
      const total = solid.reduce((t, i) => t + weigh(i), 0);
      const same = views.map((v) => {
        const equal = solid.filter((i) => CHANNELS.every((k) => Math.abs(v[i + k] - drawn[i + k] - 4) < 24));
        // Una parte lisa (el color de un cartel encima) no dice nada, aunque el tono calce.
        return spread(Float32Array.from(equal, (i) => (v[i] + v[i + 1] + v[i + 2]) / 3)) < 10 ? 0 : equal.reduce((t, i) => t + weigh(i), 0);
      });
      return { icon, agreed: Math.max(...same), part: solid.length < 40 ? 0 : Math.max(...same) / total };
    });
    const [first, second] = seen.sort((a, b) => b.part - a.part);
    // Un dibujo muy oscuro coincide con cualquier sombra: además tiene que coincidir en algo que se note.
    const visible = first && first.part > 0.4 && first.agreed > 12 * side ** 2;
    return visible && first.part > 1.45 * (second?.part ?? 0) ? first.icon : undefined;
  }
}

interface Cell {
  row: number;
  col: number;
  bg: Rgb;
}

/** Las casillas con algo encima, y el color de su fondo (azul, rojo si no lo puedes usar o falta identificarlo, verde bajo el mouse). */
function occupied(board: Board): Cell[] {
  const S = ICON_SIZE;
  const cells: Cell[] = [];
  for (let row = 0; row < board.rows; row++) {
    for (let col = 0; col < board.cols; col++) {
      const p = board.patch(col, row, 1, 1, S);
      const ring: number[][] = [[], [], []];
      let colour = 0;
      let light = 0;
      for (let y = 1; y < S - 1; y++) {
        for (let x = 1; x < S - 1; x++) {
          const i = (y * S + x) * 4;
          colour += Math.max(p[i], p[i + 1], p[i + 2]) - Math.min(p[i], p[i + 1], p[i + 2]);
          light += p[i + 1];
          if (x < 3 || y < 3 || x >= S - 3 || y >= S - 3) for (const k of CHANNELS) ring[k].push(p[i + k]);
        }
      }
      const n = (S - 2) ** 2;
      // Una casilla vacía es casi negra y sin color; el fondo de una ocupada ya tiene color.
      if (colour / n > 8 || light / n > 14) cells.push({ row, col, bg: ring.map(median) as Rgb });
    }
  }
  return cells;
}

/**
 * Entre los que calzan casi igual, decide el tono: las esencias, por ejemplo, son el mismo dibujo
 * teñido. Se compara el color promedio en la zona que todos comparten, sin contar lo que es puro brillo.
 */
function settle(board: Board, c: Cell, list: Match[]): { match: Match; doubts: Match[] } {
  const S = ICON_SIZE;
  const close = list.filter((m) => list[0].score - m.score < 0.04);
  if (close.length === 1) return { match: close[0], doubts: [] };
  const zone = [...compared(1, 1, S, close.some((m) => isUncut(m.icon)))].filter((i) => close.every((m) => m.icon.data[i + 3] >= 240));
  const seen = board.patch(c.col + close[0].dx, c.row + close[0].dy, 1, 1, S);
  const toneGap = ({ icon }: Match) => {
    if (zone.length < 40) return 0;
    const diff = CHANNELS.map((k) => zone.reduce((t, i) => t + seen[i + k] - icon.data[i + k], 0) / zone.length);
    const light = (diff[0] + diff[1] + diff[2]) / 3;
    return Math.hypot(...diff.map((d) => d - light));
  };
  const ranked = close.map((m) => ({ m, total: m.score - 0.005 * toneGap(m) })).sort((a, b) => b.total - a.total);
  return { match: ranked[0].m, doubts: ranked.slice(1).filter((r) => ranked[0].total - r.total < 0.006).map((r) => r.m) };
}

/** Cuántos hay. undefined si hay un número escrito y no se alcanza a leer. */
function countOf(board: Board, c: Cell, icon: Icon, number: Float32Array): number | undefined {
  if ((icon.pila ?? 1) <= 1) return 1;
  const count = readCount(number);
  if (count !== undefined) return count;
  // A algunas cosas el juego no les pone número cuando hay una sola: ahí la esquina es puro dibujo.
  const S = ICON_SIZE;
  const seen = board.patch(c.col, c.row, 1, 1, S);
  const drawn = drawOn(icon, S, c.bg);
  let written = 0;
  for (let y = 2; y < S * 0.32; y++) {
    for (let x = 2; x < S * 0.46; x++) {
      const i = (y * S + x) * 4;
      if (CHANNELS.every((k) => seen[i + k] - drawn[i + k] > 80)) written++;
    }
  }
  return written < 5 ? 1 : undefined;
}

interface Chosen {
  cell: Cell;
  icon: Icon;
  score: number;
  doubts: Icon[];
  hidden?: boolean;
}

function readGrid(board: Board, finder: Finder): GridReading {
  const cells = occupied(board);
  const at = new Map(cells.map((c) => [`${c.row},${c.col}`, c]));
  const spot = (c: Cell): Spot => ({ x: c.col, y: c.row, w: 1, h: 1, bg: c.bg });
  const single = new Map<Cell, Match[]>();
  for (const c of cells) {
    const first = finder.glance(board, spot(c));
    if (first.length && first[0].score >= WORTH_A_LOOK) single.set(c, finder.study(board, spot(c), first.map((f) => f.icon)));
  }
  const singleScore = (c: Cell) => single.get(c)?.[0].score ?? 0;

  const taken = new Set<Cell>();
  const chosen: Chosen[] = [];

  // Lo que no calza con un objeto de una casilla puede ser parte de uno más grande.
  const large: { area: Cell[]; spot: Spot; icons: Icon[]; score: number }[] = [];
  for (const { w, h } of finder.largeSizes) {
    for (let row = 0; row + h <= board.rows; row++) {
      for (let col = 0; col + w <= board.cols; col++) {
        const area: Cell[] = [];
        for (let i = 0; i < w * h; i++) {
          const c = at.get(`${row + Math.floor(i / w)},${col + (i % w)}`);
          if (!c || singleScore(c) >= SURE) break;
          area.push(c);
        }
        if (area.length < w * h) continue;
        const s: Spot = { x: col, y: row, w, h, bg: CHANNELS.map((k) => median(area.map((c) => c.bg[k]))) as Rgb };
        const first = finder.glance(board, s);
        if (first[0].score >= WORTH_A_LOOK) large.push({ area, spot: s, icons: first.map((f) => f.icon), score: first[0].score });
      }
    }
  }
  const place = (area: Cell[], list: Match[]) => {
    for (const c of area) taken.add(c);
    const doubts = list.slice(1).filter((m) => list[0].score - m.score < 0.01).map((m) => m.icon);
    chosen.push({ cell: area[0], icon: list[0].icon, score: list[0].score, doubts });
  };
  // Del más parecido al menos: los seguros se quedan con sus casillas y ya no se mira lo que se les encima.
  const maybe: { area: Cell[]; list: Match[] }[] = [];
  for (const l of large.sort((a, b) => b.score - a.score)) {
    if (l.area.some((c) => taken.has(c))) continue;
    const list = finder.study(board, l.spot, l.icons);
    if (list[0].score >= SURE) place(l.area, list);
    else if (list[0].score >= MIN_MATCH_LARGE) maybe.push({ area: l.area, list });
  }
  for (const m of maybe.sort((a, b) => b.list[0].score - a.list[0].score)) {
    // Si por separado calzan mejor, son varios objetos chicos.
    const apart = m.area.every((c) => singleScore(c) > m.list[0].score);
    if (!apart && !m.area.some((c) => taken.has(c))) place(m.area, m.list);
  }

  for (const [cell, list] of single) {
    if (taken.has(cell) || list[0].score < MIN_MATCH) continue;
    taken.add(cell);
    const { match, doubts } = settle(board, cell, list);
    chosen.push({ cell, icon: match.icon, score: match.score, doubts: doubts.map((d) => d.icon) });
  }
  for (const cell of cells) {
    const icon = taken.has(cell) ? undefined : finder.glimpse(board, spot(cell));
    if (!icon) continue;
    taken.add(cell);
    chosen.push({ cell, icon, score: 0, doubts: [], hidden: true });
  }

  const objetos = chosen.map(({ cell, icon, score, doubts, hidden }): Found => {
    const number = board.patch(cell.col, cell.row, 1, 1, NUMBER_SIZE);
    const found: Found = { fila: cell.row + 1, columna: cell.col + 1, icono: info(icon), parecido: Math.round(score * 100) / 100 };
    const count = countOf(board, cell, icon, number);
    if (count !== undefined) found.cantidad = count;
    if (isUncut(icon)) found.nivel = readRoman(number);
    if (cell.bg[0] > 25 && cell.bg[0] > 2 * Math.max(cell.bg[1], cell.bg[2])) found.enRojo = true;
    if (hidden) found.tapado = true;
    if (doubts.length) found.dudas = doubts.map(info);
    return found;
  });
  const order = (a: { fila: number; columna: number }, b: { fila: number; columna: number }) => a.fila - b.fila || a.columna - b.columna;
  return {
    columnas: board.cols,
    filas: board.rows,
    objetos: objetos.sort(order),
    desconocidas: cells.filter((c) => !taken.has(c)).map((c) => ({ fila: c.row + 1, columna: c.col + 1 })),
  };
}

/** Lee todas las cuadrículas de una captura. Vacío si no se ve ninguna. */
export function readStash(img: Image, lib: IconLibrary): GridReading[] {
  const finder = new Finder(lib);
  return findGrids(img).map((g) => readGrid(new Board(img, g), finder));
}
