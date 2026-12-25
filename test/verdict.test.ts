import { test } from "node:test";
import assert from "node:assert/strict";
import { parseItem } from "../src/item.ts";
import { statsFromLines, zeroBonuses } from "../src/stats.ts";
import { itemStats, jewelNote, verdictFor } from "../src/verdict.ts";

const OLD_HELMET = parseItem(`Clase de objeto: Cascos
Rareza: Raro
Mirada de víbora
Capucha gastada
--------
Evasión: 39 (augmented)
--------
Requiere: Nivel 12
--------
+8(7-10) a la vida máxima
+8(6-10)% a la resistencia al hielo
`);

const NEW_HELMET = parseItem(`Clase de objeto: Cascos
Rareza: Raro
Visor de arrebato
Corona de cultista
--------
Armadura: 54
Escudo de energía: 19
--------
Requiere: Nivel 16, 15 Fue, 15 Int
--------
+26(20-29) a la vida máxima
+14(11-15)% a la resistencia al hielo
+7(6-10)% a la resistencia al fuego
`);

const gear = { casco: { item: OLD_HELMET } };

test("lee vida, escudo de energía y requisitos", () => {
  const st = itemStats(NEW_HELMET);
  assert.equal(st.life, 26);
  assert.equal(st.es, 19);
  assert.deepEqual(st.req, { level: 16, str: 15, dex: 0, int: 15, unmet: [] });
});

test("MEJORA cuando solo gana", () => {
  const v = verdictFor(NEW_HELMET, ["casco"], gear, { level: 25 });
  assert.equal(v.verdict, "MEJORA");
  assert.match(v.body, /hielo \+6%/);
  assert.match(v.body, /vida \+18/);
});

test("DESECHA cuando solo pierde", () => {
  const v = verdictFor(OLD_HELMET, ["casco"], { casco: { item: NEW_HELMET } }, {});
  assert.equal(v.verdict, "DESECHA");
});

test("una joya se mide como algo que se suma, sin sacarte nada", () => {
  const jewel = (mods: string) => parseItem(`Clase de objeto: Joyas\nRareza: Mágico\nZafiro\n--------\nNivel de objeto: 25\n--------\n${mods}\n--------\nColócala en un engarce de joya del Árbol de habilidades pasivas.`);
  const ch = { level: 31, style: "hechizos" as const, element: "rayo" as const };
  const v = jewelNote(jewel("Daño de hechizos aumentado un 12(5-15)%"), gear, ch)!;
  assert.match(v.body, /En un engarce de joya de tu árbol: daño \+\d+%/);
  assert.doesNotMatch(v.body, /-\d/);
  assert.match(jewelNote(jewel("Daño de esbirros aumentado un 10%"), gear, ch)!.body, /casi no cambia nada/);
  assert.match(jewelNote(jewel("Sin identificar"), gear, ch)!.title, /Sin identificar — Zafiro/);
  assert.equal(jewelNote(NEW_HELMET, gear, ch), undefined);
});

test("lo que pasa de 75% no cuenta como ganancia", () => {
  const ch = { res: { fuego: 80, hielo: 80, rayo: 60, caos: 0 } };
  const v = verdictFor(NEW_HELMET, ["casco"], gear, ch);
  // Gana vida y ES, pero las resistencias ya están sobre el tope: sigue siendo mejora por la vida.
  assert.equal(v.verdict, "MEJORA");
  assert.doesNotMatch(v.body, /hielo/);
});

test("avisa requisitos que no cumples y no lo da como mejora", () => {
  // El juego marca con "(unmet)" lo que no cumples, con el atributo abreviado o completo.
  for (const req of ["Nivel 16, 15 (unmet) Fue, 15 Int", "15 (unmet) Fuerza, 15 Int"]) {
    const item = parseItem(NEW_HELMET.raw.replace("Nivel 16, 15 Fue, 15 Int", req));
    const v = verdictFor(item, ["casco"], gear, { level: 25, attributes: { str: 10, dex: 7, int: 77 } });
    assert.equal(v.verdict, "REVISA");
    assert.match(v.body, /pide 15 de Fuerza \(tienes 10\)/);
  }
  assert.match(verdictFor(NEW_HELMET, ["casco"], gear, { level: 12 }).body, /pide nivel 16/);
});

