#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { config, toolPaths } from "./config.ts";
import { ClientLog } from "./clientLog.ts";
import { SLOTS, type Slot } from "./item.ts";
import { DAMAGE_TYPES } from "./stats.ts";
import { Store } from "./store.ts";
import { Tools } from "./tools.ts";
import { ItemWatcher } from "./watcher.ts";

// stdout es del protocolo MCP: todo lo demás va a stderr.
const log = (...args: unknown[]) => console.error("[poe2-mcp]", ...args);

const store = new Store(config.dataDir, config.historySize);
const clientLog = new ClientLog(config.clientLog, config.characterName);
clientLog.start(config.bootstrapBytes, config.logPollMs);
if (clientLog.error) log(clientLog.error);

const tools = new Tools(store, clientLog, () => watcher.error, toolPaths);
// Mientras Claude esté abierto en esta carpeta, el aviso al copiar funciona sin abrir vigilar.cmd.
const watcher = new ItemWatcher({ store, tools, pollMs: config.clipboardPollMs, mode: config.notify, log });
void watcher.start();

const server = new McpServer(
  { name: "poe2", version: "0.3.0" },
  {
    instructions:
      "Datos en vivo de la partida de Path of Exile 2 del usuario, leídos de su PC (solo lectura). " +
      "El cliente del juego está en español, así que los objetos y zonas vienen en español. " +
      "Para saber si un objeto le sirve: llama a ultimo_item_copiado (ya trae lo que tiene puesto en ese espacio) y compáralos. " +
      "Si mi_equipo está vacío (alguien que recién empieza), enciende modo_guardar_equipo y pídele que haga Ctrl+C sobre cada pieza que lleva puesta; " +
      "para una sola pieza nueva, Ctrl+C sobre ella y guardar_equipado. Los veredictos dependen de si pega con hechizos o con ataques: " +
      "se deduce del arma guardada y se cambia con configurar_perfil. " +
      "Para saber cómo quedarían sus resistencias con un objeto usa comparar_resistencias; para su árbol de pasivas frente a la build de referencia, comparar_pasivas; " +
      "para las gemas y soportes de la build, gemas_build. " +
      "Si pega una captura donde se vean casillas con objetos (alijo, bolsa, tienda), pásale la ruta de la imagen a leer_captura antes de responder: " +
      "reconoce cada objeto por su dibujo, con su nombre en español y cuántos hay. Para saber qué tiene guardado sin una captura nueva, leer_captura sin archivo.",
  },
);

const text = (s: string) => ({ content: [{ type: "text" as const, text: s }] });
const slotEnum = z.enum(SLOTS as [Slot, ...Slot[]]);

server.registerTool(
  "modo_guardar_equipo",
  {
    title: "Modo guardar lo puesto",
    description:
      "Con activar=true, durante 10 minutos cada pieza que el usuario copie con Ctrl+C se guarda sola como equipada en su espacio (con un aviso sobre el juego). " +
      "Sirve para cargar o renovar todo el equipo de una vez. Cuando diga que terminó, llámala con activar=false: apaga el modo y resume lo guardado y lo que falta.",
    inputSchema: { activar: z.boolean() },
  },
  async ({ activar }) => text(tools.modoGuardar(activar)),
);

server.registerTool(
  "configurar_perfil",
  {
    title: "Con qué pega el personaje",
    description:
      "Cambia qué cuenta como daño en los veredictos. estilo: auto (lo deduce del arma guardada), hechizos o ataques. " +
      "elemento: tipo de daño de sus hechizos principales (solo importa con hechizos). Sin parámetros, muestra el perfil actual.",
    inputSchema: {
      estilo: z.enum(["auto", "hechizos", "ataques"]).optional(),
      elemento: z.enum(DAMAGE_TYPES).optional(),
    },
  },
  async ({ estilo, elemento }) => text(tools.configurarPerfil({ estilo, elemento })),
);

