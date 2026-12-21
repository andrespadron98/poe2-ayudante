/**
 * Notificación de Windows (toast) encima del juego. Usa la API de notificaciones de Windows
 * desde PowerShell 5.1, que viene con Windows 10/11. El título y el texto viajan en base64
 * para que ningún carácter del objeto copiado pueda romper el script.
 *
 * Se ve con el juego en ventana o "pantalla completa sin bordes". En pantalla completa
 * exclusiva, o con "No molestar" activo mientras juegas, Windows puede ocultarla.
 */
import { spawn } from "node:child_process";

// Identificador de PowerShell, registrado en todo Windows: permite mostrar toasts sin instalar nada.
const APP_ID = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

function script(title: string, body: string): string {
  return `
$ErrorActionPreference = 'Stop'
$dec = { param($s) [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) }
$title = [Security.SecurityElement]::Escape((& $dec '${b64(title)}'))
$body = [Security.SecurityElement]::Escape((& $dec '${b64(body)}'))
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast scenario='default'><visual><binding template='ToastGeneric'><text>$title</text><text>$body</text></binding></visual><audio silent='true'/></toast>")
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
$toast.ExpirationTime = [DateTimeOffset]::Now.AddMinutes(2)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${APP_ID}').Show($toast)
`;
}

/** Muestra la notificación. Devuelve el error de PowerShell si falló (para mostrarlo en la consola). */
export function notify(title: string, body: string): Promise<string | undefined> {
  if (process.platform !== "win32") return Promise.resolve("Las notificaciones solo funcionan en Windows.");
  const encoded = Buffer.from(script(title, body), "utf16le").toString("base64");
  return new Promise((resolve) => {
    const ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let err = "";
    ps.stderr.on("data", (d) => (err += d));
    ps.on("error", (e) => resolve(e.message));
    ps.on("close", (code) => resolve(code === 0 ? undefined : err.trim() || `PowerShell terminó con código ${code}`));
  });
}
