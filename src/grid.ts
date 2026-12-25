/**
 * Encuentra la cuadrícula del alijo o del inventario en una captura, sin importar el tamaño de la
 * ventana ni cómo se recortó. Las líneas de la cuadrícula son finas, apenas más claras que las
 * casillas y están todas a la misma distancia: se buscan series de líneas parejas, verticales y
 * horizontales, y se cruzan.
 */
import type { Image } from "./image.ts";

export interface Grid {
  /** Esquina superior izquierda, en píxeles (con decimales). */
  x: number;
  y: number;
  /** Lado de una casilla, en píxeles. */
  cell: number;
  cols: number;
  rows: number;
}

const MIN_CELL = 20;
const MAX_CELL = 140;
/** Menos líneas seguidas que esto pueden ser casualidad (marcos, la barra de habilidades...). */
const MIN_LINES = 5;

/** Líneas a la misma distancia: posición de la primera, separación y cuántas son. */
interface Axis {
  first: number;
  cell: number;
  count: number;
}

interface Series extends Axis {
  /** Franja (en el otro eje) donde se vio. */
  from: number;
  to: number;
}

interface LineMap {
  /** Posiciones posibles de una línea (ancho para las verticales, alto para las horizontales). */
  across: number;
  along: number;
  sums: Int32Array;
}

/** Suma acumulada, a lo largo de cada línea posible, de los puntos que parecen parte de una línea fina. */
function lineMap(img: Image, vertical: boolean): LineMap {
  const { width, height, data } = img;
  const across = vertical ? width : height;
  const along = vertical ? height : width;
  // Verde: en las casillas ocupadas el fondo es azul o rojo oscuro y ahí la línea sigue destacando.
  const at = (u: number, v: number) => data[(vertical ? v * width + u : u * width + v) * 4 + 1];
  const reach = Math.max(width, height) > 2600 ? 4 : 3;
  const sums = new Int32Array(across * (along + 1));
  for (let u = 0; u < across; u++) {
    const row = u * (along + 1);
    for (let v = 0; v < along; v++) {
      let hit = 0;
      if (u >= reach && u < across - reach) {
        const g = at(u, v);
        if (g >= 16) {
          let left = 255;
          let right = 255;
          for (let r = 1; r <= reach; r++) {
            left = Math.min(left, at(u - r, v));
            right = Math.min(right, at(u + r, v));
          }
          if (g - left >= 14 && g - right >= 14) hit = 1;
        }
      }
      sums[row + v + 1] = sums[row + v] + hit;
    }
  }
  return { across, along, sums };
}

/** Cuántos puntos de la línea u, entre from y to, parecen parte de una línea fina. */
const hits = (map: LineMap, u: number, from: number, to: number) => map.sums[u * (map.along + 1) + to] - map.sums[u * (map.along + 1) + from];

/** Las líneas de una franja: dónde están los puntos que se repiten a lo largo de casi toda ella. */
function peaks(map: LineMap, from: number, to: number): number[] {
  const { across } = map;
  const need = (to - from) * 0.5;
  const value = (u: number) => hits(map, u, from, to);
  const out: number[] = [];
  for (let u = 0; u < across; u++) {
    if (value(u) < need) continue;
    // Una línea puede ocupar dos o tres píxeles: queda en su centro.
    let end = u;
    let sum = 0;
    let weight = 0;
    while (end < across && value(end) >= need && end - u < 5) {
      sum += value(end) * end;
      weight += value(end);
      end++;
    }
    out.push(sum / weight + 0.5);
    u = end;
  }
  return out;
}

/** La serie pareja más larga que se puede armar con esas líneas (se admite que falte alguna). */
function longest(lines: number[]): (Axis & { used: Set<number> }) | undefined {
  let best: (Axis & { used: Set<number> }) | undefined;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const d = lines[j] - lines[i];
      if (d < MIN_CELL) continue;
      if (d > MAX_CELL) break;
      const used = new Set([i, j]);
      let cell = d;
      let last = 1;
      let k = j;
      for (let n = 2, missed = 0; missed < 2; n++) {
        const want = lines[i] + n * cell;
        while (k + 1 < lines.length && lines[k + 1] <= want + 1.6) k++;
        if (Math.abs(lines[k] - want) <= 1.6 && !used.has(k)) {
          used.add(k);
          last = n;
          missed = 0;
          cell = (lines[k] - lines[i]) / n;
        } else missed++;
      }
      const seen = used.size;
      if (seen < MIN_LINES || seen / (last + 1) < 0.75) continue;
      if (!best || seen > best.used.size || (seen === best.used.size && cell < best.cell - 1)) best = { first: lines[i], cell, count: last + 1, used };
    }
  }
  return best;
}

