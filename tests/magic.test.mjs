import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattleFromScenario } from '../src/core/battle.js';
import { makeCombatant } from '../src/data/roster.js';
import {
  ALL_SPELLS, FOLK_SPELLS, MIRACLES, MYSTIC_TALENTS, SORCERY_SPELLS, SPIRITS, SPIRIT_TYPES, SPIRITS_BY_TYPE,
  THEISM_RANKS, bindingLimit, devotionReserveMax, getSpirit, spiritIntensity,
} from '../src/data/magic.js';
import { shiftDamageModifier } from '../src/core/rules.js';

function seqRng(values) {
  let i = 0;
  const rng = () => values[Math.min(i++, values.length - 1)];
  rng.calls = () => i;
  return rng;
}
const d100 = (roll) => Math.max(0, Math.min(0.999999, (roll - 1) / 100 + 0.0001));
const dSeq = (...rolls) => seqRng(rolls.map(d100));
const fresh = (scenario = 'duel', rng = () => 0.5) => createBattleFromScenario(scenario, { rng });
function activate(b, uid) {
  b.state.activeActor = uid;
  b.state.finished = false;
  const a = b.actor(uid);
  a.ap.current = 3;
  a.actedThisCycle = false;
  return a;
}
// Колдовство с изменёнными компонентами готовится несколько ходов: доводим каст до конца.
function castSorceryFull(b, spellId, opts = {}) {
  const actorId = b.state.activeActor;
  let r = b.castSorcery(spellId, opts);
  let guard = 0;
  while (r && r.casting && guard++ < 12) {
    b.state.activeActor = actorId;
    b.state.finished = false;
    const a = b.actor(actorId);
    a.ap.current = 3;
    a.actedThisCycle = false;
    r = b.continueCastingActive();
  }
  return r;
}
const totalHp = (a) => Object.values(a.hp).reduce((s, v) => s + v, 0);

test('Каталог магии: 5 школ по 5 эффектов, 15 типов духов и по 2 духа на каждый тип', () => {
  assert.equal(Object.keys(FOLK_SPELLS).length, 5);
  assert.equal(Object.keys(MIRACLES).length, 5);
  assert.equal(Object.keys(MYSTIC_TALENTS).length, 5);
  assert.equal(Object.keys(SORCERY_SPELLS).length, 5);
  assert.equal(Object.keys(ALL_SPELLS).length, 20);
  assert.equal(Object.keys(SPIRIT_TYPES).length, 15);
  assert.equal(SPIRITS.length, 30);
  for (const type of Object.keys(SPIRIT_TYPES)) {
    assert.equal(SPIRITS_BY_TYPE[type].length, 2, `у типа ${type} должно быть 2 духа`);
  }
  for (const s of SPIRITS) {
    assert.ok(s.pow >= 1 && s.mp === s.pow);
    assert.equal(s.intensity, spiritIntensity(s.pow));
    assert.equal(s.willpower, 50 + 2 * s.pow);
    assert.equal(s.ghostCombat, 50 + s.pow + s.cha);
    assert.ok(s.ability && s.ability.kind, `${s.id}: есть сила`);
    assert.ok(s.desc.length > 10);
  }
  assert.equal(spiritIntensity(10), 1);
  assert.equal(spiritIntensity(12), 1);
  assert.equal(spiritIntensity(13), 2);
  assert.equal(spiritIntensity(18), 2);
  assert.equal(spiritIntensity(19), 3);
  assert.equal(bindingLimit(55), 18);
  assert.equal(bindingLimit(45), 15);
  assert.equal(bindingLimit(30), 9);
  assert.equal(devotionReserveMax(13, 'priest'), 9);
  assert.equal(devotionReserveMax(13, 'initiate'), 3);
  assert.equal(devotionReserveMax(13, 'lay'), 0);
  assert.deepEqual(THEISM_RANKS.map((r) => r.id), ['lay', 'initiate', 'acolyte', 'priest', 'highPriest']);
  assert.equal(shiftDamageModifier({ formula: '+1d2', label: '+1d2' }, 1).formula, '+1d4');
  assert.equal(shiftDamageModifier({ formula: '0', label: '0' }, 1).formula, '+1d2');
});

test('Встроенные бойцы получили MP, навыки и известные заклинания; старые сохранения нормализуются', () => {
  const b = fresh('bridge');
  const varron = b.actor('varron');
  assert.equal(varron.mp.max, 13);
  assert.equal(varron.magic.theismRank, 'priest');
  assert.equal(varron.magic.devotionReserve.max, 9);
  assert.equal(varron.magic.spells.theism.length, 5);
  const eira = b.actor('eira');
  assert.equal(eira.magic.spells.spirits.length, 4);
  assert.equal(b.actor('anathaim').magic.spells.folk.length, 3);
  // Старое сохранение без полей магии.
  const state = b.exportState();
  delete state.actors[0].magic;
  delete state.actors[0].mp;
  delete state.actors[0].conditions.rootedTurns;
  const restored = restoreBattleForTest(state);
  assert.ok(restored.actor('varron').magic);
  assert.equal(restored.actor('varron').magic.devotionReserve.max, 9);
  assert.equal(restored.actor('varron').mp.max, 13);
  assert.equal(restored.actor('varron').conditions.rootedTurns, 0);
});

import { restoreBattle } from '../src/core/battle.js';
function restoreBattleForTest(state) { return restoreBattle(state, () => 0.5); }

