import { spawn } from "node:child_process";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import { ClientLog } from "../src/clientLog.ts";
import { charmVerdict, flaskStats, flaskVerdict, uncutGemNote } from "../src/consumables.ts";
import { parseItem } from "../src/item.ts";
import { asker, numbers, plain } from "../src/console.ts";
import { clientLogFrom, findClientLog, steamLibraries, styleOf } from "../src/settings.ts";
import { Store } from "../src/store.ts";
import { Tools } from "../src/tools.ts";
import { acquireLock, ItemWatcher } from "../src/watcher.ts";

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "poe2-test-"));
  dirs.push(d);
  return d;
};
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const setup = () => {
  const store = new Store(tmp(), 10);
  const log = new ClientLog("no-existe.txt", "MiHechicera");
  return { store, log, tools: new Tools(store, log) };
};
const L = (body: string) => `2026/12/19 19:30:00 674063906 3ef23181 [INFO Client 9828] ${body}`;
const ring = (name: string, mods: string) => `Clase de objeto: Anillos\nRareza: Raro\n${name}\nAnillo\n--------\n${mods}\n`;

const LIFE = `Clase de objeto: Frascos de vida
Rareza: Mágico
Frasco de vida grandioso compacto del practicante
--------
Recupera 387 (augmented) de vida en 5 segundos
Consume 8 (augmented) de 75 cargas cuando lo usas
--------
Requiere: Nivel 16
`;
const MANA = `Clase de objeto: Frascos de maná
Rareza: Mágico
Frasco de maná grandioso añejo del practicante
--------
Recupera 185 (augmented) de maná en 2,50 segundos
Consume 8 (augmented) de 75 cargas cuando lo usas
--------
Requiere: Nivel 16
--------
Maná recuperado aumentado un 68(61-68)%
Elimina el 15% del maná recuperado de la vida cuando lo usas
`;

test("frascos: compara lo que recuperan, los usos y si quitan vida", () => {
  assert.deepEqual(flaskStats(parseItem(LIFE)), { amount: 387, seconds: 5, uses: 9, lifeCost: 0 });
  assert.deepEqual(flaskStats(parseItem(MANA)), { amount: 185, seconds: 2.5, uses: 9, lifeCost: 15 });
  const gear = { frasco_vida: { item: parseItem(LIFE) }, frasco_mana: { item: parseItem(MANA) } };
  const v = (raw: string, slot: "frasco_vida" | "frasco_mana", level = 31) => flaskVerdict(parseItem(raw), slot, gear, { level });
  assert.equal(v(LIFE, "frasco_vida").verdict, "NO_APLICA");
  assert.equal(v(LIFE.replace("387", "450"), "frasco_vida").verdict, "MEJORA");
  assert.equal(v(LIFE.replace("387", "300"), "frasco_vida").verdict, "DESECHA");
  assert.match(v(LIFE.replace("387", "450").replace("Nivel 16", "Nivel 40"), "frasco_vida").body, /Pide nivel 40/);
  const clean = v(MANA.replace("185", "165").replace(/Elimina.*\n/, ""), "frasco_mana");
  assert.equal(clean.verdict, "REVISA"); // recupera menos, pero no quita vida
  assert.match(clean.body, /no te quita vida/);
});

test("tu propio frasco se reconoce aunque le queden otras cargas", () => {
  const charges = (n: number) => parseItem(LIFE.replace("cuando lo usas\n", `cuando lo usas\nActualmente tiene ${n} cargas\n`));
  const v = flaskVerdict(charges(12), "frasco_vida", { frasco_vida: { item: charges(75) } }, { level: 31 });
  assert.match(v.title, /Ya lo llevas puesto/);
});

const charm = (name: string, effect: string, trigger: string, level = 5) =>
  parseItem(`Clase de objeto: Viales
Rareza: Normal
${name}
--------
Dura 4 segundos
Consume 20 de 40 cargas cuando lo usas
Actualmente tiene 0 cargas
${effect}
--------
Requiere: Nivel ${level}
--------
Nivel de objeto: 25
--------
{ Mod. implícito }
${trigger}
--------
Se usa automáticamente cuando cumples una determinada condición. Solo puede mantener sus cargas mientras está en el cinturón.
`);

