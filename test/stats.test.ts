import { test } from "node:test";
import assert from "node:assert/strict";
import { parseItem } from "../src/item.ts";
import { evadeChance, powerOf, spellLevels } from "../src/power.ts";
import { addBonuses, cleanLine, itemStats, statsFromLines, unmeasured, zeroBonuses, type Bonuses } from "../src/stats.ts";
import { weaponType } from "../src/weapons.ts";

const item = (cls: string, body: string) => parseItem(`Clase de objeto: ${cls}\nRareza: Raro\nNombre\nBase\n--------\n${body}\n`);

test("limpia rangos y marcas sin tocar el número", () => {
  assert.equal(cleanLine("24(22-25)% más de daño de hechizos"), "24% más de daño de hechizos");
  assert.equal(cleanLine("Ganas el 24% del daño como daño de rayo extra (rune)"), "Ganas el 24% del daño como daño de rayo extra");
  assert.equal(cleanLine("+7.2(6.1-9) al espíritu — Valor fijo"), "+7.2 al espíritu");
});

test("lee un báculo de hechizos completo, con runas y engarces", () => {
  const st = itemStats(
    item(
      "Báculos",
      `Requiere: Nivel 19, 19 (augmented) Int
--------
Engarces: S S
--------
Ganas el 24% del daño como daño de rayo extra (rune)
--------
24(22-25)% más de daño de hechizos
+60(57-66) al maná máximo
Ganas el 39(37-42)% del daño como daño de hielo extra
50(44-50)% más de daño de hechizos
Bonificación de daño crítico de los hechizos aumentada un 27(23-29)%
+9(9-12) a la inteligencia
+1 al nivel de todas las habilidades de hechizos de rayo
+2 al nivel de todas las habilidades de hechizos
Los aliados que están en tu presencia tienen la velocidad de lanzamiento de hechizos aumentada un 6(5-8)%`,
    ),
  );
  assert.equal(st.spell.more, 74);
  assert.deepEqual([st.extra.rayo, st.extra.hielo], [24, 39]);
  assert.deepEqual([st.spell.critBonus, st.critBonus], [27, 0]); // solo de hechizos
  assert.equal(st.attr.int, 9);
  assert.deepEqual([spellLevels(st, "rayo"), spellLevels(st, "hielo"), st.levels], [3, 2, 0]);
  assert.equal(st.spell.speed, 0); // eso es para los aliados
  assert.equal(st.weapon, undefined); // no pega con el arma
  assert.equal(st.freeSockets, 0);
  assert.equal(st.runes.extra.rayo, 24);
  assert.equal(st.runes.spell.more, 0);
  assert.deepEqual(st.req, { level: 19, str: 0, dex: 0, int: 19, unmet: [] });
});

test("en armaduras vale la propiedad; en joyas, el número plano", () => {
  const gloves = itemStats(
    item("Guantes", "Escudo de energía: 34 (augmented)\n--------\nEscudo de energía aumentado un 18(14-20)%\n+14(10-17) al escudo de energía máximo\n+12(11-15)% a la resistencia al fuego"),
  );
  assert.equal(gloves.es, 34);
  assert.equal(gloves.esInc, 0); // el aumento es de la pieza y ya está en los 34
  const amulet = itemStats(item("Amuletos", "+30(20-30) al escudo de energía máximo\nEscudo de energía máximo aumentado un 12(10-14)%"));
  assert.deepEqual([amulet.es, amulet.esInc], [30, 12]);
});

test("separa lo de ataques de lo de hechizos, y no cuenta esbirros ni condiciones", () => {
  const st = itemStats(
    item(
      "Anillos",
      `Agrega de 1 a 14(10-15) de daño de rayo a los ataques
Los esbirros infligen el daño aumentado un 39(30-50)%
Daño de hechizos aumentado un 20(15-25)% mientras tengas el escudo de energía lleno
Ganas el 10% del daño físico como daño de hielo extra`,
    ),
  );
  assert.deepEqual([st.spell.inc, st.incAll, st.incType.rayo, st.extra.hielo], [0, 0, 0, 0]);
  assert.deepEqual([st.attack.flat.rayo, st.attack.physAs.hielo], [7.5, 10]);
  assert.deepEqual(unmeasured(st, "ataques"), []);
  assert.deepEqual(unmeasured(st), ["Daño de hechizos aumentado un 20% mientras tengas el escudo de energía lleno"]);
});