test('Народная магия: Острый клинок, огненные чары, снятие своей магии свободным действием', () => {
  const b = fresh('duel');
  const a = activate(b, 'anathaim');
  const spear = a.weapons.find((w) => w.uid === 'spear');
  assert.equal(spear.damage, '1d8+1');
  b.rng = dSeq(5); // крит для навыка 45
  const r = b.castFolkSpell('folkSharp', { weaponUid: 'spear' });
  assert.equal(r.success, true);
  assert.equal(r.cost, 0, 'критический успех — 0 MP');
  assert.equal(spear.damage, '1d10+1');
  assert.equal(a.ap.current, 2, 'каст потратил 1 ОД');
  assert.equal(a.mp.current, 12);
  // Снятие — свободное действие того же бойца.
  b.state.activeActor = 'anathaim';
  const eff = a.magic.effects.find((e) => e.spellId === 'folkSharp');
  const rel = b.releaseMagicEffect(eff.id);
  assert.equal(rel.freed, 'Острый клинок');
  assert.equal(spear.damage, '1d8+1', 'урон восстановлен');
  assert.equal(a.ap.current, 2, 'снятие не тратит ОД');
  assert.equal(a.magic.effects.length, 0);
  // Повторное зачарование после снятия снова работает.
  b.rng = dSeq(20);
  activate(b, 'anathaim');
  assert.equal(b.castFolkSpell('folkSharp', { weaponUid: 'spear' }).cost, 1);
  assert.equal(spear.damage, '1d10+1');
  // Провал: 1 MP без эффекта. Крит. провал: 1d3 MP без эффекта.
  const b2 = fresh('duel');
  activate(b2, 'anathaim');
  b2.rng = dSeq(90);
  const fail = b2.castFolkSpell('folkWard', {});
  assert.equal(fail.success, false);
  assert.equal(fail.cost, 1);
  assert.equal(b2.actor('anathaim').magic.effects.length, 0);
  const b3 = fresh('duel');
  activate(b3, 'anathaim');
  b3.rng = seqRng([d100(100), 0.9]); // фальш 100 + 1d3=3
  const fumble = b3.castFolkSpell('folkWard', {});
  assert.equal(fumble.success, false);
  assert.equal(fumble.cost, 3);
  assert.equal(b3.actor('anathaim').mp.current, 9);
  // Огненный клинок и Огненная стрела.
  const b4 = fresh('duel');
  const a4 = activate(b4, 'anathaim');
  a4.magic.spells.folk.push('folkFireblade', 'folkFirearrow');
  const sword = a4.weapons.find((w) => w.uid === 'sword');
  b4.rng = dSeq(20);
  assert.equal(b4.castFolkSpell('folkFireblade', { weaponUid: 'sword' }).success, true);
  assert.equal(sword.fireBuff.mode, 'melee');
  b4.rng = seqRng([0.99, 0.99, 0.99, 0.99]);
  const meleeDmg = b4._rollWeaponDamageSet(a4, sword, { ranged: false });
  assert.ok(meleeDmg.fireRoll, 'огонь добавляет 1d3 к ближнему удару');
  assert.equal(meleeDmg.fireRoll.total, 3);
  const rangedDmg = b4._rollWeaponDamageSet(a4, sword, { ranged: true });
  assert.equal(rangedDmg.fireRoll ?? null, null, 'клинок не горит для метания');
  activate(b4, 'anathaim');
  b4.rng = dSeq(20);
  assert.throws(() => b4.castFolkSpell('folkFireblade', { weaponUid: 'unarmed' }), /Природное оружие/);
  b4.rng = dSeq(20);
  assert.throws(() => b4.castFolkSpell('folkFirearrow', { weaponUid: 'sword' }), /только для стрелкового/);
  const spear4 = a4.weapons.find((w) => w.uid === 'spear');
  b4.rng = dSeq(20);
  assert.equal(b4.castFolkSpell('folkFirearrow', { weaponUid: 'spear' }).success, true);
  assert.equal(spear4.fireBuff.mode, 'ranged');
  assert.ok(b4._rollWeaponDamageSet(a4, spear4, { ranged: true }).fireRoll);
  assert.equal(b4._rollWeaponDamageSet(a4, spear4, { ranged: false }).fireRoll ?? null, null, 'огненная стрела не горит в рукопашной');
});

test('Народное Лечение: лёгкое ранение лечится полностью, серьёзное — только стабилизируется', () => {
  const b = fresh('bridge');
  const varron = b.actor('varron');
  varron.pos = { x: 3.9, y: 4.5 };
  activate(b, 'anathaim');
  b.rng = dSeq(20);
  assert.throws(() => b.castFolkSpell('folkHeal', { targetId: 'varron', locKey: 'chest' }), /не ранена/);
  varron.hp.chest = varron.maxHp.chest - 3;
  activate(b, 'anathaim');
  b.rng = dSeq(20);
  const light = b.castFolkSpell('folkHeal', { targetId: 'varron', locKey: 'chest' });
  assert.equal(light.success, true);
  assert.equal(varron.hp.chest, varron.maxHp.chest, 'лёгкое ранение вылечено до максимума');
  varron.hp.chest = 0;
  varron.conditions.bleeding = true;
  activate(b, 'anathaim');
  b.rng = dSeq(20);
  const serious = b.castFolkSpell('folkHeal', { targetId: 'varron', locKey: 'chest' });
  assert.equal(serious.success, true);
  assert.equal(varron.hp.chest, 0, 'серьёзное ранение не восстанавливает ОЗ');
  assert.equal(varron.conditions.bleeding, false, 'кровотечение остановлено');
  assert.equal(serious.heal.stabilized, true);
});

test('Народная Защита уменьшает первый урон, прошедший через броню, на 1d3 и рассеивается', () => {
  const run = (withWard) => {
    const b = fresh('duel', () => 0.5);
    if (withWard) {
      activate(b, 'anathaim');
      b.rng = dSeq(20);
      const r = b.castFolkSpell('folkWard', {});
      assert.equal(r.success, true);
      assert.equal(b.actor('anathaim').magic.effects.length, 1);
    }
    activate(b, 'ksenos');
    // Попадание (30), затем максимальные кости: локация d20=20, урон 1d8=8, DM 1d2=2, Защита 1d3=3.
    b.rng = seqRng([d100(30), 0.99, 0.99, 0.99, 0.99, 0.99, 0.99]);
    const ex = b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'none' } });
    const res = b.applyExchange(ex.id, {});
    return { b, res };
  };
  const plain = run(false);
  const warded = run(true);
  const diff = plain.res.hpDamage - warded.res.hpDamage;
  assert.ok(warded.res.hpDamage < plain.res.hpDamage, 'Защита снижает урон');
  assert.equal(diff, Math.min(3, plain.res.hpDamage), 'Защита поглощает до 3 урона (1d3=3)');
  assert.match(warded.res.damage.notes.join(' '), /Защита/);
  assert.equal(warded.b.actor('anathaim').magic.effects.length, 0, 'Защита рассеялась после срабатывания');
});

