/**
 * Primera configuración en un PC nuevo: encuentra el juego, prepara la conexión con Claude, baja el
 * árbol de pasivas y pregunta lo que falta. Se puede correr de nuevo para cambiar algo; todo lo que
 * guarda es local (data/ y .mcp.json) y no va al repositorio.
 *
 * Uso: doble clic en instalar.cmd, o `npm run instalar`.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { ClientLog } from "../src/clientLog.ts";
import { config, root, toolPaths, treeFile } from "../src/config.ts";
import { loadIcons } from "../src/icons.ts";
import { askElement, askGear, asker, askPanel } from "../src/console.ts";
import { findNewestBuild } from "../src/build.ts";
import { clientLogFrom, findClientLog, styleOf } from "../src/settings.ts";
import { Store } from "../src/store.ts";
import { Tools } from "../src/tools.ts";
import { ItemWatcher } from "../src/watcher.ts";

const store = new Store(config.dataDir, config.historySize);
const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = asker(rl);
const yes = async (question: string) => !/^n/i.test(await ask(`${question} [S/n]: `));
const step = (n: number, title: string) => console.log(`\n[${n}/5] ${title}`);

console.log("Configuración de PoE2 Ayudante. Enter acepta lo que está entre corchetes.");

// 1. El log del juego
step(1, "Path of Exile 2");
let clientLogFile = fs.existsSync(config.clientLog) ? config.clientLog : findClientLog();
for (let i = 0; !clientLogFile && i < 3; i++) {
  const typed = await ask("No encontré el juego. Pega la carpeta donde está instalado (o Enter para saltarlo): ");
  if (!typed) break;
  clientLogFile = clientLogFrom(typed);
  if (!clientLogFile) console.log("  Ahí no hay un logs\\Client.txt. Abre el juego una vez para que lo cree.");
}
if (clientLogFile) {
  console.log(`Encontrado: ${clientLogFile}`);
  if (clientLogFile !== findClientLog()) store.saveSettings({ clientLog: clientLogFile });
} else {
  console.log("Sigo sin el log: el aviso al copiar funciona igual, pero no sabré tu nivel ni tus pasivas.");
}
const readLog = (name?: string) => {
  const log = new ClientLog(clientLogFile ?? config.clientLog, name);
  log.start(config.bootstrapBytes, 60_000);
  return log;
};
let clientLog = readLog(config.characterName);
if (clientLogFile) {
  const { character, className, level } = clientLog.state;
  const typed = await ask(
    character ? `Tu personaje es ${character}${className ? ` (${className})` : ""}, nivel ${level ?? "?"}. Enter si es ese, o escribe el nombre del que usas: ` : "¿Cómo se llama tu personaje? (Enter para saltarlo): ",
  );
  if (typed && typed !== character) {
    store.saveSettings({ personaje: typed });
    clientLog.stop();
    clientLog = readLog(typed);
    console.log(clientLog.state.level ? `Listo: ${typed}, nivel ${clientLog.state.level}.` : `Listo: ${typed}. Su nivel aparece cuando suba uno.`);
  }
}
const tools = new Tools(store, clientLog, undefined, { ...toolPaths, clientLog: clientLogFile ?? config.clientLog });

// 2. Lo que necesita Claude Code (opcional)
step(2, "Conexión con Claude (opcional)");
writeMcpConfig();
if (!loadIcons(toolPaths.iconsDir) && (await yes("¿Bajo los dibujos de los objetos? Con ellos Claude reconoce lo que tienes en una captura del alijo. Son unos 25 MB y toma cerca de un minuto."))) {
  download("iconos");
}

// 3. Árbol de pasivas
step(3, "Árbol de pasivas");
if (fs.existsSync(treeFile)) console.log("Ya lo tienes.");
else download("arbol");

// 4. Tu personaje
step(4, "Tu personaje");
const gearCount = Object.keys(store.gear).length;
if (await yes(gearCount ? `Tengo ${gearCount} piezas guardadas. ¿Las copiamos de nuevo?` : "¿Guardamos ahora lo que llevas puesto? Necesitas el juego abierto.")) {
  const watcher = new ItemWatcher({ store, tools, pollMs: config.clipboardPollMs, mode: config.notify, log: () => {} });
  await watcher.start();
  await askGear(ask, store, tools);
  watcher.stop();
}
if (styleOf(store.readSettings(), store.gear) === "hechizos") {
  await askElement(ask, store, tools);
  console.log(tools.configurarPerfil({}));
}
if (await yes("¿Anotamos las resistencias y atributos de tu panel?")) await askPanel(ask, tools);

// 5. La build de referencia
step(5, "Tu build");
const build = findNewestBuild(config.buildDirs);
console.log(
  build
    ? `Uso la más nueva que encontré: ${build}\nPara cambiarla, deja otro archivo .build en Descargas.`
    : "No encontré ninguna. En poe.ninja abre la build que sigues, usa el botón para descargar el archivo .build y déjalo en Descargas: lo tomo solo.",
);

console.log("\nListo. Para jugar: doble clic en vigilar.cmd y déjalo abierto. En el juego, Ctrl+C sobre un objeto te muestra el aviso.");
clientLog.stop();
rl.close();
process.exit(0);

/** Corre uno de los programas que bajan datos (scripts/). */
function download(name: "arbol" | "iconos"): void {
  if (spawnSync(process.execPath, [path.join(root, "scripts", `${name}.ts`)], { stdio: "inherit" }).status !== 0) {
    console.log(`No se pudo bajar: el resto funciona igual. Inténtalo después con: npm run ${name}`);
  }
}

/** .mcp.json con la ruta de este PC. Si ya tiene otros servidores, los deja como están. */
function writeMcpConfig(): void {
  const file = path.join(root, ".mcp.json");
  const entry = path.join(root, "src", "index.ts").replaceAll("\\", "/");
  let current: { mcpServers?: Record<string, { command?: string; args?: string[] }> } = {};
  try {
    current = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // No existe todavía, o quedó mal escrito: se crea de nuevo.
  }
  if (!fs.existsSync(path.join(root, "node_modules", "@modelcontextprotocol"))) {
    console.log("Faltan las librerías (npm install), así que Claude todavía no se puede conectar. El aviso al copiar funciona igual.");
  }
  if (current.mcpServers?.poe2?.args?.includes(entry)) return console.log("Ya estaba lista.");
  current.mcpServers = { ...current.mcpServers, poe2: { command: "node", args: [entry] } };
  fs.writeFileSync(file, JSON.stringify(current, null, 2) + "\n");
  console.log("Lista. Si usas Claude Code, abre esta carpeta y aprueba el servidor poe2 la primera vez.");
}
