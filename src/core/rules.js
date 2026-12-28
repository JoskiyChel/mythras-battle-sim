import { rollDie, rollD100, rollFormula, parseFormula, d3 } from './dice.js';

export { rollDie, rollD100, rollFormula, parseFormula, d3 };

export const TIER = Object.freeze({
  fumble: { num: 0, label: 'Критический провал', short: 'Крит. провал', key: 'fumble' },
  fail: { num: 1, label: 'Провал', short: 'Провал', key: 'fail' },
  success: { num: 2, label: 'Успех', short: 'Успех', key: 'success' },
  crit: { num: 3, label: 'Критический успех', short: 'Крит. успех', key: 'crit' },
});

export const GRADE_LABELS = Object.freeze({
  2: 'Очень легко',
  1: 'Легко',
  0: 'Стандартно',
  '-1': 'Трудно',
  '-2': 'Очень трудно',
  '-3': 'Геркулесово',
  '-4': 'Безнадёжно',
});

export function gradeLabel(grade) {
  if (grade >= 2) return GRADE_LABELS[2];
  if (grade <= -4) return GRADE_LABELS[-4];
  return GRADE_LABELS[grade] ?? GRADE_LABELS[0];
}

export function gradeFactor(grade) {
  if (grade >= 2) return 2;
  if (grade === 1) return 1.5;
  if (grade === 0) return 1;
  if (grade === -1) return 2 / 3;
  if (grade === -2) return 0.5;
  if (grade === -3) return 0.1;
  return 0;
}

export function skillWithGrade(skill, grade = 0) {
  if (skill <= 0) return 0;
  return Math.max(0, Math.round(skill * gradeFactor(grade)));
}

/** d100-проверка по Mythras. grade: +1 легче, -1 труднее. */
export function checkSkill(baseSkill, rng = Math.random, { grade = 0, fixedRoll = null } = {}) {
  const skill = skillWithGrade(baseSkill, grade);
  const roll = fixedRoll ?? rollD100(rng);
  const critThreshold = skill > 0 ? Math.ceil(skill / 10) : 0;
  let key;
  if (skill <= 0) {
    key = 'fumble';
  } else if (roll === 100) {
    key = 'fumble';
  } else if (roll <= critThreshold) {
    key = 'crit';
  } else if (skill > 100) {
    // Навыки выше 100% успешны на 01–99 и критически проваливаются только на 00.
    key = 'success';
  } else if (roll <= 5) {
    // Любой бросок 01–05 — всегда успех.
    key = 'success';
  } else if (roll >= 99) {
    key = 'fumble';
  } else if (roll >= 96) {
    // Любой бросок 96–00 — всегда неудача для навыков до 100%.
    key = 'fail';
  } else if (roll <= skill) {
    key = 'success';
  } else {
    key = 'fail';
  }
  return {
    baseSkill,
    grade,
    groupLabel: gradeLabel(grade),
    skill,
    roll,
    critThreshold,
    tier: key,
    tierNum: TIER[key].num,
    tierLabel: TIER[key].label,
  };
}

/**
 * Встречный/дифференциальный бросок с правилом «навык выше 100%»:
 * из обоих навыков вычитается разница между 100 и наивысшим модифицированным навыком.
 */
export function opposedCheck(attackerSkill, defenderSkill, rng = Math.random, opts = {}) {
  const attGrade = opts.attGrade ?? 0;
  const defGrade = opts.defGrade ?? 0;
  let a = skillWithGrade(attackerSkill, attGrade);
  let d = skillWithGrade(defenderSkill, defGrade);
  const high = Math.max(a, d);
  const over100 = Math.max(0, high - 100);
  a = Math.max(0, a - over100);
  d = Math.max(0, d - over100);
  const attacker = checkSkill(a, rng, { grade: 0, fixedRoll: opts.attFixedRoll ?? null });
  const defender = checkSkill(d, rng, { grade: 0, fixedRoll: opts.defFixedRoll ?? null });
  attacker.baseSkill = attackerSkill;
  attacker.grade = attGrade;
  attacker.groupLabel = gradeLabel(attGrade);
  attacker.over100Penalty = over100;
  defender.baseSkill = defenderSkill;
  defender.grade = defGrade;
  defender.groupLabel = gradeLabel(defGrade);
  defender.over100Penalty = over100;
  return { attacker, defender, over100 };
}