function findSeries(map: LineMap): Series[] {
  const band = 40;
  const out: Series[] = [];
  for (let from = 0; from + band <= map.along; from += band / 2) {
    let lines = peaks(map, from, from + band);
    // Puede haber dos cuadrículas a la vez: alijo a la izquierda e inventario a la derecha.
    for (let n = 0; n < 3; n++) {
      const s = longest(lines);
      if (!s) break;
      out.push({ first: s.first, cell: s.cell, count: s.count, from, to: from + band });
      lines = lines.filter((_, i) => !s.used.has(i));
    }
  }
  return out;
}

/** Junta las series de franjas distintas que son la misma cuadrícula. */
function merge(series: Series[]): Series[] {
  const groups: Series[][] = [];
  for (const s of [...series].sort((a, b) => b.count - a.count)) {
    const g = groups.find(([ref]) => {
      const steps = (s.first - ref.first) / ref.cell;
      const inside = steps > -3 && steps < ref.count + 2;
      return inside && Math.abs(s.cell - ref.cell) < 0.7 && Math.abs(steps - Math.round(steps)) * ref.cell < 2.2;
    });
    if (g) g.push(s);
    else groups.push([s]);
  }
  return groups
    .filter((g) => g.length >= 2)
    .map((g) => {
      const ref = g[0];
      const index = (s: Series) => Math.round((s.first - ref.first) / ref.cell);
      // Un extremo cuenta si se ve en más de una franja: una sola puede ser casualidad.
      const starts = g.map(index).sort((a, b) => a - b);
      const ends = g.map((s) => index(s) + s.count - 1).sort((a, b) => b - a);
      const start = starts[Math.min(1, starts.length - 1)];
      const end = ends[Math.min(1, ends.length - 1)];
      // Recta por mínimos cuadrados con el primer y el último punto de cada serie.
      let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const s of g) {
        for (const [i, p] of [[index(s), s.first], [index(s) + s.count - 1, s.first + s.cell * (s.count - 1)]]) {
          n++;
          sx += i;
          sy += p;
          sxx += i * i;
          sxy += i * p;
        }
      }
      const cell = (n * sxy - sx * sy) / (n * sxx - sx * sx);
      const origin = (sy - cell * sx) / n;
      return {
        first: origin + start * cell,
        cell,
        count: end - start + 1,
        from: Math.min(...g.map((s) => s.from)),
        to: Math.max(...g.map((s) => s.to)),
      };
    });
}

/** Las líneas del otro eje, sabiendo ya cuánto mide la casilla y entre qué bordes mirar. */
function crossing(map: LineMap, from: number, to: number, cell: number, near: [number, number]): Axis | undefined {
  const lines = peaks(map, Math.max(0, Math.round(from)), Math.min(map.along, Math.round(to)));
  let best: Axis | undefined;
  for (const start of lines) {
    let count = 1;
    let last = start;
    for (let n = 1; ; n++) {
      const hit = lines.find((l) => Math.abs(l - (start + n * cell)) <= 1.8);
      // Una línea tapada (por un objeto grande o un cartel) no corta la cuadrícula.
      const next = hit ?? lines.find((l) => Math.abs(l - (start + (n + 1) * cell)) <= 1.8);
      if (next === undefined) break;
      if (hit !== undefined) {
        count = n + 1;
        last = hit;
      }
    }
    if (count < 2 || start > near[1] || last < near[0]) continue;
    if (!best || count > best.count) best = { first: start, count, cell: (last - start) / (count - 1) };
  }
  return best;
}

/** ¿Se ve la línea u entre from y to? Un objeto grande encima la tapa. */
function seen(map: LineMap, u: number, from: number, to: number): boolean {
  const at = Math.round(u - 0.5);
  const a = Math.max(0, Math.round(from));
  const b = Math.min(map.along, Math.round(to));
  return [at - 1, at, at + 1].some((k) => k >= 0 && k < map.across && hits(map, k, a, b) >= (to - from) * 0.45);
}

/**
 * Ajusta cuántas filas (o columnas) tiene. Los bordes no sirven para saberlo, porque el marco es
 * distinto en cada ventana: una fila existe si las líneas verticales la cruzan.
 */
