/**
 * Leer y guardar los archivos de data/ cuando hay más de un proceso a la vez: el vigilante, el
 * servidor MCP y la terminal comparten los mismos.
 */
import fs from "node:fs";

/** Windows deja un archivo ocupado un instante mientras otro proceso lo guarda: se espera y se reintenta. */
function whenFree<T>(use: () => T): T {
  for (let attempt = 1; ; attempt++) {
    try {
      return use();
    } catch (e) {
      const busy = ["EPERM", "EBUSY", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "");
      if (!busy || attempt >= 10) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * attempt);
    }
  }
}

/**
 * `fallback` si el archivo no existe o quedó ilegible. Si solo está ocupado no: darlo por vacío
 * borraría lo guardado la próxima vez que se escriba.
 */
export function readJson<T>(file: string, fallback: T): T {
  let text: string;
  try {
    text = whenFree(() => fs.readFileSync(file, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw e;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/** Escribe a un archivo temporal propio de cada proceso y lo renombra, para no dejar nunca un JSON a medias. */
export function writeJson(file: string, value: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8");
  try {
    whenFree(() => fs.renameSync(tmp, file));
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}