test("lee los nodos del árbol (inglés) y suma atributos dobles", () => {
  const b = statsFromLines(["15% increased maximum Energy Shield", "10% increased Spell Damage", "5% reduced Cast Speed", "+3% to all Elemental Resistances", "Minions have 10% increased maximum Life", "Gain 4% of Damage as Extra Lightning Damage"]);
  assert.deepEqual([b.esInc, b.spell.inc, b.spell.speed, b.lifeInc, b.extra.rayo], [15, 10, -5, 0, 4]);
  assert.deepEqual(b.res, { fuego: 3, hielo: 3, rayo: 3, caos: 0 });
  assert.deepEqual(itemStats(item("Anillos", "+9 a la fuerza y a la inteligencia\n+3 a todos los atributos")).attr, { str: 12, dex: 3, int: 12 });
});

test("vida y escudo de energía calculados coinciden con el panel real del personaje", () => {
  const res = { fuego: 73, hielo: 77, rayo: 83, caos: 0 };
  const at = (level: number, esInc: number) => powerOf({ ...zeroBonuses(), life: 99, es: 132, esInc, armour: 119 }, res, level, 22);
  assert.equal(Math.round(at(26, 108).life), 491);
  assert.equal(Math.round(at(26, 108).es), 275);
  assert.equal(Math.round(at(29, 166).life), 527);
  assert.equal(Math.round(at(31, 166).life), 551);
  assert.equal(Math.round(at(31, 166).es), 351);
});

