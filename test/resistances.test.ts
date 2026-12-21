import { test } from "node:test";
import assert from "node:assert/strict";
import { parseItem } from "../src/item.ts";
import { itemResistances } from "../src/resistances.ts";

test("suma resistencias de implícitos, modificadores, rangos y runas (español)", () => {
  const item = parseItem(`Clase de objeto: Armaduras corporales
Rareza: Único
Amanecer envolvente
Vestimenta de peregrino
--------
+10% a la resistencia al hielo (rune)
--------
{ Mod. único — Elemental, Fuego, Hielo, Rayo, Resistencia }
+19(10-20)% a todas las resistencias elementales
{ Mod. de sufijo "del narval" fracturado (Grado: 6) — Elemental, Hielo, Resistencia }
+20(16-20)% a la resistencia al hielo
+13% a la resistencia al caos
+5% a la resistencia máxima al fuego
Los enemigos tienen -10% a la resistencia al rayo
`);
  assert.deepEqual(itemResistances(item), { fuego: 19, hielo: 49, rayo: 19, caos: 13 });
});

test("lee el formato en inglés, incluidas las de dos elementos", () => {
  const item = parseItem(`Item Class: Rings
Rarity: Rare
Grim Loop
Ruby Ring
--------
+25% to Fire Resistance (implicit)
--------
+12% to Fire and Cold Resistances
+7% to Chaos Resistance
Damage Penetrates 10% Lightning Resistance
`);
  assert.deepEqual(itemResistances(item), { fuego: 37, hielo: 12, rayo: 0, caos: 7 });
});