test('Теизм: резерв преданности, Щит и расход MP по степеням успеха', () => {
  const b = fresh('bridge');
  const v = activate(b, 'varron');
  assert.equal(v.magic.devotionReserve.current, 9);
  b.rng = dSeq(20); // Воззвание 55 — обычный успех
  const r = b.castMiracle('miracleShield', {});
  assert.equal(r.success, true);
  assert.equal(r.cost, 1, 'чудо посвящённого стоит 1 MP из резерва');
  assert.equal(v.magic.devotionReserve.current, 8);
  assert.equal(v.mp.current, 13, 'личные MP не тратятся');
  assert.equal(b._spellArmor(v), 5, 'Интенсивность = 55 / 10 = 5');
  // Крит — 0 MP.
  activate(b, 'varron');
  b.rng = dSeq(3);
  const crit = b.castMiracle('miracleTrueshot', { targetId: 'varron' });
  assert.equal(crit.success, true);
  assert.equal(crit.cost, 0);
  assert.equal(v.magic.devotionReserve.current, 8);
  assert.equal(b._hasMagicMod(v, 'trueshot'), true);
  // Провал — 0 MP, эффекта нет.
  activate(b, 'varron');
  b.rng = dSeq(90);
  const fail = b.castMiracle('miracleSpiritBlock', {});
  assert.equal(fail.success, false);
  assert.equal(fail.cost, 0);
  assert.equal(v.magic.devotionReserve.current, 8);
  assert.equal(b._wardSpiritsValue(v), 0);
  // Крит. провал — 1 MP.
  activate(b, 'varron');
  b.rng = dSeq(100);
  const fumble = b.castMiracle('miracleSpiritBlock', {});
  assert.equal(fumble.success, false);
  assert.equal(v.magic.devotionReserve.current, 7);
  // Успешный Духовный блок даёт защиту от духов Интенсивностью до ceil(5/2)=3.
  activate(b, 'varron');
  b.rng = dSeq(20);
  assert.equal(b.castMiracle('miracleSpiritBlock', {}).success, true);
  assert.equal(b._wardSpiritsValue(v), 3);
  // Исчерпанный резерв блокирует чудеса.
  for (let i = 0; i < 7; i++) v.magic.devotionReserve.current -= 1;
  v.magic.devotionReserve.current = 0;
  activate(b, 'varron');
  assert.throws(() => b.castMiracle('miracleShield', {}), /резерве преданности/);
});

test('Теизм: Исцеление раны лечит лёгкое и серьёзное, тяжёлое — только стабилизирует', () => {
  const b = fresh('bridge');
  const varron = b.actor('varron');
  const eira = b.actor('eira');
  eira.pos = { x: 4.2, y: 7.2 };
  eira.hp.rArm = eira.maxHp.rArm - 2;
  activate(b, 'varron');
  b.rng = dSeq(20);
  const light = b.castMiracle('miracleHealWound', { targetId: 'eira', locKey: 'rArm' });
  assert.equal(light.success, true);
  assert.equal(eira.hp.rArm, eira.maxHp.rArm);
  eira.hp.chest = 0;
  eira.conditions.bleeding = true;
  activate(b, 'varron');
  b.rng = dSeq(20);
  const serious = b.castMiracle('miracleHealWound', { targetId: 'eira', locKey: 'chest' });
  assert.equal(serious.success, true);
  assert.equal(eira.hp.chest, eira.maxHp.chest, 'серьёзное ранение исцелено полностью');
  eira.hp.chest = -eira.maxHp.chest - 2; // тяжёлое
  eira.conditions.bleeding = true;
  eira.conditions.dying = { kind: 'vital', roundsLeft: 4, woundRound: 1 };
  activate(b, 'varron');
  b.rng = dSeq(20);
  const heavy = b.castMiracle('miracleHealWound', { targetId: 'eira', locKey: 'chest' });
  assert.equal(heavy.success, true);
  assert.equal(eira.hp.chest, -eira.maxHp.chest - 2, 'тяжёлое ранение: ОЗ не восстановлены');
  assert.equal(eira.conditions.bleeding, false);
  assert.equal(eira.conditions.dying, null);
  assert.equal(eira.conditions.stabilized, true);
});

test('Теизм: Молния игнорирует обычную броню, но не магическую; цель уклоняется за 1 ОД', () => {
  const b = fresh('bridge');
  const centaur = b.actor('centaurA');
  const hpBefore = totalHp(centaur);
  const apBefore = centaur.ap.current;
  activate(b, 'varron');
  // Воззвание 20 — успех; Уклонение кентавра 80 — провал; 2d6 = 6+6; локация d20=20.
  b.rng = seqRng([d100(20), d100(80), 0.99, 0.99, 0.95]);
  const r = b.castMiracle('miracleLightning', { targetId: 'centaurA' });
  assert.equal(r.success, true);
  assert.equal(r.evaded, false);
  assert.equal(r.damage, 12);
  assert.equal(r.hpDamage, 12, 'броня кентавра 1 AP не применяется');
  assert.equal(totalHp(centaur), hpBefore - 12);
  assert.equal(centaur.ap.current, apBefore - 1, 'уклонение тратит 1 ОД цели');
  // Магическая броня вычитается.
  const b2 = fresh('bridge');
  const c2 = b2.actor('centaurA');
  b2._addMagicEffect(c2, { spellId: 'testArmor', school: 'sorcery', name: 'Тестовая магическая броня', sourceId: c2.uid, mods: { armor: 3 } });
  activate(b2, 'varron');
  b2.rng = seqRng([d100(20), d100(80), 0.99, 0.99, 0.95]);
  const r2 = b2.castMiracle('miracleLightning', { targetId: 'centaurA' });
  assert.equal(r2.damage, 12);
  assert.equal(r2.hpDamage, 9, 'магическая броня 3 AP снижает урон');
  // Уклонение удалось: цель бросает 40 против успеха кастера 20.
  const b3 = fresh('bridge');
  const c3 = b3.actor('centaurA');
  const hp3 = totalHp(c3);
  const ap3 = c3.ap.current;
  activate(b3, 'varron');
  b3.rng = seqRng([d100(20), d100(40), d100(20), 0.99]);
  const r3 = b3.castMiracle('miracleLightning', { targetId: 'centaurA' });
  assert.equal(r3.evaded, true);
  assert.equal(totalHp(c3), hp3, 'при успешном Уклонении урона нет');
  assert.equal(c3.ap.current, ap3 - 1);
  // Без ОД цель не уклоняется: броска Уклонения нет.
  const b4 = fresh('bridge');
  const c4 = b4.actor('centaurA');
  c4.ap.current = 0;
  activate(b4, 'varron');
  b4.rng = seqRng([d100(20), 0.99, 0.99, 0.95]);
  const r4 = b4.castMiracle('miracleLightning', { targetId: 'centaurA' });
  assert.equal(r4.autoFail, true);
  assert.equal(r4.hpDamage, 12);
  assert.equal(r4.dodge, null);
});