const RES = { fuego: 75, hielo: 75, rayo: 75, caos: 0 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("más daño multiplica y daño aumentado se diluye con lo que ya tienes", () => {
  const base = zeroBonuses();
  base.spell.inc = 116;
  base.incElemental = 56;
  const gain = (line: string) => powerOf(addBonuses(base, statsFromLines([line])), RES, 31, 15).damage / powerOf(base, RES, 31, 15).damage;
  near(gain("20% más de daño de hechizos"), 1.2);
  near(gain("Daño de hechizos aumentado un 20%"), 2.92 / 2.72);
  near(gain("+1 al nivel de todas las habilidades de hechizos"), 1.18);
  near(gain("+1 al nivel de todas las habilidades de hechizos de hielo"), 1); // los tuyos son de rayo
  near(gain("Velocidad de ataque aumentada un 20%"), 1);
});

const SWORD = item(
  "Espadas a una mano",
  `Daño físico: 26-55 (augmented)
Probabilidad de impacto crítico: 8.75% (augmented)
Ataques por segundo: 1.40
--------
Alcance de los golpes cuerpo a cuerpo aumentado un 25% con esta arma
--------
Daño físico aumentado un 52(50-64)%
Probabilidad de impacto crítico aumentada un 25(17-26)%
El 6.59(6-6.9)% del daño físico se absorbe como vida`,
);

test("un arma de ataque vale lo que muestra: sus propios modificadores no se cuentan dos veces", () => {
  const st = itemStats(SWORD);
  assert.deepEqual(st.weapon, { hit: { rayo: 0, hielo: 0, fuego: 0, caos: 0, fisico: 40.5 }, crit: 8.75, critBonus: 0, aps: 1.4 });
  assert.deepEqual([st.incType.fisico, st.critChance], [0, 0]);
  assert.deepEqual(unmeasured(st, "ataques"), ["El 6.59% del daño físico se absorbe como vida"]);
  const spear = itemStats(item("Lanzas", "Daño físico: 16-27\nDaño elemental: 1-3 (fire), 1-17 (lightning)\nProbabilidad de impacto crítico: 5.60% (augmented)\nAtaques por segundo: 1.55\n--------\nAgrega de 1(1-2) a 3(3-5) de daño de fuego"));
  assert.deepEqual(spear.weapon?.hit, { rayo: 9, hielo: 0, fuego: 2, caos: 0, fisico: 21.5 });
  const english = itemStats(parseItem("Item Class: One Hand Maces\nRarity: Rare\nX\nY\n--------\nPhysical Damage: 10-20\nCold Damage: 3-5 (cold)\nCritical Hit Chance: 5.00%\nAttacks per Second: 1.45\n--------\n+15% to Critical Damage Bonus\n40% increased Physical Damage"));
  assert.deepEqual(english.weapon, { hit: { rayo: 0, hielo: 4, fuego: 0, caos: 0, fisico: 15 }, crit: 5, critBonus: 15, aps: 1.45 });
  assert.deepEqual([english.critBonus, english.incType.fisico], [0, 0]);
});

test("las pasivas de una clase de arma solo cuentan si la llevas", () => {
  const lines = ["10% increased Damage with Swords", "12% increased Attack Speed with Spears", "8% increased Damage with One Handed Weapons", "15% increased Damage with Two Handed Melee Weapons", "10% increased Physical Damage"];
  const sword = statsFromLines(lines, weaponType(SWORD));
  assert.deepEqual([sword.attack.inc, sword.attack.speed, sword.incType.fisico], [18, 0, 10]);
  assert.deepEqual([statsFromLines(lines).attack.inc, statsFromLines(lines, weaponType(item("Báculos", "x"))).attack.inc], [0, 0]);
});

test("daño de ataques: sale del arma, y suman lo plano, lo aumentado y la velocidad", () => {
  const weapon = itemStats(SWORD).weapon!;
  const play = { style: "ataques" as const, element: "rayo" as const, weaponType: weaponType(SWORD) };
  const dmg = (b: Bonuses, weapons = [weapon]) => powerOf(b, RES, 31, 15, { ...play, weapons }).damage;
  const base = dmg(zeroBonuses());
  const gain = (line: string) => dmg(statsFromLines([line])) / base;
  near(gain("Agrega de 1 a 14(10-15) de daño de rayo a los ataques"), 48 / 40.5);
  near(gain("Daño físico aumentado un 20%"), 1.2);
  near(gain("Daño cuerpo a cuerpo aumentado un 20%"), 1.2);
  near(gain("Daño de proyectiles aumentado un 20%"), 1); // la espada no los dispara
  near(gain("Velocidad de ataque aumentada un 7%"), 1.07);
  near(gain("Daño de hechizos aumentado un 50%"), 1);
  near(gain("Ganas el 10% del daño físico como daño de hielo extra"), 1.1);
  near(dmg(zeroBonuses(), [weapon, { ...weapon, aps: 0.7 }]) / base, 0.75); // con dos armas, el promedio
});

test("evasión y bloqueo: poca evasión no sirve de nada, y el bloqueo tiene tope", () => {
  assert.equal(evadeChance(15, 31), 0);
  near(evadeChance(600, 30), 1 - (1.25 * 242) / (242 + 180));
  assert.ok(evadeChance(600, 60) < 0.05); // la misma evasión rinde menos contra monstruos de más nivel
  const p = (b: Partial<Bonuses>) => powerOf({ ...zeroBonuses(), life: 100, ...b }, RES, 31, 15);
  assert.ok(p({ evasion: 600 }).toughness > p({}).toughness);
  assert.ok(p({ block: 25 }).toughness > p({}).toughness);
  assert.equal(p({ block: 25, blockInc: 40 }).block, 0.35);
  assert.equal(p({ block: 60, blockInc: 40 }).block, 0.5);
});

test("un escudo suma su bloqueo, armadura y evasión", () => {
  const shield = itemStats(item("Escudos", "Probabilidad de bloqueo: 26%\nArmadura: 60 (augmented)\nEvasión: 45\n--------\nArmadura y evasión aumentadas un 30(20-32)%\n+9 a la evasión"));
  assert.deepEqual([shield.block, shield.armour, shield.evasion, shield.armourInc, shield.evasionInc], [26, 60, 45, 0, 0]);
  const amulet = itemStats(item("Amuletos", "Evasión aumentada un 12(10-14)%\n+20 a la evasión"));
  assert.deepEqual([amulet.evasion, amulet.evasionInc], [20, 12]);
});

test("la resistencia que pasa de 75% vale algo porque cada acto baja 10%", () => {
  const p = (fuego: number) => powerOf({ ...zeroBonuses(), life: 100, es: 100 }, { fuego, hielo: 75, rayo: 75, caos: 0 }, 31, 15).toughness;
  assert.ok(p(85) > p(75));
  assert.ok(p(75) - p(65) > 2 * (p(85) - p(75))); // pero mucho menos que la que falta
  assert.equal(p(95), p(85)); // y más allá del próximo acto, nada
});