test("avisa si la pieza que te sacas te daba el atributo que pide la nueva, o que usa otra tuya", () => {
  const glove = (name: string, req: string, mods: string) =>
    parseItem(`Clase de objeto: Guantes\nRareza: Raro\n${name}\nGuantes\n--------\nRequiere: ${req}\n--------\n${mods}\n`);
  const mine = glove("Míos", "Nivel 12", "+9(9-12) a la destreza\n+10 a la vida máxima");
  const ch = { level: 31, attributes: { str: 22, dex: 16, int: 86 } };
  const better = glove("Nuevos", "Nivel 16, 16 Des", "+90 a la vida máxima");
  assert.match(verdictFor(better, ["guantes"], { guantes: { item: mine } }, ch).body, /pide 16 de Destreza y al cambiar la pieza quedas con 7/);
  const easy = glove("Nuevos", "Nivel 16", "+90 a la vida máxima");
  const boots = parseItem("Clase de objeto: Botas\nRareza: Raro\nPasos\nBotas\n--------\nRequiere: Nivel 10, 14 Des\n--------\n+5 a la vida máxima\n");
  assert.match(verdictFor(easy, ["guantes"], { guantes: { item: mine }, botas: { item: boots } }, ch).body, /sin Destreza para tu Pasos/);
});

test("reconoce lo que ya llevas puesto y lo sin guardar", () => {
  assert.match(verdictFor(OLD_HELMET, ["casco"], gear).title, /Ya lo llevas puesto/);
  assert.equal(verdictFor(NEW_HELMET, ["casco"], {}).verdict, "SIN_COMPARAR");
});

test("arma normal (blanca) se desecha; arma con modificadores se revisa", () => {
  const wand = parseItem(`Clase de objeto: Varitas
Rareza: Normal
Varita volátil
--------
Requiere: Nivel 16, 31 Int
`);
  assert.equal(verdictFor(wand, ["arma"], {}, { style: "hechizos" }).verdict, "DESECHA");
  const rare = parseItem(`Clase de objeto: Varitas
Rareza: Raro
Bastón de prueba
Varita volátil
--------
Requiere: Nivel 16, 31 Int
`);
  assert.equal(verdictFor(rare, ["arma"], {}).verdict, "REVISA");
});

test("armas con báculo equipado: otra clase o mano secundaria se desecha, báculo mejor es MEJORA", () => {
  const staff = (name: string, mods: string) =>
    parseItem(`Clase de objeto: Báculos\nRareza: Raro\n${name}\nBáculo druídico\n--------\nRequiere: Nivel 10\n--------\n${mods}\n`);
  const gear = { arma: { item: staff("Mío", "Ganas el 12% del daño como daño de rayo extra (rune)\n24(22-25)% más de daño de hechizos") } };
  const sceptre = parseItem(`Clase de objeto: Cetros\nRareza: Raro\nCetro X\nCetro traqueteante\n--------\nEspíritu aumentado un 21(20-26)%\n`);
  assert.equal(verdictFor(sceptre, ["arma"], gear).verdict, "DESECHA");
  const shield = parseItem(`Clase de objeto: Escudos torre\nRareza: Raro\nDefensor\nEscudo\n--------\n+11 a la fuerza\n`);
  assert.equal(verdictFor(shield, ["segunda_mano"], gear).verdict, "DESECHA");
  const better = staff("Bueno", "+2 al nivel de todas las gemas de habilidad de rayo\n80% más de daño de hechizos");
  assert.equal(verdictFor(better, ["arma"], gear).verdict, "MEJORA");
  const worse = staff("Malo", "+20 al maná máximo");
  assert.equal(verdictFor(worse, ["arma"], gear).verdict, "DESECHA");
});