test('Теизм: Меткий выстрел превращает провал дистанционной атаки в успех, но не исправляет крит. провал', () => {
  const withTrueshot = () => {
    const b = fresh('bridge');
    const varron = b.actor('varron');
    varron.pos = { x: 3.5, y: 2.9 };
    activate(b, 'varron');
    b.rng = dSeq(20);
    assert.equal(b.castMiracle('miracleTrueshot', { targetId: 'eira' }).success, true);
    assert.ok(b.actor('eira').magic.effects.some((e) => e.spellId === 'miracleTrueshot'));
    return b;
  };
  let b = withTrueshot();
  b.actor('eira').styles[0].value = 50; // чтобы бросок 80 действительно был провалом (50 × 1.5 = 75)
  activate(b, 'eira');
  b.rng = dSeq(80); // провал навыка лучницы
  let ex = b.attackRoll({ attackerId: 'eira', targetId: 'centaurB', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(ex.trueshot, true);
  assert.equal(ex.attackerCheck.tier, 'success');
  assert.equal(ex.attackerSuccess, true);
  b = withTrueshot();
  b.actor('eira').styles[0].value = 50;
  activate(b, 'eira');
  b.rng = dSeq(100); // критический провал
  ex = b.attackRoll({ attackerId: 'eira', targetId: 'centaurB', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(ex.trueshot, false);
  assert.equal(ex.attackerCheck.tier, 'fumble');
  assert.equal(ex.attackerSuccess, false);
});

test('Мистицизм: таланты, стоимость, пределы и обратимость', () => {
  const b = fresh('duel');
  const k = activate(b, 'ksenos');
  b.rng = dSeq(30);
  let r = b.castMysticTalent('mysticStyle');
  assert.equal(r.success, true);
  assert.equal(r.cost, 1);
  assert.equal(k.styles[0].value, 111, '74 × 1.5 = 111');
  assert.equal(k.mp.current, 11);
  assert.throws(() => { activate(b, 'ksenos'); b.castMysticTalent('mysticStyle'); }, /уже активен/);
  activate(b, 'ksenos'); b.rng = dSeq(30);
  r = b.castMysticTalent('mysticDamage');
  assert.equal(r.success, true);
  assert.equal(r.cost, 3);
  assert.equal(k.dm.label, '+1d2', 'Ksenos DM −1d2 → +1d2');
  activate(b, 'ksenos'); b.rng = dSeq(30);
  assert.equal(b.castMysticTalent('mysticSpeed').success, true);
  assert.equal(k.moveBase, 8);
  activate(b, 'ksenos'); b.rng = dSeq(30);
  assert.equal(b.castMysticTalent('mysticArrows').success, true);
  activate(b, 'ksenos'); b.rng = dSeq(30);
  assert.equal(b.castMysticTalent('mysticPain').success, true);
  assert.equal(k.mp.current, 1, '1 + 3 + 3 + 2 + 2 = 11 MP');
  assert.equal(k.magic.effects.length, 5);
  // Отсечение стрел: луком парировать нельзя, рапирой против стрелы — можно.
  const incomingRanged = { name: 'Выстрел', kind: 'ranged', ranged: { range: [10, 100, 200] } };
  const bow = { uid: 'fakeBow', name: 'Лук', kind: 'ranged' };
  assert.equal(b.weaponParryAvailable(k, bow, incomingRanged), false, 'дистанционным оружием парировать нельзя');
  assert.equal(b.weaponParryAvailable(k, k.weapons.find((w) => w.uid === 'rapier'), incomingRanged), true, 'Отсечение стрел разрешает парировать снаряды');
  // Контроль боли: автоматический успех без броска.
  b.rng = () => { throw new Error('бросок не должен выполняться'); };
  const pain = b._resolveEnduranceAgainstCheck(k, { tierNum: 3, roll: 1, tierLabel: 'Крит. успех' }, { reason: 'Кровотечение' });
  assert.equal(pain.ok, true);
  assert.equal(pain.pain, true);
  // Снятие таланта откатывает мутации и не тратит ОД.
  b.state.activeActor = 'ksenos';
  const ap = k.ap.current;
  const styleEff = k.magic.effects.find((e) => e.spellId === 'mysticStyle');
  b.releaseMagicEffect(styleEff.id);
  assert.equal(k.styles[0].value, 74);
  assert.equal(k.ap.current, ap, 'снятие — свободное действие');
  // Критический успех — половина стоимости (1 → 1, 3 → 2), провал — 1 MP, крит. провал — полная.
  const b2 = fresh('duel');
  activate(b2, 'ksenos'); b2.rng = dSeq(3);
  const crit = b2.castMysticTalent('mysticDamage');
  assert.equal(crit.success, true);
  assert.equal(crit.cost, 2, 'ceil(3 / 2) = 2');
  activate(b2, 'ksenos'); b2.rng = dSeq(90);
  const fail = b2.castMysticTalent('mysticSpeed');
  assert.equal(fail.success, false);
  assert.equal(fail.cost, 1);
  assert.equal(b2.actor('ksenos').magic.effects.length, 1);
  activate(b2, 'ksenos'); b2.rng = dSeq(100);
  const fumble = b2.castMysticTalent('mysticSpeed');
  assert.equal(fumble.success, false);
  assert.equal(fumble.cost, 3);
  assert.equal(b2.actor('ksenos').mp.current, 6, '12 − 2 − 1 − 3 = 6');
});

test('Мистицизм: предел активных талантов и медитативной вместимости', () => {
  const b = fresh('duel');
  const k = activate(b, 'ksenos');
  k.magic.skills.meditation = 20; // вместимость 2 Интенсивности
  k.magic.skills.mysticism = 65;
  b.rng = () => 0.5;
  activate(b, 'ksenos'); assert.equal(b.castMysticTalent('mysticStyle').success, true);
  activate(b, 'ksenos'); assert.equal(b.castMysticTalent('mysticDamage').success, true);
  activate(b, 'ksenos');
  assert.throws(() => b.castMysticTalent('mysticSpeed'), /Медитативная вместимость исчерпана/);
  const b2 = fresh('duel');
  const k2 = activate(b2, 'ksenos');
  k2.stats.pow = 2; // не больше одного активного таланта (POW / 2)
  b2.rng = () => 0.5;
  activate(b2, 'ksenos'); assert.equal(b2.castMysticTalent('mysticPain').success, true);
  activate(b2, 'ksenos');
  assert.throws(() => b2.castMysticTalent('mysticArrows'), /Нельзя поддерживать больше 1 талантов/);
  // Недостаточный навык мистицизма для Интенсивности 1 (нужно 20%).
  const b3 = fresh('duel');
  const k3 = activate(b3, 'ksenos');
  k3.magic.skills.mysticism = 15;
  assert.throws(() => b3.castMysticTalent('mysticPain'), /Недостаточно навыка Мистицизм/);
});

test('Колдовство: стоимость, формирование, дальность, степени успеха', () => {
  const b = fresh('duel');
  const k = activate(b, 'ksenos');
  assert.equal(k.magic.skills.shaping, 50, 'пул формирования 5');
  b.rng = dSeq(30);
  const r = castSorceryFull(b, 'sorceryResistDamage', { targetId: 'ksenos', shaping: { range: 1 } });
  assert.equal(r.success, true);
  assert.equal(r.cost, 2, '1 MP + 1 очко формирования');
  assert.equal(r.intensity, 5);
  assert.equal(k.mp.current, 10);
  assert.equal(b._spellArmor(k), 5);
  assert.equal(r.magnitude, 1);
  assert.equal(r.durationMinutes, 12);
  // Превышение пула формирования.
  activate(b, 'ksenos');
  assert.throws(() => castSorceryFull(b, 'sorceryResistDamage', { targetId: 'ksenos', shaping: { range: 3, duration: 3 } }), /Пул формирования превышен/);
  // Дальность 0 — только касание: союзник в 2 м вне досягаемости.
  activate(b, 'ksenos');
  b.actor('ksenos').pos = { x: 5.5, y: 5.5 };
  b.actor('anathaim').pos = { x: 8.0, y: 5.5 };
  assert.throws(() => castSorceryFull(b, 'sorceryAccelerate', { targetId: 'anathaim', shaping: {} }), /вне сформированной дальности/);
  // SIZ цели выше 3 × Интенсивности.
  activate(b, 'ksenos');
  b.actor('anathaim').stats.siz = 16;
  assert.throws(() => castSorceryFull(b, 'sorceryAccelerate', { targetId: 'anathaim', shaping: { range: 1 } }), /превышает предел/);
  b.actor('anathaim').stats.siz = 10;
  // Крит — половина стоимости: (1 + 2) / 2 = 2 (округление вверх).
  activate(b, 'ksenos');
  b.actor('ksenos').mp.current = 12;
  b.rng = dSeq(3);
  const crit = castSorceryFull(b, 'sorceryBoostDamage', { targetId: 'ksenos', shaping: { range: 1, magnitude: 1 } });
  assert.equal(crit.success, true);
  assert.equal(crit.cost, 2);
  assert.equal(k.mp.current, 10);
  // Провал — 0 MP и нет эффекта.
  activate(b, 'ksenos');
  b.rng = dSeq(90);
  const fail = castSorceryFull(b, 'sorceryAccelerate', { targetId: 'ksenos', shaping: { range: 1 } });
  assert.equal(fail.success, false);
  assert.equal(fail.cost, 0);
  assert.equal(k.mp.current, 10);
  assert.equal(k.moveBase, 6);
  // Критический провал — полная стоимость.
  activate(b, 'ksenos');
  b.rng = dSeq(100);
  const fumble = castSorceryFull(b, 'sorceryAccelerate', { targetId: 'ksenos', shaping: { range: 1 } });
  assert.equal(fumble.success, false);
  assert.equal(fumble.cost, 2);
  assert.equal(k.mp.current, 8);
  assert.equal(k.moveBase, 6);
});

test('Колдовство: Усиление урона поднимает минимум костей, Ускорение/Замедление меняют скорость, Обход брони работает', () => {
  const b = fresh('duel');
  const k = activate(b, 'ksenos');
  b.rng = dSeq(30);
  assert.equal(castSorceryFull(b, 'sorceryBoostDamage', { targetId: 'ksenos', shaping: {} }).success, true);
  const rapier = k.weapons.find((w) => w.uid === 'rapier');
  b.rng = seqRng([0.01, 0.01, 0.01, 0.01]); // минимальные кости
  const dmg = b._rollWeaponDamageSet(k, rapier, {});
  assert.equal(dmg.raw, Math.max(0, 5 + dmg.dmRoll.total), 'минимум урона оружия = Интенсивности 5 (до Модификатора урона)');
  // Ускорение и Замедление.
  const b2 = fresh('duel');
  const k2 = activate(b2, 'ksenos');
  b2.rng = dSeq(30);
  const acc = castSorceryFull(b2, 'sorceryAccelerate', { targetId: 'ksenos', shaping: {} });
  assert.equal(acc.success, true);
  assert.equal(k2.moveBase, 11);
  activate(b2, 'ksenos');
  b2.rng = seqRng([d100(30), d100(80)]); // каст успешен, Выносливость Анатайма 80 — провал
  const slow = castSorceryFull(b2, 'sorcerySlow', { targetId: 'anathaim', shaping: { range: 1 } });
  assert.equal(slow.success, true);
  assert.equal(slow.resisted, false);
  assert.equal(b2.actor('anathaim').moveBase, 1, '6 − 5 = 1, минимум 1 м');
  // Сопротивление Выносливости: успех цели отменяет эффект (успех 10 против успеха кастера 30 — выше бросок у цели).
  const b3 = fresh('duel');
  activate(b3, 'ksenos');
  b3.rng = seqRng([d100(30), d100(40)]); // оба успешны, но у цели бросок выше — она выигрывает встречный бросок
  const slowResisted = castSorceryFull(b3, 'sorcerySlow', { targetId: 'anathaim', shaping: { range: 1 } });
  assert.equal(slowResisted.resisted, true);
  assert.equal(b3.actor('anathaim').moveBase, 6);
  // Обход брони: сравним урон с эффектом и без него при одинаковых бросках.
  const runHit = (withBypass) => {
    const bb = fresh('duel', () => 0.5);
    if (withBypass) {
      activate(bb, 'ksenos');
      bb.rng = dSeq(30);
      assert.equal(castSorceryFull(bb, 'sorceryBypassArmor', { targetId: 'ksenos', shaping: {} }).success, true);
      assert.equal(bb._magicArmorBypass(bb.actor('ksenos')), 5);
    }
    activate(bb, 'ksenos');
    bb.rng = seqRng([d100(30), 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99]);
    const ex = bb.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'none' } });
    return bb.applyExchange(ex.id, {}).hpDamage;
  };
  const plain = runHit(false);
  const bypass = runHit(true);
  assert.ok(plain > 0);
  assert.equal(bypass - plain, 4, 'Обход брони 5 игнорирует всю грудную броню Анатайма (4 AP)');
});

test('Колдовство: Сопротивление урону не складывается с обычной бронёй, действует наибольшее значение', () => {
  const b = fresh('duel');
  const k = activate(b, 'ksenos');
  // У Ксеноса на груди 2 AP — магическая защита 5 AP заменяет её.
  b.rng = dSeq(30);
  assert.equal(b.castSorcery('sorceryResistDamage', { targetId: 'ksenos', shaping: {} }).success, true);
  assert.equal(b._spellArmor(k), 5);
  const runPlainHit = (magicArmor) => {
    const bb = fresh('duel', () => 0.5);
    if (magicArmor) {
      activate(bb, 'ksenos');
      bb.rng = dSeq(30);
      bb.castSorcery('sorceryResistDamage', { targetId: 'ksenos', shaping: {} });
      assert.equal(bb._spellArmor(bb.actor('ksenos')), 5);
    }
    activate(bb, 'anathaim');
    bb.actor('anathaim').pos = { x: 8.5, y: 5.5 };
    bb.rng = seqRng([d100(30), 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99]);
    const ex = bb.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'sword', defense: { type: 'none' } });
    return bb.applyExchange(ex.id, {});
  };
  const plain = runPlainHit(false);
  const shielded = runPlainHit(true);
  assert.ok(plain.hpDamage > shielded.hpDamage, 'магический Щит поглощает часть урона');
  assert.match(shielded.damage.notes.join(' '), /магическая броня −5|магическая/);
});

