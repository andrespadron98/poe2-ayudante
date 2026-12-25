/** Cuenta en palabras lo que se leyó en una captura: agrupado por tipo, cuántos hay, dónde están y qué hacen. */
import type { IconInfo } from "./icons.ts";
import type { Found, GridReading } from "./stash.ts";

const isEssence = (i: IconInfo) => i.clase === "StackableCurrency" && /^Esencia/.test(i.nombres[0].es);
const GEAR =
  /Armour|Helmet|Gloves|Boots|Shield|Buckler|Targe|Foc(us|ii)|^Ring|Amulet|Belt|Sword|Axe|Mace|staff|Staff|Wand|Sceptre|bow|Bow|Quiver|Dagger|Claw|Spear|Flail|Talisman/;
export const isGear = (i: IconInfo) => GEAR.test(i.clase);
const GROUPS: [string, (i: IconInfo) => boolean][] = [
  ["Orbes y materiales", (i) => /Currency$/.test(i.clase) && !isEssence(i)],
  ["Esencias", isEssence],
  ["Runas y núcleos", (i) => i.clase === "SoulCore"],
  ["Gemas sin tallar", (i) => i.clase.startsWith("Uncut")],
  ["Gemas", (i) => i.clase.endsWith("Skill Gem")],
  ["Joyas", (i) => i.clase === "Jewel"],
  ["Frascos y viales", (i) => /Flask$|^Charm$/.test(i.clase)],
  ["Equipo", isGear],
  ["Otros", () => true],
];

/** Un objeto puede salir en un área unos niveles por encima de tu personaje. */
const LEVELS_AHEAD = 5;

/**
 * El nombre, y los otros que tienen el mismo dibujo (el orbe normal, el superior y el perfecto son
 * idénticos). Los que todavía no pueden salirte por tu nivel no se nombran.
 */
export function nameOf(icon: IconInfo, level?: number): string {
  const reachable = icon.nombres.filter((n) => level === undefined || n.desde <= level + LEVELS_AHEAD);
  const names = (reachable.length ? reachable : icon.nombres.slice(0, 1)).map((n) => n.es);
  const [first, ...rest] = names.filter((n, i) => i === 0 || !/ (forjad|perfeccionad)\S+ con runas$/.test(n));
  const others = rest.map((n) => (n.startsWith(`${first} `) ? n.slice(first.length + 1) : n));
  const more = others.length > 3 ? [...others.slice(0, 3), "otros"] : others;
  return first + (icon.unico ? " (único)" : "") + (more.length ? ` (o ${more.join(", o ")}: el dibujo es el mismo)` : "");
}

const place = (o: { fila: number; columna: number }) => `fila ${o.fila} col ${o.columna}`;
const few = (list: string[], max: number) => (list.length > max ? `${list.slice(0, max).join(", ")} y ${list.length - max} más` : list.join(", "));

function line(items: Found[], level?: number): string {
  const { icono, nivel, dudas } = items[0];
  const total = items.reduce((t, o) => t + (o.cantidad ?? 0), 0);
  const unread = items.filter((o) => o.cantidad === undefined).length;
  const count = total ? `${total}${unread ? ` y ${unread === 1 ? "una pila" : `${unread} pilas`} con un número que no pude leer` : ""}` : "no pude leer cuántos";
  const stacked = items.length > 1 && items.some((o) => o.cantidad !== 1);
  const where = few(items.map((o) => place(o) + (stacked ? `: ${o.cantidad ?? "?"}` : "")), 4);
  const red = items.filter((o) => o.enRojo).length;
  const notes = [
    ...(dudas ? [`se parece mucho a ${dudas.map((d) => nameOf(d, level)).join(" y a ")}`] : []),
    ...(items.some((o) => o.tapado) ? ["algo lo tapa en parte: el número puede estar cortado"] : []),
    ...(red ? [`${red < items.length ? `${red} ` : ""}en rojo: sin identificar, o tu personaje todavía no lo puede usar`] : []),
    ...(icono.clase.startsWith("Uncut") && nivel === undefined ? ["no pude leer el nivel"] : []),
  ];
  return (
    `- ${nameOf(icono, level)}${nivel ? `, nivel ${nivel}` : ""}: ${count} (${where})` +
    (notes.length ? ` [${notes.join("; ")}]` : "") +
    (icono.hace ? `. ${icono.hace}` : "")
  );
}

/** "alijo" o "bolsa" si se ve entera; undefined si es una tienda o un recorte. */
export function gridKind(g: { columnas: number; filas: number }): "alijo" | "bolsa" | undefined {
  if (g.columnas === g.filas && (g.columnas === 12 || g.columnas === 24)) return "alijo";
  return g.columnas === 12 && g.filas === 5 ? "bolsa" : undefined;
}

/** `title`: cómo llamarla, si se sabe ("Pestaña 1 del alijo"). `level`: nivel del personaje. */
export function describeGrid(g: GridReading, title?: string, level?: number): string {
  const kind = gridKind(g);
  const what = title ?? (kind === "alijo" ? "Pestaña del alijo" : kind === "bolsa" ? "Bolsa" : `Cuadrícula de ${g.columnas}×${g.filas} casillas`);
  const unknown = g.desconocidas.length
    ? `${g.objetos.length ? "\n" : " "}Sin reconocer: ${g.desconocidas.length > 8 ? `${g.desconocidas.length} casillas` : few(g.desconocidas.map(place), 8)} (tapadas, cortadas por el borde o fuera de la base).`
    : "";
  if (!g.objetos.length) return `**${what}:** ${unknown ? "no reconocí nada." : "vacía."}${unknown}`;

  const same = new Map<string, Found[]>();
  for (const o of g.objetos) {
    // Lo dudoso o tapado va en su propia línea, para no ensuciar la cuenta de lo seguro.
    const key = [o.icono.clase, o.icono.nombres[0].es, o.nivel, o.tapado, o.dudas?.map((d) => d.nombres[0].es)].join("|");
    same.set(key, [...(same.get(key) ?? []), o]);
  }
  const left = new Set(same.values());
  const sections = GROUPS.map(([name, belongs]) => {
    const mine = [...left].filter((items) => belongs(items[0].icono));
    for (const m of mine) left.delete(m);
    mine.sort((a, b) => a[0].icono.nombres[0].es.localeCompare(b[0].icono.nombres[0].es, "es") || (a[0].nivel ?? 0) - (b[0].nivel ?? 0));
    return mine.length ? `\n${name}:\n${mine.map((items) => line(items, level)).join("\n")}` : "";
  });
  return `**${what}** (${g.objetos.length} casillas con objetos)${sections.filter(Boolean).map((s) => `\n${s.slice(1)}`).join("\n")}${unknown ? `\n${unknown}` : ""}`;
}