function fitCount(cross: LineMap, axis: Axis, lines: Axis): Axis {
  const crossed = (n: number) => {
    const from = axis.first + n * axis.cell;
    const to = from + axis.cell;
    if (from < -2 || to > cross.along + 2) return false;
    let count = 0;
    for (let k = 0; k < lines.count; k++) if (seen(cross, lines.first + k * lines.cell, from, to)) count++;
    return count >= Math.max(1, lines.count * 0.25);
  };
  let start = 0;
  let end = axis.count - 2;
  while (start < end && !crossed(start)) start++;
  while (end > start && !crossed(end)) end--;
  while (crossed(start - 1)) start--;
  while (crossed(end + 1)) end++;
  return { first: axis.first + start * axis.cell, cell: axis.cell, count: end - start + 2 };
}

/**
 * Qué parte de los tramos de línea se ve. De una cuadrícula de verdad se ve casi todo, salvo lo que
 * tapa un objeto grande o un cartel. `halves` es lo mismo, pero contando línea por medio: si una de
 * las mitades no se ve nunca, la casilla real mide el doble.
 */
function visibility(v: LineMap, h: LineMap, g: Grid): { all: number; halves: number } {
  const tally = (map: LineMap, first: number, lines: number, start: number, steps: number) => {
    const shown = [0, 0];
    const total = [0, 0];
    for (let k = 1; k < lines; k++) {
      for (let n = 0; n < steps; n++) {
        total[k % 2]++;
        if (seen(map, first + k * g.cell, start + n * g.cell, start + (n + 1) * g.cell)) shown[k % 2]++;
      }
    }
    const rate = [0, 1].map((p) => (total[p] ? shown[p] / total[p] : 1));
    return { shown: shown[0] + shown[1], total: total[0] + total[1], worst: Math.min(...rate) };
  };
  const a = tally(v, g.x, g.cols, g.y, g.rows);
  const b = tally(h, g.y, g.rows, g.x, g.cols);
  return { all: (a.shown + b.shown) / Math.max(1, a.total + b.total), halves: (a.worst + b.worst) / 2 };
}

const area = (g: Grid) => g.cols * g.rows * g.cell ** 2;

/** Superficie que comparten dos cuadrículas, en píxeles. */
function overlap(a: Grid, b: Grid): number {
  const w = Math.min(a.x + a.cols * a.cell, b.x + b.cols * b.cell) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.rows * a.cell, b.y + b.rows * b.cell) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Las cuadrículas de la captura (alijo, inventario, vendedor...), de izquierda a derecha. */
export function findGrids(img: Image): Grid[] {
  const v = lineMap(img, true);
  const h = lineMap(img, false);
  const end = (s: Axis) => s.first + s.cell * (s.count - 1);
  const found: (Grid & { shown: number })[] = [];
  const add = (cols: Axis, rows: Axis, cell: number) => {
    let c: Axis = { ...cols, cell };
    let r: Axis = { ...rows, cell };
    // Dos vueltas: con las columnas bien contadas, las filas quedan mejor, y al revés.
    for (let i = 0; i < 2; i++) {
      c = fitCount(h, c, r);
      r = fitCount(v, r, c);
    }
    const g = { x: c.first, y: r.first, cell, cols: c.count - 1, rows: r.count - 1 };
    // Ninguna es más alta que ancha: lo que sobre abajo es otra parte de la pantalla.
    if (g.cols === 12 || g.cols === 24) g.rows = Math.min(g.rows, g.cols);
    // Con menos casillas que esto es la barra de habilidades u otra fila de botones.
    if (g.cols * g.rows < 12) return;
    const { all, halves } = visibility(v, h, g);
    // Si también hay líneas al medio de las casillas, es una textura (alfombra, toldo) o la casilla real mide la mitad.
    const between = visibility(v, h, { ...g, x: g.x + cell / 2, y: g.y + cell / 2 }).all;
    if (all >= 0.35 && halves >= 0.25 && between <= 0.2) found.push({ ...g, shown: all });
  };
  for (const s of merge(findSeries(v))) {
    const rows = crossing(h, s.first, end(s), s.cell, [s.from, s.to]);
    if (rows) add(s, rows, s.cell);
  }
  for (const s of merge(findSeries(h))) {
    const cols = crossing(v, s.first, end(s), s.cell, [s.from, s.to]);
    if (cols) add(cols, s, s.cell);
  }
  // La misma puede salir por los dos lados: queda la más grande y mejor calzada.
  const kept: Grid[] = [];
  for (const { shown, ...g } of found.sort((a, b) => area(b) * b.shown - area(a) * a.shown)) if (!kept.some((k) => overlap(g, k) > 0)) kept.push(g);
  return kept.sort((a, b) => a.x - b.x);
}