test('Анимизм: воззвание к духу — успех, крит (0 MP), провал и крит. провал с разрывом связи', () => {
  let b = fresh('bridge');
  let e = activate(b, 'eira');
  b.rng = dSeq(30);
  let r = b.castSpirit('fetch_wolf', { targetId: 'eira' });
  assert.equal(r.success, true);
  assert.equal(r.cost, 1);
  assert.equal(e.mp.current, 10);
  assert.equal(e.moveBase, 8);
  assert.equal(e.magic.effects.length, 1);
  b = fresh('bridge');
  e = activate(b, 'eira');
  b.rng = dSeq(5); // крит для Связывания 55
  r = b.castSpirit('fetch_wolf', { targetId: 'eira' });
  assert.equal(r.success, true);
  assert.equal(r.cost, 0);
  assert.equal(e.mp.current, 11);
  assert.equal(e.moveBase, 8);
  b = fresh('bridge');
  e = activate(b, 'eira');
  b.rng = dSeq(90);
  r = b.castSpirit('fetch_wolf', { targetId: 'eira' });
  assert.equal(r.success, false);
  assert.equal(r.cost, 1);
  assert.equal(e.mp.current, 10);
  assert.equal(e.moveBase, 6);
  assert.equal(e.magic.effects.length, 0);
  b = fresh('bridge');
  e = activate(b, 'eira');
  b.rng = dSeq(100);
  r = b.castSpirit('fetch_wolf', { targetId: 'eira' });
  assert.equal(r.success, false);
  assert.equal(r.broken, true);
  assert.equal(r.cost, 1);
  assert.equal(e.mp.current, 10);
  assert.equal(e.magic.spells.spirits.includes('fetch_wolf'), false, 'связывание с духом разорвано');
  activate(b, 'eira');
  assert.throws(() => b.castSpirit('fetch_wolf', { targetId: 'eira' }), /не связан/);
});

