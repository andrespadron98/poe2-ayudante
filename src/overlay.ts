/**
 * Aviso propio encima del juego: una ventanita sin bordes, siempre arriba, que no toma el foco
 * (el juego sigue recibiendo el teclado y el mouse), deja pasar los clics y se oculta sola.
 * No depende de las notificaciones de Windows ni de "No molestar".
 *
 * Un solo proceso de PowerShell compila la ventana una vez y recibe los avisos por stdin
 * (cada línea: tipo, título y texto en base64). Se cierra cuando se cierra stdin.
 * Funciona con el juego en ventana o en ventana sin bordes, no en pantalla completa exclusiva.
 */
import { spawn, type ChildProcess } from "node:child_process";

export type OverlayKind = "MEJORA" | "REVISA" | "DESECHA" | "INFO";

const CSHARP = String.raw`
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public class PoeOverlay : Form {
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }

  Label title = new Label(), body = new Label();
  System.Windows.Forms.Timer hide = new System.Windows.Forms.Timer();

  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      var cp = base.CreateParams;
      // NOACTIVATE | TOOLWINDOW (sin barra de tareas) | TOPMOST | TRANSPARENT (deja pasar clics) | LAYERED
      cp.ExStyle |= 0x08000000 | 0x80 | 0x8 | 0x20 | 0x80000;
      return cp;
    }
  }

  public PoeOverlay() {
    FormBorderStyle = FormBorderStyle.None;
    ShowInTaskbar = false;
    TopMost = true;
    StartPosition = FormStartPosition.Manual;
    Opacity = 0.93;
    Width = 560; Height = 78;
    Padding = new Padding(12, 8, 12, 8);
    title.Font = new Font("Segoe UI", 13, FontStyle.Bold);
    title.ForeColor = Color.White; title.AutoSize = false; title.Dock = DockStyle.Top; title.Height = 28;
    body.Font = new Font("Segoe UI", 10.5f);
    body.ForeColor = Color.White; body.AutoSize = false; body.Dock = DockStyle.Fill;
    Controls.Add(body); Controls.Add(title);
    hide.Interval = 7000;
    hide.Tick += (s, e) => { hide.Stop(); Hide(); };
  }

  static string D(string b64) { return Encoding.UTF8.GetString(Convert.FromBase64String(b64)); }

  void Place() {
    int x, y;
    Rectangle scr = Screen.PrimaryScreen.WorkingArea;
    x = scr.Left + (scr.Width - Width) / 2; y = scr.Top + 60;
    foreach (var p in Process.GetProcesses()) {
      if (!p.ProcessName.StartsWith("PathOfExile")) continue;
      IntPtr h = p.MainWindowHandle;
      RECT r;
      if (h != IntPtr.Zero && !IsIconic(h) && GetWindowRect(h, out r) && r.R - r.L > 300) {
        x = r.L + (r.R - r.L - Width) / 2; y = r.T + 70; break;
      }
    }
    // HWND_TOPMOST, sin activar: SWP_NOACTIVATE | SWP_SHOWWINDOW
    SetWindowPos(Handle, new IntPtr(-1), x, y, Width, Height, 0x0010 | 0x0040);
  }

  public void ShowMessage(string kind, string t, string b) {
    BackColor = kind == "MEJORA" ? Color.FromArgb(28, 110, 52)
      : kind == "DESECHA" ? Color.FromArgb(140, 32, 32)
      : kind == "REVISA" ? Color.FromArgb(150, 100, 10)
      : Color.FromArgb(45, 45, 55);
    title.Text = t; body.Text = b;
    // Alto justo para el texto: los avisos con más de dos líneas se cortaban.
    Size need = TextRenderer.MeasureText(b, body.Font, new Size(Width - Padding.Horizontal - 6, 0), TextFormatFlags.WordBreak);
    Height = Math.Min(220, Padding.Vertical + title.Height + need.Height + 6);
    if (!Visible) Show();
    Place();
    hide.Stop(); hide.Start();
  }

  public static void Run() {
    var f = new PoeOverlay();
    // Crea la ventana sin mostrarla: solo se ve cuando llega un aviso.
    IntPtr unused = f.Handle;
    var reader = new Thread(() => {
      string line;
      while ((line = Console.In.ReadLine()) != null) {
        var p = line.Split('\t');
        if (p.Length < 3) continue;
        try {
          string k = D(p[0]), t = D(p[1]), b = D(p[2]);
          f.BeginInvoke((Action)(() => f.ShowMessage(k, t, b)));
        } catch { }
      }
      f.BeginInvoke((Action)(() => Application.ExitThread()));
    });
    reader.IsBackground = true;
    reader.Start();
    Application.Run();
  }
}
`;

const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
${CSHARP}
'@
[Console]::Out.WriteLine('ready')
[PoeOverlay]::Run()
`;

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

export class Overlay {
  private proc?: ChildProcess;
  private ready = false;
  private queue: string[] = [];
  error?: string;

  start(): void {
    if (process.platform !== "win32" || this.proc) return;
    const encoded = Buffer.from(SCRIPT, "utf16le").toString("base64");
    const ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", encoded], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc = ps;
    let err = "";
    ps.stdout!.on("data", (d: Buffer) => {
      if (!this.ready && d.toString().includes("ready")) {
        this.ready = true;
        for (const line of this.queue.splice(0)) ps.stdin!.write(line);
      }
    });
    ps.stderr!.on("data", (d: Buffer) => (err += d.toString()));
    ps.on("error", (e) => (this.error = e.message));
    ps.on("exit", (code) => {
      this.proc = undefined;
      this.ready = false;
      if (code) this.error = err.trim().split("\n").slice(-3).join(" ") || `el aviso terminó con código ${code}`;
    });
  }

  show(kind: OverlayKind, title: string, body: string): void {
    if (!this.proc) this.start();
    const line = `${b64(kind)}\t${b64(title)}\t${b64(body)}\n`;
    if (this.ready) this.proc?.stdin?.write(line);
    else this.queue.push(line);
  }

  stop(): void {
    this.proc?.stdin?.end();
    this.proc = undefined;
  }
}
