/**
 * Modelo del personaje: con tu nivel, tu equipo y tu árbol calcula vida, escudo de energía,
 * aguante y daño, para saber cuánto cambia todo al ponerte otra pieza. El daño se calcula según tu
 * perfil: de hechizos (el arma suma porcentajes) o de ataques (el golpe sale del arma).
 *
 * Vida, escudo y armadura están comprobados contra el panel real (tecla C) de una Hechicera en los
 * niveles 26, 29 y 31. Aguante y daño son estimaciones: sirven para comparar piezas entre sí, no
 * como cifra exacta. No cuentan soportes, precisión, estados alterados ni efectos de únicos.
 */
import { RES_CAP, type Resistances } from "./resistances.ts";
import { DAMAGE_TYPES, isElemental, type Bonuses, type DamageType, type WeaponStats } from "./stats.ts";
import { reach, type WeaponType } from "./weapons.ts";

export type Style = "hechizos" | "ataques";

/** Cómo pega tu personaje. */
export interface Play {
  style: Style;
  /** Tipo de daño de tus hechizos principales. */
  element: DamageType;
  /** Armas de ataque que llevas: una, o dos si peleas con un arma en cada mano. */
  weapons?: WeaponStats[];
  weaponType?: WeaponType;
}

export interface Character {
  level?: number;
  /** Resistencias del panel (tecla C), si se anotaron. */
  res?: Resistances;
  attributes?: { str: number; dex: number; int: number };
  /** Espíritu del panel: el total y el que ya usan tus gemas. */
  spirit?: { max: number; used?: number };
  /** Lo que suman tus pasivas (del log y del árbol). */
  tree?: Bonuses;
  /** Tu perfil. Sin style, todavía no se sabe si juegas con hechizos o con ataques. */
  style?: Style;
  element?: DamageType;
}

export interface Power {
  life: number;
  es: number;
  armour: number;
  evasion: number;
  /** Probabilidad de evadir a un monstruo de tu nivel, y de bloquear (0 a 1). */
  evade: number;
  block: number;
  /** Daño repartido entre tipos que aguantas antes de morir. */
  toughness: number;
  /** Daño relativo (solo tiene sentido comparado con otro). */
  damage: number;
}

/** Reparto supuesto del daño que recibes en la campaña. */
const HIT_MIX = { fisico: 0.35, fuego: 0.2, hielo: 0.2, rayo: 0.2, caos: 0.05 };
/** Parte supuesta de los golpes que se puede evadir o bloquear (los de área no se evaden). */
const AVOIDABLE = 0.65;
const MAX_BLOCK = 0.5;

/** Chispa y Arco eléctrico tienen 9% de crítico base. */
const SPELL_CRIT = 0.09;

/** Precisión de los monstruos por nivel (exiledb.com, sacada de los archivos del parche 1.0). */
const MONSTER_ACCURACY: [level: number, accuracy: number][] = [
  [1, 32],
  [10, 72],
  [20, 140],
  [30, 242],
  [40, 391],
  [50, 606],
  [60, 914],
  [65, 1114],
  [70, 1351],
  [75, 1632],
  [80, 1964],
  [83, 2192],
];

function monsterAccuracy(level: number): number {
  const i = MONSTER_ACCURACY.findIndex(([l]) => l >= level);
  if (i === 0) return MONSTER_ACCURACY[0][1];
  if (i < 0) return MONSTER_ACCURACY.at(-1)![1];
  const [l0, a0] = MONSTER_ACCURACY[i - 1];
  const [l1, a1] = MONSTER_ACCURACY[i];
  return a0 + ((a1 - a0) * (level - l0)) / (l1 - l0);
}

/** Probabilidad de evadir un golpe de un monstruo de tu nivel: 0% con poca evasión, tope 95%. */
export function evadeChance(evasion: number, level: number): number {
  const a = monsterAccuracy(level);
  return 1 - Math.min(1, Math.max(0.05, (1.25 * a) / (a + 0.3 * evasion)));
}

/**
 * Cuánto sube el daño por cada nivel de gema, según las tablas de poe2db. Los hechizos (Chispa, Arco
 * eléctrico) crecen mucho; en los ataques la mayor parte del daño la pone el arma.
 */
export function damagePerGemLevel(characterLevel: number, style: Style = "hechizos"): number {
  if (style === "ataques") return characterLevel < 36 ? 1.06 : 1.05;
  return characterLevel < 36 ? 1.18 : characterLevel < 64 ? 1.155 : 1.13;
}

const capped = (n: number) => Math.min(RES_CAP, n) / 100;

interface Defences {
  life: number;
  es: number;
  armour: number;
  evade: number;
  block: number;
}

