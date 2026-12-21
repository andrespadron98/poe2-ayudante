import { spawn, execFile, type ChildProcess } from "node:child_process";
import { looksLikeItem } from "./item.ts";

/**
 * Vigila el portapapeles de Windows con un único proceso de PowerShell que
 * queda corriendo. El filtro va dentro de PowerShell: solo sale hacia Node
 * el texto que parece un objeto de PoE (encabezado "Clase de objeto:" /
 * "Rareza:" y separadores "--------"). Cualquier otra cosa que copies
 * (contraseñas, links, texto de trabajo) nunca sale de ese proceso.
 */

const IS_ITEM_FN = `
$ErrorActionPreference = 'SilentlyContinue'
function Test-PoeItem([string]$t) {
  if (-not $t -or $t.Length -ge 20000) { return $false }
  $head = ($t -split "\\r?\\n" | Select-Object -First 3) -join "\\n"
  return ($head -match '(Item Class|Clase de (objeto|ítem|item)|Rarity|Rareza)\\s*:') -and ($t -match '(?m)^-{6,}\\s*$')
}
function Out-B64([string]$t) {
  [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($t)))
  [Console]::Out.Flush()
}
`;

const WATCH_SCRIPT = (pollMs: number, parentPid: number) => `${IS_ITEM_FN}
# Windows sube este número en cada copia, aunque el texto sea el mismo: así un segundo
# Ctrl+C sobre el mismo objeto (por ejemplo el que llevas puesto) también se detecta.
Add-Type -Namespace PoeClip -Name Native -MemberDefinition '[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();'
$seq = [PoeClip.Native]::GetClipboardSequenceNumber()
$i = 0
while ($true) {
  Start-Sleep -Milliseconds ${pollMs}
  # Si el servidor MCP se cerró de golpe, este proceso se cierra solo.
  if ((++$i % 10) -eq 0 -and -not (Get-Process -Id ${parentPid} -ErrorAction SilentlyContinue)) { exit }
  $now = [PoeClip.Native]::GetClipboardSequenceNumber()
  if ($now -ne $seq) {
    $seq = $now
    $t = Get-Clipboard -Raw
    if (Test-PoeItem $t) { Out-B64 $t }
  }
}
`;

const READ_ONCE_SCRIPT = `${IS_ITEM_FN}
$t = Get-Clipboard -Raw
if (Test-PoeItem $t) { Out-B64 $t }
`;

function encode(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

const PS_ARGS = ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-EncodedCommand"];

export class ClipboardWatcher {
  private proc?: ChildProcess;
  private buffer = "";
  private stopped = false;
  error?: string;
  private readonly onItem: (text: string) => void;
  private readonly pollMs: number;

  constructor(onItem: (text: string) => void, pollMs: number) {
    this.onItem = onItem;
    this.pollMs = pollMs;
  }

  start(): void {
    if (process.platform !== "win32") {
      this.error = "El vigilante del portapapeles solo funciona en Windows.";
      return;
    }
    this.stopped = false;
    const proc = spawn("powershell.exe", [...PS_ARGS, encode(WATCH_SCRIPT(this.pollMs, process.pid))], {
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    this.proc = proc;
    proc.stdout!.setEncoding("utf8");
    proc.stdout!.on("data", (chunk: string) => {
      this.buffer += chunk;
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const text = Buffer.from(line.trim(), "base64").toString("utf8");
        if (looksLikeItem(text)) this.onItem(text);
      }
    });
    proc.on("error", (e) => (this.error = `No pude iniciar PowerShell: ${e.message}`));
    proc.on("exit", () => {
      this.proc = undefined;
      if (!this.stopped) {
        this.error = "El vigilante del portapapeles se detuvo; lo reinicio.";
        setTimeout(() => this.start(), 2000).unref();
      }
    });
  }

  stop(): void {
    this.stopped = true;
    this.proc?.kill();
  }

  get running(): boolean {
    return this.proc !== undefined;
  }
}

/** Lee el portapapeles una vez. Devuelve el texto solo si es un objeto de PoE. */
export function readClipboardItemOnce(): Promise<string | undefined> {
  if (process.platform !== "win32") return Promise.resolve(undefined);
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      [...PS_ARGS, encode(READ_ONCE_SCRIPT)],
      { windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout) return resolve(undefined);
        const text = Buffer.from(stdout.trim(), "base64").toString("utf8");
        resolve(looksLikeItem(text) ? text : undefined);
      },
    );
  });
}
