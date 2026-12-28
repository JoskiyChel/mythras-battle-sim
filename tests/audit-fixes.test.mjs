import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattleFromScenario } from '../src/core/battle.js';
import { checkSkill } from '../src/core/rules.js';
import { makeWeapon } from '../src/data/weapons.js';

function seqRng(values) {
  let i = 0;
  const rng = () => values[Math.min(i++, values.length - 1)];
  rng.calls = () => i;
  return rng;
}
const d100 = (roll) => Math.max(0, Math.min(0.999999, (roll - 1) / 100 + 0.0001));
const dSeq = (...rolls) => seqRng(rolls.map(d100));

function activate(b, uid, ap = 3) {
  b.state.activeActor = uid;
  b.state.finished = false;
  const a = b.actor(uid);
  a.ap.current = ap;
  a.actedThisCycle = false;
  return a;
}

test('Раскалывание: урон сверх AP сначала уменьшает броню, а остаток после её обнуления проходит в ОЗ', () => {
  const b = createBattleFromScenario('duel', { rng: dSeq(1) });
  const a = activate(b, 'anathaim');
  const target = b.actor('ksenos');
  a.weapons.push(makeWeapon('club', 'ogreClub', { styleId: a.styles[0].id, hands: ['rArm', 'lArm'] }));
  // Критический успех (01), защита отсутствует.
  b.rng = dSeq(1);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'club', defense: { type: 'none' } });
  assert.ok(b.getEffectOptions(ex).attacker.some((o) => o.id === 'sunder' && !o.disabled), 'Раскалывание доступно на крите');
  // Перед ударом выставляем одинаковую броню 4 AP во всех локациях, чтобы исход не зависел от выпадения локации.
  for (const loc of target.locations) target.armor[loc.key] = { ap: 4, maxAp: 4, natural: false };
  b.rng = () => 0.5;
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'sunder' }], defender: [] });
  const loc = res.hitLocation.key;
  const current = res.damage.afterCover;
  const before = 4;
  const excess = Math.max(0, current - before);
  assert.equal(res.hpDamage, Math.max(0, excess - before), 'в ОЗ идёт только остаток после обнуления AP');
  assert.equal(target.armor[loc].ap, Math.max(0, before - excess), 'AP уменьшается на избыточный урон');
  if (current > before) assert.ok(res.hpDamage < current - before, 'старая формула завышала урон в ОЗ');
});

test('Тайминг состояний: наложенные в свой ход слепота/страх не сгорают при завершении этого же хода', () => {
  const b = createBattleFromScenario('duel', { rng: () => 0.5 });
  const k = activate(b, 'ksenos');
  b._snapshotTurnConditions(k);
  // Состояние наложено в середине собственного хода (например, Ослепить при защите).
  k.conditions.blindedTurns = 1;
  k.conditions.blockCastTurns = 1;
  b._tickTurnConditions(k);
  assert.equal(k.conditions.blindedTurns, 1, 'слепота должна действовать в следующий ход');
  assert.equal(k.conditions.blockCastTurns, 1, 'запрет каста от ранения не сгорает в тот же ход');
  // Начало следующего хода: снимок, затем завершение — эффекты спадают.
  b._snapshotTurnConditions(k);
  b._tickTurnConditions(k);
  assert.equal(k.conditions.blindedTurns, 0);
  assert.equal(k.conditions.blockCastTurns, 0);
});

test('Мистицизм + дух-предок: однотипные усиления боевого стиля не перемножаются', () => {
  const b = createBattleFromScenario('duel', { rng: dSeq(30) });
  const k = activate(b, 'ksenos');
  assert.equal(k.styles[0].value, 74);
  assert.equal(b.castMysticTalent('mysticStyle').success, true);
  assert.equal(k.styles[0].value, 111);
  k.magic.spells.spirits.push('ancestor_warrior');
  k.magic.skills.binding = 50;
  activate(b, 'ksenos');
  b.rng = dSeq(30);
  assert.equal(b.castSpirit('ancestor_warrior', { targetId: 'ksenos' }).success, true);
  assert.equal(k.styles[0].value, 111, 'два ×1.5 не должны давать ×2.25');
  assert.equal(k.magic.effects.length, 2);
  b.state.activeActor = 'ksenos';
  const spiritEff = k.magic.effects.find((e) => e.school === 'animism');
  const talentEff = k.magic.effects.find((e) => e.school === 'mysticism');
  b.releaseMagicEffect(spiritEff.id);
  assert.equal(k.styles[0].value, 111, 'после снятия духа талант продолжает действовать');
  b.state.activeActor = 'ksenos';
  b.releaseMagicEffect(talentEff.id);
  assert.equal(k.styles[0].value, 74, 'после снятия обоих — базовое значение');
});