test("un talismán (arma de druida) se juzga como arma", () => {
  const tal = parseItem(`Clase de objeto: Talismanes
Rareza: Mágico
Talismán cortezagrís preciso de ósmosis
--------
Daño físico: 12-25
Ataques por segundo: 1.20
--------
Requiere: Nivel 10, 15 Fue, 11 Int
--------
+23(11-32) a la precisión
`);
  assert.equal(tal.slotKind, "arma");
  const staff = parseItem("Clase de objeto: Báculos\nRareza: Raro\nMío\nBáculo\n--------\n24% más de daño de hechizos\n");
  assert.equal(verdictFor(tal, ["arma"], { arma: { item: staff } }).verdict, "DESECHA");
});

test("tu misma pieza con cambios se reconoce para guardarla", () => {
  const a = parseItem("Clase de objeto: Báculos\nRareza: Raro\nMío\nBáculo druídico\n--------\nEngarces: S\n--------\n24% más de daño de hechizos\n");
  const b = parseItem("Clase de objeto: Báculos\nRareza: Raro\nMío\nBáculo druídico\n--------\nEngarces: S S\n--------\n24% más de daño de hechizos\n");
  const v = verdictFor(b, ["arma"], { arma: { item: a } });
  assert.equal(v.sameItemSlot, "arma");
});

// ---------------------------------------------------------------- con el personaje real (nivel 31)

const LEVEL_31 = {
  level: 31,
  res: { fuego: 73, hielo: 77, rayo: 83, caos: 0 },
  attributes: { str: 22, dex: 16, int: 86 },
  spirit: { max: 163, used: 40 },
  tree: statsFromLines(["166% increased maximum Energy Shield", "116% increased Spell Damage", "56% increased Elemental Damage", "14% increased Cast Speed", "5% reduced Cast Speed"]),
};
const boots = (name: string, props: string, mods: string) =>
  parseItem(`Clase de objeto: Botas\nRareza: Raro\n${name}\nZapatos\n--------\n${props}\n--------\nRequiere: Nivel 19\n--------\n${mods}\n`);
const MY_BOOTS = boots("Marcha de empirista", "Evasión: 15\nEscudo de energía: 10", "Velocidad de movimiento aumentada un 15%\n+57(40-59) a la vida máxima");
const BODY = parseItem(`Clase de objeto: Armaduras corporales
Rareza: Único
Amanecer envolvente
Vestimenta de peregrino
--------
Armadura: 55 (augmented)
Escudo de energía: 35 (augmented)
--------
+100 al espíritu
+19(10-20)% a todas las resistencias elementales
`);
const REAL_GEAR = { botas: { item: MY_BOOTS }, armadura: { item: BODY } };

test("el escudo de energía cuenta con lo que lo multiplica tu árbol", () => {
  const v = verdictFor(boots("Rastro", "Escudo de energía: 70\nEngarces: S", "+13 a la vida máxima\n+20(16-20)% a la resistencia al fuego"), ["botas"], REAL_GEAR, LEVEL_31);
  assert.match(v.body, /ES \+160/); // 60 más de escudo × 2,66
  assert.match(v.body, /vida -44/);
  // Gana mucho aguante pero pierde movimiento: lo decides tú, no se bota.
  assert.equal(v.verdict, "REVISA");
  assert.match(v.body, /^Aguante \+\d+%, movimiento -15%/);
  assert.match(v.body, /1 engarce libre/);
});

