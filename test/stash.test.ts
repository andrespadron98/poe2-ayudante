import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ClientLog } from "../src/clientLog.ts";
import { findGrids } from "../src/grid.ts";
import { ICON_SIZE, loadIcons, saveIcons, thumbnail, type IconLibrary } from "../src/icons.ts";
import { readImages, resample, type Image } from "../src/image.ts";
import { NUMBER_SIZE, readCount, readRoman } from "../src/numbers.ts";
import { readStash, type GridReading } from "../src/stash.ts";
import { describeGrid, gridKind, nameOf } from "../src/stashText.ts";
import { Store } from "../src/store.ts";
import { Tools } from "../src/tools.ts";
import { icon, library, png, random, screenshot, shapes, type Placed } from "./captura.ts";

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "poe2-test-"));
  dirs.push(d);
  return d;
};
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const lib: IconLibrary = { version: "prueba", icons: library() };
const names = (g: GridReading) => g.objetos.map((o) => `${o.fila},${o.columna} ${o.icono.nombres[0].es}`);

test("lee los números de la esquina en cualquier tamaño de ventana", () => {
  for (const cell of [44, 48.3, 57.3, 65.2, 90]) {
    const counts = Array.from({ length: 60 }, (_, i) => (i < 50 ? i + 1 : (i - 47) * 111));
    const items = counts.map((count, i): Placed => ({ row: Math.floor(i / 12) + 1, col: (i % 12) + 1, icon: shapes.diamond, count }));
    const img = screenshot(cell, 12, 5, items);
    const [g] = findGrids(img);
    const read = items.map((p) => readCount(resample(img, g.x + (p.col - 1) * g.cell, g.y + (p.row - 1) * g.cell, g.x + p.col * g.cell, g.y + p.row * g.cell, NUMBER_SIZE, NUMBER_SIZE)));
    assert.deepEqual(read, counts, `casillas de ${cell} px`);
  }
});

test("lee el nivel de las gemas sin tallar, del I al XX", () => {
  const levels = Array.from({ length: 20 }, (_, i) => i + 1);
  for (const cell of [48.3, 65.2]) {
    const items = levels.map((level, i): Placed => ({ row: Math.floor(i / 12) + 1, col: (i % 12) + 1, icon: shapes.gem, level }));
    const img = screenshot(cell, 12, 5, items);
    const [g] = findGrids(img);
    const read = items.map((p) => readRoman(resample(img, g.x + (p.col - 1) * g.cell, g.y + (p.row - 1) * g.cell, g.x + p.col * g.cell, g.y + p.row * g.cell, NUMBER_SIZE, NUMBER_SIZE)));
    assert.deepEqual(read, levels, `casillas de ${cell} px`);
  }
});

test("no inventa números donde no hay", () => {
  const blank = new Float32Array(NUMBER_SIZE ** 2 * 4);
  assert.equal(readCount(blank), undefined);
  assert.equal(readRoman(blank), undefined);
  const next = random(11);
  for (let i = 0; i < 40; i++) {
    const noise = Float32Array.from({ length: NUMBER_SIZE ** 2 * 4 }, () => next() * 200);
    assert.equal(readCount(noise), undefined);
    assert.equal(readRoman(noise), undefined);
  }
});

test("encuentra la cuadrícula en su lugar, y no la ve donde no hay", () => {
  for (const [cell, cols, rows] of [[48.3, 12, 5], [57.3, 12, 12], [65.2, 12, 12], [30.5, 24, 24]]) {
    const [g, ...more] = findGrids(screenshot(cell, cols, rows, [{ row: 2, col: 3, icon: shapes.disc, count: 4 }]));
    assert.equal(more.length, 0);
    assert.deepEqual([g.cols, g.rows], [cols, rows]);
    assert.ok(Math.abs(g.cell - cell) < 0.15 && Math.abs(g.x - 37.4) < 1.5 && Math.abs(g.y - 21.7) < 1.5, JSON.stringify(g));
  }
  const next = random(5);
  const noise: Image = { width: 640, height: 400, data: Uint8Array.from({ length: 640 * 400 * 4 }, () => next() * 90) };
  assert.deepEqual(findGrids(noise), []);
});