test('Колдовство: два Ускорения не складываются, снятие любого восстанавливает скорость', () => {
  const b = createBattleFromScenario('duel', { rng: dSeq(30) });
  const k = activate(b, 'ksenos');
  assert.equal(k.moveBase, 6);
  assert.equal(b.castSorcery('sorceryAccelerate', { targetId: 'ksenos' }).success, true);
  assert.equal(k.moveBase, 11);
  activate(b, 'ksenos'); b.rng = dSeq(30);
  assert.equal(b.castSorcery('sorceryAccelerate', { targetId: 'ksenos' }).success, true);
  assert.equal(k.moveBase, 11, 'второе Ускорение той же Интенсивности не даёт +10');
  b.state.activeActor = 'ksenos';
  const first = k.magic.effects[0];
  b.releaseMagicEffect(first.id);
  assert.equal(k.moveBase, 11, 'второй экземпляр продолжает действовать');
  b.state.activeActor = 'ksenos';
  b.releaseMagicEffect(k.magic.effects[0].id);
  assert.equal(k.moveBase, 6, 'базовая скорость восстановлена');
});

test('Анимизм: Змеиный Двойник и Тень Рыси не перемножают Уклонение (×1.5, а не ×2.25)', () => {
  const b = createBattleFromScenario('bridge', { rng: dSeq(30) });
  const e = activate(b, 'eira');
  e.magic.spells.spirits.push('fetch_serpent', 'predator_lynx');
  e.magic.skills.binding = 55;
  assert.equal(e.skills.evade, 56);
  assert.equal(b.castSpirit('fetch_serpent', { targetId: 'eira' }).success, true);
  assert.equal(e.skills.evade, 84);
  activate(b, 'eira'); b.rng = dSeq(30);
  assert.equal(b.castSpirit('predator_lynx', { targetId: 'eira' }).success, true);
  assert.equal(e.skills.evade, 84);
  assert.equal(e.styles[0].value, Math.round(76 * 1.5));
  b.state.activeActor = 'eira';
  const first = e.magic.effects.find((x) => x.spellId === 'fetch_serpent');
  b.releaseMagicEffect(first.id);
  assert.equal(e.skills.evade, 84, 'Тень Рыси сохраняет эффект');
  b.state.activeActor = 'eira';
  b.releaseMagicEffect(e.magic.effects.find((x) => x.spellId === 'predator_lynx').id);
  assert.equal(e.skills.evade, 56);
  assert.equal(e.styles[0].value, 76);
});

test('Народная магия: Огненный клинок заменяет Острый клинок на том же оружии, и наоборот', () => {
  const b = createBattleFromScenario('bridge', { rng: dSeq(20) });
  const e = activate(b, 'eira');
  const dagger = e.weapons.find((w) => w.uid === 'dagger');
  assert.equal(dagger.damage, '1d4+1');
  assert.equal(b.castFolkSpell('folkSharp', { weaponUid: 'dagger' }).success, true);
  assert.equal(dagger.damage, '1d6+1');
  activate(b, 'eira'); b.rng = dSeq(20);
  assert.equal(b.castFolkSpell('folkFireblade', { weaponUid: 'dagger' }).success, true);
  assert.equal(dagger.damage, '1d4+1', 'Острый клинок снят новым заклинанием');
  assert.equal(dagger.sharpened, undefined);
  assert.equal(dagger.fireBuff?.mode, 'melee');
  const onDagger = e.magic.effects.filter((x) => x.mods?.weaponUid === 'dagger');
  assert.deepEqual(onDagger.map((x) => x.spellId), ['folkFireblade']);
  activate(b, 'eira'); b.rng = dSeq(20);
  assert.equal(b.castFolkSpell('folkSharp', { weaponUid: 'dagger' }).success, true);
  assert.equal(dagger.fireBuff, undefined, 'Огненный клинок снят Острым клинком');
  assert.equal(dagger.damage, '1d6+1');
  const after = e.magic.effects.filter((x) => x.mods?.weaponUid === 'dagger');
  assert.deepEqual(after.map((x) => x.spellId), ['folkSharp']);
});

test('Острый клинок недоступен для щитов и дробящего оружия', () => {
  const b = createBattleFromScenario('duel', { rng: dSeq(20) });
  const a = activate(b, 'anathaim');
  assert.throws(() => b.castFolkSpell('folkSharp', { weaponUid: 'shield' }), /только на рубящее или колющее/);
  a.weapons.push(makeWeapon('club', 'ogreClub', { styleId: a.styles[0].id, hands: ['rArm', 'lArm'] }));
  activate(b, 'anathaim'); b.rng = dSeq(20);
  assert.throws(() => b.castFolkSpell('folkSharp', { weaponUid: 'club' }), /только на рубящее или колющее/);
  assert.equal(a.magic.effects.length, 0);
});

