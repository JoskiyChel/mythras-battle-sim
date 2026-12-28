import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actionPoints, armorInitiativePenalty, checkSkill, damageModifier, differential, healingRate, humanHitPoints,
  initiativeBonus, luckPoints, opposedCheck, applyParryReduction, rangeGrade, skillWithGrade, gradeLabel,
  fatigueInfo, woundLevel,
} from '../src/core/rules.js';
import { mulberry32 } from '../src/core/dice.js';
import { makeCombatant, ROSTER } from '../src/data/roster.js';
import { makeWeapon } from '../src/data/weapons.js';

test('Очки действий по таблице INT+DEX', () => {
  assert.equal(actionPoints(10, 2), 1);
  assert.equal(actionPoints(12, 12), 2);
  assert.equal(actionPoints(14, 16), 3);
  assert.equal(actionPoints(18, 18), 3);
  assert.equal(actionPoints(19, 18), 4);
});

test('Модификатор урона по таблице STR+SIZ', () => {
  assert.equal(damageModifier(3, 2).formula, '-1d8');
  assert.equal(damageModifier(8, 8).formula, '-1d2');
  assert.equal(damageModifier(11, 10).label, '0');
  assert.equal(damageModifier(13, 13).formula, '+1d2');
  assert.equal(damageModifier(12, 12).formula, '0');
  assert.equal(damageModifier(18, 18).formula, '+1d6');
  assert.equal(damageModifier(25, 34).formula, '+1d12');
  assert.equal(damageModifier(37, 34).formula, '+1d8+1d6');
  assert.equal(damageModifier(31, 31).formula, '+2d6');
});

test('Очки здоровья человека', () => {
  assert.deepEqual(humanHitPoints(13, 10), { head: 5, chest: 7, abdomen: 6, rArm: 4, lArm: 4, rLeg: 5, lLeg: 5 });
  assert.deepEqual(humanHitPoints(14, 14), { head: 6, chest: 8, abdomen: 7, rArm: 5, lArm: 5, rLeg: 6, lLeg: 6 });
  assert.deepEqual(humanHitPoints(9, 11), { head: 4, chest: 6, abdomen: 5, rArm: 3, lArm: 3, rLeg: 4, lLeg: 4 });
});

test('Производные атрибуты: удача, заживление, инициатива', () => {
  assert.equal(luckPoints(7), 2);
  assert.equal(luckPoints(13), 3);
  assert.equal(healingRate(13), 3);
  assert.equal(healingRate(18), 3);
  assert.equal(healingRate(19), 4);
  assert.equal(initiativeBonus(16, 14, 3), 12);
  assert.equal(initiativeBonus(17, 14), 16);
});

test('d100: крит, автоуспех 01–05, автофейл 96–00, фальшь 99–00 для навыков ≤100', () => {
  const roll = (base, fixed, grade = 0) => checkSkill(base, Math.random, { grade, fixedRoll: fixed });
  assert.equal(roll(72, 8).tier, 'crit');
  assert.equal(roll(72, 9).tier, 'success');
  assert.equal(roll(72, 72).tier, 'success');
  assert.equal(roll(72, 73).tier, 'fail');
  assert.equal(roll(72, 5).tier, 'crit'); // 5 ≤ crit threshold 8
  assert.equal(roll(3, 4).tier, 'success'); // 01–05 always success
  assert.equal(roll(3, 5).tier, 'success');
  assert.equal(roll(99, 95).tier, 'success');
  assert.equal(roll(99, 96).tier, 'fail');
  assert.equal(roll(99, 99).tier, 'fumble');
  assert.equal(roll(99, 100).tier, 'fumble');
  assert.equal(roll(150, 99).tier, 'success');
  assert.equal(roll(150, 100).tier, 'fumble');
  assert.equal(roll(150, 15).tier, 'crit');
});

test('Степени сложности и округление', () => {
  assert.equal(skillWithGrade(60, 1), 90);
  assert.equal(skillWithGrade(60, 2), 120);
  assert.equal(skillWithGrade(60, -1), 40);
  assert.equal(skillWithGrade(60, -2), 30);
  assert.equal(skillWithGrade(60, -3), 6);
  assert.equal(skillWithGrade(60, -4), 0);
  assert.equal(gradeLabel(-1), 'Трудно');
  assert.equal(gradeLabel(-3), 'Геркулесово');
  assert.equal(gradeLabel(-4), 'Безнадёжно');
  const r = checkSkill(64, Math.random, { grade: 1, fixedRoll: 99 });
  assert.equal(r.skill, 96);
  assert.equal(r.tier, 'fumble');
});

