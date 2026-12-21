import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { comparePassives, gemName, parseBuild, PassiveLog, readPassivesFromLines, resolvePassives, type PassiveTree } from "../src/build.ts";

const BUILD = JSON.stringify({
  name: "Prueba",
  ascendancy: "Sorceress1",
  passives: [
    { id: "spells1" },
    { id: "notable_a" },
    { id: "es_red", weapon_set: 1 },
    { id: "cold_green", weapon_set: 2 },
    { id: "QuestFlagRewardPassiveTattoo1_" },
    { id: "AscendancySorceress1Notable5" },
  ],
  skills: [
    {
      id: "Metadata/Items/Gems/SkillGemSpark",
      support_skills: [{ id: "Metadata/Items/Gems/SupportGemPierceThree" }, { id: "Metadata/Items/Gem/SupportGemVilentasPropulsion" }],
    },
  ],
});

const TREE: PassiveTree = {
  spells1: { name: "Spell Damage", stats: ["10% increased Spell Damage"] },
  notable_a: { name: "Melding", notable: true, stats: ["40% increased maximum Energy Shield"] },
  es_red: { name: "Insightfulness", notable: true, stats: [] },
  cold_green: { name: "Cold Damage", stats: [] },
  AscendancySorceress1Notable5: { name: "Strike Twice", notable: true, asc: "Stormweaver", ascId: "Sorceress1", stats: [] },
};

const LOG = [
  "2026/12/18 16:26:37 575810015 f4ab5b1d [INFO Client 27324] Successfully allocated passive skill id: spells1, name: Daño de hechizos",
  "2026/12/18 16:27:37 575810015 f4ab5b1d [INFO Client 27324] Successfully allocated passive skill id: es_red, name: Perspicacia",
  "2026/12/18 16:28:37 575810015 f4ab5b1d [INFO Client 27324] Successfully allocated passive skill id: otra, name: Fuera de la build",
  "2026/12/18 16:29:37 575810015 f4ab5b1d [INFO Client 27324] Successfully unallocated passive skill id: otra, name: Fuera de la build",
  "2026/12/18 16:30:37 575810015 f4ab5b1d [INFO Client 27324] Successfully allocated passive skill id: rara, name: Rara",
  "2026/12/18 21:04:58 592510984 3ef23181 [INFO Client 27324] : Has recibido 2 puntos de habilidad pasiva de set de armas.",
  // Chat: nunca debe contar.
  "2026/12/18 21:05:58 592510984 3ef23181 [INFO Client 27324] #Alguien: Has recibido 9 puntos de habilidad pasiva de set de armas.",
];

test("nombres de gemas legibles desde los ids del .build", () => {
  assert.equal(gemName("Metadata/Items/Gems/SupportGemPierceThree"), "Pierce III");
  assert.equal(gemName("Metadata/Items/Gem/SupportGemZenithTwo"), "Zenith II");
  assert.equal(gemName("Metadata/Items/Gem/SupportGemVilentasPropulsion"), "Vilenta's Propulsion");
  assert.equal(gemName("Metadata/Items/Gems/SkillGemOrbOfStorms"), "Orb of Storms");
  assert.equal(gemName("Metadata/Items/Gem/SkillGemAscendancyElementalStorm"), "Elemental Storm");
});

test("pasivas del log: tomadas menos devueltas, y puntos de set sin contar el chat", () => {
  const log = readPassivesFromLines(LOG);
  assert.deepEqual([...log.allocated.keys()], ["spells1", "es_red", "rara"]);
  assert.equal(log.weaponSetPoints, 2);
});

