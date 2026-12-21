import { test } from "node:test";
import assert from "node:assert/strict";
import { looksLikeItem, parseItem } from "../src/item.ts";

// Ejemplo armado a mano con la forma del texto que copia el juego.
const RING_ES = `Clase de objeto: Anillos
Rareza: Raro
Espiral del Destino
Anillo de zafiro
--------
Requisitos:
Nivel: 22
--------
Nivel de objeto: 27
--------
+12% de resistencia al frío (implicit)
--------
+31 de maná máximo
+24% de resistencia al rayo
+9% de resistencia al fuego
`;

const BOOTS_EN = `Item Class: Boots
Rarity: Magic
Runner's Shabby Boots of the Squall
--------
Evasion Rating: 20
--------
Item Level: 18
--------
10% increased Movement Speed
+15% to Lightning Resistance
`;

test("reconoce objetos y descarta otro texto", () => {
  assert.ok(looksLikeItem(RING_ES));
  assert.ok(looksLikeItem(BOOTS_EN));
  assert.equal(looksLikeItem("mi contraseña super secreta"), false);
  assert.equal(looksLikeItem("Rareza: algo sin separadores"), false);
});

test("lee un anillo raro en español", () => {
  const it = parseItem(RING_ES);
  assert.equal(it.itemClass, "Anillos");
  assert.equal(it.rarity, "Raro");
  assert.equal(it.name, "Espiral del Destino");
  assert.equal(it.baseType, "Anillo de zafiro");
  assert.equal(it.itemLevel, 27);
  assert.equal(it.slotKind, "anillo");
  assert.ok(it.sections.some((b) => b.includes("+24% de resistencia al rayo")));
});

test("lee unas botas mágicas en inglés", () => {
  const it = parseItem(BOOTS_EN);
  assert.equal(it.slotKind, "botas");
  assert.equal(it.itemLevel, 18);
  assert.equal(it.name, "Runner's Shabby Boots of the Squall");
});

test("deduce el espacio de varias clases", () => {
  const cls = (c: string) => parseItem(`Clase de objeto: ${c}\nRareza: Normal\nX\n--------\n`).slotKind;
  assert.equal(cls("Báculos"), "arma");
  assert.equal(cls("Cascos"), "casco");
  assert.equal(cls("Armaduras corporales"), "armadura");
  assert.equal(cls("Guantes"), "guantes");
  assert.equal(cls("Cinturones"), "cinturon");
  assert.equal(cls("Amuletos"), "amuleto");
  assert.equal(cls("Focos"), "segunda_mano");
  assert.equal(cls("Frascos de vida"), "frasco_vida");
  assert.equal(cls("Frascos de maná"), "frasco_mana");
  assert.equal(cls("Viales"), "otro");
});