test("viales de resistencia: sirven según lo que te falta para el tope", () => {
  const topaz = charm("Vial de topacio", "+25% a la resistencia al rayo", "Se usa cuando recibes daño de rayo de un impacto");
  const v = (rayo: number, level = 31) => charmVerdict(topaz, { level, res: { fuego: 73, hielo: 77, rayo, caos: 0 } })!;
  assert.equal(v(83).verdict, "DESECHA");
  assert.match(v(83).body, /No te sirve: tu resistencia al rayo está en 83% y el tope es 75%/);
  // Sobre el tope por poco: al terminar el acto baja 10% y vuelve a servir. Después de la campaña ya no baja.
  assert.equal(v(77).verdict, "REVISA");
  assert.match(v(77).body, /Hoy casi no te sirve.*Guárdalo/);
  assert.equal(v(77, 70).verdict, "DESECHA");
  assert.match(v(67).body, /Te sirve:.*de 67% a 75%/);
  assert.match(v(20).body, /de 20% a 45%/);
  assert.match(charmVerdict(topaz, {})!.body, /anota tu panel/);
  assert.equal(charmVerdict(parseItem(LIFE), {}), undefined);
});

test("los demás viales: dice qué hacen, si cubren más que uno de resistencia y si ya los puedes usar", () => {
  const freeze = charm("Vial de deshielo", "Otorga inmunidad al congelamiento", "Se usa cuando te congelan", 12);
  const ch = { level: 31, res: { fuego: 73, hielo: 77, rayo: 60, caos: 0 } };
  const v = charmVerdict(freeze, ch)!;
  assert.equal(v.verdict, "REVISA");
  assert.match(v.body, /^Otorga inmunidad al congelamiento\. Se usa cuando te congelan\. Te cubre más que un vial de fuego o hielo/);
  const gold = charm("Vial dorado", "Rareza de los objetos encontrados aumentada un 15%", "Se usa cuando matas a un enemigo raro o único", 50);
  assert.doesNotMatch(charmVerdict(gold, ch)!.body, /Te cubre más/);
  assert.match(charmVerdict(gold, ch)!.body, /pide nivel 50/);
});

test("gemas sin tallar: si ya la puedes usar y cuál de las tuyas sube", () => {
  const gem = (n: number) => parseItem(`Clase de objeto: Gemas de habilidad sin tallar\nRareza: Objetos monetarios\nGema de habilidad sin tallar (nivel ${n})\n--------\nCrea una gema de habilidad\n`);
  const spark = { item: parseItem("Clase de objeto: Gemas de habilidad\nRareza: Gema\nChispa\n--------\nHechizo, Rayo\nNivel: 7\n") };
  assert.match(uncutGemNote(gem(9), [spark], { level: 31 })!.body, /Sube Chispa \(7 → 9, ~\+39% de daño\)/);
  assert.match(uncutGemNote(gem(10), [spark], { level: 31 })!.body, /en el nivel 36/);
  assert.match(uncutGemNote(gem(9), [], { level: 31 })!.body, /tu habilidad principal/);
  const spirit = parseItem("Clase de objeto: Gemas de espíritu sin tallar\nRareza: Objetos monetarios\nGema de espíritu sin tallar (nivel 4)\n--------\nCrea una gema\n");
  assert.match(uncutGemNote(spirit, [], { spirit: { max: 163, used: 40 } })!.body, /123 de espíritu sin usar/);
  assert.equal(uncutGemNote(parseItem(LIFE), [], {}), undefined);
});

test("al cambiar una pieza se ajusta lo anotado del panel", () => {
  const { store, tools } = setup();
  store.addCopied(ring("Viejo", "+20% a la resistencia al rayo\n+9 a la inteligencia\n+30 al espíritu"));
  tools.guardarEquipado(1, "anillo_1");
  tools.anotarPanel({ fuego: 70, hielo: 60, rayo: 75, caos: 0 }, { fue: 22, des: 16, int: 86 }, { max: 163, usado: 40 });
  store.addCopied(ring("Nuevo", "+25% a la resistencia al fuego\n+5 a la fuerza"));
  const said = tools.guardarEquipado(1, "anillo_1");
  assert.match(said, /Ajusté lo anotado de tu panel/);
  const s = store.readStats()!;
  assert.deepEqual(s.resistencias, { fuego: 95, hielo: 60, rayo: 55, caos: 0 });
  assert.deepEqual(s.atributos, { str: 27, dex: 16, int: 77 });
  assert.deepEqual(s.espiritu, { max: 133, usado: 40 });
});