test("una pasiva probada con el otro set sigue contando si los puntos lo confirman", () => {
  // Caso real de Perspicacia: tomada, devuelta, tomada, tomada con el otro set y devuelta ahí.
  const ev = (what: string, id: string) => `2026/12/20 19:14:52 1 a [INFO Client 1] Successfully ${what} passive skill id: ${id}, name: ${id}`;
  const lines = [
    ev("allocated", "a"),
    ...["allocated", "unallocated", "allocated", "allocated", "unallocated"].map((w) => ev(w, "perspicacia")),
    ev("allocated", "b"),
    ev("unallocated", "b"),
    ev("allocated", "AscendancySorceress1Small1"),
    "2026/12/18 21:04:58 1 a [INFO Client 1] : Has recibido 2 puntos de habilidades pasivas.",
    "2026/12/18 21:04:58 1 a [INFO Client 1] : Has recibido 2 puntos de habilidad pasiva de set de armas.",
  ];
  const log = readPassivesFromLines(lines);
  assert.equal(log.questPoints, 2);
  assert.equal(log.weaponSetPoints, 2);
  assert.deepEqual([...log.doubtful.keys()], ["perspicacia"]);
  // Nivel 2: 1 punto por nivel + 2 de misión = 3; con "a" sobra lugar para la dudosa.
  const three = resolvePassives(log, 2);
  assert.deepEqual(three.assumed, ["perspicacia"]);
  assert.equal(three.spent, 2); // la ascendencia no gasta estos puntos
  assert.equal(three.received, 3);
  // Si los puntos ya cuadran sin ella, se le cree al último evento.
  assert.deepEqual(resolvePassives({ ...log, questPoints: 0 }, 2).assumed, []);
});

test("el log de pasivas se lee una vez y después solo lo nuevo", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "poe2-log-")), "Client.txt");
  const ev = (id: string) => `2026/12/20 19:14:52 1 a [INFO Client 1] Successfully allocated passive skill id: ${id}, name: Conjuración`;
  fs.writeFileSync(file, ev("uno") + "\r\n" + ev("dos").slice(0, 60));
  const log = new PassiveLog(file);
  assert.deepEqual([...log.read().allocated.keys()], ["uno"]); // la línea a medias espera
  fs.appendFileSync(file, ev("dos").slice(60) + "\r\n");
  assert.deepEqual([...log.read().allocated], [["uno", "Conjuración"], ["dos", "Conjuración"]]);
  fs.writeFileSync(file, ev("otro") + "\r\n"); // el juego empezó un log nuevo, más corto
  assert.deepEqual([...log.read().allocated.keys()], ["otro"]);
  fs.rmSync(path.dirname(file), { recursive: true });
});

test("compara contra la build: fuera, set de armas, faltantes y ascendencia", () => {
  const build = parseBuild(BUILD);
  assert.equal(build.skills[0].gem, "Spark");
  const cmp = comparePassives(build, readPassivesFromLines(LOG).allocated, TREE);
  assert.deepEqual(cmp.offBuild.map((p) => p.id), ["rara"]);
  assert.deepEqual(cmp.inBuild.find((p) => p.id === "es_red")?.weaponSet, 1);
  assert.deepEqual(cmp.missing.map((m) => [m.id, m.weaponSet]), [["notable_a", 0], ["cold_green", 2]]);
  assert.deepEqual(cmp.ascendancy.map((a) => [a.node?.name, a.have]), [["Strike Twice", false]]);
  assert.equal(cmp.buildPointCount, 4); // sin misión ni ascendencia
});

test("glosario: español con alias, sufijos romanos y nivel I implícito", async () => {
  const { bilingual, toSpanish } = await import("../src/glossary.ts");
  const g = {
    fuente: "",
    generado: "",
    terminos: {
      melding: { en: "Melding", es: "Fusión", seccion: "Notables" },
      zenithii: { en: "Zenith II", es: "Cénit II", seccion: "Gemas de asistencia" },
      overabundancei: { en: "Overabundance I", es: "Sobreabundancia I", seccion: "Gemas de asistencia" },
      concentratedarea: { en: "Concentrated Area", es: "Área concentrada", seccion: "Gemas de asistencia" },
      vilentaspropulsion: { en: "Vilentas Propulsion", es: "Propulsión de Vilenta", seccion: "Asistencias de linaje" },
    },
  };
  assert.equal(bilingual("Melding", g), "Fusión (Melding)");
  assert.equal(toSpanish("Zenith II", g), "Cénit II");
  assert.equal(toSpanish("Overabundance", g), "Sobreabundancia");
  assert.equal(toSpanish("Concentrated Effect", g), "Área concentrada");
  assert.equal(toSpanish("Vilenta's Propulsion", g), "Propulsión de Vilenta");
  assert.equal(bilingual("Interlude", g), "Interlude");
});