test("reconoce objetos de una y de varias casillas, con sus cantidades", () => {
  const items: Placed[] = [
    { row: 1, col: 1, icon: shapes.disc, count: 27 },
    { row: 1, col: 2, icon: shapes.diamond, count: 3 },
    { row: 1, col: 4, icon: shapes.hoop, red: true },
    { row: 1, col: 6, icon: shapes.staff },
    { row: 1, col: 8, icon: shapes.helmet },
    { row: 1, col: 10, icon: shapes.helmet, red: true },
    { row: 3, col: 1, icon: shapes.cross, count: 5 },
    { row: 3, col: 12, icon: shapes.gem, level: 6 },
    { row: 5, col: 1, icon: shapes.disc, count: 30 },
    { row: 5, col: 2, icon: shapes.diamond },
  ];
  for (const cell of [48.3, 57.3, 65.2]) {
    const [g, ...more] = readStash(screenshot(cell, 12, 5, items), lib);
    assert.equal(more.length, 0);
    const want = [...items].sort((a, b) => a.row - b.row || a.col - b.col);
    assert.deepEqual(names(g), want.map((p) => `${p.row},${p.col} ${p.icon.nombres[0].es}`), `casillas de ${cell} px`);
    assert.deepEqual(g.objetos.map((o) => o.cantidad), want.map((p) => p.count ?? 1));
    assert.deepEqual(g.objetos.map((o) => o.nivel), want.map((p) => p.level));
    assert.deepEqual(g.objetos.map((o) => o.enRojo ?? false), want.map((p) => p.red ?? false));
    assert.deepEqual(g.desconocidas, []);
    assert.ok(g.objetos.every((o) => o.parecido > 0.85 && !o.dudas), JSON.stringify(g.objetos.map((o) => o.parecido)));
  }
});

test("una tienda llena de piezas de 2x2 no se confunde con casillas del doble", () => {
  const items = Array.from({ length: 30 }, (_, i): Placed => ({ row: Math.floor(i / 6) * 2 + 1, col: (i % 6) * 2 + 1, icon: i % 3 ? shapes.boots : shapes.helmet }));
  const [g] = readStash(screenshot(65.2, 12, 11, items), lib);
  assert.deepEqual([g.columnas, g.filas, g.objetos.length], [12, 11, 30]);
  assert.deepEqual(names(g), items.map((p) => `${p.row},${p.col} ${p.icon.nombres[0].es}`));
});

test("distingue por el tono dos objetos que son el mismo dibujo teñido", () => {
  const items: Placed[] = [
    { row: 1, col: 1, icon: shapes.pink, count: 1 },
    { row: 1, col: 2, icon: shapes.brown, count: 1 },
    { row: 4, col: 7, icon: shapes.brown, count: 12 },
  ];
  for (const cell of [48.3, 65.2]) {
    const [g] = readStash(screenshot(cell, 12, 5, items), lib);
    assert.deepEqual(names(g), ["1,1 Cristal rosado", "1,2 Cristal café", "4,7 Cristal café"], `casillas de ${cell} px`);
  }
});

test("lo medio tapado se marca, y lo que no está en la base queda sin reconocer", () => {
  const stranger = icon("Nadie lo conoce", (u, v) => (Math.sin(u * 30) * Math.sin(v * 9) > 0 ? [250 * v, 40, 250 * u] : undefined));
  const [g] = readStash(
    screenshot(65.2, 12, 5, [
      { row: 2, col: 1, icon: shapes.disc, count: 34, covered: 0.4 },
      { row: 2, col: 3, icon: shapes.disc, count: 34, covered: 0.95 },
      { row: 2, col: 5, icon: stranger },
      { row: 2, col: 7, icon: shapes.cross, count: 2 },
    ]),
    lib,
  );
  assert.deepEqual(names(g), ["2,1 Disco", "2,7 Cruz"]);
  assert.deepEqual(g.objetos.map((o) => o.tapado), [true, undefined]);
  assert.deepEqual(g.desconocidas, [{ fila: 2, columna: 3 }, { fila: 2, columna: 5 }]);
});

