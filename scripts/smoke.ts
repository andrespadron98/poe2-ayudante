/**
 * Prueba rápida: levanta el servidor MCP como lo haría Claude Code y llama a
 * sus herramientas de solo lectura. Uso: npm run smoke
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, "src", "index.ts")],
  env: { ...process.env } as Record<string, string>,
  stderr: "inherit",
});
const client = new Client({ name: "smoke", version: "0.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log("Herramientas:", tools.map((t) => t.name).join(", "));

for (const [name, args] of [
  ["estado_actual", { eventos: 8 }],
  ["ultimo_item_copiado", {}],
  ["mi_equipo", {}],
  ["leer_captura", {}],
] as const) {
  const res = await client.callTool({ name, arguments: args });
  const content = res.content as { type: string; text: string }[];
  console.log(`\n===== ${name} =====\n${content.map((c) => c.text).join("\n")}`);
}
await client.close();
