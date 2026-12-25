/**
 * Genera data/arbol.json (nombres y estadísticas de las pasivas, en inglés) a partir del
 * tree.json público del proyecto HivemindOverlord/poe2-mcp. Solo hace falta una vez por parche.
 *   npm run arbol                 descarga el tree.json de GitHub
 *   npm run arbol -- <tree.json>  usa un archivo que ya tienes
 */
import fs from "node:fs";
import { slimTree } from "../src/build.ts";
import { config, treeFile } from "../src/config.ts";

const SOURCE = "https://raw.githubusercontent.com/HivemindOverlord/poe2-mcp/HEAD/data/game/passive_tree/tree.json";
const local = process.argv[2];

let text: string;
if (local) {
  text = fs.readFileSync(local, "utf8");
} else {
  console.log(`Descargando ${SOURCE} ...`);
  const res = await fetch(SOURCE, { headers: { "User-Agent": "Mozilla/5.0 (compatible)" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  text = await res.text();
}
const tree = slimTree(JSON.parse(text));
fs.mkdirSync(config.dataDir, { recursive: true });
fs.writeFileSync(treeFile, JSON.stringify(tree));
console.log(`Listo: ${Object.keys(tree).length} nodos en ${treeFile} (${(fs.statSync(treeFile).size / 1024).toFixed(0)} KB)`);