test("el espíritu solo pesa si te deja sin lo que usas", () => {
  const robe = parseItem("Clase de objeto: Armaduras corporales\nRareza: Raro\nToga\nTúnica\n--------\nEscudo de energía: 140\n--------\n+90 a la vida máxima\n+30% a todas las resistencias elementales\n");
  const enough = verdictFor(robe, ["armadura"], REAL_GEAR, LEVEL_31);
  assert.match(enough.body, /espíritu -100/);
  assert.match(enough.body, /Te quedan 63 de espíritu y usas 40/);
  assert.notEqual(enough.verdict, "DESECHA");
  const short = verdictFor(robe, ["armadura"], REAL_GEAR, { ...LEVEL_31, spirit: { max: 163, used: 100 } });
  assert.notEqual(short.verdict, "MEJORA");
});

test("un único nunca se bota ni se da por mejora sin mirarlo, y el tuyo tampoco se cambia a ciegas", () => {
  const weak = parseItem("Clase de objeto: Armaduras corporales\nRareza: Único\nCapa\nTúnica\n--------\nEscudo de energía: 5\n--------\nAlgo raro\n");
  const v = verdictFor(weak, ["armadura"], REAL_GEAR, LEVEL_31);
  assert.equal(v.verdict, "REVISA");
  assert.match(v.body, /Es único/);
  const belt = (rarity: string, mods: string) => parseItem(`Clase de objeto: Cinturones\nRareza: ${rarity}\nCinto ${rarity}\nCinturón\n--------\nNivel de objeto: 20\n--------\n${mods}\n`);
  const swap = verdictFor(belt("Raro", "+90 a la vida máxima"), ["cinturon"], { cinturon: { item: belt("Único", "El 50% del daño recibido se recobra como maná") } }, LEVEL_31);
  assert.equal(swap.verdict, "REVISA");
  assert.match(swap.body, /La tuya es única/);
});

test("báculo contra báculo por daño estimado; las runas tuyas no cuentan en contra del nuevo", () => {
  const staff = (name: string, sockets: string, mods: string) =>
    parseItem(`Clase de objeto: Báculos\nRareza: Raro\n${name}\nBáculo\n--------\nRequiere: Nivel 10\n--------\nEngarces: ${sockets}\n--------\n${mods}\n`);
  const mine = staff("Mío", "S S", "Ganas el 24% del daño como daño de rayo extra (rune)\n--------\n24(22-25)% más de daño de hechizos\n50(44-50)% más de daño de hechizos");
  const gear = { arma: { item: mine } };
  const worse = verdictFor(staff("Hechizo", "S", "49(44-50)% más de daño de hechizos"), ["arma"], gear, LEVEL_31);
  assert.equal(worse.verdict, "DESECHA");
  assert.match(worse.body, /más daño 49% \(tuyo 74%\)/);
  const levels = verdictFor(staff("Tormenta", "S S", "60% más de daño de hechizos\n+2 al nivel de todas las habilidades de hechizos de rayo"), ["arma"], gear, LEVEL_31);
  assert.equal(levels.verdict, "MEJORA");
  const runes = verdictFor(staff("Casi", "S S", "80(75-89)% más de daño de hechizos"), ["arma"], gear, LEVEL_31);
  assert.equal(runes.verdict, "REVISA");
  assert.match(runes.body, /Con runas como las tuyas: daño \+\d+%/);
});

test("una varita no se descarta con el argumento equivocado", () => {
  const mine = parseItem("Clase de objeto: Báculos\nRareza: Raro\nMío\nBáculo\n--------\n30% más de daño de hechizos\n");
  const wand = (mods: string) => parseItem(`Clase de objeto: Varitas\nRareza: Mágico\nVarita\n--------\n${mods}\n`);
  const good = verdictFor(wand("31(27-31)% más de daño de hechizos"), ["arma"], { arma: { item: mine } }, LEVEL_31);
  assert.equal(good.verdict, "REVISA");
  assert.match(good.body, /una mano libre para un foco/);
  const weak = verdictFor(wand("+20 al maná máximo"), ["arma"], { arma: { item: mine } }, LEVEL_31);
  assert.equal(weak.verdict, "DESECHA");
  assert.match(weak.body, /Sola da 23% menos daño que tu báculo/);
  assert.equal(verdictFor(wand("Sin identificar"), ["arma"], { arma: { item: mine } }, LEVEL_31).title, "⚠ Sin identificar — Varita");
  // Un arma de ataque sin identificar no hace falta identificarla.
  const spear = parseItem("Clase de objeto: Lanzas\nRareza: Mágico\nLanza\n--------\nAtaques por segundo: 1.20\n--------\nSin identificar\n");
  assert.equal(verdictFor(spear, ["arma"], { arma: { item: mine } }, LEVEL_31).verdict, "DESECHA");
});