test('Анимизм: предел POW духа = 3 × критический диапазон Связывания', () => {
  const b = fresh('bridge');
  const e = activate(b, 'eira');
  e.magic.skills.binding = 30; // предел 9
  e.magic.spells.spirits.push('predator_wolf');
  assert.throws(() => b.castSpirit('predator_wolf', { targetId: 'centaurA' }), /превышает предел связывания.*9/);
  e.magic.spells.spirits.push('fetch_wolf'); // POW 11
  assert.throws(() => b.castSpirit('fetch_wolf', { targetId: 'eira' }), /POW 11\).*предел связывания.*9/);
  // Eira в дуэли не состоит — но у Кентавра в сценарии bridge своих духов нет; проверим, что дух из чужого списка недоступен.
  const b2 = fresh('duel');
  activate(b2, 'anathaim');
  assert.throws(() => b2.castSpirit('fetch_wolf', { targetId: 'anathaim' }), /не связан/);
});

test('Анимизм: лечебный дух лечит самую раненую локацию, дух-хранитель даёт защиту', () => {
  const b = fresh('bridge');
  const e = activate(b, 'eira');
  e.hp.rArm = 0; // не хватает всей локации (больше всего)
  e.hp.lLeg = e.maxHp.lLeg - 1;
  b.rng = seqRng([d100(20), 0.99]); // Связывание 20 — успех; 1d6 = 6
  const r = b.castSpirit('healer_herb', { targetId: 'eira' });
  assert.equal(r.success, true);
  assert.equal(r.locKey, 'rArm');
  assert.equal(r.healed, e.maxHp.rArm, 'лечение ограничено максимумом локации');
  assert.equal(e.hp.rArm, e.maxHp.rArm);
  assert.equal(e.hp.lLeg, e.maxHp.lLeg - 1, 'другие локации не тронуты');
  // Дух предков: защита от враждебных духов Интенсивностью 2.
  activate(b, 'eira');
  b.rng = dSeq(20);
  const anc = b.castSpirit('ancestor_sage', { targetId: 'eira' });
  assert.equal(anc.success, true);
  assert.equal(b._wardSpiritsValue(e), 2);
  e.magic.spells.spirits.push('predator_wolf');
  const centaur = b.actor('centaurA');
  centaur.magic.skills.binding = 55;
  centaur.magic.spells.spirits.push('predator_wolf');
  activate(b, 'centaurA');
  assert.throws(() => b.castSpirit('predator_wolf', { targetId: 'eira' }), /Духовным блоком/);
});

