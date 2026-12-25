/**
 * Lee imágenes (PNG, JPG, WebP) con los decodificadores que trae Windows, sin librerías.
 * Un solo proceso de PowerShell lee todas las rutas por stdin y devuelve los píxeles por stdout.
 */
import { spawn } from "node:child_process";

/** Píxeles en RGBA, 8 bits por canal, sin premultiplicar. */
export interface Image {
  width: number;
  height: number;
  data: Uint8Array;
}

// Cada ruta llega en base64 (los nombres pueden traer acentos). Por cada una sale ancho, alto y los
// píxeles en BGRA; ancho 0 si no se pudo leer.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, WindowsBase
$out = [Console]::OpenStandardOutput()
$none = New-Object byte[] 8
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line) { continue }
  try {
    $fs = [IO.File]::OpenRead([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)))
    try {
      $frame = [Windows.Media.Imaging.BitmapDecoder]::Create($fs, 'PreservePixelFormat', 'OnLoad').Frames[0]
      $bmp = New-Object Windows.Media.Imaging.FormatConvertedBitmap($frame, [Windows.Media.PixelFormats]::Bgra32, $null, 0)
      $px = New-Object byte[] ($bmp.PixelWidth * $bmp.PixelHeight * 4)
      $bmp.CopyPixels($px, $bmp.PixelWidth * 4, 0)
    } finally { $fs.Close() }
    $out.Write([BitConverter]::GetBytes([int]$bmp.PixelWidth), 0, 4)
    $out.Write([BitConverter]::GetBytes([int]$bmp.PixelHeight), 0, 4)
    $out.Write($px, 0, $px.Length)
  } catch { $out.Write($none, 0, 8) }
}
$out.Flush()
`;

/** Las imágenes en el mismo orden que las rutas; undefined donde no se pudo leer. */
export async function readImages(files: string[], timeoutMs = 120_000): Promise<(Image | undefined)[]> {
  if (process.platform !== "win32") throw new Error("Leer imágenes solo funciona en Windows.");
  if (!files.length) return [];
  const encoded = Buffer.from(SCRIPT, "utf16le").toString("base64");
  const proc = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });
  const timer = setTimeout(() => proc.kill(), timeoutMs);
  proc.stdin.on("error", () => {}); // si el proceso muere antes de leer, el error útil es el de abajo
  proc.stdin.end(files.map((f) => Buffer.from(f, "utf8").toString("base64")).join("\n") + "\n");
  const chunks: Buffer[] = [];
  try {
    for await (const chunk of proc.stdout) chunks.push(chunk as Buffer);
  } finally {
    clearTimeout(timer);
  }
  const raw = Buffer.concat(chunks);
  const out: (Image | undefined)[] = [];
  for (let at = 0; out.length < files.length; ) {
    if (at + 8 > raw.length) throw new Error("Windows no terminó de leer las imágenes.");
    const width = raw.readInt32LE(at);
    const height = raw.readInt32LE(at + 4);
    at += 8;
    const data = Uint8Array.prototype.slice.call(raw, at, at + width * height * 4);
    at += width * height * 4;
    for (let i = 0; i < data.length; i += 4) [data[i], data[i + 2]] = [data[i + 2], data[i]];
    out.push(width ? { width, height, data } : undefined);
  }
  return out;
}

/**
 * Recorta un rectángulo (con decimales) y lo lleva a w x h promediando el área que cubre cada píxel.
 * Devuelve RGBA premultiplicado en números con decimales (0-255); lo que cae fuera queda transparente.
 */
export function resample(img: Image, x0: number, y0: number, x1: number, y1: number, w: number, h: number): Float32Array {
  const cols = spans(x0, x1, w, img.width);
  const rows = spans(y0, y1, h, img.height);
  const out = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0, total = 0;
      for (const [sy, wy] of rows[y]) {
        for (const [sx, wx] of cols[x]) {
          const weight = wx * wy;
          total += weight;
          if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) continue;
          const i = (sy * img.width + sx) * 4;
          const alpha = (img.data[i + 3] / 255) * weight;
          r += img.data[i] * alpha;
          g += img.data[i + 1] * alpha;
          b += img.data[i + 2] * alpha;
          a += 255 * alpha;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = r / total;
      out[o + 1] = g / total;
      out[o + 2] = b / total;
      out[o + 3] = a / total;
    }
  }
  return out;
}

/** Para cada píxel de destino, qué píxeles de origen cubre y cuánto de cada uno. */
function spans(from: number, to: number, n: number, limit: number): [number, number][][] {
  const step = (to - from) / n;
  return Array.from({ length: n }, (_, i) => {
    const a = from + i * step;
    const b = a + step;
    const list: [number, number][] = [];
    for (let s = Math.floor(a); s < b; s++) {
      const cover = Math.min(b, s + 1) - Math.max(a, s);
      if (cover > 1e-6) list.push([s, cover]);
    }
    return list.length ? list : [[Math.min(limit - 1, Math.max(0, Math.floor(a))), 1]];
  });
}