test("al llegar a un acto nuevo descuenta 10% una sola vez", () => {
  const { store, log, tools } = setup();
  log.handleLine(L("[SCENE] Set Source [Acto 2]"));
  tools.anotarPanel({ fuego: 73, hielo: 77, rayo: 83, caos: 0 });
  assert.equal(tools.ajustarPorActo(), undefined);
  log.handleLine(L("[SCENE] Set Source [Acto 1]")); // volver atrás no cambia nada
  assert.equal(tools.ajustarPorActo(), undefined);
  log.handleLine(L("[SCENE] Set Source [Acto 3]"));
  assert.match(tools.ajustarPorActo()!, /Acto 3.*fuego 63%, hielo 67%, rayo 73%/);
  assert.equal(tools.ajustarPorActo(), undefined);
  assert.deepEqual(store.readStats()!.resistencias, { fuego: 63, hielo: 67, rayo: 73, caos: 0 });
});

test("modo guardar: cada pieza copiada va a su espacio, y los anillos y armas llenan los dos", () => {
  const { store, tools } = setup();
  store.addCopied(ring("De antes", "+5 a la vida máxima"));
  tools.guardarEquipado(1, "anillo_1");
  const now = Date.now() + 5;
  const since = store.startCapture(now);
  assert.equal(store.captureSince(now + 60_000), since);
  assert.equal(store.captureSince(now + 11 * 60_000), undefined); // se apaga solo
  while (Date.now() <= now) {} // lo guardado ahora queda después del inicio
  const sword = (name: string) => parseItem(`Clase de objeto: Espadas a una mano\nRareza: Raro\n${name}\nEspada\n--------\nDaño físico: 10-20\nAtaques por segundo: 1.40\n`);
  const save = (raw: string) => tools.guardarPuesto(parseItem(raw), since).slot;
  assert.equal(save(ring("Uno", "+20 a la vida máxima")), "anillo_1"); // reemplaza al de antes
  assert.equal(save(ring("Dos", "+30 a la vida máxima")), "anillo_2");
  assert.equal(save(ring("Uno", "+20 a la vida máxima")), "anillo_1"); // copiado de nuevo: se queda
  assert.equal(save(sword("Izquierda").raw), "arma");
  assert.equal(save(sword("Derecha").raw), "segunda_mano");
  assert.equal(save(LIFE), "frasco_vida");
  assert.match(tools.guardarPuesto(charm("Vial de rubí", "+25% a la resistencia al fuego", "Se usa cuando"), since).text, /no se guardan/);
  assert.equal(save("Clase de objeto: Objetos monetarios apilables\nRareza: Objeto monetario\nOrbe\n--------\nx"), undefined);
  const said = tools.modoGuardar(false);
  assert.match(said, /Guardé: arma \(Izquierda\), segunda mano \(Derecha\), anillo 1 \(Uno\)/);
  assert.match(said, /Sin nada guardado: casco/);
  assert.match(said, /ataques con tu arma \(automático, por tu arma\)/);
  assert.equal(store.captureSince(), undefined);
});

