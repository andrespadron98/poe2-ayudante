/**
 * Preguntas y textos de la consola: lo que usan instalar.cmd y el menú de vigilar.cmd para que
 * cualquiera pueda configurar todo sin Claude.
 */
import type { Interface } from "node:readline/promises";
import { itemLabel, slotName, SLOTS, type Slot } from "./item.ts";
import { styleOf } from "./settings.ts";
import type { DamageType } from "./stats.ts";
import type { Store } from "./store.ts";
import type { Tools } from "./tools.ts";

export type Ask = (question: string) => Promise<string>;

/** Pregunta por la consola. Si se cierra la entrada, responde vacío en vez de quedarse esperando. */
export function asker(rl: Interface): Ask {
  let closed = false;
  // Una sola espera para todas las preguntas: el menú puede hacer cientos.
  const onClose = new Promise<string>((resolve) =>
    rl.once("close", () => {
      closed = true;
      resolve("");
    }),
  );
  return async (question) => (closed ? "" : (await Promise.race([rl.question(question), onClose])).trim());
}

/** Los textos de las herramientas vienen en Markdown (para Claude): en la consola va sin adornos. */
export function plain(markdown: string): string {
  const divider = (l?: string) => /^\|\s*-+/.test(l ?? "");
  return markdown
    .split("\n")
    // De las tablas quedan solo las filas: sin la línea divisoria ni el encabezado que va antes.
    .filter((l, i, all) => !divider(l) && !divider(all[i + 1]) && !/^```/.test(l))
    .map((l) =>
      l
        .replace(/^\|\s*(.*?)\s*\|\s*(.*?)\s*\|$/, "- $1: $2")
        .replace(/^#+\s*/, "")
        .replace(/\*\*/g, "")
        .replace(/^_(.*)_$/, "$1"),
    )
    .join("\n");
}

/** Números separados por espacios o comas: "73 77 83 0" -> [73, 77, 83, 0]. undefined si no calza la cantidad. */
export function numbers(text: string, ...counts: number[]): number[] | undefined {
  const parts = text.split(/[\s,;%/]+/).filter(Boolean).map(Number);
  return counts.includes(parts.length) && parts.every((n) => Number.isInteger(n)) ? parts : undefined;
}

async function askNumbers(ask: Ask, question: string, ...counts: number[]): Promise<number[] | undefined> {
  for (let i = 0; i < 3; i++) {
    const answer = await ask(question);
    if (!answer) return undefined;
    const n = numbers(answer, ...counts);
    if (n) return n;
    console.log(`  Escribe ${counts.join(" o ")} números enteros separados por espacios, o solo Enter para saltarlo.`);
  }
  return undefined;
}

/** Copia guiada de todo lo que llevas puesto. Funciona aunque el que vigile sea otro proceso (Claude). */
export async function askGear(ask: Ask, store: Store, tools: Tools): Promise<void> {
  const since = store.startCapture();
  console.log(
    "\nGuardar lo que llevas puesto:\n" +
      "  1. En el juego, abre el inventario.\n" +
      "  2. Pon el mouse sobre cada pieza que llevas PUESTA y aprieta Ctrl+C (también los frascos).\n" +
      "  3. Vuelve a esta ventana.\n",
  );
  const shown = new Map<Slot, string>();
  const report = () => {
    store.reload();
    for (const s of SLOTS) {
      const g = store.gear[s];
      if (!g || g.savedAt < since || shown.get(s) === g.savedAt) continue;
      if (!shown.has(s)) console.log(`  ✔ ${slotName(s)}: ${itemLabel(g.item)}`);
      shown.set(s, g.savedAt);
    }
  };
  const timer = setInterval(report, 300);
  await ask("Aprieta Enter cuando termines.\n\n");
  clearInterval(timer);
  report();
  console.log(tools.modoGuardar(false));
}

const ELEMENTS: DamageType[] = ["rayo", "hielo", "fuego", "caos", "fisico"];

export async function askProfile(ask: Ask, store: Store, tools: Tools): Promise<void> {
  const style = await ask(
    "\n¿Con qué pega tu personaje?\n  1) Automático: lo deduzco del arma que llevas puesta (recomendado)\n  2) Hechizos\n  3) Ataques con el arma\nElige 1, 2 o 3 [1]: ",
  );
  tools.configurarPerfil({ estilo: style === "2" ? "hechizos" : style === "3" ? "ataques" : "auto" });
  if (styleOf(store.readSettings(), store.gear) === "hechizos") await askElement(ask, store, tools);
  console.log(tools.configurarPerfil({}));
}

export async function askElement(ask: Ask, store: Store, tools: Tools): Promise<void> {
  const now = Math.max(0, ELEMENTS.indexOf(store.readSettings().elemento ?? "rayo"));
  const answer = await ask(`\n¿De qué tipo es tu hechizo principal?\n  1) Rayo  2) Hielo  3) Fuego  4) Caos  5) Físico\nElige un número [${now + 1}]: `);
  tools.configurarPerfil({ elemento: ELEMENTS[Number(answer) - 1] ?? ELEMENTS[now] });
}

export async function askPanel(ask: Ask, tools: Tools): Promise<void> {
  console.log("\nAbre tu panel de personaje en el juego (tecla C). Lo que no sepas, sáltalo con Enter.");
  const res = await askNumbers(ask, "Resistencias a fuego, hielo, rayo y caos (ejemplo: 73 77 83 0; si pasa de 75, el número entre paréntesis): ", 4);
  const attr = await askNumbers(ask, "Fuerza, Destreza e Inteligencia (ejemplo: 22 16 86): ", 3);
  const spirit = await askNumbers(ask, "Espíritu total y cuánto usan tus gemas (ejemplo: 100 60): ", 1, 2);
  if (!res && !attr && !spirit) return console.log("No anoté nada del panel.");
  const [fuego, hielo, rayo, caos] = res ?? [];
  const [fue, des, int] = attr ?? [];
  console.log(tools.anotarPanel({ fuego, hielo, rayo, caos }, { fue, des, int }, { max: spirit?.[0], usado: spirit?.[1] }));
}
