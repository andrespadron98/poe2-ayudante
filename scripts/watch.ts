/**
 * Vigilante para jugar sin Claude: guarda en data/historial.json cada objeto que copies con Ctrl+C
 * y te muestra al instante un aviso sobre el juego con el veredicto. Si Claude ya está abierto en
 * esta carpeta, el aviso lo muestra el servidor MCP y este queda de respaldo.
 *
 * Uso: doble clic en vigilar.cmd, o `npm run vigilar`. En esa ventana hay un menú: una letra y Enter.
 * POE2_NOTIFY elige el aviso: "overlay" (por defecto, ventanita de color arriba al centro del juego),
 * "toast" (notificación de Windows en la esquina), "ambos" u "off" (solo la consola).
 */
import { createInterface } from "node:readline/promises";
import { config, toolPaths } from "../src/config.ts";
import { ClientLog } from "../src/clientLog.ts";
import { askGear, asker, askPanel, askProfile, plain, type Ask } from "../src/console.ts";
import { Store } from "../src/store.ts";
import { Tools } from "../src/tools.ts";
import { ItemWatcher } from "../src/watcher.ts";

const MENU = `
  e  guardar lo que llevo puesto     p  anotar mi panel (tecla C)
  b  mis pasivas contra la build     g  gemas de la build
  r  cambiar con qué pego            i  mi personaje según el bot
  q  salir                           (escribe la letra y Enter)
`;

const store = new Store(config.dataDir, config.historySize);
const clientLog = new ClientLog(config.clientLog, config.characterName);
// El log da tu nivel, tus pasivas y el acto en que vas.
clientLog.start(config.bootstrapBytes, 5000);
const tools = new Tools(store, clientLog, undefined, toolPaths);

/** Mientras se responde una pregunta, los avisos no ensucian la consola (sobre el juego salen igual). */
let asking = false;
const log = (message: string) => {
  if (asking) return;
  const [first, ...rest] = message.split("\n");
  console.log([`${new Date().toLocaleTimeString("es-CL")} ${first}`, ...rest.map((l) => `         ${l}`)].join("\n"));
};
const watcher = new ItemWatcher({ store, tools, pollMs: config.clipboardPollMs, mode: config.notify, log });
const active = await watcher.start();

const { character, level } = clientLog.state;
log(`${active ? "vigilando el portapapeles" : "en espera"} (aviso: ${config.notify}). Personaje: ${character ?? "?"} nivel ${level ?? "?"}. Datos en ${config.dataDir}`);
if (clientLog.error) log(`aviso: ${clientLog.error}\nAbre instalar.cmd para indicar dónde está el juego.`);

const stop = () => {
  watcher.stop();
  clientLog.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
let lastError: string | undefined;
setInterval(() => {
  if (watcher.error && watcher.error !== lastError) log(`aviso: ${watcher.error}`);
  lastError = watcher.error;
}, 30000);

// Con --menu se puede probar el menú sin una consola de verdad.
if (process.stdin.isTTY || process.argv.includes("--menu")) await menu();

async function menu(): Promise<void> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.on("close", stop);
  const ask = asker(rl);
  if (!Object.keys(store.gear).length) {
    console.log("\nTodavía no tengo tu equipo: escribe e y Enter para guardarlo. Sin eso no puedo comparar nada.");
  }
  console.log(MENU);
  const actions: Record<string, (ask: Ask) => Promise<void> | void> = {
    e: (a) => askGear(a, store, tools),
    p: (a) => askPanel(a, tools),
    r: (a) => askProfile(a, store, tools),
    b: () => console.log("\n" + plain(tools.compararPasivas())),
    g: () => console.log("\n" + plain(tools.gemasBuild())),
    i: () => console.log("\n" + tools.estadoActual(0)),
    q: stop,
  };
  for (;;) {
    const key = (await ask("")).toLowerCase();
    if (!key) continue;
    asking = true;
    try {
      await actions[key]?.(ask);
    } catch (e) {
      console.log(`No resultó: ${(e as Error).message}`);
    } finally {
      asking = false;
    }
    console.log(MENU);
  }
}
