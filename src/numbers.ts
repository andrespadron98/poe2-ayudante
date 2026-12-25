/**
 * Lee lo que el juego escribe sobre una casilla: cuántos hay (arriba a la izquierda) y el nivel de
 * las gemas sin tallar (abajo a la derecha, en números romanos).
 *
 * La letra siempre va en el mismo lugar y con el mismo tamaño respecto de la casilla, así que basta
 * con comparar contra un molde de cada número. Los moldes son dibujos de 64 píxeles por casilla.
 */

/** Píxeles por casilla con que se dibujaron los moldes. La casilla debe llegar con este tamaño. */
export const NUMBER_SIZE = 64;

/** A qué altura de la casilla empieza cada renglón de moldes. */
export const DIGITS_TOP = 4;
const DIGITS = `
|           |       |          |          |            |         |          |         |           |           |
|           |       |          |          |            |         |  .:=**+: |         |  :----:.  |           |
|   .:::.   |       |          |          |      .:.   |         |  -#%#+**:|         |  =+***=:  |           |
| .:=#%%+:. |  .==: | .-+*+=.  | .+%%%=   |     .*%=   | :-----: | .*%+: .-:|:=======.|  %*-.*#+  |   :+**=.  |
| :##++#@#- |.=#@%= | :%#*#%+. |.*@#+#@+  |    .=@%+   |.*%%%%#= | =@*:     |.*@@@@@%:|.=@+: -*+. |  -##*#%+. |
|.+%=  :#@= |:*#%@= | -%=.=%%- |.+#- -@#- |    -%%%+   |.#%====: |.+@=.:::- | :*###@%:|.-@*=.=+=  | :##-.=%%: |
|:%#:   =@*.|.:-#@= | .:. -%%= |     -%#: |   .*#*%+   |.#*      |:%@*+##+::| ..::+@+.| .%#*-+=-  | =%*. .*@+.|
|-%+    -%#:|  :#@= |     -%%- |    :#%=  |   -#=*@+   |:#*:.    |-%%*=+#@+:|     *%: |  :#@@*:   | +@=   +@#.|
|-@+    -%#:|  :#@= |     -%+. |   :#%+.  |  .#*.*@+   |:%%#*=:  |-%%-  =%%-|   .-%+. |  -*%%@+-  | +@*.  +@#:|
|-@+    -%#:|  :#@= |    :*%-  |   :*%@+. |  =%:.*@+   |.-=+%@*. |-%%=  -%@=|   .*@-  | .+==+%#+. | +@%:  +@#:|
|-@#.   -%*.|  :#@= |    -%+.  |     -@@= | .%#:-*@*::-|   .=@%= |-%@=  :#@-|  :-%#:  |.-#-.:#%#- | -@#@++#@#:|
|-%%=   =%= |  :#@= |   -#+.   |     :#@= | =@%##%@%*=-|    :%@+ |:#@+  -#%-|  .+@=.  |:*#:  :*#+ |  -#%%**@*.|
|.*@*: :**: |  :#@= |  :#+.    |     :#@= | -++++%@#=:.|    :%@+ |.+@#: =%+:|  :#%:   |:*#-. -##= |   ....*@+.|
| :%%*=*#-  |  :#@= | :##+==++:|     =%#- |     .*@+   |    :%@+ | .*%#+#*: | .=@+.   |.=%+=-**+. |      :%%: |
| .-+#*+-.  |  :#@+ |:*@@@@@@*:| ..:=#%-  |     .*@+   |   .+@#: |  .+**+:  |  *%-    |..***+*+:  |      +@*. |
|   .::.    |   ... |  ......  |.+*#%#-   |     .*%+   |.-=*%#:  |   .:::-  | -%+-    |   :-+     | =#*+#@%:  |
|           |       |          |.=++=:    |      :-:   |.*##*:   |          | +#--    |     .     |  =#%%*:   |
|           |       |          |          |            |.--:.    |          | ...     |           |           |`;

export const ROMAN_TOP = 41;
const ROMAN_LETTERS = "IVX";
const ROMAN = `
|     |             |             |
|     |             |             |
| +@# | .*@%.    @@ | .:-:   .--: |
| .@# |   #@.    %% | .*%#:  :%## |
| .@# |   *@*. : @* |  -#%+  :@++ |
| .@# |   =%%.  +@  |  .+%%-.*#:. |
| .@# |    #@.  %#  |   :#@#+%=   |
| .@# |    *@*.=@=  |   .=%@%+.   |
| .@# |    -%%.#%   |    :#@%:    |
| .@# |     #@=%+   |    :#%%=    |
| .@# |    .+@#%    |   :+#*%#:   |
| .@# |     -%@*    |  .=#+:#@+.  |
| .@# |      @@     |  :**: +@%=. |
| .#+ |      %#     |.:+*-  :*@#: |
|     |      --     |.:==.   :*+: |
|     |             |             |`;

export interface Glyph {
  /** 0-9 en cada píxel, por filas. */
  ink: Float32Array;
  width: number;
  height: number;
  mean: number;
  /** Raíz de la suma de cuadrados respecto del promedio: para la correlación. */
  norm: number;
}