server.registerTool(
  "ultimo_item_copiado",
  {
    title: "Último objeto copiado",
    description:
      "Devuelve el texto completo de los últimos objetos que el usuario copió en el juego con Ctrl+C (del inventario, del alijo o de un vendedor), " +
      "junto con lo que tiene equipado en ese mismo espacio para compararlos. Úsalo cuando pregunte si un objeto le sirve o es mejora.",
    inputSchema: {
      cantidad: z.number().int().min(1).max(10).default(1).describe("Cuántos objetos recientes traer (1 = solo el último)."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ cantidad }) => text(await tools.ultimoItemCopiado(cantidad)),
);

server.registerTool(
  "estado_actual",
  {
    title: "Estado actual de la partida",
    description:
      "Personaje, clase, nivel, zona actual, nivel del área, muertes de la sesión y de hoy, grupo y eventos recientes (subidas de nivel, muertes, cambios de zona, pasivas tomadas). " +
      "Se lee en vivo del Client.txt del juego.",
    inputSchema: {
      eventos: z.number().int().min(0).max(100).default(15).describe("Cuántos eventos recientes incluir."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ eventos }) => text(tools.estadoActual(eventos)),
);

server.registerTool(
  "mi_equipo",
  {
    title: "Equipo guardado",
    description:
      "Lo que el usuario tiene equipado, según los objetos que guardó con guardar_equipado. Muestra el texto completo de cada pieza y qué espacios faltan.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => text(tools.miEquipo()),
);

server.registerTool(
  "guardar_equipado",
  {
    title: "Guardar objeto como equipado",
    description:
      "Marca uno de los objetos copiados como el que el usuario tiene puesto. El espacio se deduce de la clase del objeto; " +
      "para anillos hay que indicar anillo_1 o anillo_2. Úsalo cuando el usuario diga que se equipó algo o que copió su equipo actual.",
    inputSchema: {
      numero: z.number().int().min(1).max(300).default(1).describe("Qué objeto del historial: 1 = el último copiado, 2 = el anterior, etc."),
      espacio: slotEnum.optional().describe("Espacio de equipo. Obligatorio para anillos."),
    },
  },
  async ({ numero, espacio }) => text(tools.guardarEquipado(numero, espacio)),
);

server.registerTool(
  "quitar_equipado",
  {
    title: "Quitar objeto equipado",
    description: "Borra lo guardado en un espacio de equipo (por ejemplo si se lo sacó o se guardó mal).",
    inputSchema: { espacio: slotEnum },
  },
  async ({ espacio }) => text(tools.quitarEquipado(espacio)),
);

server.registerTool(
  "comparar_resistencias",
  {
    title: "Comparar resistencias",
    description:
      "Calcula cuánto cambian las resistencias (fuego, hielo, rayo, caos) si el usuario se pone uno de los objetos copiados, " +
      "frente a lo que tiene guardado en ese espacio (en anillos, frente a cada anillo). Si se pasan las resistencias de su panel de personaje, " +
      "las guarda y muestra cómo quedaría; si no, usa las últimas anotadas.",
    inputSchema: {
      numero: z.number().int().min(1).max(300).default(1).describe("Qué objeto del historial: 1 = el último copiado."),
      espacio: slotEnum.optional().describe("Comparar solo contra este espacio (por ejemplo anillo_1)."),
      fuego: z.number().optional().describe("Resistencia al fuego de su panel (si pasa de 75, el número entre paréntesis)."),
      hielo: z.number().optional().describe("Resistencia al hielo de su panel."),
      rayo: z.number().optional().describe("Resistencia al rayo de su panel."),
      caos: z.number().optional().describe("Resistencia al caos de su panel."),
    },
  },
  async ({ numero, espacio, fuego, hielo, rayo, caos }) =>
    text(tools.compararResistencias(numero, espacio, { fuego, hielo, rayo, caos })),
);

server.registerTool(
  "comparar_pasivas",
  {
    title: "Pasivas vs. build de referencia",
    description:
      "Compara las pasivas que el usuario tomó (según el Client.txt) con la build de referencia (archivo .build de poe.ninja o del Planificador de builds): " +
      "cuáles tiene fuera de la build, cuáles van con puntos de set de armas, qué notables y nodos le faltan y qué nodos de ascendencia tiene.",
    inputSchema: {
      archivo: z.string().optional().describe("Ruta de un .build específico. Por defecto, el más reciente de BuildPlanner o Descargas."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ archivo }) => text(tools.compararPasivas(archivo)),
);

server.registerTool(
  "gemas_build",
  {
    title: "Gemas de la build",
    description:
      "Lista las habilidades de la build de referencia y los soportes de cada una, con el nombre que tienen hoy en el juego (español e inglés), " +
      "el nivel de gema sin tallar que pide cada una y la versión anterior que se puede tallar mientras tanto.",
    inputSchema: {
      archivo: z.string().optional().describe("Ruta de un .build específico. Por defecto, el más reciente."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ archivo }) => text(tools.gemasBuild(archivo)),
);

server.registerTool(
  "veredicto",
  {
    title: "Veredicto rápido de un objeto",
    description:
      "MEJORA / REVISA / DESECHA para un objeto copiado: calcula cuánto cambian el aguante, el daño (de hechizos o de ataques, según su perfil), el movimiento y el espíritu " +
      "del personaje (con su nivel, equipo y árbol de pasivas) si se lo pone. También compara frascos, dice si un vial o una joya le sirve y si ya puede usar una gema sin tallar. " +
      "Es la misma regla del aviso sobre el juego. Es una estimación: no mide efectos de únicos ni mods con condiciones; para decidir con la build, analízalo completo.",
    inputSchema: {
      numero: z.number().int().min(1).max(300).default(1).describe("Qué objeto del historial: 1 = el último copiado."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ numero }) => text(tools.veredicto(numero)),
);

server.registerTool(
  "leer_captura",
  {
    title: "Leer una captura del alijo",
    description:
      "Reconoce los objetos de una captura de pantalla del alijo, la bolsa o una tienda, por su dibujo: nombre en español, cuántos hay, nivel de las gemas sin tallar, " +
      "en qué casilla están y qué hace cada orbe o runa. Úsala siempre que el usuario pegue una captura con casillas, en vez de adivinar mirando la imagen. " +
      "La pestaña del alijo y la bolsa quedan guardadas: sin `archivo` devuelve lo último que se leyó. " +
      "Del equipo dice solo la base; los modificadores se leen con Ctrl+C (ultimo_item_copiado).",
    inputSchema: {
      archivo: z.string().optional().describe("Ruta completa de la imagen (PNG, JPG o WebP)."),
      pestana: z.string().optional().describe("Número o nombre de la pestaña del alijo que se ve, para guardar cada una por separado."),
    },
  },
  async ({ archivo, pestana }) => text(await tools.leerCaptura(archivo, pestana)),
);

server.registerTool(
  "anotar_panel",
  {
    title: "Anotar panel de personaje",
    description:
      "Guarda las resistencias, atributos y espíritu que el usuario ve en su panel de personaje (tecla C). Se usan en los veredictos y en comparar_resistencias, " +
      "y para avisar si un objeto pide más atributos o deja sin espíritu a sus gemas. Si una resistencia pasa de 75, usa el número entre paréntesis. " +
      "Anótalo de nuevo cuando cambie de gemas de espíritu o de acto.",
    inputSchema: {
      fuego: z.number().optional(),
      hielo: z.number().optional(),
      rayo: z.number().optional(),
      caos: z.number().optional(),
      fuerza: z.number().int().optional(),
      destreza: z.number().int().optional(),
      inteligencia: z.number().int().optional(),
      espiritu: z.number().int().optional().describe("Espíritu total del panel."),
      espiritu_usado: z.number().int().optional().describe("Suma del espíritu que reservan sus gemas activas."),
    },
  },
  async ({ fuego, hielo, rayo, caos, fuerza, destreza, inteligencia, espiritu, espiritu_usado }) =>
    text(
      tools.anotarPanel(
        { fuego, hielo, rayo, caos },
        { fue: fuerza, des: destreza, int: inteligencia },
        { max: espiritu, usado: espiritu_usado },
      ),
    ),
);

const shutdown = () => {
  watcher.stop();
  clientLog.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.stdin.on("close", shutdown);

await server.connect(new StdioServerTransport());
log(`listo. Log: ${config.clientLog}. Datos: ${config.dataDir}`);