test("perfil: automático por el arma, o el que elijas", () => {
  const { store, tools } = setup();
  assert.equal(styleOf(store.readSettings(), store.gear), undefined);
  assert.match(tools.configurarPerfil({}), /guarda tu arma/);
  store.addCopied("Clase de objeto: Varitas\nRareza: Mágico\nVarita\n--------\n20% más de daño de hechizos");
  tools.guardarEquipado(1);
  assert.match(tools.configurarPerfil({ elemento: "hielo" }), /hechizos de hielo \(automático/);
  assert.match(tools.configurarPerfil({ estilo: "ataques" }), /ataques con tu arma\.$/);
  assert.equal(tools.character().style, "ataques");
  assert.equal(tools.character().element, "hielo"); // lo demás se conserva
});

test("una segunda arma de una mano pregunta dónde va", () => {
  const { store, tools } = setup();
  const sword = (name: string) => `Clase de objeto: Espadas a una mano\nRareza: Raro\n${name}\nEspada\n--------\nDaño físico: 10-20\nAtaques por segundo: 1.40`;
  store.addCopied(sword("Una"));
  tools.guardarEquipado(1);
  store.addCopied(sword("Otra"));
  assert.match(tools.guardarEquipado(1), /reemplaza a arma o si va en segunda_mano/);
  assert.match(tools.guardarEquipado(1, "segunda_mano"), /Guardado en segunda_mano/);
});

test("encuentra el juego en otro disco de Steam o en la carpeta que le digas", () => {
  const steam = tmp();
  const other = tmp();
  fs.mkdirSync(path.join(steam, "steamapps"), { recursive: true });
  fs.writeFileSync(path.join(steam, "steamapps", "libraryfolders.vdf"), `"libraryfolders" { "0" { "path" "${steam.replaceAll("\\", "\\\\")}" } "1" { "path" "${other.replaceAll("\\", "\\\\")}" } }`);
  assert.ok(steamLibraries(steam).includes(other));
  const game = path.join(other, "steamapps", "common", "Path of Exile 2");
  fs.mkdirSync(path.join(game, "logs"), { recursive: true });
  const file = path.join(game, "logs", "Client.txt");
  fs.writeFileSync(file, "x");
  assert.equal(findClientLog(steam), file);
  for (const typed of [file, game, path.join(game, "logs"), `"${game}"`]) assert.equal(clientLogFrom(typed), file);
  assert.equal(clientLogFrom(steam), undefined);
});

test("consola: lee números sueltos, quita el Markdown y no se cuelga si se cierra", async () => {
  assert.deepEqual(numbers("73, 77 83/0", 4), [73, 77, 83, 0]);
  assert.equal(numbers("73 77", 4), undefined);
  assert.equal(numbers("a b c", 3), undefined);
  assert.equal(plain("## Título\n| A | B |\n|---|---|\n| **Chispa** | x, y |\n_nota_"), "Título\n- Chispa: x, y\nnota");
  const input = new PassThrough();
  const ask = asker(createInterface({ input }));
  const warnings: string[] = [];
  const onWarning = (w: Error) => warnings.push(w.name);
  process.on("warning", onWarning);
  for (let i = 0; i < 15; i++) {
    const answer = ask("? ");
    input.write("hola \n");
    assert.equal(await answer, "hola");
  }
  await new Promise((r) => setImmediate(r));
  process.off("warning", onWarning);
  assert.deepEqual(warnings, []); // muchas preguntas no acumulan nada
  const pending = ask("? ");
  input.end();
  assert.equal(await pending, "");
  assert.equal(await ask("? "), "");
});

test("el candado deja vigilar a uno solo y se libera al cerrar", { skip: process.platform !== "win32" }, async () => {
  const name = `\\\\.\\pipe\\poe2-mcp-prueba-${process.pid}`;
  const first = await acquireLock(name);
  assert.ok(first);
  assert.equal(await acquireLock(name), undefined);
  await new Promise((r) => first.close(r));
  const again = await acquireLock(name);
  assert.ok(again);
  again.close();
});

test("el vigilante guarda en modo guardar, da veredictos fuera de él y releva al que se cierra", { skip: process.platform !== "win32" }, async () => {
  const { store, tools } = setup();
  const said: string[] = [];
  let copy: (text: string) => void = () => {};
  const source = { current: async () => undefined, watch: (cb: (t: string) => void) => ((copy = cb), { start() {}, stop() {} }) };
  const lockName = `\\\\.\\pipe\\poe2-mcp-prueba-vigilante-${process.pid}`;
  const watcher = new ItemWatcher({ store, tools, pollMs: 1, mode: "off", log: (m) => said.push(m), lockName, source });
  const spare = new ItemWatcher({ store, tools, pollMs: 1, mode: "off", log: () => {}, lockName, source: { ...source, watch: () => ({ start() {}, stop() {} }) } });
  assert.equal(await watcher.start(), true);
  assert.equal(await spare.start(), false);

  const belt = (name: string, life: number) => `Clase de objeto: Cinturones\nRareza: Raro\n${name}\nCinturón\n--------\n+${life} a la vida máxima`;
  store.startCapture();
  copy(belt("Mío", 40));
  assert.equal(store.gear.cinturon?.item.name, "Mío");
  assert.match(said.at(-1)!, /✔ Mío\nGuardado en cinturón/);
  store.stopCapture();
  copy(belt("Peor", 10));
  assert.match(said.at(-1)!, /DESECHA — Peor/);
  assert.equal(store.gear.cinturon?.item.name, "Mío");
  // Tu misma pieza mejorada se reconoce y se guarda sola.
  copy(belt("Mío", 60));
  assert.match(store.gear.cinturon!.item.raw, /\+60/);
  // Nunca se queda callado: lo que no se compara también responde, y un error también.
  const other = (cls: string, name: string) => `Clase de objeto: ${cls}\nRareza: Normal\n${name}\n--------\nx`;
  copy(other("Objetos monetarios apilables", "Orbe de caos"));
  assert.match(said.at(-1)!, /◆ Orbe de caos\nLeído/);
  copy(other("Mejora", "Runa glacial menor"));
  assert.match(said.at(-1)!, /◆ Runa glacial menor\nVa en un engarce vacío/);
  copy(other("Gemas de habilidad", "Chispa") + "\nNivel: 7");
  assert.match(said.at(-1)!, /◆ Chispa\nLa tienes en nivel 7/);
  copy(other("Algo nuevo", "Cosa rara"));
  assert.match(said.at(-1)!, /◆ Cosa rara\nLeído/);
  copy(other("Viales", "Vial raro"));
  assert.match(said.at(-1)!, /REVISA — Vial raro/);
  const works = tools.veredictoItem;
  tools.veredictoItem = () => {
    throw new Error("prueba");
  };
  copy(belt("Rompe", 1));
  await new Promise((r) => setImmediate(r));
  assert.match(said.at(-1)!, /No pude revisar ese objeto/);
  tools.veredictoItem = works;

  watcher.stop();
  for (let i = 0; i < 50 && !spare.active; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(spare.active, true);
  spare.stop();
});

test("si otro proceso tiene ocupado un archivo guardado, espera en vez de darlo por vacío", { skip: process.platform !== "win32" }, async () => {
  const dir = tmp();
  new Store(dir, 10).addCopied(ring("Bucle de prueba", "x"));
  const lock = `$f = [IO.File]::Open($env:ARCHIVO, 'Open', 'Read', 'None'); 'listo'; Start-Sleep -Milliseconds 300; $f.Close()`;
  const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", lock], { env: { ...process.env, ARCHIVO: path.join(dir, "historial.json") }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve) => p.stdout.once("data", resolve));
  assert.throws(() => fs.readFileSync(path.join(dir, "historial.json")), /EBUSY|EPERM|EACCES/);
  assert.equal(new Store(dir, 10).history.length, 1);
  await new Promise((resolve) => p.once("close", resolve));
});

test("dos procesos guardando a la vez no se botan ni dejan el archivo a medias", async () => {
  const dir = tmp();
  const storeUrl = pathToFileURL(path.resolve("src/store.ts")).href;
  const code = `import { Store } from ${JSON.stringify(storeUrl)};
    const s = new Store(${JSON.stringify(dir)}, 50);
    for (let i = 0; i < 60; i++) s.addCopied("Clase de objeto: Anillos\\nRareza: Raro\\n" + process.argv[1] + i + "\\nAnillo\\n--------\\nx");`;
  const run = (tag: string) =>
    new Promise<number | null>((resolve, reject) => {
      const p = spawn(process.execPath, ["--input-type=module", "-e", code, tag], { stdio: ["ignore", "ignore", "inherit"] });
      p.on("error", reject);
      p.on("close", resolve);
    });
  assert.deepEqual(await Promise.all([run("A"), run("B"), run("C")]), [0, 0, 0]);
  assert.equal(new Store(dir, 50).history.length, 50);
  assert.deepEqual(fs.readdirSync(dir), ["historial.json"]); // sin temporales olvidados
});
