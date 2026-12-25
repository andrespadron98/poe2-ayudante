import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { comparePassives, gemName, parseBuild, PassiveLog, readPassivesFromLines, resolvePassives, type PassiveTree } from "../src/build.ts";
import { ClientLog } from "../src/clientLog.ts";
import { bilingual, earlierVersions, loadGlossary, type Gem } from "../src/glossary.ts";
import { Store } from "../src/store.ts";
import { Tools } from "../src/tools.ts";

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

test("una gema que no está en el glosario muestra un nombre legible sacado de su id", () => {
  assert.equal(gemName("SupportGemPierceThree"), "Pierce III");
  assert.equal(gemName("SkillGemOrbOfStorms"), "Orb of Storms");
  assert.equal(gemName("SkillGemAscendancyElementalStorm"), "Elemental Storm");
  assert.equal(gemName("OtraCosa"), "Otra Cosa");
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
  assert.deepEqual(build.skills[0], { gem: "SkillGemSpark", supports: ["SupportGemPierceThree", "SupportGemVilentasPropulsion"] });
  const cmp = comparePassives(build, readPassivesFromLines(LOG).allocated, TREE);
  assert.deepEqual(cmp.offBuild.map((p) => p.id), ["rara"]);
  assert.deepEqual(cmp.inBuild.find((p) => p.id === "es_red")?.weaponSet, 1);
  assert.deepEqual(cmp.missing.map((m) => [m.id, m.weaponSet]), [["notable_a", 0], ["cold_green", 2]]);
  assert.deepEqual(cmp.ascendancy.map((a) => [a.node?.name, a.have]), [["Strike Twice", false]]);
  assert.equal(cmp.buildPointCount, 4); // sin misión ni ascendencia
});

test("glosario: pasivas en español con el inglés entre paréntesis", () => {
  const g = { fuente: "", generado: "", gemas: {}, terminos: { melding: { en: "Melding", es: "Fusión", seccion: "Notables" }, eclipse: { en: "Eclipse", es: "Eclipse", seccion: "Notables" } } };
  assert.equal(bilingual("Melding", g), "Fusión (Melding)");
  assert.equal(bilingual("Eclipse", g), "Eclipse"); // se llama igual en los dos idiomas
  assert.equal(bilingual("Sin Traducir", g), "Sin Traducir");
});

test("versiones anteriores: la misma gema con menos nivel, y las que reemplaza una de linaje", () => {
  const gem = (en: string, nivel?: number, tipo: Gem["tipo"] = "asistencia"): Gem => ({ en, es: en, tipo, ...(nivel ? { nivel } : {}) });
  const gems = {
    SupportGemInspiration: gem("Efficiency I", 1),
    SupportGemInspirationTwo: gem("Efficiency II", 4),
    SupportGemWildshards: gem("Wildshards I", 3),
    SupportGemWildshardsTwo: gem("Wildshards II", 5),
    SupportGemWildshardsThree: gem("Sione's Temper", undefined, "linaje"),
    // Comparten el id, pero son gemas distintas: una no sirve en vez de la otra.
    SupportGemAcceleration: gem("Projectile Acceleration", 1),
    SupportGemAccelerationTwo: gem("Phasing", 4),
  };
  const names = (id: string) => earlierVersions(id, gems).map((g) => g.en);
  assert.deepEqual(names("SupportGemInspirationTwo"), ["Efficiency I"]);
  assert.deepEqual(names("SupportGemInspiration"), []);
  assert.deepEqual(names("SupportGemWildshardsThree"), ["Wildshards I", "Wildshards II"]);
  assert.deepEqual(names("SupportGemAccelerationTwo"), []);
  assert.deepEqual(names("SupportGemNoExiste"), []);
});

test("gemas_build: nombre de hoy, gema sin tallar que pide cada una y con qué partir", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poe2-gemas-"));
  const id = (name: string) => ({ id: `Metadata/Items/Gems/${name}` });
  const skill = (name: string, ...supports: string[]) => ({ ...id(name), support_skills: supports.map(id) });
  fs.writeFileSync(
    path.join(dir, "prueba.build"),
    JSON.stringify({
      name: "Prueba",
      skills: [
        skill("SkillGemFrostBomb", "SupportGemStripAway", "SupportGemInspirationTwo", "SupportGemWildshardsThree", "SupportGemNuevaTwo"),
        skill("SkillGemSpellslinger", "SkillGemComet"),
        skill("SkillGemManaRemnants"),
      ],
    }),
  );
  const tools = new Tools(new Store(dir, 5), new ClientLog("no-existe.txt"), undefined, { clientLog: "no-existe.txt", buildDirs: [dir], treeFile: "no-existe.json", iconsDir: dir });
  const lines = tools.gemasBuild().split("\n");
  const has = (line: string) => assert.ok(lines.includes(line), `falta "${line}" en:\n${lines.join("\n")}`);
  has("### Bomba de escarcha (Frost Bomb): gema de habilidad de nivel 1");
  has("- Exposición potente (Potent Exposure): nivel 2");
  has("- Eficiencia II (Efficiency II): nivel 4. Mientras tanto: Eficiencia I (nivel 1)");
  has("- Temperamento de Sione (Sione's Temper): de linaje, no se talla. Mientras tanto: Esquirlas salvajes I (nivel 3) o Esquirlas salvajes II (nivel 5)");
  has("- Nueva II"); // una gema de un parche más nuevo que el glosario
  has("### Lanzahechizos (Spellslinger): no se talla, la da un objeto o la ascendencia");
  has("- Cometa (Comet): gema de habilidad de nivel 11");
  has("### Remanentes de maná (Mana Remnants): gema de espíritu de nivel 4");
  has("- Sin soportes");
  fs.rmSync(dir, { recursive: true });
});

test("el glosario incluido trae todas las gemas con nombre en español, y su nivel si se tallan", () => {
  const gems = Object.entries(loadGlossary()!.gemas);
  assert.ok(gems.length > 1000, `solo hay ${gems.length} gemas`);
  for (const [id, g] of gems) {
    assert.match(id, /^\w+$/);
    assert.ok(g.en && g.es && !/DNT|UNUSED/.test(g.en), id);
    assert.ok(g.nivel === undefined || (g.nivel >= 1 && g.nivel <= 20 && g.tipo !== "linaje"), `${id}: nivel ${g.nivel}`);
  }
});
