import fs from "node:fs";

/**
 * Lee Client.txt, el log que Path of Exile 2 escribe en el PC mientras corre.
 * Solo lee: nunca escribe en el juego ni en sus archivos.
 *
 * Los mensajes del sistema van con "] : " tras el corchete del cliente; el chat
 * de jugadores va con "] #", "] @", "] %", etc. Solo se interpretan los del
 * sistema, así nadie puede falsear un evento escribiendo en el chat.
 */

export type EventKind =
  | "nivel"
  | "muerte"
  | "muerte_grupo"
  | "zona"
  | "pasiva"
  | "puntos_pasivos"
  | "grupo"
  | "sesion";

export interface GameEvent {
  time: string;
  kind: EventKind;
  text: string;
}

export interface GameState {
  character?: string;
  className?: string;
  level?: number;
  zone?: string;
  act?: string;
  /** Número del acto más avanzado que aparece en el log. */
  maxAct?: number;
  areaCode?: string;
  areaLevel?: number;
  inTown?: boolean;
  zoneSince?: string;
  sessionStart?: string;
  deathsSession: number;
  deathsToday: number;
  lastDeath?: string;
  levelUpsSession: number;
  partyMembers: string[];
  events: GameEvent[];
}

const RE_LINE = /^(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}) \S+ \S+ \[\w+ Client \d+\] (.*)$/;
const RE_SESSION = /^(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}) \*{5} LOG FILE OPENING \*{5}/;
const RE_LEVEL = /^: (\S+) \(([^)]+)\) (?:es ahora nivel|is now level) (\d+)/;
const RE_DEATH = /^: (\S+) (?:ha muerto|has been slain)\.?$/;
const RE_JOIN = /^: (\S+) (?:se ha unido al área|has joined the area)\.?$/;
const RE_LEAVE = /^: (\S+) (?:ha abandonado el área|has left the area)\.?$/;
const RE_POINTS = /^: ((?:Has recibido|You have received) .*)$/;
const RE_SCENE = /^\[SCENE\] Set Source \[(.+)\]$/;
const RE_AREA = /^Generating level (\d+) area "([^"]+)"/;
const RE_PASSIVE = /^Successfully allocated passive skill id: ([^,]+), name: (.+)$/;
const RE_ACT = /^(?:Acto|Act) \d+$/;

const MAX_EVENTS = 200;

export class ClientLog {
  readonly path: string;
  private readonly ownName?: string;
  private offset = 0;
  private remainder = "";
  private timer?: NodeJS.Timeout;
  private replaying = false;
  private readonly levelUpCounts = new Map<string, number>();
  error?: string;
  state: GameState = ClientLog.emptyState();

  constructor(path: string, ownName?: string) {
    this.path = path;
    this.ownName = ownName;
  }

  static emptyState(): GameState {
    return {
      deathsSession: 0,
      deathsToday: 0,
      levelUpsSession: 0,
      partyMembers: [],
      events: [],
    };
  }