/** Дифференциальный результат: сколько спецэффектов и кому. */
export function differential(attCheck, defCheck) {
  const a = attCheck.tierNum;
  const d = defCheck.tierNum;
  if (a > d) {
    const effects = a >= 2 ? a - d : 0;
    return { winner: effects > 0 ? 'attacker' : null, effects, diff: a - d };
  }
  if (d > a) {
    const effects = d >= 2 ? d - a : 0;
    return { winner: effects > 0 ? 'defender' : null, effects, diff: d - a };
  }
  return { winner: null, effects: 0, diff: 0 };
}

/** Победа во встречной проверке (не дифференциальной): уровень успеха, затем старший результат. */
export function opposedWinner(a, b, tie = 'b') {
  if (a.tierNum !== b.tierNum) return a.tierNum > b.tierNum ? 'a' : 'b';
  if (a.roll !== b.roll) return a.roll > b.roll ? 'a' : 'b';
  return tie;
}

export function actionPoints(mental, dex) {
  return Math.max(1, Math.floor((mental + dex - 1) / 12) + 1);
}

export function luckPoints(pow) {
  return Math.max(1, Math.floor((pow - 1) / 6) + 1);
}

export function healingRate(con) {
  return Math.max(1, Math.floor((con - 1) / 6) + 1);
}

export function initiativeBonus(dex, mental, armorPenalty = 0) {
  return Math.ceil((dex + mental) / 2) - armorPenalty;
}

const DM_TABLE = [
  [5, '-1d8'],
  [10, '-1d6'],
  [15, '-1d4'],
  [20, '-1d2'],
  [25, '0'],
  [30, '+1d2'],
  [35, '+1d4'],
  [40, '+1d6'],
  [45, '+1d8'],
  [50, '+1d10'],
  [60, '+1d12'],
  [70, '+2d6'],
  [80, '+1d8+1d6'],
  [90, '+2d8'],
  [100, '+1d10+1d8'],
  [110, '+2d10'],
  [120, '+2d10+1d2'],
  [130, '+2d10+1d4'],
];

export function damageModifier(str, siz) {
  const sum = str + siz;
  for (const [cap, formula] of DM_TABLE) {
    if (sum <= cap) return dmObject(formula);
  }
  // После 130 прогрессия продолжается прибавлением d4 за каждые 10.
  const extra = Math.floor((sum - 131) / 10) + 1;
  return dmObject(`+2d10+${extra + 1}d4`);
}

const DM_SEQUENCE = ['-1d8', '-1d6', '-1d4', '-1d2', '0', '+1d2', '+1d4', '+1d6', '+1d8', '+1d10', '+1d12', '+2d6', '+1d8+1d6', '+2d8', '+1d10+1d8', '+2d10', '+2d10+1d2', '+2d10+1d4'];

/** Сдвигает Модификатор урона на указанное число ступеней по таблице (для магических эффектов). */
export function shiftDamageModifier(dm, steps = 1) {
  const formula = typeof dm === 'string' ? dm : dm?.formula;
  const idx = DM_SEQUENCE.indexOf(formula);
  if (idx < 0) return dm && typeof dm === 'object' ? { ...dm } : dmObject(formula ?? '0');
  const target = DM_SEQUENCE[Math.max(0, Math.min(DM_SEQUENCE.length - 1, idx + steps))];
  return dmObject(target);
}

function dmObject(formula) {
  const clean = formula.replace(/^\+/, '');
  return {
    formula,
    label: clean === '0' ? '0' : clean.replace(/^([+-]?)/, (s) => (s === '-' ? '−' : '+')),
  };
}