test("si no sabe medir algo útil lo dice en vez de botarlo", () => {
  const ring = (name: string, mods: string) => parseItem(`Clase de objeto: Anillos\nRareza: Raro\n${name}\nAnillo\n--------\n${mods}\n`);
  const gear = { anillo_1: { item: ring("A", "+20 a la vida máxima") }, anillo_2: { item: ring("B", "+20 a la vida máxima") } };
  const v = verdictFor(ring("C", "Daño de hechizos aumentado un 20(15-25)% mientras tengas el escudo de energía lleno"), ["anillo_1", "anillo_2"], gear, LEVEL_31);
  assert.equal(v.verdict, "REVISA");
  assert.match(v.body, /No sé medir: Daño de hechizos aumentado un 20% mientras/);
  assert.equal(verdictFor(ring("D", "+60(50-60) a la precisión"), ["anillo_1", "anillo_2"], gear, LEVEL_31).verdict, "DESECHA");
});

test("sin árbol ni panel también compara", () => {
  assert.deepEqual(statsFromLines([]), zeroBonuses());
  assert.equal(verdictFor(boots("Otras", "Escudo de energía: 5", "+5 a la vida máxima"), ["botas"], { botas: { item: MY_BOOTS } }).verdict, "DESECHA");
});

// ---------------------------------------------------------------- quien pega con el arma

const sword = (name: string, dmg: string, extra = "", cls = "Espadas a una mano") =>
  parseItem(`Clase de objeto: ${cls}\nRareza: Raro\n${name}\nEspada\n--------\nDaño físico: ${dmg}\nProbabilidad de impacto crítico: 7.00%\nAtaques por segundo: 1.40\n--------\nRequiere: Nivel 20\n--------\n${extra || "+10 a la precisión"}\n`);
const piece = (cls: string, name: string, mods: string, props = "") =>
  parseItem(`Clase de objeto: ${cls}\nRareza: Raro\n${name}\nBase\n--------\n${props ? props + "\n--------\n" : ""}${mods}\n`);
const DUELIST = { level: 31, res: { fuego: 60, hielo: 60, rayo: 60, caos: 0 }, style: "ataques" as const };
const MY_SWORD = sword("Mía", "26-55");
const SHIELD = piece("Escudos", "Escudo mío", "+20 a la vida máxima", "Probabilidad de bloqueo: 25%\nArmadura: 60");
const FIGHTER = { arma: { item: MY_SWORD }, segunda_mano: { item: SHIELD } };

test("espada contra espada: decide el daño por segundo", () => {
  const better = verdictFor(sword("Mejor", "34-70"), ["arma"], FIGHTER, DUELIST);
  assert.equal(better.verdict, "MEJORA");
  assert.match(better.body, /Daño \+28%/);
  assert.match(better.body, /DPS 73 \(tuyo 57\)/);
  assert.equal(verdictFor(sword("Peor", "18-40"), ["arma"], FIGHTER, DUELIST).verdict, "DESECHA");
  // Una blanca de mejor base también puede ganar: aquí no se descarta por no tener modificadores.
  const white = parseItem(sword("Blanca", "40-80").raw.replace("Raro", "Normal"));
  assert.equal(verdictFor(white, ["arma"], FIGHTER, DUELIST).verdict, "MEJORA");
});