test("la biblioteca se guarda y se vuelve a leer igual", () => {
  const dir = tmp();
  assert.equal(loadIcons(dir), undefined);
  saveIcons(dir, lib);
  const back = loadIcons(dir)!;
  assert.equal(back.version, "prueba");
  assert.equal(back.icons.length, lib.icons.length);
  back.icons.forEach((i, n) => {
    assert.deepEqual(i.nombres, lib.icons[n].nombres);
    assert.ok(Buffer.from(i.data).equals(Buffer.from(lib.icons[n].data)));
  });
});

test("la miniatura descuenta el borde que sobresale del dibujo", () => {
  // Un dibujo de 1x2 casillas (104 píxeles cada una, más 2 de borde por lado) con la primera casilla blanca.
  const img: Image = { width: 108, height: 212, data: new Uint8Array(108 * 212 * 4) };
  for (let y = 2; y < 106; y++) for (let x = 2; x < 106; x++) img.data.fill(255, (y * 108 + x) * 4, (y * 108 + x) * 4 + 4);
  const t = thumbnail(img, 1, 2);
  assert.equal(t.length, ICON_SIZE * ICON_SIZE * 2 * 4);
  assert.ok(t.subarray(0, ICON_SIZE * ICON_SIZE * 4).every((v) => v === 255));
  assert.ok(t.subarray(ICON_SIZE * ICON_SIZE * 4).every((v) => v === 0));
});

test("abre imágenes con lo que trae Windows", { skip: process.platform !== "win32" }, async () => {
  const dir = tmp();
  const img: Image = { width: 3, height: 2, data: Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 10, 20, 30, 255, 200, 100, 50, 128, 0, 0, 0, 0]) };
  const good = path.join(dir, "año ñandú.png");
  const bad = path.join(dir, "rota.png");
  fs.writeFileSync(good, png(img));
  fs.writeFileSync(bad, "esto no es una imagen");
  const [a, b, c, d] = await readImages([good, bad, path.join(dir, "no-existe.png"), good]);
  assert.deepEqual([a!.width, a!.height], [3, 2]);
  assert.deepEqual([...a!.data.subarray(0, 20)], [...img.data.subarray(0, 20)]);
  assert.equal(a!.data[23], 0);
  assert.equal(b, undefined);
  assert.equal(c, undefined);
  assert.deepEqual(d, a);
});

test("los nombres que comparten dibujo se dicen según tu nivel", () => {
  const orb = icon("Orbe", () => undefined, {
    nombres: [
      { es: "Orbe", en: "Orb", desde: 1 },
      { es: "Orbe superior", en: "Greater Orb", desde: 46 },
      { es: "Orbe perfecto", en: "Perfect Orb", desde: 72 },
    ],
  });
  assert.equal(nameOf(orb, 33), "Orbe");
  assert.equal(nameOf(orb, 50), "Orbe (o superior: el dibujo es el mismo)");
  assert.equal(nameOf(orb), "Orbe (o superior, o perfecto: el dibujo es el mismo)");
  const helm = icon("Yelmo", () => undefined, { nombres: [{ es: "Yelmo", en: "Helm", desde: 1 }, { es: "Yelmo forjado con runas", en: "Runeforged Helm", desde: 1 }], unico: true });
  assert.equal(nameOf(helm), "Yelmo (único)");
});