/** Очки здоровья человека/гуманоида по CON+SIZ. */
export function humanHitPoints(con, siz) {
  const total = con + siz;
  const idx = Math.max(0, Math.min(7, Math.floor((total - 1) / 5)));
  const leg = [1, 2, 3, 4, 5, 6, 7, 8][idx] + Math.max(0, Math.floor((total - 40) / 5));
  const arm = [1, 1, 2, 3, 4, 5, 6, 7][idx] + Math.max(0, Math.floor((total - 40) / 5));
  const hp = { head: leg, chest: leg + 2, abdomen: leg + 1, rArm: arm, lArm: arm, rLeg: leg, lLeg: leg };
  return hp;
}

export const FATIGUE = Object.freeze([
  { name: 'Свежий', grade: 0, move: { flat: 0 }, init: 0, ap: 0, label: 'Свежий' },
  { name: 'Запыхавшийся', grade: -1, move: { flat: 0 }, init: 0, ap: 0, label: 'Запыхавшийся' },
  { name: 'Утомлённый', grade: -1, move: { flat: -1 }, init: 0, ap: 0, label: 'Утомлённый' },
  { name: 'Изнурённый', grade: -2, move: { flat: -2 }, init: -2, ap: 0, label: 'Изнурённый' },
  { name: 'Вымотанный', grade: -2, move: { mult: 0.5 }, init: -4, ap: -1, label: 'Вымотанный' },
  { name: 'Истощённый', grade: -3, move: { mult: 0.5 }, init: -6, ap: -2, label: 'Истощённый' },
  { name: 'Недееспособный', grade: -3, move: { mult: 0 }, init: -8, ap: -3, label: 'Недееспособный' },
  { name: 'Полусознание', grade: -4, move: { mult: 0 }, init: -10, ap: -99, label: 'Полусознание' },
  { name: 'Коматозный', grade: -4, move: { mult: 0 }, init: -10, ap: -99, label: 'Коматозный' },
  { name: 'Мёртв', grade: -4, move: { mult: 0 }, init: -10, ap: -99, label: 'Мёртв' },
]);

export function fatigueInfo(level) {
  return FATIGUE[Math.max(0, Math.min(9, level || 0))];
}

export function fatigueGrade(level) {
  return fatigueInfo(level).grade;
}

/** Итоговая скорость ходьбы с учётом усталости и нагрузки. */
export function walkSpeed(actor) {
  const f = fatigueInfo(actor.fatigue);
  let speed = actor.moveBase;
  if (f.move.flat) speed += f.move.flat;
  if (f.move.mult !== undefined) speed = Math.round(speed * f.move.mult);
  if (actor.encumbrance === 'burdened') speed -= 2;
  if (actor.encumbrance === 'overloaded') speed = Math.floor(speed / 2);
  return Math.max(0, speed);
}

export function encumbranceLevel(actor) {
  const load = actor.loadEnc ?? 0;
  if (load > actor.stats.str * 3) return 'overloaded';
  if (load > actor.stats.str * 2) return 'burdened';
  return 'none';
}

export function armorInitiativePenalty(armor) {
  let enc = 0;
  for (const loc of Object.values(armor || {})) {
    if (!loc.natural) enc += loc.maxEnc ?? loc.enc ?? 0;
  }
  return Math.ceil(enc / 5);
}

export function sizeParryFactor(attackerSize, parrySize) {
  if (parrySize >= attackerSize) return 1;
  if (parrySize === attackerSize - 1) return 0.5;
  return 0;
}

export function sizeLabel(size) {
  return ['Маленький', 'Средний', 'Большой', 'Огромный', 'Громадный'][size] ?? '—';
}

export function reachLabel(reach) {
  return ['Касание', 'Короткое', 'Среднее', 'Длинное', 'Очень длинное'][reach] ?? '—';
}