test('Дифференциальный бросок и таблица преимуществ', () => {
  const t = (tier, roll = 10) => ({ tier, tierNum: { fumble: 0, fail: 1, success: 2, crit: 3 }[tier], roll });
  assert.deepEqual(differential(t('crit', 2), t('success', 40)), { winner: 'attacker', effects: 1, diff: 1 });
  assert.deepEqual(differential(t('crit', 2), t('fail', 40)), { winner: 'attacker', effects: 2, diff: 2 });
  assert.deepEqual(differential(t('crit', 2), t('fumble', 99)), { winner: 'attacker', effects: 3, diff: 3 });
  assert.deepEqual(differential(t('success', 30), t('fail', 80)), { winner: 'attacker', effects: 1, diff: 1 });
  assert.deepEqual(differential(t('success', 30), t('fumble', 99)), { winner: 'attacker', effects: 2, diff: 2 });
  assert.deepEqual(differential(t('fail', 80), t('fumble', 99)), { winner: null, effects: 0, diff: 1 });
  assert.deepEqual(differential(t('crit', 2), t('crit', 3)), { winner: null, effects: 0, diff: 0 });
  assert.deepEqual(differential(t('success', 40), t('crit', 2)), { winner: 'defender', effects: 1, diff: 1 });
});

test('Правило навыков выше 100% во встречном броске', () => {
  const rng = mulberry32(1);
  const res = opposedCheck(125, 80, rng);
  assert.equal(res.over100, 25);
  assert.equal(res.attacker.skill, 100);
  assert.equal(res.defender.skill, 55);
  assert.equal(res.attacker.critThreshold, 10);
});

test('Снижение урона парированием по размерам оружия', () => {
  assert.equal(applyParryReduction(11, 3, 3), 0); // равные — весь
  assert.equal(applyParryReduction(11, 3, 2), 6); // на 1 меньше — половина (вверх)
  assert.equal(applyParryReduction(10, 3, 2), 5);
  assert.equal(applyParryReduction(11, 3, 1), 11); // на 2 меньше — ничего
  assert.equal(applyParryReduction(11, 1, 3), 0); // защита больше — весь
});

test('Штрафы за дистанцию и размер цели', () => {
  assert.equal(rangeGrade(10, 15), 0);
  assert.equal(rangeGrade(10, 8), -1);
  assert.equal(rangeGrade(10, 50), 1);
  assert.equal(rangeGrade(35, 15), -1);
  assert.equal(rangeGrade(50, 30), -1);
  assert.equal(rangeGrade(70, 30), -1);
  assert.equal(rangeGrade(130, 100), -2);
  assert.equal(rangeGrade(130, 15), -3);
});

test('Усталость и уровни ран', () => {
  assert.equal(fatigueInfo(0).ap, 0);
  assert.equal(fatigueInfo(4).ap, -1);
  assert.equal(fatigueInfo(5).ap, -2);
  assert.equal(fatigueInfo(6).ap, -3);
  assert.equal(fatigueInfo(4).init, -4);
  assert.equal(fatigueInfo(6).grade, -3);
  assert.equal(woundLevel(7, 7), 'light');
  assert.equal(woundLevel(0, 7), 'serious');
  assert.equal(woundLevel(-6, 7), 'serious');
  assert.equal(woundLevel(-7, 7), 'heavy');
});

test('Штраф за доспехи и нагрузка людей', () => {
  const armor = {};
  for (const key of ['rLeg', 'lLeg', 'abdomen', 'chest', 'rArm', 'lArm', 'head']) armor[key] = { ap: 4, maxAp: 4, enc: 3, maxEnc: 3, natural: false };
  assert.equal(armorInitiativePenalty(armor), 5);
  const an = makeCombatant('anathaim', { uid: 'a', pos: { x: 0, y: 0 } });
  assert.equal(an.armorPenalty, 3);
  assert.equal(an.initiativeBonus, 12);
  assert.equal(an.apBase, 3);
  assert.equal(an.dm.label, '0');
  assert.equal(an.encumbrance, 'none');
  assert.equal(an.luck, 2);
  const varron = makeCombatant('varron', { uid: 'v', pos: { x: 0, y: 0 } });
  assert.equal(varron.armorPenalty, 3);
  assert.equal(varron.dm.label, '+1d2');
  assert.equal(varron.skills.endurance, 62);
  assert.equal(makeCombatant('bear', { uid: 'b', pos: { x: 0, y: 0 } }).initiativeBonus, 13);
  assert.equal(makeCombatant('centaur', { uid: 'c', pos: { x: 0, y: 0 } }).initiativeBonus, 12);
  assert.equal(makeCombatant('ogre', { uid: 'o', pos: { x: 0, y: 0 } }).initiativeBonus, 8);
  assert.equal(Object.keys(ROSTER).length, 9);
});

test('Все шаблоны бойцов корректно создаются', () => {
  for (const id of Object.keys(ROSTER)) {
    const a = makeCombatant(id, { uid: id, pos: { x: 0, y: 0 } });
    assert.ok(a.maxHp && Object.values(a.maxHp).every((n) => n > 0), id);
    assert.ok(a.weapons.length >= 2, id);
    assert.ok(a.weapons.some((w) => w.fallbackUnarmed), `${id}: есть безоружный удар`);
    for (const w of a.weapons) {
      assert.ok(w.name, `${id}: у оружия есть имя`);
      assert.ok(w.damage, `${id}: у оружия есть урон`);
    }
  }
});
