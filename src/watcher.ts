/**
 * Vigila el portapapeles y muestra el aviso sobre el juego. Lo usan el servidor MCP (mientras Claude
 * esté abierto en esta carpeta) y vigilar.cmd (sin Claude). Solo uno a la vez trabaja: toma un candado
 * entre procesos, y si se cierra, otro que esté esperando lo reemplaza en unos segundos.
 */
import net from "node:net";
import { ClipboardWatcher, readClipboardItemOnce } from "./clipboard.ts";
import { itemLabel, parseItem } from "./item.ts";
import { notify } from "./notify.ts";
import { Overlay, type OverlayKind } from "./overlay.ts";
import type { Store } from "./store.ts";
import type { Tools } from "./tools.ts";

const PIPE = "\\\\.\\pipe\\poe2-mcp-vigilante";
const RETRY_MS = 3000;
const ACT_CHECK_MS = 5000;

/**
 * Candado: una tubería de Windows con nombre fijo, que solo un proceso puede crear. Windows la
 * suelta sola si el proceso muere, así que nunca queda trabado. undefined = lo tiene otro.
 */
export function acquireLock(name: string = PIPE): Promise<net.Server | undefined> {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => socket.destroy());
    server.once("error", () => resolve(undefined));
    server.listen(name, () => resolve(server));
  });
}

/** De dónde salen los objetos copiados: el portapapeles de Windows, o uno falso en las pruebas. */
export interface ItemSource {
  current(): Promise<string | undefined>;
  watch(onItem: (text: string) => void): { start(): void; stop(): void; error?: string };
}

export interface WatcherOptions {
  store: Store;
  tools: Tools;
  pollMs: number;
  /** "overlay" (ventanita sobre el juego), "toast" (notificación de Windows), "ambos" u "off". */
  mode: string;
  log: (message: string) => void;
  lockName?: string;
  source?: ItemSource;
}

export class ItemWatcher {
  private readonly o: WatcherOptions;
  private readonly overlay?: Overlay;
  private readonly toast: boolean;
  private readonly source: ItemSource;
  private clipboard?: ReturnType<ItemSource["watch"]>;
  private lock?: net.Server;
  private timers: NodeJS.Timeout[] = [];
  private stopped = false;

  constructor(options: WatcherOptions) {
    this.o = options;
    this.source = options.source ?? { current: readClipboardItemOnce, watch: (onItem) => new ClipboardWatcher(onItem, options.pollMs) };
    const mode = options.mode.toLowerCase();
    if (mode === "overlay" || mode === "ambos") this.overlay = new Overlay();
    this.toast = mode === "toast" || mode === "ambos";
  }

  /** true si este proceso es el que vigila; false si quedó esperando a que otro termine. */
  async start(): Promise<boolean> {
    if (await this.tryBegin()) return true;
    this.o.log("otro vigilante ya está mostrando los avisos; quedo de respaldo por si se cierra.");
    const retry = setInterval(async () => {
      if (await this.tryBegin()) {
        clearInterval(retry);
        this.o.log("el otro vigilante se cerró: ahora aviso yo.");
      }
    }, RETRY_MS);
    this.timers.push(retry);
    return false;
  }

  stop(): void {
    this.stopped = true;
    for (const t of this.timers) clearInterval(t);
    this.overlay?.stop();
    this.clipboard?.stop();
    this.lock?.close();
  }

  get active(): boolean {
    return this.lock !== undefined;
  }

  get error(): string | undefined {
    return this.clipboard?.error;
  }

  private async tryBegin(): Promise<boolean> {
    if (this.stopped || this.lock) return this.active;
    const lock = await acquireLock(this.o.lockName);
    if (!lock) return false;
    if (this.stopped) {
      lock.close();
      return false;
    }
    this.lock = lock;
    this.overlay?.start();
    // Rescata lo que ya esté en el portapapeles, si no estaba en el historial.
    const current = await this.source.current();
    if (current && this.o.store.addCopied(current)) await this.handle(current, "rescatado del portapapeles");
    this.clipboard = this.source.watch((text) => {
      // Un segundo Ctrl+C sobre lo mismo no se repite en el historial, pero el aviso sí se muestra.
      const isNew = this.o.store.addCopied(text);
      void this.handle(text, isNew ? "copiado" : "copiado otra vez");
    });
    this.clipboard.start();
    this.timers.push(setInterval(() => void this.checkAct(), ACT_CHECK_MS));
    return true;
  }

  private async checkAct(): Promise<void> {
    const text = this.o.tools.ajustarPorActo();
    if (text) await this.show("INFO", "◆ Bajan tus resistencias", text);
  }

  private async handle(text: string, how: string): Promise<void> {
    try {
      const item = parseItem(text);
      const since = this.o.store.captureSince();
      if (since) {
        const { slot, text: said } = this.o.tools.guardarPuesto(item, since);
        return await this.show("INFO", slot ? `✔ ${item.name ?? "Pieza"}` : "Modo guardar", said);
      }
      this.o.log(`${how}: ${itemLabel(item)}`);
      const v = this.o.tools.veredictoItem(item);
      // Tu propia pieza mejorada (runa, calidad, engarce, orbe) se guarda sola como equipada.
      if (v.sameItemSlot) this.o.log(this.o.tools.equipar(item, v.sameItemSlot));
      await this.show(v.verdict === "MEJORA" || v.verdict === "REVISA" || v.verdict === "DESECHA" ? v.verdict : "INFO", v.title, v.body);
    } catch (e) {
      // Un objeto raro no debe botar el vigilante a mitad de la partida, ni dejarlo callado.
      this.o.log(`no pude revisar el objeto: ${(e as Error).message}`);
      await this.show("INFO", "◆ No pude revisar ese objeto", "Lo leí, pero trae algo que no entiendo.").catch(() => {});
    }
  }

  private async show(kind: OverlayKind, title: string, body: string): Promise<void> {
    this.o.log([title, ...body.split("\n")].filter(Boolean).join("\n"));
    if (this.overlay) {
      this.overlay.show(kind, title, body);
      if (this.overlay.error) this.o.log(`problema con el aviso: ${this.overlay.error}`);
    }
    if (this.toast) {
      const err = await notify(title, body);
      if (err) this.o.log(`no pude mostrar la notificación: ${err}`);
    }
  }
}