test("la lista junta lo repetido, separa lo dudoso y dice dónde está", () => {
  const at = (fila: number, columna: number, i: typeof shapes.disc, more = {}) => ({ fila, columna, icono: i, parecido: 0.95, cantidad: 1, ...more });
  const g: GridReading = {
    columnas: 12,
    filas: 12,
    objetos: [
      at(1, 1, shapes.disc, { cantidad: 27 }),
      at(1, 2, shapes.disc, { cantidad: 30 }),
      at(1, 3, shapes.disc, { cantidad: 3, tapado: true }),
      at(2, 1, shapes.diamond, { cantidad: undefined }),
      at(2, 2, shapes.pink, { dudas: [shapes.brown] }),
      at(3, 1, shapes.gem, { nivel: 2 }),
      at(3, 2, shapes.gem, { nivel: 6 }),
      at(3, 3, shapes.gem, { nivel: 2 }),
      at(4, 1, shapes.hoop, { enRojo: true }),
      at(5, 1, shapes.helmet),
    ],
    desconocidas: [{ fila: 9, columna: 9 }],
  };
  const text = describeGrid(g);
  for (const part of [
    "**Pestaña del alijo** (10 casillas con objetos)",
    "Orbes y materiales:\n",
    "- Disco: 57 (fila 1 col 1: 27, fila 1 col 2: 30). Da vueltas",
    "- Disco: 3 (fila 1 col 3) [algo lo tapa en parte: el número puede estar cortado]",
    "- Rombo: no pude leer cuántos (fila 2 col 1)",
    "- Cristal rosado: 1 (fila 2 col 2) [se parece mucho a Cristal café]",
    "- Gema sin tallar, nivel 2: 2 (fila 3 col 1, fila 3 col 3)",
    "- Gema sin tallar, nivel 6: 1 (fila 3 col 2)",
    "- Aro: 1 (fila 4 col 1) [en rojo: sin identificar, o tu personaje todavía no lo puede usar]",
    "Equipo:\n- Casco inventado: 1 (fila 5 col 1)",
    "Sin reconocer: fila 9 col 9",
  ]) {
    assert.ok(text.includes(part), `falta «${part}» en:\n${text}`);
  }
  assert.equal(describeGrid({ columnas: 12, filas: 5, objetos: [], desconocidas: [] }), "**Bolsa:** vacía.");
  assert.match(describeGrid({ columnas: 14, filas: 1, objetos: [], desconocidas: [{ fila: 1, columna: 2 }] }), /^\*\*Cuadrícula de 14×1 casillas:\*\* no reconocí nada\. Sin reconocer: fila 1 col 2/);
  assert.equal(gridKind({ columnas: 24, filas: 24 }), "alijo");
  assert.equal(gridKind({ columnas: 12, filas: 11 }), undefined);
});

test("la herramienta lee una captura, la guarda y la recuerda", { skip: process.platform !== "win32" }, async () => {
  const dir = tmp();
  const store = new Store(dir, 10);
  const paths = { clientLog: "no-existe.txt", buildDirs: [], treeFile: "no-existe.json", iconsDir: dir };
  const tools = new Tools(store, new ClientLog("no-existe.txt"), undefined, paths);
  const file = path.join(dir, "captura.png");
  assert.match(await tools.leerCaptura(), /Todavía no he leído ninguna captura/);
  assert.match(await tools.leerCaptura(file), /No encuentro la imagen/);
  fs.writeFileSync(file, png(screenshot(57.3, 12, 5, [{ row: 1, col: 1, icon: shapes.disc, count: 27 }, { row: 2, col: 5, icon: shapes.helmet }])));
  assert.match(await tools.leerCaptura(file), /npm run iconos/);

  saveIcons(dir, lib);
  const read = await tools.leerCaptura(`"${file}"`);
  assert.match(read, /\*\*Bolsa\*\*/);
  assert.match(read, /- Disco: 27 \(fila 1 col 1\)/);
  assert.match(read, /Casco inventado: 1 \(fila 2 col 5\)[^]*Ctrl\+C sobre la pieza/);
  assert.match(await tools.leerCaptura(), /\*\*Bolsa, según la captura del [^]*- Disco: 27/);

  const tab = path.join(dir, "alijo.png");
  for (const [name, count] of [["1", 5], ["2", 9]] as const) {
    fs.writeFileSync(tab, png(screenshot(57.3, 12, 12, [{ row: 3, col: 3, icon: shapes.cross, count }])));
    await tools.leerCaptura(tab, name);
  }
  const saved = await tools.leerCaptura();
  assert.match(saved, /Pestaña 1 del alijo, según[^]*Cruz: 5[^]*Pestaña 2 del alijo, según[^]*Cruz: 9/);

  fs.writeFileSync(tab, "no es una imagen");
  assert.match(await tools.leerCaptura(tab), /No pude abrir esa imagen/);
  fs.writeFileSync(tab, png({ width: 300, height: 200, data: new Uint8Array(300 * 200 * 4).fill(90) }));
  assert.match(await tools.leerCaptura(tab), /No veo casillas/);
});
