/**
 * Baja los dibujos y los nombres en español de los objetos, para reconocerlos en una captura
 * (data/iconos.json y data/iconos.bin). Hace falta una vez, y de nuevo después de un parche grande.
 *   npm run iconos
 *
 * Los datos son los del juego, publicados por RePoE (https://repoe-fork.github.io/poe2/).
 * Quedan solo en tu PC: no se incluyen en este proyecto.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "../src/config.ts";
import { saveIcons, thumbnail, type Icon, type IconInfo } from "../src/icons.ts";
import { readImages } from "../src/image.ts";

const SOURCE = "https://repoe-fork.github.io/poe2/";
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible)" };
/** Cosas del primer juego que siguen en los datos y nunca aparecen en este. */
const NOT_HERE =
  /^(Heist|Incubator|AtlasUpgrade|HiddenItem|UniqueFragment|PantheonSoul|Microtransaction|MiscMapItem|Delve|MemoryLine|Archnemesis|DivinationCard|SentinelDrone|FishingRod|ConventionTreasure|SkillGemToken|TrapTool|AssassinCoin|GiftBox)|_OLD$/;

interface BaseItem {
  name: string;
  item_class: string;
  inventory_width: number;
  inventory_height: number;
  drop_level?: number;
  release_state?: string;
  properties?: { description?: string; stack_size?: number };
  visual_identity?: { dds_file?: string };
}
interface Augment {
  categories: Record<string, { target?: string | string[]; stat_text?: string[] }>;
}

async function get(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
      if (res.ok) return res;
      if (res.status === 404 || attempt >= 3) throw new Error(`HTTP ${res.status} en ${url}`);
    } catch (e) {
      if (attempt >= 3 || (e as Error).message.startsWith("HTTP 404")) throw e;
    }
    await new Promise((r) => setTimeout(r, 500 * attempt));
  }
}
const download = async (art: string, kind: "webp" | "png") => Buffer.from(await (await get(`${SOURCE}${encodeURI(art)}.${kind}`)).arrayBuffer());
const json = async <T>(file: string) => (await get(SOURCE + file)).json() as Promise<T>;

/** "[Shock|electrocución]" -> "electrocución". */
const plain = (s: string) => s.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1").replace(/\s+/g, " ").trim();

const noLevel = (name: string) => name.replace(/ \((nivel|level) \d+\)$/i, "");

console.log("Bajando los nombres...");
const [es, en, uniqueEs, uniqueEn, augments, home] = await Promise.all([
  json<Record<string, BaseItem>>("Spanish/base_items.min.json"),
  json<Record<string, BaseItem>>("base_items.min.json"),
  json<Record<string, BaseItem>>("Spanish/uniques.min.json"),
  json<Record<string, BaseItem>>("uniques.min.json"),
  json<Record<string, Augment>>("Spanish/augments.min.json"),
  get(SOURCE).then((r) => r.text()),
]);
const version = /PoE2 version ([\d.]+)/.exec(home)?.[1] ?? "desconocida";

/** Un dibujo puede ser de varios objetos: el orbe normal, el superior y el perfecto se ven igual. */
const byArt = new Map<string, IconInfo>();
function add(item: BaseItem, english: string | undefined, extra: Partial<IconInfo>): void {
  const art = item.visual_identity?.dds_file?.replace(/\.dds$/, "");
  if (!art || !item.name || /DNT|UNUSED/.test(item.name) || NOT_HERE.test(item.item_class)) return;
  let info = byArt.get(art);
  if (!info) byArt.set(art, (info = { nombres: [], clase: item.item_class, w: item.inventory_width, h: item.inventory_height, ...extra }));
  // El mismo objeto en varios niveles es uno solo: el nivel se lee de la casilla.
  const name = noLevel(item.name);
  if (!info.nombres.some((n) => n.es === name)) info.nombres.push({ es: name, en: noLevel(english ?? item.name), desde: item.drop_level ?? 0 });
}
for (const [id, item] of Object.entries(es)) {
  if (item.release_state !== "released") continue;
  const slots = Object.values(augments[id]?.categories ?? {}).flatMap((c) => (c.stat_text?.length ? `${[c.target ?? ""].flat().map(plain).join(", ")}: ${c.stat_text.map(plain).join(" y ")}` : []));
  // La descripción de una gema sin tallar habla de un nivel, y el dibujo es el mismo para todos.
  const does = item.item_class.startsWith("Uncut") ? "" : slots.join(". ") || plain(item.properties?.description ?? "");
  add(item, en[id]?.name, { ...(item.properties?.stack_size && { pila: item.properties.stack_size }), ...(does && { hace: does }) });
}
const englishUnique = new Map(Object.values(uniqueEn).map((u) => [u.visual_identity?.dds_file, u.name]));
for (const item of Object.values(uniqueEs)) add(item, englishUnique.get(item.visual_identity?.dds_file), { unico: true });
for (const info of byArt.values()) info.nombres.sort((a, b) => a.desde - b.desde);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poe2-iconos-"));
try {
  const all = [...byArt];
  // WebP pesa cinco veces menos, pero hay Windows que no lo abren: ahí se usa PNG.
  const sample = path.join(dir, "prueba.webp");
  fs.writeFileSync(sample, await download(all[0][0], "webp"));
  const [opened] = await readImages([sample]);
  const kind = opened ? "webp" : "png";
  console.log(`Bajando ${all.length} dibujos (unos ${opened ? 25 : 70} MB)...`);

  const icons: Icon[] = [];
  const preparing: Promise<void>[] = [];
  const prepare = async (batch: { info: IconInfo; file: string }[]) => {
    const images = await readImages(batch.map((b) => b.file));
    images.forEach((img, i) => {
      const { info, file } = batch[i];
      if (img) icons.push({ ...info, data: thumbnail(img, info.w, info.h) });
      fs.rmSync(file, { force: true });
    });
  };
  // Se preparan de a tandas mientras siguen bajando los demás.
  let batch: { info: IconInfo; file: string }[] = [];
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: 24 }, async () => {
      while (next < all.length) {
        const n = next++;
        const [art, info] = all[n];
        const file = path.join(dir, `${n}.${kind}`);
        const data = await download(art, kind).catch(() => undefined);
        if (data) {
          fs.writeFileSync(file, data);
          batch.push({ info, file });
        }
        if (batch.length >= 200) {
          preparing.push(prepare(batch));
          batch = [];
        }
        done++;
        if (Math.floor((done / all.length) * 10) > Math.floor(((done - 1) / all.length) * 10)) console.log(`  ${Math.floor((done / all.length) * 10) * 10}%`);
      }
    }),
  );
  preparing.push(prepare(batch));
  await Promise.all(preparing);
  if (icons.length < all.length * 0.95) throw new Error(`Solo se pudieron preparar ${icons.length} de ${all.length} dibujos. Inténtalo de nuevo más tarde.`);
  saveIcons(config.dataDir, { version, icons });
  console.log(`Listo: ${icons.length} objetos de la versión ${version} en ${config.dataDir}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