test('Народная магия при 0 MP недоступна и не срабатывает бесплатно', () => {
  const b = createBattleFromScenario('duel', { rng: dSeq(20) });
  const a = activate(b, 'anathaim');
  a.mp.current = 0;
  assert.throws(() => b.castFolkSpell('folkWard', {}), /Недостаточно MP/);
  assert.equal(a.magic.effects.length, 0);
  assert.equal(a.mp.current, 0);
  const info = b.magicInfo('anathaim');
  assert.match(info.lists.folk.find((s) => s.id === 'folkWard').reason, /Недостаточно MP/);
});

test('Пул формирования 47% округляется вверх до 5 очков (и в magicInfo, и в castSorcery)', () => {
  const b = createBattleFromScenario('duel', { rng: dSeq(30) });
  const k = activate(b, 'ksenos');
  k.magic.skills.shaping = 47;
  assert.equal(b.magicInfo('ksenos').limits.shapingPool, 5);
  const r = b.castSorcery('sorceryAccelerate', { targetId: 'ksenos', shaping: { range: 5 } });
  assert.equal(r.casting, true, '5 очков формирования допустимы при навыке 47');
  assert.equal(r.turnsLeft, 5);
  k.conditions.casting = null;
  k.magic.skills.shaping = 50;
  activate(b, 'ksenos');
  assert.throws(() => b.castSorcery('sorceryAccelerate', { targetId: 'ksenos', shaping: { range: 5, duration: 1 } }), /Пул формирования превышен/);
});

test('Теизм: дальность и длительность чудес считаются от Интенсивности (Преданности), исцеление — только касание', () => {
  const b = createBattleFromScenario('bridge', { rng: dSeq(30) });
  const v = activate(b, 'varron');
  const eira = b.actor('eira');
  const int = Math.floor(v.magic.skills.devotion / 10);
  assert.equal(int, 5);
  eira.pos = { x: v.pos.x + 3, y: v.pos.y };
  // Исцеление раны — касание: на 3 м нельзя.
  eira.hp.chest = Math.max(0, eira.maxHp.chest - 2);
  assert.throws(() => b.castMiracle('miracleHealWound', { targetId: 'eira', locKey: 'chest' }), /Цель слишком далеко/);
  activate(b, 'varron');
  // Меткий выстрел — 10 × Интенсивность метров, длительность — Интенсивность минут.
  b.rng = dSeq(30);
  const ts = b.castMiracle('miracleTrueshot', { targetId: 'eira' });
  assert.equal(ts.success, true);
  const tsEff = eira.magic.effects.find((x) => x.spellId === 'miracleTrueshot');
  assert.equal(tsEff.expiresRound, b.state.round + int * 12, 'длительность = 5 минут, а не POW 13 минут');
  assert.equal(tsEff.intensity, int);
  // Молния: на 56 м не достаёт (10 × 5 = 50), хотя 10 × POW = 130 хватило бы.
  const b2 = createBattleFromScenario('bridge', { rng: dSeq(30) });
  const v2 = activate(b2, 'varron');
  const c2 = b2.actor('centaurA');
  c2.pos = { x: v2.pos.x + 56, y: v2.pos.y };
  assert.throws(() => b2.castMiracle('miracleLightning', { targetId: 'centaurA' }), /Цель слишком далеко/);
  // На 40 м — достаёт.
  c2.pos = { x: v2.pos.x + 40, y: v2.pos.y };
  b2.rng = dSeq(20, 80);
  const r = b2.castMiracle('miracleLightning', { targetId: 'centaurA' });
  assert.equal(r.success, true);
});