function glyphs(drawing: string): Glyph[] {
  const rows = drawing.trim().split("\n").map((l) => l.split("|").slice(1, -1));
  return rows[0].map((_, n) => {
    const lines = rows.map((r) => r[n]);
    const width = lines[0].length;
    const ink = Float32Array.from(lines.join(""), (c) => " .:-=+*#%@".indexOf(c));
    const mean = ink.reduce((a, b) => a + b, 0) / ink.length;
    return { ink, width, height: lines.length, mean, norm: Math.sqrt(ink.reduce((a, b) => a + (b - mean) ** 2, 0)) };
  });
}

/** Los moldes del 0 al 9, y los de I, V y X. */
export const digits = glyphs(DIGITS);
export const roman = glyphs(ROMAN);

/** Lo blanca que es cada parte: la letra es blanca y los dibujos casi nunca lo son. */
function whiteness(cell: Float32Array): Float32Array {
  return Float32Array.from({ length: NUMBER_SIZE ** 2 }, (_, i) => Math.min(cell[i * 4], cell[i * 4 + 1], cell[i * 4 + 2]));
}

interface Hit {
  glyph: number;
  x: number;
  y: number;
  /** Parecido con el molde, de -1 a 1. */
  score: number;
  /** Cuánto más clara es la letra que lo que la rodea (0-255). */
  contrast: number;
}

function compare(white: Float32Array, g: Glyph, x: number, y: number): { score: number; contrast: number } {
  let s = 0, ss = 0, sg = 0;
  for (let v = 0; v < g.height; v++) {
    for (let u = 0; u < g.width; u++) {
      const inside = x + u >= 0 && x + u < NUMBER_SIZE && y + v >= 0 && y + v < NUMBER_SIZE;
      const a = inside ? white[(y + v) * NUMBER_SIZE + x + u] : 0;
      s += a;
      ss += a * a;
      sg += a * (g.ink[v * g.width + u] - g.mean);
    }
  }
  const variance = ss - (s * s) / g.ink.length;
  return { score: variance > 1 ? sg / (Math.sqrt(variance) * g.norm) : 0, contrast: (sg / g.norm ** 2) * 9 };
}

function best(white: Float32Array, set: Glyph[], top: number, xs: (g: Glyph) => number[]): Hit | undefined {
  let hit: Hit | undefined;
  set.forEach((g, glyph) => {
    for (const x of xs(g)) {
      for (const y of [top - 1, top, top + 1]) {
        const c = compare(white, g, x, y);
        if (!hit || c.score > hit.score) hit = { glyph, x, y, ...c };
      }
    }
  });
  return hit;
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** Bajo esto no es un número. */
const MIN_SCORE = 0.65;
const MIN_CONTRAST = 60;

/** Cuántos hay, según el número de arriba a la izquierda. undefined si no hay número o no se lee. */
export function readCount(cell: Float32Array): number | undefined {
  const white = whiteness(cell);
  let text = "";
  let previous: Hit | undefined;
  while (text.length < 4) {
    // El molde trae un píxel de borde por lado: el siguiente puede partir un poco antes de donde termina el anterior.
    const from: number[] = previous ? range(previous.x + digits[previous.glyph].width - 3, previous.x + digits[previous.glyph].width + 1) : range(5, 10);
    const hit = best(white, digits, previous?.y ?? DIGITS_TOP, () => from);
    if (!hit || hit.score < MIN_SCORE || hit.contrast < (previous ? Math.max(MIN_CONTRAST, previous.contrast * 0.4) : MIN_CONTRAST)) break;
    text += hit.glyph;
    previous = hit;
  }
  return text && !text.startsWith("0") ? Number(text) : undefined;
}

const ROMAN_VALUES = new Map<string, number>();
["", "X"].forEach((ten, i) => ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"].forEach((one, j) => ROMAN_VALUES.set(ten + one, i * 10 + j)));
ROMAN_VALUES.set("XX", 20);
ROMAN_VALUES.delete("");

/** El nivel en números romanos de abajo a la derecha (gemas sin tallar). */
export function readRoman(cell: Float32Array): number | undefined {
  const white = whiteness(cell);
  let text = "";
  let previous: Hit | undefined;
  // Está pegado a la derecha: se lee de derecha a izquierda.
  while (text.length < 5) {
    const last: Hit | undefined = previous;
    const hit = best(white, roman, last?.y ?? ROMAN_TOP, (g) => (last ? range(last.x - g.width - 1, last.x - g.width + 3) : range(NUMBER_SIZE - g.width - 8, NUMBER_SIZE - g.width - 2)));
    if (!hit || hit.score < MIN_SCORE || hit.contrast < (last ? Math.max(MIN_CONTRAST, last.contrast * 0.4) : MIN_CONTRAST)) break;
    text = ROMAN_LETTERS[hit.glyph] + text;
    previous = hit;
  }
  return ROMAN_VALUES.get(text);
}
