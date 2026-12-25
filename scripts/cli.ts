/**
 * Las mismas herramientas del MCP, desde la línea de comandos.
 *   node scripts/cli.ts items [cantidad]
 *   node scripts/cli.ts estado [eventos]
 *   node scripts/cli.ts equipo
 *   node scripts/cli.ts guardar [numero] [espacio]
 *   node scripts/cli.ts quitar <espacio>
 *   node scripts/cli.ts resist [numero] [espacio|-] [fuego,hielo,rayo,caos]
 *   node scripts/cli.ts pasivas [archivo.build]
 *   node scripts/cli.ts gemas [archivo.build]
 *   node scripts/cli.ts veredicto [numero]
 *   node scripts/cli.ts panel <fuego,hielo,rayo,caos|-> [fue,des,int|-] [espíritu total,usado]
 *   node scripts/cli.ts perfil [auto|hechizos|ataques] [rayo|hielo|fuego|caos|fisico]
 *   node scripts/cli.ts modo-guardar <si|no>
 *   node scripts/cli.ts captura [imagen] [pestaña]   (sin imagen: lo último que se leyó)
 */
import { config, toolPaths } from "../src/config.ts";
import { ClientLog } from "../src/clientLog.ts";
import { SLOTS, type Slot } from "../src/item.ts";
import { DAMAGE_TYPES } from "../src/stats.ts";
import { Store } from "../src/store.ts";
import { Tools } from "../src/tools.ts";

const [cmd = "items", a, b, c] = process.argv.slice(2);
const store = new Store(config.dataDir, config.historySize);
const clientLog = new ClientLog(config.clientLog, config.characterName);
const tools = new Tools(store, clientLog, undefined, toolPaths);

const slot = (s?: string): Slot | undefined => {
  if (!s) return undefined;
  if (!(SLOTS as readonly string[]).includes(s)) throw new Error(`Espacio inválido "${s}". Usa: ${SLOTS.join(", ")}`);
  return s as Slot;
};

const oneOf = <T extends string>(value: string | undefined, options: readonly T[]): T | undefined => {
  if (!value) return undefined;
  if (!(options as readonly string[]).includes(value)) throw new Error(`"${value}" no sirve aquí. Usa: ${options.join(", ")}`);
  return value as T;
};

switch (cmd) {
  case "items":
    console.log(await tools.ultimoItemCopiado(Number(a ?? 1)));
    break;
  case "estado":
    clientLog.start(config.bootstrapBytes, 60_000);
    console.log(tools.estadoActual(Number(a ?? 15)));
    clientLog.stop();
    break;
  case "equipo":
    console.log(tools.miEquipo());
    break;
  case "guardar":
    console.log(tools.guardarEquipado(Number(a ?? 1), slot(b)));
    break;
  case "quitar":
    console.log(tools.quitarEquipado(slot(a)!));
    break;
  case "resist": {
    const [fuego, hielo, rayo, caos] = (c ?? "").split(",").map((x) => (x === "" ? undefined : Number(x)));
    console.log(tools.compararResistencias(Number(a ?? 1), b && b !== "-" ? slot(b) : undefined, { fuego, hielo, rayo, caos }));
    break;
  }
  case "pasivas":
    clientLog.start(config.bootstrapBytes, 60_000);
    console.log(tools.compararPasivas(a));
    clientLog.stop();
    break;
  case "gemas":
    console.log(tools.gemasBuild(a));
    break;
  case "veredicto":
    clientLog.start(config.bootstrapBytes, 60_000);
    console.log(tools.veredicto(Number(a ?? 1)));
    clientLog.stop();
    break;
  case "panel": {
    const n = (s?: string) => (s === "-" ? "" : (s ?? "")).split(",").map((x) => (x === "" ? undefined : Number(x)));
    const [fuego, hielo, rayo, caos] = n(a);
    const [fue, des, int] = n(b);
    const [max, usado] = n(c);
    clientLog.start(config.bootstrapBytes, 60_000);
    console.log(tools.anotarPanel({ fuego, hielo, rayo, caos }, { fue, des, int }, { max, usado }));
    clientLog.stop();
    break;
  }
  case "perfil":
    console.log(tools.configurarPerfil({ estilo: oneOf(a, ["auto", "hechizos", "ataques"]), elemento: oneOf(b, DAMAGE_TYPES) }));
    break;
  case "modo-guardar":
    console.log(tools.modoGuardar(oneOf(a, ["si", "no"]) !== "no"));
    break;
  case "captura":
    clientLog.start(config.bootstrapBytes, 60_000);
    console.log(await tools.leerCaptura(a, b));
    clientLog.stop();
    break;
  default:
    console.log("Comandos: items, estado, equipo, guardar, quitar, resist, pasivas, gemas, veredicto, panel, perfil, modo-guardar, captura");
}