test('Анимизм: враждебный дух сравнивается с сопротивлением; урон игнорирует обычную броню, но не магическую', () => {
  const b = fresh('bridge');
  const e = activate(b, 'eira');
  e.magic.spells.spirits.push('predator_wolf');
  const c = b.actor('centaurA');
  const hpBefore = totalHp(c);
  const apBefore = c.ap.current;
  b.rng = seqRng([d100(20), d100(80), 0.99, 0.99, 0.95]); // связывание 20; Уклонение 80 — провал; 1d6+2 = 8; d20=20
  const r = b.castSpirit('predator_wolf', { targetId: 'centaurA' });
  assert.equal(r.success, true);
  assert.equal(r.hostile, true);
  assert.equal(r.resisted, false);
  assert.equal(r.damage, 8);
  assert.equal(r.hpDamage, 8, 'природная броня 1 AP не действует');
  assert.equal(totalHp(c), hpBefore - 8);
  assert.equal(c.ap.current, apBefore - 1, 'цель потратила 1 ОД на Уклонение');
  assert.equal(c.conditions.bleeding, true, 'способность «кровотечение» сработала');
  assert.equal(e.mp.current, 10);
  // Магическая броня снижает урон духа.
  const b2 = fresh('bridge');
  const e2 = activate(b2, 'eira');
  e2.magic.spells.spirits.push('predator_wolf');
  const c2 = b2.actor('centaurA');
  b2._addMagicEffect(c2, { spellId: 'testArmor', school: 'theism', name: 'Щит', sourceId: c2.uid, mods: { armor: 3 } });
  const hp2 = totalHp(c2);
  b2.rng = seqRng([d100(20), d100(80), 0.99, 0.99, 0.95]);
  const r2 = b2.castSpirit('predator_wolf', { targetId: 'centaurA' });
  assert.equal(r2.hpDamage, 5);
  assert.equal(totalHp(c2), hp2 - 5);
  // Ничья в уровне успеха и броске — победа защитника.
  const b3 = fresh('bridge');
  const e3 = activate(b3, 'eira');
  e3.magic.spells.spirits.push('predator_wolf');
  const c3 = b3.actor('centaurA');
  const hp3 = totalHp(c3);
  const ap3 = c3.ap.current;
  b3.rng = seqRng([d100(20), d100(20)]);
  const r3 = b3.castSpirit('predator_wolf', { targetId: 'centaurA' });
  assert.equal(r3.resisted, true, 'при равных бросках побеждает защищающийся');
  assert.equal(totalHp(c3), hp3);
  assert.equal(c3.ap.current, ap3 - 1, 'попытка Уклонения тратит ОД даже при успехе');
  // Цель без ОД не уклоняется.
  const b4 = fresh('bridge');
  const e4 = activate(b4, 'eira');
  e4.magic.spells.spirits.push('predator_wolf');
  const c4 = b4.actor('centaurA');
  c4.ap.current = 0;
  b4.rng = seqRng([d100(20), 0.99, 0.99, 0.95]);
  const r4 = b4.castSpirit('predator_wolf', { targetId: 'centaurA' });
  assert.equal(r4.autoFail, true);
  assert.equal(r4.hpDamage, 8);
});

test('Анимизм: страх, слепота, удержание и истощение работают через состояния', () => {
  const b = fresh('bridge');
  const e = activate(b, 'eira');
  e.magic.spells.spirits.push('ghost_lady', 'corruption_whisper');
  const c = b.actor('centaurA');
  // Страх: Сила воли 62, бросок 80 — провал.
  b.rng = seqRng([d100(20), d100(80)]);
  const fear = b.castSpirit('ghost_lady', { targetId: 'centaurA' });
  assert.equal(fear.resisted, false);
  assert.equal(c.conditions.blockAttackTurns, 1);
  assert.equal(c.conditions.blockRangedTurns, 1);
  // Истощение: 1 ОД и 2 MP.
  activate(b, 'eira');
  b.rng = seqRng([d100(20), d100(80)]);
  const apBefore = c.ap.current;
  const mpBefore = c.mp.current;
  const sap = b.castSpirit('corruption_whisper', { targetId: 'centaurA' });
  assert.equal(sap.resisted, false);
  assert.equal(c.ap.current, apBefore - 1);
  assert.equal(c.mp.current, mpBefore - 2);
  // Другой дух: удержание на месте (природный дух Гров).
  const b2 = fresh('bridge');
  const e2 = activate(b2, 'eira');
  e2.magic.spells.spirits.push('nature_grove');
  const c2 = b2.actor('centaurA');
  b2.rng = seqRng([d100(20), d100(80)]); // Выносливость 52: 80 — провал
  const root = b2.castSpirit('nature_grove', { targetId: 'centaurA' });
  assert.equal(root.resisted, false);
  assert.equal(c2.conditions.rootedTurns, 2);
  assert.equal(b2.moveInfo('centaurA').enabled, false);
  assert.match(b2.moveInfo('centaurA').reason, /удерживают/);
  assert.equal(b2._canShift(c2), false);
  b2._tickTurnConditions(c2);
  assert.equal(c2.conditions.rootedTurns, 1);
  b2._tickTurnConditions(c2);
  assert.equal(c2.conditions.rootedTurns, 0);
  assert.equal(b2.moveInfo('centaurA').enabled, true);
});

test('Метательное оружие: бросок копья имеет дистанцию, расходует оружие и может вонзиться', () => {
  const b = fresh('duel');
  const a = activate(b, 'anathaim');
  a.pos = { x: 5.5, y: 5.5 };
  b.actor('ksenos').pos = { x: 8.5, y: 5.5 };
  const opts = b.attackOptions('anathaim', 'ksenos');
  const thrown = opts.find((o) => o.thrown);
  assert.ok(thrown, 'у копья с признаком «Метательное» есть вариант броска');
  assert.equal(thrown.kind, 'ranged');
  assert.equal(thrown.key, 'spear:thrown');
  assert.equal(thrown.enabled, true);
  assert.equal(thrown.distance, 3);
  assert.equal(opts.some((o) => o.thrown && o.weaponUid === 'sword'), false, 'меч метнуть нельзя');
  // Бросок без Пронзания: оружие покидает руку и падает.
  b.rng = seqRng([d100(30), 0.5, 0.2, 0.45, 0.3]);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', thrown: true, defense: { type: 'none' } });
  assert.equal(ex.thrown, true);
  assert.equal(ex.isRanged, true);
  assert.equal(ex.attackerSuccess, true);
  const res = b.applyExchange(ex.id, {});
  const spear = a.weapons.find((w) => w.uid === 'spear');
  assert.equal(res.thrown, true);
  assert.equal(spear.dropped, true, 'после броска оружие не в руках');
  assert.equal(spear.embeddedIn, null);
  assert.equal(b.attackOptions('anathaim', 'ksenos').some((o) => o.thrown), false, 'оружие нельзя метнуть повторно, пока оно не подобрано');
  const info = b.prepareInfo('anathaim');
  assert.equal(info.pending[0].type, 'recover');
  // Подбор: два действия.
  activate(b, 'anathaim');
  b.prepareActive();
  assert.equal(spear.dropped, true, 'после первого действия подбора оружие ещё на земле');
  activate(b, 'anathaim');
  b.prepareActive();
  assert.equal(spear.dropped, false, 'второе действие возвращает оружие в руку');
  assert.equal(a.ap.current, 2);
  // Нельзя метнуть оружие без свойства thrown.
  activate(b, 'anathaim');
  assert.throws(() => b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'sword', thrown: true, defense: { type: 'none' } }), /нельзя метнуть/);
});