  /** Reconstruye el estado con el final del log y queda leyendo lo nuevo. */
  start(bootstrapBytes: number, pollMs: number): void {
    try {
      const size = fs.statSync(this.path).size;
      const from = Math.max(0, size - bootstrapBytes);
      this.replaying = true;
      this.readRange(from, size, from > 0);
      this.replaying = false;
      this.offset = size;
      this.error = undefined;
    } catch (e) {
      this.error = `No pude leer ${this.path}: ${(e as Error).message}`;
    }
    this.timer = setInterval(() => this.poll(), pollMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  poll(): void {
    let size: number;
    try {
      size = fs.statSync(this.path).size;
      this.error = undefined;
    } catch (e) {
      this.error = `No pude leer ${this.path}: ${(e as Error).message}`;
      return;
    }
    if (size < this.offset) {
      // El log se vació o se reemplazó: empezar de nuevo desde el inicio.
      this.offset = 0;
      this.remainder = "";
    }
    if (size > this.offset) {
      this.readRange(this.offset, size, false);
      this.offset = size;
    }
  }

  private readRange(from: number, to: number, skipFirstPartial: boolean): void {
    const fd = fs.openSync(this.path, "r");
    try {
      const chunk = 1024 * 1024;
      let pos = from;
      let first = skipFirstPartial;
      while (pos < to) {
        const len = Math.min(chunk, to - pos);
        const buf = Buffer.alloc(len);
        const read = fs.readSync(fd, buf, 0, len, pos);
        if (read <= 0) break;
        pos += read;
        let text = this.remainder + buf.subarray(0, read).toString("utf8");
        const lines = text.split(/\r?\n/);
        this.remainder = lines.pop() ?? "";
        if (first) {
          lines.shift(); // la primera línea puede venir cortada a la mitad
          first = false;
        }
        for (const line of lines) this.handleLine(line);
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  /** Procesa una línea del log. Público para poder probarlo. */
  handleLine(line: string): void {
    const session = RE_SESSION.exec(line);
    if (session) {
      const prev = this.state;
      this.state = {
        ...ClientLog.emptyState(),
        character: prev.character,
        className: prev.className,
        level: prev.level,
        maxAct: prev.maxAct,
        events: prev.events,
        lastDeath: prev.lastDeath,
        deathsToday: prev.deathsToday,
        sessionStart: session[1],
      };
      this.push(session[1], "sesion", "Se abrió el juego");
      return;
    }
    const m = RE_LINE.exec(line);
    if (!m) return;
    const [, time, body] = m;
    const s = this.state;

    let r: RegExpExecArray | null;
    if ((r = RE_LEVEL.exec(body))) {
      const [, name, cls, lvl] = r;
      if (this.isOwn(name, true)) {
        s.character = name;
        s.className = cls;
        s.level = Number(lvl);
        s.levelUpsSession++;
        this.push(time, "nivel", `${name} (${cls}) subió a nivel ${lvl}`);
      } else {
        this.push(time, "grupo", `${name} (${cls}) subió a nivel ${lvl}`);
      }
    } else if ((r = RE_DEATH.exec(body))) {
      const name = r[1];
      if (this.isOwn(name, false)) {
        s.deathsSession++;
        if (isToday(time)) s.deathsToday++;
        s.lastDeath = time;
        this.push(time, "muerte", `${name} murió en ${s.zone ?? "zona desconocida"}`);
      } else {
        this.push(time, "muerte_grupo", `${name} (grupo) murió en ${s.zone ?? "zona desconocida"}`);
      }
    } else if ((r = RE_JOIN.exec(body))) {
      if (!s.partyMembers.includes(r[1])) s.partyMembers.push(r[1]);
      this.push(time, "grupo", `${r[1]} entró al área`);
    } else if ((r = RE_LEAVE.exec(body))) {
      s.partyMembers = s.partyMembers.filter((p) => p !== r![1]);
      this.push(time, "grupo", `${r[1]} salió del área`);
    } else if ((r = RE_POINTS.exec(body))) {
      this.push(time, "puntos_pasivos", r[1]);
    } else if ((r = RE_AREA.exec(body))) {
      s.areaLevel = Number(r[1]);
      s.areaCode = r[2];
      s.inTown = /town|hideout/i.test(r[2]);
      // Al cambiar de instancia el grupo visible se vuelve a armar con los "se ha unido".
      s.partyMembers = [];
    } else if ((r = RE_SCENE.exec(body))) {
      const name = r[1];
      if (name === "(null)" || name === "(unknown)") return;
      if (RE_ACT.test(name)) {
        s.act = name;
        s.maxAct = Math.max(s.maxAct ?? 0, Number(name.split(" ")[1]));
        return;
      }
      if (name !== s.zone) {
        s.zone = name;
        s.zoneSince = time;
        this.push(time, "zona", `Entró a ${name}${s.areaLevel ? ` (nivel de área ${s.areaLevel})` : ""}`);
      }
    } else if ((r = RE_PASSIVE.exec(body))) {
      this.push(time, "pasiva", `Tomó la pasiva ${r[2]} (${r[1]})`);
    }
  }

  private isOwn(name: string, isLevelUp: boolean): boolean {
    if (this.ownName) return name === this.ownName;
    // Sin nombre configurado: el personaje propio es el que más subidas de nivel
    // tiene en el log (las del grupo solo salen cuando están en la misma área).
    if (isLevelUp) this.levelUpCounts.set(name, (this.levelUpCounts.get(name) ?? 0) + 1);
    let best: string | undefined;
    let bestCount = 0;
    for (const [n, c] of this.levelUpCounts) {
      if (c > bestCount) {
        best = n;
        bestCount = c;
      }
    }
    return best === undefined ? false : name === best;
  }

  private push(time: string, kind: EventKind, text: string): void {
    this.state.events.push({ time, kind, text });
    if (this.state.events.length > MAX_EVENTS) this.state.events.splice(0, this.state.events.length - MAX_EVENTS);
  }

  get isReplaying(): boolean {
    return this.replaying;
  }
}

function isToday(logTime: string): boolean {
  const d = new Date();
  const today = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
  return logTime.startsWith(today);
}