test('Серьёзное ранение запрещает начинать заклинания всеx школ, но не защиту', () => {
  const b = createBattleFromScenario('bridge', { rng: dSeq(30) });
  const v = activate(b, 'varron');
  v.conditions.blockAttackTurns = 1;
  v.conditions.blockCastTurns = 1;
  assert.throws(() => b.castMiracle('miracleShield', {}), /Серьёзное ранение/);
  // Натиск/страх без ранения (только blockAttackTurns) каст не запрещают: проверяем на народной магии Анатайм.
  const b2 = createBattleFromScenario('duel', { rng: dSeq(20) });
  const a2 = activate(b2, 'anathaim');
  a2.conditions.blockAttackTurns = 1;
  assert.equal(b2.castFolkSpell('folkWard', {}).success, true);
  // Реальное серьёзное ранение выставляет blockCastTurns.
  const b3 = createBattleFromScenario('duel', { rng: () => 0.5 });
  const k3 = b3.actor('ksenos');
  const a3 = b3.actor('anathaim');
  k3.hp.rArm = 1; // 1 − 2 = −1: серьёзное ранение руки (не тяжёлое)
  k3.conditions.incapacitated = false;
  b3._applyHpDamage(k3, 'rArm', 2, a3, { forceFail: true });
  assert.ok(k3.conditions.blockAttackTurns >= 1);
  assert.equal(k3.conditions.blockCastTurns, k3.conditions.blockAttackTurns);
});

test('Встречная Выносливость >100%: штраф применяется к обоим участникам', () => {
  const b = createBattleFromScenario('duel', { rng: dSeq(50) });
  const k = b.actor('ksenos');
  k.skills.endurance = 120;
  const attackerCheck = checkSkill(60, dSeq(50), {});
  const res = b._resolveEnduranceAgainstCheck(k, attackerCheck, { reason: 'Тест' });
  assert.equal(res.ok, true, 'цель с Выносливостью 120 (эффективно 100) сопротивляется');
  assert.equal(res.check.skill, 100, 'навык цели снижен на 20');
  assert.equal(attackerCheck.roll, 50);
});

test('Обезоруживание защитником: размер парирующего оружия уменьшает сложность его броска', () => {
  const b = createBattleFromScenario('duel', { rng: () => 0.5 });
  const a = b.actor('anathaim');
  const k = b.actor('ksenos');
  a.weapons.push(makeWeapon('club', 'ogreClub', { styleId: a.styles[0].id, hands: ['rArm', 'lArm'] }));
  k.weapons.push(makeWeapon('parryDagger', 'dagger', { styleId: k.styles[0].id, hands: ['lArm'] }));
  const ex = { attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'club', baseWeaponUid: 'club', defense: { type: 'parry', weaponUid: 'parryDagger' } };
  assert.equal(b._disarmResistGrade(ex, 'defender'), -2, 'кинжал (размер 0) против дубины (размер 2): −2 ступени');
  ex.weaponUid = 'spear'; ex.baseWeaponUid = 'spear';
  assert.equal(b._disarmResistGrade(ex, 'defender'), -1, 'кинжал (0) против копья (1): −1 ступень');
});

test('Контратака на сближении требует ОД; при 0 ОД сближение автоуспешно', () => {
  const b = createBattleFromScenario('duel', { rng: () => 0.5 });
  const k = activate(b, 'ksenos');
  const a = b.actor('anathaim');
  k.weapons = [makeWeapon('dagger', 'dagger', { styleId: k.styles[0].id, hands: ['rArm'] }), k.weapons.find((w) => w.uid === 'unarmed')];
  a.weapons = [makeWeapon('spear', 'shortSpear', { styleId: a.styles[0].id, hands: ['rArm'] }), a.weapons.find((w) => w.uid === 'unarmed')];
  a.ap.current = 1;
  k.ap.current = 3;
  const info = b.changeDistanceInfo('ksenos').find((x) => x.uid === 'anathaim');
  assert.equal(info.canCounter, true);
  // Если у противника 0 ОД — контратака недоступна.
  a.ap.current = 0;
  const info0 = b.changeDistanceInfo('ksenos').find((x) => x.uid === 'anathaim');
  assert.equal(info0.canCounter, false);
  assert.throws(() => b.changeDistanceActive('anathaim', 'close', { enemyReaction: 'attack', counterWeaponUid: 'spear' }), /не может атаковать/);
  k.ap.current = 3;
  b.rng = dSeq(20, 10);
  const r = b.changeDistanceActive('anathaim', 'close', { enemyReaction: 'evade' });
  assert.equal(r.pendingExchange, false);
  assert.equal(r.auto, true, 'уклонение с 0 ОД невозможно — попытка автоуспешна');
  // Бросать Уклонение при 0 ОД защитник не должен: rng израсходован только на бросок инициатора.
});

test('Рассеяние: мистицизм не рассеивается напрямую', () => {
  const b = createBattleFromScenario('duel', { rng: dSeq(30) });
  const k = b.actor('ksenos');
  const e = b._addMagicEffect(k, { spellId: 'mysticPain', school: 'mysticism', name: 'Совершенствование: Контроль боли', sourceId: k.uid, mods: { pain: true } });
  activate(b, 'anathaim');
  assert.throws(() => b.dispelMagic(e.id), /Мистицизм/);
});
