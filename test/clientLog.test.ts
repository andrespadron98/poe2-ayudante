import { test } from "node:test";
import assert from "node:assert/strict";
import { ClientLog } from "../src/clientLog.ts";

const L = (time: string, body: string) => `2026/12/19 ${time} 674063906 3ef23181 [INFO Client 9828] ${body}`;

test("lee nivel, zona, muertes y grupo con el cliente en español", () => {
  const log = new ClientLog("no-existe.txt");
  const lines = [
    "2026/12/19 19:12:20 ***** LOG FILE OPENING *****",
    L("19:30:00", ": MiHechicera (Hechicera) es ahora nivel 22"),
    L("19:35:28", 'Generating level 21 area "G2_4_1" with seed 2742450214'),
    L("19:35:29", "[SCENE] Set Source [(null)]"),
    L("19:35:29", "[SCENE] Set Source [El valle rojo]"),
    L("19:35:30", "[SCENE] Set Source [Acto 2]"),
    L("19:40:00", ": MiAmigo se ha unido al área."),
    L("19:41:00", ": MiAmigo (Duelista) es ahora nivel 24"),
    L("19:44:07", ": MiHechicera (Hechicera) es ahora nivel 23"),
    L("19:47:53", ": MiHechicera ha muerto."),
    L("19:48:00", ": MiAmigo ha muerto."),
    L("19:49:00", "Successfully allocated passive skill id: energy_shield12, name: Escudo de energía"),
    // Un jugador escribiendo en el chat no debe contar como evento.
    L("19:50:00", "#Troll: MiHechicera ha muerto."),
    L("19:50:01", "@De Troll: : MiHechicera ha muerto."),
  ];
  for (const l of lines) log.handleLine(l);
  const s = log.state;
  assert.equal(s.character, "MiHechicera");
  assert.equal(s.className, "Hechicera");
  assert.equal(s.level, 23);
  assert.equal(s.zone, "El valle rojo");
  assert.equal(s.act, "Acto 2");
  assert.equal(s.areaLevel, 21);
  assert.equal(s.areaCode, "G2_4_1");
  assert.equal(s.deathsSession, 1);
  assert.deepEqual(s.partyMembers, ["MiAmigo"]);
  assert.ok(s.events.some((e) => e.kind === "muerte_grupo" && e.text.startsWith("MiAmigo")));
  assert.ok(s.events.some((e) => e.kind === "pasiva"));
});

test("una sesión nueva reinicia las muertes de la sesión pero conserva el personaje", () => {
  const log = new ClientLog("no-existe.txt", "MiHechicera");
  log.handleLine(L("10:00:00", ": MiHechicera (Hechicera) es ahora nivel 25"));
  log.handleLine(L("10:05:00", ": MiHechicera ha muerto."));
  log.handleLine("2026/12/19 11:00:00 ***** LOG FILE OPENING *****");
  assert.equal(log.state.deathsSession, 0);
  assert.equal(log.state.level, 25);
  assert.equal(log.state.character, "MiHechicera");
});

test("también entiende el cliente en inglés", () => {
  const log = new ClientLog("no-existe.txt", "MiHechicera");
  log.handleLine(L("10:00:00", ": MiHechicera (Stormweaver) is now level 30"));
  log.handleLine(L("10:01:00", ": MiHechicera has been slain."));
  assert.equal(log.state.level, 30);
  assert.equal(log.state.deathsSession, 1);
});