test("otra clase de arma no sirve con tus habilidades, salvo que pegue muchísimo más", () => {
  const mace = verdictFor(sword("Mazo", "28-56", "", "Mazas a una mano"), ["arma"], FIGHTER, DUELIST);
  assert.equal(mace.verdict, "DESECHA");
  assert.match(mace.body, /tus habilidades de espada no se usan con un arma de clase maza/);
  const huge = verdictFor(sword("Mazo", "60-110", "", "Mazas a una mano"), ["arma"], FIGHTER, DUELIST);
  assert.equal(huge.verdict, "REVISA");
  assert.match(huge.body, /Pega 110% más/);
  for (const cls of ["Varitas", "Báculos", "Cetros", "Focos"]) {
    const v = verdictFor(piece(cls, "Magia", "80% más de daño de hechizos"), [cls === "Focos" ? "segunda_mano" : "arma"], FIGHTER, DUELIST);
    assert.equal(v.verdict, "DESECHA");
    assert.match(v.body, /Es para hechizos/);
  }
});

test("a quien ataca le sirven los modificadores de ataque, y a quien lanza hechizos no", () => {
  const ring = (name: string, mods: string) => piece("Anillos", name, mods);
  const gear = { ...FIGHTER, anillo_1: { item: ring("A", "+5 a la vida máxima") }, anillo_2: { item: ring("B", "+5 a la vida máxima") } };
  const flat = ring("Rayos", "Agrega de 2 a 14(10-15) de daño de rayo a los ataques");
  assert.equal(verdictFor(flat, ["anillo_1", "anillo_2"], gear, DUELIST).verdict, "MEJORA");
  assert.equal(verdictFor(flat, ["anillo_1", "anillo_2"], gear, { ...DUELIST, style: "hechizos" }).verdict, "DESECHA");
  const leech = verdictFor(ring("Sed", "El 6(6-6.9)% del daño físico de los ataques se absorbe como vida"), ["anillo_1", "anillo_2"], gear, DUELIST);
  assert.equal(leech.verdict, "REVISA");
  assert.match(leech.body, /No sé medir: El 6% del daño físico/);
});

test("dos manos contra una mano, escudos y carcaj", () => {
  const great = sword("Mandoble", "60-120", "", "Espadas a dos manos");
  const v = verdictFor(great, ["arma"], FIGHTER, DUELIST);
  assert.match(v.body, /bloqueo -25%/); // al ponértela sale el escudo
  assert.equal(v.verdict, "REVISA");
  const twoHander = { arma: { item: great } };
  assert.match(verdictFor(SHIELD, ["segunda_mano"], twoHander, DUELIST).body, /tu arma usa las dos/);
  assert.match(verdictFor(sword("Corta", "50-110"), ["arma"], twoHander, DUELIST).body, /deja la otra libre/);
  assert.match(verdictFor(piece("Carcajs", "Flechas", "+5 a la vida máxima"), ["segunda_mano"], FIGHTER, DUELIST).body, /solo sirve con un arco/);
  const block = verdictFor(piece("Escudos", "Muro", "+20 a la vida máxima", "Probabilidad de bloqueo: 32%\nArmadura: 90"), ["segunda_mano"], FIGHTER, DUELIST);
  assert.equal(block.verdict, "MEJORA");
  assert.match(block.body, /bloqueo \+7%/);
});

test("con un arma en cada mano, la nueva se compara con las dos", () => {
  const dual = { arma: { item: sword("Buena", "30-60") }, segunda_mano: { item: sword("Floja", "10-20") } };
  const v = verdictFor(sword("Media", "24-48"), ["arma"], dual, DUELIST);
  assert.equal(v.verdict, "MEJORA");
  assert.match(v.body, /vs Floja \(segunda mano\)/);
});

test("sin arma guardada y en automático, primero pide guardarla", () => {
  const v = verdictFor(sword("Algo", "10-20"), ["arma"], {}, { level: 20 });
  assert.equal(v.verdict, "REVISA");
  assert.match(v.body, /No tengo guardada tu arma/);
});