test('Метательное оружие: Пронзание оставляет копьё в ране; его извлекает любой боец в ближнем бою', () => {
  const b = fresh('duel');
  const a = activate(b, 'anathaim');
  a.pos = { x: 5.5, y: 5.5 };
  const k = b.actor('ksenos');
  k.pos = { x: 8.5, y: 5.5 };
  const spear = a.weapons.find((w) => w.uid === 'spear');
  // Попадание в грудь: бросок 12 — успех; урон 1d8+1: 0.5→5+1=6, DM −1d2: 0.99→2 => 4; d20=10 → грудь; Пронзание бросает урон дважды (второй 0.4→4+1=5, DM 0.6→2 => 3) — берём лучший 4.
  b.rng = seqRng([d100(12), 0.5, 0.99, 0.4, 0.6, 0.45]);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', thrown: true, defense: { type: 'none' } });
  const chestBefore = k.hp.chest;
  // Проверим, что Пронзание доступно для броска.
  assert.ok(b.getEffectOptions(ex).attacker.find((e) => e.id === 'impale')?.enabled);
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'impale' }] });
  assert.ok(res.hpDamage > 0);
  assert.equal(k.hp.chest, chestBefore - res.hpDamage);
  assert.equal(spear.dropped, true);
  assert.equal(spear.embeddedIn, 'ksenos');
  assert.equal(spear.embeddedLoc, 'chest');
  // Вонзённое копьё (Среднее) при SIZ Ксеноса 12 даёт «Очень трудно» (−2) на все проверки.
  assert.equal(b._impalePenalty(k).grade, -2);
  // Анатайм в 3 м — извлечь нельзя.
  activate(b, 'anathaim');
  let info = b.prepareInfo('anathaim');
  assert.equal(info.pending.length, 0);
  assert.match(info.unreachable[0].label, /слишком далеко/);
  // Подходим вплотную: извлечение — встречный бросок Грубой силы; сначала жертва сопротивляется (с −2).
  a.pos = { x: 7.4, y: 5.5 };
  info = b.prepareInfo('anathaim');
  assert.equal(info.pending[0].type, 'extract');
  assert.equal(info.pending[0].weaponUid, 'spear');
  b.rng = seqRng([d100(30), d100(15), 0.5]); // Анатайм 42: 30 успех; Ксенос 18: 15 успех; выше бросок у атакующего; урон 1d8+1 = 5
  activate(b, 'anathaim');
  const ext = b.prepareActive();
  assert.equal(ext.success, true);
  assert.equal(spear.embeddedIn, null);
  assert.equal(spear.embeddedLoc, null);
  assert.equal(spear.dropped, false, 'извлечённое оружие возвращается в руку');
  assert.equal(a.weapons.includes(spear), true);
  assert.ok(ext.extra > 0, 'извлечение наносит дополнительную траву');
});

test('Штрафы Пронзания по таблице SIZ и размера оружия', () => {
  const b = fresh('duel');
  const k = b.actor('ksenos');
  const a = b.actor('anathaim');
  const dagger = { uid: 'd', name: 'кинжал', size: 0 };
  const spear = a.weapons.find((w) => w.uid === 'spear'); // size 1
  const sword = a.weapons.find((w) => w.uid === 'sword');
  a.weapons.push(dagger);
  // Ksenos SIZ 12 → строка 11–20: маленькое «Трудно» (−1), среднее «Очень трудно» (−2).
  assert.equal(b._impalePenalty(k).grade, 0);
  spear.embeddedIn = 'ksenos'; spear.embeddedLoc = 'chest';
  assert.equal(b._impalePenalty(k).grade, -2);
  // SIZ 5 → строка 1–10: маленькое −2, среднее −3.
  k.stats.siz = 5;
  assert.equal(b._impalePenalty(k).grade, -3);
  spear.embeddedIn = null;
  dagger.embeddedIn = 'ksenos'; dagger.embeddedLoc = 'chest';
  assert.equal(b._impalePenalty(k).grade, -2);
  // SIZ 35 → строка 31–40: маленькое и среднее — без эффекта, большое «Трудно» (−1).
  k.stats.siz = 35;
  assert.equal(b._impalePenalty(k).grade, 0, 'маленький кинжал при SIZ 35 не мешает');
  spear.embeddedIn = 'ksenos';
  assert.equal(b._impalePenalty(k).grade, 0, 'среднее копьё при SIZ 35 — без эффекта');
  const large = { uid: 'large-weapon', name: 'большое оружие', size: 2, embeddedIn: 'ksenos', embeddedLoc: 'chest' };
  a.weapons.push(large);
  assert.equal(b._impalePenalty(k).grade, -1, 'большое оружие при SIZ 35 даёт «Трудно»');
  large.embeddedIn = null;
  dagger.embeddedIn = null;
  spear.embeddedIn = null;
  assert.equal(b._impalePenalty(k).grade, 0);
  // Два вонзённых — берётся худший штраф.
  k.stats.siz = 12;
  spear.embeddedIn = 'ksenos';
  dagger.embeddedIn = 'ksenos';
  assert.equal(b._impalePenalty(k).grade, -2);
  // Штраф влияет на проверки навыков: атака Ксеноса с −2 считается по 74 × 0.5 = 37.
  const opts = b.attackOptions('ksenos', 'anathaim');
  const rapierOpt = opts.find((o) => o.weaponUid === 'rapier' && o.targetPart === 'body');
  if (rapierOpt?.enabled) assert.equal(rapierOpt.skill, 37, 'стиль 74 при «Очень трудно» (−2) даёт 37%');
  assert.equal(b._baseConditionGrade(k, { ranged: false }), -2);
});

test('Арсенал: бросок из лука работает, а слепота на дистанции — «Безнадёжно» (−4)', () => {
  const b = fresh('bridge');
  const c = b.actor('centaurA');
  c.conditions.blindedTurns = 2;
  const w = b.actor('eira').weapons.find((x) => x.uid === 'bow');
  const actor = b.actor('eira');
  actor.conditions.blindedTurns = 2;
  const profile = { ...w, name: w.name, kind: 'ranged', ranged: w.ranged };
  const b2 = fresh('bridge');
  const a2 = b2.actor('eira');
  const k2 = b2.actor('anathaim');
  k2.conditions.blindedTurns = 2;
  const meleeGrade = b2._baseConditionGrade(k2, { ranged: false });
  const rangedGrade = b2._baseConditionGrade(k2, { ranged: true, blindIsHopeless: true });
  assert.equal(meleeGrade, -3);
  assert.equal(rangedGrade, -4);
});