function toughness(d: Defences, res: Resistances, level: number): number {
  const pool = d.life + d.es;
  // El panel mostró 17% de reducción física con 119 de armadura a nivel 29, y 19% a nivel 26.
  const physical = d.armour / (d.armour + 20 * level);
  // El daño de caos le quita el doble al escudo de energía.
  const chaosPool = d.life + d.es / 2;
  const taken =
    HIT_MIX.fisico * (1 - physical) +
    HIT_MIX.fuego * (1 - capped(res.fuego)) +
    HIT_MIX.hielo * (1 - capped(res.hielo)) +
    HIT_MIX.rayo * (1 - capped(res.rayo)) +
    HIT_MIX.caos * (1 - capped(res.caos)) * (pool / chaosPool);
  const landed = 1 - AVOIDABLE * (1 - (1 - d.evade) * (1 - d.block));
  return pool / (taken * landed);
}

const elemental = (t: DamageType, n: number) => (isElemental(t) ? n : 0);

function spellDamage(b: Bonuses, level: number, main: DamageType): number {
  const inc = (t: DamageType) => 1 + (b.incAll + b.spell.inc + b.incType[t] + elemental(t, b.incElemental)) / 100;
  let hit = inc(main);
  for (const t of DAMAGE_TYPES) hit += inc(t) * (b.extra[t] / 100);
  const crit = 1 + SPELL_CRIT * (1 + (b.critChance + b.spell.critChance) / 100) * (1 + (b.critBonus + b.spell.critBonus) / 100);
  return (1 + b.spell.more / 100) * hit * (1 + b.spell.speed / 100) * crit * damagePerGemLevel(level) ** spellLevels(b, main);
}

/** Niveles de más para tus hechizos. Chispa es proyectil y Arco eléctrico no: esos cuentan la mitad. */
export const spellLevels = (b: Bonuses, main: DamageType): number => b.levels + b.spell.levelsType[main] + b.levelsProjectile / 2;

/** Daño por segundo de tus ataques con el arma (o el promedio de las dos que llevas). */
function attackDamage(b: Bonuses, level: number, play: Play): number {
  // Sin arma guardada se supone una física normal para el nivel, solo para poder comparar lo demás.
  const weapons = play.weapons?.length ? play.weapons : [plainWeapon(level)];
  const { attack } = b;
  const { melee, projectile } = reach(play.weaponType);
  const inc = (t: DamageType) =>
    1 +
    (b.incAll +
      attack.inc +
      attack.incMelee * melee +
      attack.incProjectile * projectile +
      b.incType[t] +
      elemental(t, b.incElemental + attack.incElemental)) /
      100;
  const levels = b.levels + attack.levels + attack.levelsMelee * melee + b.levelsProjectile * projectile;
  let sum = 0;
  for (const w of weapons) {
    const base = (t: DamageType) => w.hit[t] + attack.flat[t];
    const all = DAMAGE_TYPES.reduce((x, t) => x + base(t), 0);
    let hit = 0;
    for (const t of DAMAGE_TYPES) hit += inc(t) * (base(t) + (all * b.extra[t]) / 100 + (base("fisico") * attack.physAs[t]) / 100);
    const chance = Math.min(1, (w.crit / 100) * (1 + (b.critChance + attack.critChance) / 100));
    sum += hit * w.aps * (1 + chance * (1 + (w.critBonus + b.critBonus + attack.critBonus) / 100));
  }
  return (sum / weapons.length) * (1 + attack.speed / 100) * damagePerGemLevel(level, "ataques") ** levels;
}

const plainWeapon = (level: number): WeaponStats => ({
  hit: { rayo: 0, hielo: 0, fuego: 0, caos: 0, fisico: 8 + 1.2 * level },
  crit: 5,
  critBonus: 0,
  aps: 1.4,
});

/**
 * @param total equipo + árbol, ya sumados
 * @param str Fuerza total (cada punto da 2 de vida)
 */
export function powerOf(total: Bonuses, res: Resistances, level: number, str: number, play: Play = { style: "hechizos", element: "rayo" }): Power {
  const armour = total.armour * (1 + total.armourInc / 100);
  const evasion = total.evasion * (1 + total.evasionInc / 100);
  const d: Defences = {
    life: (36 + 12 * level + 2 * str + total.life) * (1 + total.lifeInc / 100),
    es: total.es * (1 + total.esInc / 100),
    armour,
    evade: evadeChance(evasion, level),
    block: Math.min(MAX_BLOCK, (total.block * (1 + total.blockInc / 100)) / 100),
  };
  // Al terminar cada acto las resistencias elementales bajan 10%: lo que sobra de 75% también vale algo.
  const later: Resistances = { ...res, fuego: res.fuego - 10, hielo: res.hielo - 10, rayo: res.rayo - 10 };
  const now = toughness(d, res, level);
  return {
    ...d,
    evasion,
    toughness: level >= 65 ? now : 0.7 * now + 0.3 * toughness(d, later, level),
    damage: play.style === "ataques" ? attackDamage(total, level, play) : spellDamage(total, level, play.element),
  };
}