// Базовая матрица штрафов за дистанцию/размер цели из правил (стр. 108).
// Строки: 1–20, 21–40, ... 121–140 м. Столбцы SIZ: <=10, 11–20, 21–40, 41–80, 81–150, 151–300.
// Значения — ступени сложности: +1 легче, -1 труднее.
const RANGE_GRADE_TABLE = [
  [-1, 0, 1, 1, 2, 2],
  [-1, -1, 0, 1, 1, 2],
  [-2, -1, -1, 0, 1, 1],
  [-2, -2, -1, -1, 0, 1],
  [-3, -2, -2, -1, -1, 0],
  [-3, -3, -2, -2, -1, -1],
  [-4, -3, -3, -2, -2, -1],
];

export function rangeGrade(distance, targetSiz) {
  const dist = Math.max(0, Number(distance) || 0);
  const band = Math.max(0, Math.ceil(dist / 20) - 1);
  const row = Math.min(6, band);
  let col = 0;
  if (targetSiz > 10) col = 1;
  if (targetSiz > 20) col = 2;
  if (targetSiz > 40) col = 3;
  if (targetSiz > 80) col = 4;
  if (targetSiz > 150) col = 5;
  let grade = RANGE_GRADE_TABLE[row][col];
  if (band > 6) grade -= Math.ceil((band - 6) / 2);
  if (targetSiz > 300) grade += Math.min(4, Math.floor((targetSiz - 301) / 150) + 1);
  return grade;
}

export function rangeBand(distance, weapon) {
  const r = weapon.ranged?.range;
  if (!r) return 'none';
  if (distance > r[2]) return 'out';
  if (distance > r[1]) return 'far';
  if (distance > r[0]) return 'effective';
  return 'close';
}

/** Снижает урон за счёт парирования; округление вверх — в пользу защищающегося. */
export function applyParryReduction(damage, attackerSize, parrySize) {
  if (damage <= 0) return 0;
  const factor = sizeParryFactor(attackerSize, parrySize);
  if (factor >= 1) return 0;
  if (factor === 0.5) return Math.ceil(damage / 2);
  return damage;
}

export function halveDamage(damage) {
  return Math.ceil(Math.max(0, damage) / 2);
}

export function hitLocationFromRoll(actor, roll) {
  const locs = actor.locations;
  if (!locs || !locs.length) return null;
  const ranges = locs.flatMap((loc) => (loc.range ? [[loc.range[0], loc.range[1], loc.key]] : []));
  if (ranges.length) {
    for (const [lo, hi, key] of ranges) {
      if (roll >= lo && roll <= hi) return key;
    }
  }
  const idx = Math.floor(((roll - 1) / 20) * locs.length);
  return locs[Math.max(0, Math.min(locs.length - 1, idx))].key;
}

export function locationByKey(actor, key) {
  return actor.locations.find((l) => l.key === key) ?? null;
}

/** Уровень раны локации с учётом её максимума ОЗ. */
export function woundLevel(currentHp, maxHp) {
  if (currentHp >= 1) return 'light';
  if (currentHp > -maxHp) return 'serious';
  return 'heavy';
}

export function woundLabel(level) {
  return { none: 'Нет раны', light: 'Лёгкое', serious: 'Серьёзное', heavy: 'Тяжёлое' }[level] ?? level;
}

/** Итоговая сложность умножает самую тяжёлую ступень; положительные бонусы могут её смягчить. */
export function combineGrades(...grades) {
  return Math.max(-4, grades.reduce((sum, g) => sum + (g || 0), 0));
}

export function randomChoice(arr, rng = Math.random) {
  return arr[Math.floor(rng() * arr.length)];
}

export function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

export function isOut(actor) {
  return Boolean(actor.conditions.dead || actor.conditions.unconscious || actor.conditions.incapacitated || actor.conditions.surrendered || actor.conditions.fled);
}

export function isAlive(actor) {
  return !actor.conditions.dead && !actor.conditions.fled;
}

export function isCombatCapable(actor) {
  return !isOut(actor);
}

export function chebyshev(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function expectedDamageText(weapon) {
  return weapon.damage;
}
