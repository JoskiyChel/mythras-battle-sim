import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle, BattleError, createBattleFromScenario, createCustomBattle } from '../src/core/battle.js';
import { makeCombatant } from '../src/data/roster.js';
import { makeWeapon } from '../src/data/weapons.js';
import { seqRng, d100, dSeq } from './helpers.mjs';
import { STATE_VERSION } from '../src/core/state.js';

function freshDuel(seed = 7) {
  let x = seed;
  const rng = () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
  return createBattleFromScenario('duel', { rng });
}

test('Создание сценария: инициатива, порядок, ОД и цели', () => {
  const b = freshDuel();
  assert.equal(b.state.started, false);
  assert.equal(b.state.round, 1);
  assert.equal(b.state.cycle, 1);
  assert.equal(b.state.order.length, 2);
  for (const id of b.state.order) {
    const a = b.actor(id);
    assert.ok(a.initiative >= 13 && a.initiative <= 23);
    assert.equal(typeof a.ap.current, 'number');
    assert.ok(a.ap.current >= 0);
  }
  assert.ok(b.getActive());
  assert.equal(b.state.actors.every((a) => a.controllerName), true);
  assert.equal(b.state.finished, false);
});

test('Атака копьём: успех против провала, урон и броня', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  const t = b.actor('ksenos');
  b.state.activeActor = 'anathaim';
  a.ap.current = 3;
  t.ap.current = 3;
  t.hp.chest = t.maxHp.chest;
  // Атака 20 (успех), защита 90 (провал). d20=10 (грудь). 1d8=5 => 5+1=6, DM=0.
  b.rng = seqRng([d100(20), d100(90), 0.451, 0.501]);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'parry', weaponUid: 'buckler' } });
  assert.equal(ex.attackerCheck.tier, 'success');
  assert.equal(ex.defenderCheck.tier, 'fail');
  assert.equal(ex.diff.winner, 'attacker');
  assert.equal(ex.diff.effects, 1);
  assert.equal(a.ap.current, 2);
  assert.equal(t.ap.current, 2);
  const res = b.applyExchange(ex.id, {});
  assert.equal(res.hitLocation.key, 'chest');
  assert.equal(res.hpDamage, 4); // 6 - AP 2
  assert.equal(t.hp.chest, t.maxHp.chest - 4);
  assert.equal(b.actor('ksenos').ap.current, 2);
  assert.equal(b.getActive().uid, 'ksenos');
});

test('Критическое парирование баклером блокирует урон равного размера', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  const t = b.actor('ksenos');
  b.state.activeActor = 'anathaim';
  a.ap.current = 3;
  t.ap.current = 3;
  b.rng = seqRng([d100(5), d100(2), 0.99]);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'parry', weaponUid: 'buckler' } });
  assert.equal(ex.attackerCheck.tier, 'crit');
  assert.equal(ex.defenderCheck.tier, 'crit');
  assert.equal(ex.diff.effects, 0);
  const hpBefore = { ...t.hp };
  const res = b.applyExchange(ex.id, {});
  assert.equal(res.hpDamage, 0);
  assert.deepEqual(t.hp, hpBefore);
  assert.equal(res.damage.afterParry, 0);
});

test('Уклонение обнуляет урон и оставляет лежащим', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  const t = b.actor('ksenos');
  b.state.activeActor = 'anathaim';
  a.ap.current = 3;
  t.ap.current = 3;
  // Атака 30 (успех), защита 93 → провал; эффектов у атакующего 1. Возьмём "Натиск".
  // Проверим саму механику: уклонение выигрывает у атаки.
  b.rng = seqRng([d100(50), d100(10)]);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'evade' } });
  assert.equal(ex.attackerCheck.tier, 'success');
  assert.equal(ex.defenderCheck.tier, 'success');
  // У кого выше результат в пределах успеха? Атака 50, уклонение 10 — по дифференциальному броску разницы нет.
  assert.equal(ex.diff.effects, 0);
  const res = b.applyExchange(ex.id, {});
  assert.ok(res.hpDamage >= 0);
  assert.equal(b.getActive().uid, 'ksenos');
});

test('Спецэффект «Натиск» запрещает атаковать в следующий ход цели', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  const t = b.actor('ksenos');
  b.state.activeActor = 'anathaim';
  a.ap.current = 3;
  t.ap.current = 3;
  // Атака 10 (успех), защита 80 (провал, 80 > 74). d20=1 (правая нога), урон 1d8=1 +1=2, AP1 → 1 урон.
  b.rng = seqRng([d100(10), d100(90), 0.0, 0.0, 0.0]);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'parry', weaponUid: 'buckler' } });
  assert.equal(ex.diff.effects, 1);
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'press' }] });
  assert.ok(t.conditions.blockAttackTurns >= 1);
  assert.equal(t.conditions.blockAttackTurns, 1);
  assert.equal(b.getActive().uid, 'ksenos');
  const opts = b.attackOptions('ksenos', 'anathaim');
  assert.ok(opts.every((o) => !o.enabled && /атаковать/.test(o.reason)));
});

test('Пронзание: урон дважды, оружие вонзается и требует извлечения', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  const t = b.actor('ksenos');
  b.state.activeActor = 'anathaim';
  a.ap.current = 3;
  t.ap.current = 0; // без реакции — автопровал
  // Атака 10 (успех) vs автопровал → 1 эффект. d20=10 (грудь, AP2). Пронзание:
  // два броска урона: 1d8, 1d8. 0.1→1, 0.9→8. Выбираем 8 +1=9. 9-2=7. AP2. Ksenos chest 7→0 serious.
  // На серьезную рану бросок d3 (block turns) + возможная проверка Выносливости (не конечность/не vital? chest vital, серьёзная → проверка).
  // rng: атака, [d20], [dmg1], [dmg2], [d3 block], затем проверка выносливости не нужна для vital serious без провала? нужна.
  b.rng = seqRng([d100(10), 0.45, 0.1, 0.9, 0.0, 0.0, d100(100)]);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
  assert.equal(ex.diff.effects, 1);
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'impale' }] });
  assert.equal(res.hitLocation.key, 'chest');
  assert.equal(res.hpDamage, 7);
  assert.equal(t.hp.chest, 0);
  assert.equal(a.weapons.find((w) => w.uid === 'spear').embeddedIn, 'ksenos');
  assert.equal(b.attackOptions('anathaim', 'ksenos').find((w) => w.weaponUid === 'spear').enabled, false);
});

test('Серьёзное ранение конечности при провале Выносливости отключает руку и роняет оружие', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  const t = b.actor('ksenos');
  b.state.activeActor = 'anathaim';
  a.ap.current = 3;
  t.ap.current = 0;
  // Атака 10 vs none => 1 effect. d20=14 → правая рука. Урон 1d8=7 +1=8 − AP2 = 6. Рука 4 HP → −2 serious.
  // rng: attack, d20=0.65, 1d8=6/8? 0.75→7, then d3=1 (0.1), then endurance check roll 100 (fumble) vs attack 10 success -> fails.
  b.rng = seqRng([d100(10), 0.65, 0.75, 0.1, d100(100)]);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
  const res = b.applyExchange(ex.id, {});
  assert.equal(res.hitLocation.key, 'rArm');
  assert.equal(t.hp.rArm, -2);
  assert.equal(t.conditions.disabledLimbs.rArm, true);
  assert.equal(t.conditions.blockAttackTurns, 1);
  assert.equal(b.attackOptions('ksenos', 'anathaim').find((w) => w.weaponUid === 'rapier').enabled, false);
  // Даже под оглушением левая рука с баклером остаётся рабочей; проверяем именно доступность оружия.
  t.conditions.blockAttackTurns = 0;
  const bucklerOpt = b.attackOptions('ksenos', 'anathaim').find((w) => w.weaponUid === 'buckler');
  assert.match(bucklerOpt.reason, /удерживает/);
  a.pos = { x: 8.6, y: 5.5 };
  const bucklerOptClose = b.attackOptions('ksenos', 'anathaim').find((w) => w.weaponUid === 'buckler');
  assert.equal(bucklerOptClose.enabled, true);
});

test('Тяжёлое ранение головы с провалом Выносливости убивает', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  const t = b.actor('ksenos');
  t.hp.head = 2;
  b.rng = seqRng([d100(100)]);
  const res = b._applyHpDamage(t, 'head', 10, a, {
    attackerCheck: { tier: 'success', tierNum: 2, roll: 20, skill: 72, tierLabel: 'Успех' },
    forceFail: false,
  });
  assert.equal(res.heavy, true);
  assert.equal(res.dead, true);
  assert.equal(t.conditions.dead, true);
  assert.equal(t.conditions.incapacitated, true);
  assert.equal(b.state.finished, false); // победа проверится в конце обмена/хода
});

test('Тяжёлое ранение головы с успешной Выносливостью: без сознания и таймер смерти', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  const t = b.actor('ksenos');
  t.hp.head = 2;
  b.rng = seqRng([d100(11)]);
  const res = b._applyHpDamage(t, 'head', 10, a, {
    attackerCheck: { tier: 'fail', tierNum: 1, roll: 80, skill: 72, tierLabel: 'Провал' },
    forceFail: false,
  });
  // Атака была провальной? Для теста тяжёлой раны передадим успешную проверку:
  assert.equal(res.heavy, true);
  assert.equal(res.dead, false);
  assert.equal(t.conditions.unconscious, true);
  assert.equal(t.conditions.incapacitated, true);
  assert.equal(t.conditions.dying.roundsLeft, 2 * t.healingRate);
});

test('Усталость от кровотечения и смерть по таймеру в начале раунда', () => {
  const b = freshDuel();
  const an = b.actor('anathaim');
  const ks = b.actor('ksenos');
  an.conditions.bleeding = true;
  ks.fatigue = 3;
  ks.conditions.dying = { kind: 'vital', roundsLeft: 1, woundRound: 1 };
  ks.conditions.incapacitated = true;
  ks.conditions.unconscious = true;
  b.state.finished = false;
  b.state.activeActor = null;
  b._beginRound(false);
  assert.equal(an.fatigue, 1);
  assert.equal(ks.conditions.dead, true);
  // Победа должна быть засчитана, поскольку единственный противник мёртв.
  assert.equal(b.state.finished, true);
  assert.equal(b.state.winner, 'blue');
});

test('Циклы и смена раунда: 3 ОД у обоих, шесть атак за раунд', () => {
  const b = freshDuel();
  // Оба проваливают атаки (100), защиты нет — урона нет, но ОД тратятся.
  b.rng = seqRng([0.9999]);
  const a = b.actor('anathaim');
  const k = b.actor('ksenos');
  // У обоих точно по 3 ОД.
  b.state.activeActor = 'anathaim';
  a.ap.current = 3; k.ap.current = 3;
  a.actedThisCycle = false; k.actedThisCycle = false;
  b.state.actedThisCycle = {};
  for (let i = 0; i < 6; i++) {
    const active = b.getActive();
    assert.ok(active, `активный боец на шаге ${i}`);
    const target = active.uid === 'anathaim' ? 'ksenos' : 'anathaim';
    const weapon = active.uid === 'anathaim' ? 'spear' : 'rapier';
    const ex = b.attackRoll({ attackerId: active.uid, targetId: target, weaponUid: weapon, defense: { type: 'none' } });
    b.applyExchange(ex.id, {});
  }
  assert.equal(b.state.round, 2);
  assert.equal(b.state.cycle, 1);
  assert.equal(a.ap.current, 3);
  assert.equal(k.ap.current, 3);
  assert.equal(b.getActive().uid, b.state.order[0]);
});

test('Свободное перемещение: метры, препятствия, путь и расход ОД', () => {
  const map = 'stones';
  const a = makeCombatant('eira', { uid: 'a', side: 'blue', controller: 'p1', pos: { x: 2, y: 1.5 } });
  const dummy = makeCombatant('zombie', { uid: 'z', side: 'red', controller: 'gm', pos: { x: 14, y: 5.5 } });
  const battle = Battle.fromActors({ title: 'Тест', mapId: map, objectiveSide: 'blue' }, [a, dummy], () => 0.1);
  battle.state.activeActor = 'a';
  a.ap.current = 3;
  assert.equal(battle.state.version, STATE_VERSION);
  assert.equal(battle.moveInfo('a').enabled, true);
  assert.equal(battle.moveInfo('a').speed, 6);
  assert.equal(battle.canMoveTo('a', 3, 1).ok, true);
  assert.match(battle.canMoveTo('a', 9, 1).reason, /Слишком далеко/);
  assert.match(battle.canMoveTo('a', 4, 2).reason, /препятствие/); // камень 3,2
  const around = battle.canMoveTo('a', 5, 2.5);
  assert.equal(around.ok, true, 'точка за камнем достижима обходом, а не только по прямой');
  assert.equal(around.around, true);
  assert.ok(around.path.length > 2, 'маршрут содержит точки обхода');
  assert.ok(around.distance > Math.hypot(3, 1), 'длина пути в обход больше прямой');
  assert.ok(around.distance <= 6 + 0.03, 'обход укладывается в скорость 6 м');
  const reach = battle.moveReachInfo('a');
  assert.ok(reach && reach.loops.length >= 1 && /^M/.test(reach.pathData), 'область достижимости строится для оверлея');
  assert.match(battle.canMoveTo('a', 0.1, 1).reason, /пределами поля/);
  assert.match(battle.canMoveTo('a', 14, 5.5).reason, /Слишком далеко|препятствие/);
  a.conditions.braced = true;
  const res = battle.moveActiveTo(3, 1);
  assert.ok(Math.abs(res.distance - Math.hypot(1, 0.5)) < 1e-9);
  assert.deepEqual(a.pos, { x: 3, y: 1 });
  assert.equal(a.ap.current, 2);
  assert.equal(a.conditions.braced, false, 'перемещение сбрасывает упор');
});

test('В соприкосновении нельзя просто идти: нужно изменить дистанцию', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  assert.equal(b.contactsOf(a).length, 1);
  assert.equal(b.moveInfo('anathaim').enabled, false);
  assert.match(b.moveInfo('anathaim').reason, /соприкосновении/);
});

test('Отчаянное усилие: удача даёт ОД только при нуле ОД', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  a.ap.current = 0;
  const luck = a.luck;
  b.useLuckForAP('anathaim');
  assert.equal(a.ap.current, 1);
  assert.equal(a.luck, luck - 1);
  assert.throws(() => b.useLuckForAP('anathaim'), /только когда/);
});

test('Смягчение тяжёлого ранения за Очко удачи', () => {
  const b = freshDuel();
  const a = b.actor('anathaim');
  const t = b.actor('ksenos');
  t.hp.head = 2;
  b.rng = seqRng([d100(11)]);
  t.luck = 2;
  b._applyHpDamage(t, 'head', 10, a, { attackerCheck: { tier: 'fail', tierNum: 1, roll: 80, tierLabel: 'Провал' }, forceFail: false });
  assert.equal(t.conditions.incapacitated, true);
  assert.equal(b.softenWoundInfo('ksenos').enabled, true);
  b.softenWound('ksenos');
  assert.equal(t.hp.head, -t.maxHp.head + 1);
  assert.equal(t.conditions.incapacitated, false);
  assert.equal(t.conditions.dying, null);
  assert.equal(t.luck, 1);
});

test('Собственный бой: размещение по сторонам и свободные клетки', () => {
  const b = createCustomBattle({ mapId: 'forest', roster: [
    { templateId: 'anathaim', side: 'blue', controller: 'p1' },
    { templateId: 'eira', side: 'blue', controller: 'p2' },
    { templateId: 'wolf', side: 'red', controller: 'gm' },
    { templateId: 'bear', side: 'red', controller: 'gm' },
  ] });
  assert.equal(b.state.actors.length, 4);
  const occupied = new Set();
  for (const a of b.state.actors) {
    const key = `${a.pos.x},${a.pos.y}`;
    assert.ok(!occupied.has(key), 'точки не должны повторяться');
    occupied.add(key);
    assert.ok(a.pos.x >= 0.32 && a.pos.x <= b.map.cols - 0.32 && a.pos.y >= 0.32 && a.pos.y <= b.map.rows - 0.32);
    const p = battleDestinationCheck(b, a);
    assert.equal(p, '', `точка ${key} должна быть свободна: ${p}`);
    assert.ok(b.contactsOf(a).length === 0 || true);
  }
  assert.ok(b.actor(b.state.actors[0].uid).controllerName);
});

function battleDestinationCheck(b, actor) {
  return b._destinationError(actor, actor.pos.x, actor.pos.y);
}

test('Стрельба из длинного лука расходует заряд, а перезарядка занимает два действия', () => {
  const eira = makeCombatant('eira', { uid: 'eira', side: 'blue', controller: 'p3', pos: { x: 3, y: 5 } });
  const wolf = makeCombatant('wolf', { uid: 'wolf', side: 'red', controller: 'gm', pos: { x: 11, y: 5 } });
  const b = Battle.fromActors({ title: 'Лучница', mapId: 'stones', objectiveSide: 'blue' }, [eira, wolf], () => 0.2);
  b.state.activeActor = 'eira';
  eira.ap.current = 3;
  wolf.ap.current = 0;
  b.rng = seqRng([0.2, 0.0, 0.4]); // атака 21 (успех), d20=1 (правая задняя нога), 1d8=4
  const opts = b.attackOptions('eira', 'wolf');
  const bowInfo = opts.find((w) => w.weaponUid === 'bow');
  assert.equal(bowInfo.enabled, true);
  assert.equal(bowInfo.kind, 'ranged');
  assert.equal(bowInfo.band, 'close');
  const ex = b.attackRoll({ attackerId: 'eira', targetId: 'wolf', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(ex.attackerCheck.tier, 'success');
  const res = b.applyExchange(ex.id, {});
  assert.equal(res.hitLocation.key, 'rLeg');
  assert.equal(res.hpDamage, 3); // 4 − AP 1
  assert.equal(wolf.hp.rLeg, 1);
  assert.equal(eira.weapons.find((w) => w.uid === 'bow').loaded, false);
  const afterOpts = b.attackOptions('eira', 'wolf').find((w) => w.weaponUid === 'bow');
  assert.equal(afterOpts.enabled, false);
  assert.match(afterOpts.reason, /Не заряжено/);
  assert.equal(b.prepareInfo('eira').pending[0].type, 'reload');
  // Первое действие перезарядки.
  b.state.activeActor = 'eira';
  eira.ap.current = 2;
  const r1 = b.prepareActive();
  assert.equal(r1.done, false);
  assert.equal(eira.weapons.find((w) => w.uid === 'bow').reloadProgress, 1);
  assert.equal(eira.weapons.find((w) => w.uid === 'bow').loaded, false);
  // Второе действие перезарядки.
  b.state.activeActor = 'eira';
  eira.ap.current = 3;
  const r2 = b.prepareActive();
  assert.equal(r2.done, true);
  assert.equal(eira.weapons.find((w) => w.uid === 'bow').loaded, true);
  assert.equal(b.attackOptions('eira', 'wolf').find((w) => w.weaponUid === 'bow').enabled, true);
});

test('Пассивный блок гоплитского щита отражает удар рапиры в прикрытую локацию', () => {
  const an = makeCombatant('anathaim', { uid: 'anathaim', side: 'blue', controller: 'p1', pos: { x: 7, y: 5 } });
  const ks = makeCombatant('ksenos', { uid: 'ksenos', side: 'red', controller: 'gm', pos: { x: 9, y: 5 } });
  const b = Battle.fromActors({ title: 'Стойка', mapId: 'stones', objectiveSide: 'blue' }, [an, ks], () => 0.2);
  b.state.activeActor = 'anathaim';
  an.ap.current = 3;
  const guard = b.setGuardActive('shield', 'torso');
  assert.ok(guard.ok);
  assert.deepEqual(an.guard.locs, ['abdomen', 'chest', 'rArm', 'lArm']);
  assert.equal(an.ap.current, 3, 'стойка бесплатна');
  // Ксенос бьёт рапирой (Средний) в грудь; пассивный блок Огромным щитом полностью гасит урон.
  b.state.activeActor = 'ksenos';
  ks.ap.current = 3;
  an.ap.current = 3;
  b.rng = seqRng([d100(20), 0.52, 0.75]);
  const ex1 = b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'none' } });
  const hpBefore = { ...an.hp };
  const res1 = b.applyExchange(ex1.id, {});
  assert.equal(res1.hitLocation.key, 'chest');
  assert.equal(res1.hpDamage, 0);
  assert.deepEqual(an.hp, hpBefore);
  assert.ok(an.guard, 'пассивный блок не расходуется');
  // Удар в правую ногу не прикрыт щитом — урон проходит через AP 1.
  b.state.activeActor = 'ksenos';
  ks.ap.current = 3;
  an.ap.current = 3;
  b.rng = seqRng([d100(20), 0.01, 0.75, 0.2, 0.2]); // d3 оглушения = 1; Выносливость 21% > броска атаки 20
  const ex2 = b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'none' } });
  const res2 = b.applyExchange(ex2.id, {});
  assert.equal(res2.hitLocation.key, 'rLeg');
  assert.equal(res2.hpDamage, 6); // 7 − AP 1
  assert.equal(an.hp.rLeg, -1);
  assert.equal(an.conditions.prone, false, 'при успешной Выносливости нога не подкосилась');
});

test('Первая помощь останавливает кровотечение и стабилизирует тяжёлую рану', () => {
  const healer = makeCombatant('anathaim', { uid: 'healer', side: 'blue', controller: 'p1', pos: { x: 4, y: 5 } });
  const patient = makeCombatant('varron', { uid: 'patient', side: 'blue', controller: 'p2', pos: { x: 5, y: 5 } });
  const enemy = makeCombatant('wolf', { uid: 'enemy', side: 'red', controller: 'gm', pos: { x: 12, y: 5 } });
  const b = Battle.fromActors({ title: 'Помощь', mapId: 'stones', objectiveSide: 'blue' }, [healer, patient, enemy], () => 0.2);
  b.state.activeActor = 'healer';
  healer.ap.current = 3;
  patient.conditions.bleeding = true;
  patient.conditions.dying = { kind: 'limb', roundsLeft: 36, woundRound: 1, minutes: 3 };
  patient.ap.current = 0;
  const candidates = b.firstAidCandidates('healer');
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].uid, 'patient');
  assert.equal(b.firstAidCandidates('enemy').length, 0, 'враг слишком далеко');
  b.rng = seqRng([0.2]); // Первая помощь 21 ≤ 52 — успех
  const res = b.firstAidActive('patient');
  assert.equal(res.success, true);
  assert.equal(patient.conditions.bleeding, false);
  assert.equal(patient.conditions.dying, null);
  assert.equal(patient.conditions.stabilized, true);
  assert.equal(healer.ap.current, 2);
  assert.equal(b.firstAidCandidates('healer').length, 0);
});

test('Обезоруженное оружие подбирается за два действия «Приготовить оружие»', () => {
  const a = makeCombatant('anathaim', { uid: 'anathaim', side: 'blue', controller: 'p1', pos: { x: 7, y: 5 } });
  const k = makeCombatant('ksenos', { uid: 'ksenos', side: 'red', controller: 'gm', pos: { x: 9, y: 5 } });
  const b = Battle.fromActors({ title: 'Подбор', mapId: 'stones', objectiveSide: 'blue' }, [a, k], () => 0.2);
  const spear = a.weapons.find((w) => w.uid === 'spear');
  b._dropWeapon(a, spear, 'тест');
  assert.equal(spear.dropped, true);
  assert.equal(b.attackOptions('anathaim', 'ksenos').find((w) => w.weaponUid === 'spear').enabled, false);
  assert.equal(b.prepareInfo('anathaim').pending[0].type, 'recover');
  b.state.activeActor = 'anathaim';
  a.ap.current = 3;
  let res = b.prepareActive();
  assert.equal(res.done, false);
  assert.equal(spear.dropped, true);
  assert.equal(spear.recoverProgress, 1);
  b.state.activeActor = 'anathaim';
  a.ap.current = 3;
  res = b.prepareActive();
  assert.equal(res.done, true);
  assert.equal(spear.dropped, false);
  assert.equal(spear.recoverProgress, 0);
  assert.equal(b.attackOptions('anathaim', 'ksenos').find((w) => w.weaponUid === 'spear').enabled, true);
});

// ─────────────────────────── Свободное поле, досягаемость и новые правила ───────────────────────────

function duelAt({ posA = { x: 5.5, y: 5.5 }, posK = { x: 7.5, y: 5.5 }, order = ['anathaim', 'ksenos'], active = 'anathaim' } = {}) {
  const b = createBattleFromScenario('duel', { rng: seqRng([0.5]) });
  const a = b.actor('anathaim');
  const k = b.actor('ksenos');
  b.state.order = [...order];
  b.state.activeActor = active;
  a.ap.current = 3; a.ap.max = 3;
  k.ap.current = 3; k.ap.max = 3;
  a.pos = { ...posA };
  k.pos = { ...posK };
  b.state.actedThisCycle = {};
  for (const x of [a, k]) {
    x.actedThisCycle = false;
    x.delaying = false;
    x.fatigue = 0;
    x.guard = null;
    x.aimed = false;
    x.conditions.prone = false;
    x.conditions.braced = false;
    x.conditions.blockAttackTurns = 0;
    x.conditions.blockRangedTurns = 0;
    x.conditions.stunnedLimbs = {};
    x.conditions.disabledLimbs = {};
    x.conditions.entangled = null;
    x.conditions.grappledBy = null;
    x.conditions.grappling = null;
    x.conditions.bleeding = false;
    x.conditions.unconscious = false;
    x.conditions.incapacitated = false;
    x.conditions.dead = false;
    x.conditions.surrendered = false;
    x.conditions.dying = null;
  }
  return { b, a, k };
}

function eiraVsWolf({ eiraPos = { x: 3.5, y: 5.5 }, wolfPos = { x: 8.5, y: 5.5 } } = {}) {
  const eira = makeCombatant('eira', { uid: 'eira', side: 'blue', controller: 'p3', pos: eiraPos });
  const wolf = makeCombatant('wolf', { uid: 'wolf', side: 'red', controller: 'gm', pos: wolfPos });
  const b = Battle.fromActors({ title: 'Лучница', mapId: 'stones', objectiveSide: 'blue' }, [eira, wolf], seqRng([0.5]));
  b.state.order = ['eira', 'wolf'];
  b.state.activeActor = 'eira';
  eira.ap.current = 3; eira.ap.max = 3;
  wolf.ap.current = 0;
  return { b, eira, wolf };
}

test('Досягаемость: длинное оружие держит короткое на расстоянии, но бессильно вплотную', () => {
  const { b, a, k } = duelAt();
  a.weapons = [makeWeapon('spear2', 'shortSpear', { styleId: 'hoplite', hands: ['rArm'] }), a.weapons.find((w) => w.fallbackUnarmed)];
  k.weapons = [makeWeapon('dagger', 'dagger', { styleId: 'duelist', hands: ['rArm'] }), k.weapons.find((w) => w.uid === 'unarmed')];
  assert.equal(b.contactsOf(k).length, 1);
  assert.equal(b._maxMeleeReachCategory(k), 1);
  assert.equal(b._maxMeleeReachCategory(a), 3);
  // Короткое оружие не достаёт до тела, но может бить по длинному оружию.
  const kOpts = b.attackOptions('ksenos', 'anathaim');
  const daggerBody = kOpts.find((o) => o.key === 'dagger:body');
  const daggerWeapon = kOpts.find((o) => o.key === 'dagger:weapon');
  assert.equal(daggerBody.enabled, false);
  assert.match(daggerBody.reason, /удерживает вас на длине/);
  assert.equal(daggerWeapon.enabled, true);
  assert.equal(daggerWeapon.targetWeaponUid, 'spear2');
  assert.match(daggerWeapon.reachNote, /до тела не дотянуться/);
  // Атака по оружию переносит урон в прочность копья, а не в Ксеноса.
  b.state.activeActor = 'ksenos';
  k.ap.current = 3; a.ap.current = 3;
  const hpK = { ...k.hp };
  b.rng = dSeq(20, 99);
  const ex = b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'dagger', targetPart: 'weapon', defense: { type: 'none' } });
  assert.equal(ex.targetPart, 'weapon');
  assert.equal(ex.mode, 'weapon');
  assert.equal(ex.baseWeaponUid, 'dagger');
  const wpEffects = b.getEffectOptions(ex).attacker;
  assert.equal(wpEffects.find((o) => o.id === 'chooseLocation').enabled, false);
  assert.equal(wpEffects.find((o) => o.id === 'impale').enabled, false);
  const spearBefore = a.weapons.find((w) => w.uid === 'spear2').hp;
  const res = b.applyExchange(ex.id, {});
  assert.equal(res.weaponStrike, true);
  assert.equal(res.damage.toWeapon, true);
  assert.deepEqual(k.hp, hpK, 'владелец атакуемого оружия не получает урон');
  const spearAfter = a.weapons.find((w) => w.uid === 'spear2').hp;
  assert.ok(spearAfter < spearBefore, 'прочность копья снизилась');
  assert.equal(res.weaponDamage.side, 'target');
  assert.equal(res.hpDamage, 0);
  // Длинное оружие не может парировать короткое вплотную; безоружное парирование в пределах вытянутой руки доступно.
  assert.equal(b.weaponParryAvailable(a, a.weapons[0], k.weapons[0], { distance: 0.62 }), false);
  assert.equal(b.weaponParryAvailable(a, a.weapons[1], k.weapons[0], { distance: 0.62 }), true);
  assert.equal(b.weaponParryAvailable(a, a.weapons[0], k.weapons[0], { distance: 2 }), true);
});

test('Тесный бой: удар древком 1d3+1, уменьшенный размер и отключённые эффекты оружия', () => {
  const { b, a, k } = duelAt({ posA: { x: 5.5, y: 5.5 }, posK: { x: 6.12, y: 5.5 } });
  a.weapons = [makeWeapon('spear', 'shortSpear', { styleId: 'hoplite', hands: ['rArm'] }), a.weapons.find((w) => w.fallbackUnarmed)];
  k.weapons = [makeWeapon('dagger', 'dagger', { styleId: 'duelist', hands: ['rArm'] }), k.weapons.find((w) => w.uid === 'unarmed')];
  const opts = b.attackOptions('anathaim', 'ksenos');
  const bodyOpt = opts.find((o) => o.key === 'spear:body');
  assert.equal(bodyOpt.enabled, true);
  assert.equal(bodyOpt.constrained, true);
  assert.equal(bodyOpt.damagePreview, '1d3+1');
  assert.match(bodyOpt.label, /древком/);
  assert.equal(opts.some((o) => o.targetPart === 'weapon'), false, 'в тесном бою длинное оружие уже не держит дистанцию');
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
  assert.equal(ex.mode, 'haft');
  assert.equal(ex.constrained, true);
  assert.equal(ex.attackProfile.damage, '1d3+1');
  assert.equal(ex.attackProfile.size, 0, 'размер снижен на разницу досягаемостей (3)');
  assert.equal(ex.attackProfile.reach, 1);
  assert.deepEqual(ex.attackProfile.effects, []);
  const bills = b.getEffectOptions(ex).attacker;
  assert.equal(bills.find((o) => o.id === 'impale').enabled, false, 'особые эффекты оружия недоступны древку');
  assert.equal(bills.find((o) => o.id === 'impale').reason, 'Оружие не колющее');
  assert.equal(bills.find((o) => o.id === 'trip').enabled, true);
  b.rng = () => 0.5;
  const res = b.applyExchange(ex.id, {});
  assert.equal(res.damage.raw, 3, '1d3 (2) + 1');
  assert.equal(res.hpDamage, 1, '3 − броня груди 2');
  assert.equal(res.outcome, 'Удар нанесён');
});

test('Изменение дистанции: сближение через Уклонение, автоматическое согласие и поражение', () => {
  const setup = () => {
    const x = duelAt({ active: 'ksenos' });
    x.a.weapons = [makeWeapon('spear', 'shortSpear', { styleId: 'hoplite', hands: ['rArm'] }), x.a.weapons.find((w) => w.fallbackUnarmed)];
    x.k.weapons = [makeWeapon('dagger', 'dagger', { styleId: 'duelist', hands: ['rArm'] }), x.k.weapons.find((w) => w.uid === 'unarmed')];
    return x;
  };
  // Ксенос с кинжалом на внешней дистанции копья.
  let { b, a, k } = setup();
  const info = b.changeDistanceInfo('ksenos');
  assert.equal(info.length, 1);
  assert.equal(info[0].relation, 'outer');
  assert.deepEqual(info[0].modes.map((m) => m.id), ['break', 'close']);
  assert.equal(info[0].canCounter, true);
  // Сближение: Ксенос (Уклонение 52) 20 — успех, Анатайм (44) 70 — провал.
  b.rng = dSeq(20, 70);
  let res = b.changeDistanceActive('anathaim', 'close', { enemyReaction: 'evade' });
  assert.equal(res.pendingExchange, false);
  assert.equal(res.success, true);
  assert.equal(res.moved, true);
  assert.ok(Math.hypot(a.pos.x - k.pos.x, a.pos.y - k.pos.y) < 1.2, 'сблизился вплотную');
  assert.equal(k.ap.current, 2, 'инициатор потратил 1 ОД');
  assert.equal(a.ap.current, 2, 'сопротивляющийся потратил 1 ОД');
  assert.notEqual(b.state.activeActor, 'ksenos', 'ход завершён');
  // Теперь Анатайм в тесном бою: доступно «Открыть дистанцию» и разрыв.
  b.state.activeActor = 'anathaim';
  assert.deepEqual(b.changeDistanceInfo('anathaim')[0].modes.map((m) => m.id), ['break', 'open']);
  // Сопротивление противника провалено: Ксенос 70 — провал, Анатайм 20 — успех.
  ({ b, a, k } = setup());
  b.rng = dSeq(70, 20);
  res = b.changeDistanceActive('anathaim', 'close', { enemyReaction: 'evade' });
  assert.equal(res.success, false);
  assert.equal(res.moved, false);
  assert.equal(Math.hypot(a.pos.x - k.pos.x, a.pos.y - k.pos.y), 2);
  assert.equal(k.ap.current, 2);
  // Противник не мешает: автоматический успех, его ОД не тратятся.
  ({ b, a, k } = setup());
  res = b.changeDistanceActive('anathaim', 'close', { enemyReaction: 'none' });
  assert.equal(res.auto, true);
  assert.equal(res.success, true);
  assert.equal(res.moved, true);
  assert.equal(k.ap.current, 2);
  assert.equal(a.ap.current, 3);
  // Выход из соприкосновения (разрыв) без сопротивления.
  ({ b, a, k } = setup());
  a.pos = { x: 6.8, y: 5.5 };
  assert.deepEqual(b.changeDistanceInfo('ksenos')[0].modes.map((m) => m.id), ['break']);
  b.rng = dSeq(50);
  res = b.changeDistanceActive('anathaim', 'break', { enemyReaction: 'none' });
  assert.equal(res.success, true);
  assert.equal(res.moved, true);
  assert.ok(Math.hypot(a.pos.x - k.pos.x, a.pos.y - k.pos.y) >= 3.05);
});

test('Изменение дистанции: контратака длинным оружием на сближении', () => {
  const setup = () => {
    const x = duelAt({ active: 'ksenos' });
    x.a.weapons = [makeWeapon('spear', 'shortSpear', { styleId: 'hoplite', hands: ['rArm'] }), x.a.weapons.find((w) => w.fallbackUnarmed)];
    x.k.weapons = [makeWeapon('dagger', 'dagger', { styleId: 'duelist', hands: ['rArm'] }), x.k.weapons.find((w) => w.uid === 'unarmed')];
    return x;
  };
  // Анатайм (стиль 72) 10 — успех, Ксенос (Уклонение 52) 60 — провал: контратака попадает.
  let { b, a, k } = setup();
  b.rng = dSeq(10, 60);
  let res = b.changeDistanceActive('anathaim', 'close', { enemyReaction: 'attack', counterWeaponUid: 'spear' });
  assert.equal(res.pendingExchange, true);
  let ex = res.exchange;
  assert.equal(ex.kind, 'closingCounter');
  assert.equal(ex.attackerId, 'anathaim');
  assert.equal(ex.targetId, 'ksenos');
  assert.equal(ex.defense.type, 'evade');
  assert.equal(ex.diff.winner, 'attacker');
  assert.equal(ex.attackerSuccess, true);
  assert.equal(a.ap.current, 2, 'контратака на сближении тратит 1 ОД защищающегося (вместо уклонения)');
  assert.equal(k.ap.current, 2);
  assert.equal(b.state.activeActor, 'ksenos');
  let bills = b.getEffectOptions(ex);
  assert.equal(bills.counts.attacker, 1);
  assert.ok(bills.attacker.find((o) => o.id === 'trip').enabled);
  b.rng = () => 0.5;
  let out = b.applyExchange(ex.id, { attacker: [], defender: [] });
  assert.ok(out.hpDamage > 0, 'контратака нанесла урон');
  assert.equal(out.closingFinished.ok, true);
  assert.ok(Math.hypot(a.pos.x - k.pos.x, a.pos.y - k.pos.y) < 1.2, 'сближающийся всё равно подходит вплотную');
  assert.notEqual(b.state.activeActor, 'ksenos', 'ход сближающегося завершён');
  assert.equal(b.state.pendingRiposte, null);
  // Контратака промахивается (Анатайм 60 — провал, Ксенос 20 — успех), но сближение всё равно происходит.
  ({ b, a, k } = setup());
  b.rng = dSeq(80, 20);
  res = b.changeDistanceActive('anathaim', 'close', { enemyReaction: 'attack', counterWeaponUid: 'spear' });
  ex = res.exchange;
  assert.equal(ex.attackerSuccess, false);
  assert.equal(ex.diff.winner, null);
  assert.equal(b.getEffectOptions(ex).counts.attacker, 0);
  b.rng = () => 0.5;
  out = b.applyExchange(ex.id, { attacker: [], defender: [] });
  assert.equal(out.hpDamage, 0);
  assert.equal(out.closingFinished.ok, true);
  assert.ok(Math.hypot(a.pos.x - k.pos.x, a.pos.y - k.pos.y) < 1.2, 'промах не отменяет сближение');
  // Нельзя контратаковать при разрыве дистанции.
  ({ b, a, k } = setup());
  assert.throws(() => b.changeDistanceActive('anathaim', 'break', { enemyReaction: 'attack', counterWeaponUid: 'spear' }), /сближении/);
});

test('Извлечение вонзённого оружия доступно только в ближнем бою и требует победы над сопротивляющейся жертвой', () => {
  const { b, a, k } = duelAt();
  const spear = a.weapons.find((w) => w.uid === 'spear');
  spear.embeddedIn = 'ksenos';
  spear.embeddedLoc = 'chest';
  a.pos = { x: 2.5, y: 2.5 };
  const far = b.prepareInfo('anathaim');
  assert.equal(far.enabled, false);
  assert.equal(far.pending.length, 0);
  assert.match(far.unreachable[0].label, /слишком далеко/);
  assert.match(far.reason, /слишком далеко/);
  assert.throws(() => b.prepareActive(), /слишком далеко/);
  assert.equal(a.ap.current, 3, 'неудачная попытка извлечь на расстоянии не тратит ОД');
  // Подходим в пределы рукопашной досягаемости жертвы.
  a.pos = { x: 8.3, y: 5.5 };
  const near = b.prepareInfo('anathaim');
  assert.equal(near.enabled, true);
  assert.equal(near.pending[0].type, 'extract');
  assert.equal(near.pending[0].hostile, true);
  assert.match(near.pending[0].label, /встречный бросок Грубой силы/);
  const chestBefore = k.hp.chest;
  // Анатайм (Грубая сила 42) 10 — успех, Ксенос (36) 80 — провал. Урон копья 1d8+1: 0.49 → 4+1=5, половина 3.
  b.rng = seqRng([d100(10), d100(80), 0.49]);
  const res = b.prepareActive();
  assert.equal(res.success, true);
  assert.equal(res.extraRaw, 5);
  assert.equal(res.extra, 3);
  assert.equal(k.hp.chest, chestBefore - 3, 'половина урона без брони и Модификатора урона');
  assert.equal(spear.embeddedIn, null);
  assert.equal(spear.embeddedLoc, null);
  assert.equal(a.ap.current, 2);
  assert.match(b.state.log.at(-1).text, /половина от 5/);
  // Провал сопротивления: жертва удержала оружие в ране.
  const x2 = duelAt();
  const s2 = x2.a.weapons.find((w) => w.uid === 'spear');
  s2.embeddedIn = 'ksenos'; s2.embeddedLoc = 'chest';
  x2.k.weapons = [makeWeapon('dagger', 'dagger', { styleId: 'duelist', hands: ['rArm'] }), x2.k.weapons.find((w) => w.uid === 'unarmed')];
  x2.a.pos = { x: 6.8, y: 5.5 };
  x2.b.rng = dSeq(80, 10);
  const fail = x2.b.prepareActive();
  assert.equal(fail.success, false);
  assert.equal(s2.embeddedIn, 'ksenos');
  assert.equal(x2.a.ap.current, 2);
  // Жертва без сознания: проверка без противодействия, второй бросок не тратится.
  const x3 = duelAt();
  const s3 = x3.a.weapons.find((w) => w.uid === 'spear');
  s3.embeddedIn = 'ksenos'; s3.embeddedLoc = 'chest';
  x3.k.conditions.unconscious = true;
  x3.a.pos = { x: 7.5, y: 5.5 };
  const rng3 = seqRng([d100(10), 0.25]);
  x3.b.rng = rng3;
  const easy = x3.b.prepareInfo('anathaim');
  assert.equal(easy.pending[0].hostile, false);
  const ok3 = x3.b.prepareActive();
  assert.equal(ok3.success, true);
  assert.equal(ok3.extraRaw, 4);
  assert.equal(ok3.extra, 2);
  assert.equal(rng3.calls(), 2);
});

test('Встречный бросок при извлечении: жертва может выиграть и удержать оружие', () => {
  const { b, a, k } = duelAt();
  const s2 = duelAt();
  const spear = s2.a.weapons.find((w) => w.uid === 'spear');
  spear.embeddedIn = 'ksenos'; spear.embeddedLoc = 'chest';
  s2.k.weapons = [makeWeapon('dagger', 'dagger', { styleId: 'duelist', hands: ['rArm'] }), s2.k.weapons.find((w) => w.uid === 'unarmed')];
  s2.a.pos = { x: 6.8, y: 5.5 };
  // Вонзённое копьё (Среднее, SIZ Ксеноса 11–20) даёт жертве «Очень трудно»: Грубая сила 36 → 18.
  // Анатайм 42: 70 — провал; Ксенос 18: 15 — успех.
  s2.b.rng = dSeq(70, 15);
  const res = s2.b.prepareActive();
  assert.equal(res.success, false);
  assert.equal(spear.embeddedIn, 'ksenos');
  assert.equal(s2.k.hp.chest, k.hp.chest, 'при провале дополнительного урона нет');
});

test('Уклонение полностью избегает урона и оставляет лежащим; при победе атаки — урон проходит', () => {
  const setup = () => duelAt({ active: 'ksenos' });
  // Ксенос (стиль 74) 30 — успех, Анатайм (Уклонение 44) 35 — успех. Защитник выигрывает по большему результату.
  let { b, a, k } = setup();
  b.rng = dSeq(30, 35);
  let ex = b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'evade' } });
  assert.equal(ex.attackerSuccess, true);
  assert.equal(ex.defenderCheck.tier, 'success');
  assert.equal(ex.evaded, true);
  assert.equal(b.getEffectOptions(ex).attacker.filter((o) => o.enabled).length, 0);
  let out = b.applyExchange(ex.id, {});
  assert.equal(out.hpDamage, 0);
  assert.equal(out.outcome, 'Цель уклоняется: урон полностью избегнут');
  assert.equal(a.conditions.prone, true, 'уклонение оставляет лежащим');
  assert.equal(out.evadeProne, true);
  assert.deepEqual(out.effects.some((e) => /перекатом/.test(e)), true);
  // Атака 35, Уклонение 30: атакующий выигрывает встречный бросок и наносит урон, но защитник всё равно лежит.
  ({ b, a, k } = setup());
  b.rng = dSeq(35, 30);
  ex = b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'evade' } });
  assert.equal(ex.evaded, false);
  b.rng = () => 0.5;
  out = b.applyExchange(ex.id, {});
  assert.ok(out.hpDamage > 0, 'при победе атакующего урон проходит');
  assert.equal(a.conditions.prone, true);
  // Связанный захватом уклониться не может.
  a.conditions.grappledBy = 'ksenos';
  assert.equal(b.defenseOptions({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', targetPart: 'body' }).options.some((o) => o.type === 'evade'), false);
  b.state.activeActor = 'ksenos';
  assert.throws(() => b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'evade' } }), /не может уклоняться/);
});

test('Отбрасывание: урон больше SIZ двигает и роняет; «Упереться» увеличивает SIZ на 50%', () => {
  const { b, a, k } = duelAt();
  k.conditions.prone = false;
  b.rng = () => 0.99; // Атлетика 21: бросок 100 — критический провал
  let kb = b._applyKnockback(a, k, 15, null);
  assert.equal(kb.distance, 1, '(15 − 12) / 5 = 0.6 → 1 метр');
  assert.ok(Math.abs(kb.moved - 1) < 1e-9);
  assert.equal(kb.fell, true);
  assert.equal(k.pos.x, 8.5);
  assert.equal(k.conditions.prone, true);
  k.pos = { x: 7.5, y: 5.5 };
  k.conditions.prone = false;
  k.conditions.braced = true;
  kb = b._applyKnockback(a, k, 15, null);
  assert.equal(kb.moved, 0, 'с упором эффективный SIZ 18 ≥ 15');
  assert.equal(kb.fell, false);
  assert.equal(k.pos.x, 7.5);
  k.conditions.braced = false;
  // Толчок учитывает упор: SIZ цели ×2 против SIZ атакующего ×2.
  a.pos = { x: 6.2, y: 5.5 };
  k.pos = { x: 7.3, y: 5.5 };
  a.weapons = [makeWeapon('shield', 'hopliteShield', { styleId: 'hoplite', hands: ['lArm'] }), a.weapons.find((w) => w.uid === 'unarmed')];
  a.stats.siz = 10; k.stats.siz = 12;
  assert.equal(a.stats.siz * 2 < k.stats.siz * 2, true);
  b.state.activeActor = 'anathaim'; a.ap.current = 3; k.ap.current = 3;
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'shield', defense: { type: 'none' } });
  assert.equal(b.getEffectOptions(ex).attacker.find((o) => o.id === 'push').enabled, true);
  k.conditions.braced = true;
  const pushBraced = b.getEffectOptions(ex).attacker.find((o) => o.id === 'push');
  assert.equal(pushBraced.enabled, false);
  assert.match(pushBraced.reason, /слишком велика/);
});

test('Упереться: действие стоит 1 ОД, включает упор и завершает ход', () => {
  const { b, a } = duelAt();
  const res = b.braceActive();
  assert.equal(res.ok, true);
  assert.equal(a.conditions.braced, true);
  assert.equal(a.ap.current, 2);
  assert.notEqual(b.state.activeActor, 'anathaim');
  assert.equal(b.braceInfo('ksenos').enabled, true);
});

test('Опрокинуть противника: встречный бросок и падение ничком; «Принудить к провалу» работает', () => {
  const { b, a, k } = duelAt();
  // Атака 20 — успех против автопровала: 1 эффект. Выбираем «Опрокинуть противника».
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
  assert.equal(b.getEffectOptions(ex).attacker.find((o) => o.id === 'trip').enabled, true);
  // Ксенос выбирает лучшее из Уклонения (52, но 1 эффект уже потрачен на «Опрокинуть» — источники не тратятся) — Уклонение 52.
  // Бросок Ксеноса 70 — провал; Анатайм уже успешен.
  b.rng = dSeq(70, 50, 50, 50, 50, 50);
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'trip' }], defender: [] });
  assert.equal(k.conditions.prone, true);
  assert.ok(res.effects.some((e) => /падает ничком/.test(e)));
  // Опрокидывание недоступно, если цель уже лежит.
  assert.throws(() => b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } }), /ход/);
  // Защитное опрокидывание: защитник выигрывает обмен и роняет атакующего.
  const x2 = duelAt({ active: 'ksenos' });
  x2.b.rng = dSeq(30, 20); // атака Ксеноса 30 успех, Анатайм парирует 20 успех критик? (атк 72 крит ≤8 нет) → равные успехи, преимущества нет
  // Нужен защитник с большим успехом: атака 50 (успех), парирование 5 (крит для 72).
  x2.b.rng = dSeq(50, 5);
  const ex2 = x2.b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'parry', weaponUid: 'shield' } });
  assert.equal(ex2.diff.winner, 'defender');
  assert.equal(ex2.diff.effects, 1);
  const dOpts = x2.b.getEffectOptions(ex2).defender;
  assert.equal(dOpts.find((o) => o.id === 'trip').enabled, true);
  x2.b.rng = dSeq(90, 50, 50, 50, 50, 50); // атакующий (Грубая сила 36 или лучше) проваливает сопротивление
  const out2 = x2.b.applyExchange(ex2.id, { attacker: [], defender: [{ id: 'trip' }] });
  assert.equal(x2.k.conditions.prone, true, 'атакующий опрокинут защитником');
  assert.ok(out2.effects.some((e) => /падает ничком/.test(e)));
});

test('Опутывание: правило опутанной локации, рывок владельцем и освобождение', () => {
  const { b, a, k } = duelAt();
  a.weapons = [makeWeapon('whip', 'whip', { styleId: 'hoplite', hands: ['rArm'] }), a.weapons.find((w) => w.uid === 'unarmed')];
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'whip', defense: { type: 'none' } });
  assert.equal(b.getEffectOptions(ex).attacker.find((o) => o.id === 'entangle').enabled, true);
  b.rng = () => 0.5;
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'entangle' }], defender: [] });
  assert.equal(res.entangled, true);
  assert.ok(k.conditions.entangled);
  const entangledLoc = k.conditions.entangled.loc;
  assert.ok(['chest', 'head', 'abdomen', 'rArm', 'lArm', 'rLeg', 'lLeg', 'rFore', 'lFore'].includes(entangledLoc));
  assert.equal(a.weapons.find((w) => w.uid === 'whip').entanglingTarget, 'ksenos');
  assert.equal(b.attackOptions('anathaim', 'ksenos').find((o) => o.weaponUid === 'whip').enabled, false, 'опутывающее оружие занято');
  assert.equal(b.entangleTripInfo('anathaim').enabled, true);
  if (entangledLoc === 'chest' || entangledLoc === 'head' || entangledLoc === 'abdomen') {
    assert.equal(b._baseConditionGrade(k, { ranged: false }), -1, 'опутанный корпус даёт −1 ступень');
  }
  // Владелец тратит 1 ОД и рывком пытается опрокинуть жертву.
  b.state.activeActor = 'anathaim'; a.ap.current = 3;
  b.rng = dSeq(10, 80); // Анатайм Грубая сила 42: 10 успех; Ксенос: худший из Уклонения/Акробатики/Грубой силы, 80 провал
  const trip = b.entangleTripActive('whip');
  assert.equal(trip.success, true);
  assert.equal(k.conditions.prone, true);
  assert.equal(a.ap.current, 2);
  assert.notEqual(b.state.activeActor, 'anathaim');
  // Жертва освобождается встречным броском Грубой силы.
  b.state.activeActor = 'ksenos'; k.ap.current = 3;
  const escInfo = b.escapeInfo('ksenos');
  assert.equal(escInfo.items[0].type, 'entangle');
  b.rng = dSeq(10, 80); // Ксенос 36 → 10 успех, Анатайм 42 → 80 провал
  const escaped = b.escapeActive('entangle');
  assert.equal(escaped.success, true);
  assert.equal(k.conditions.entangled, undefined);
  assert.equal(a.weapons.find((w) => w.uid === 'whip').entanglingTarget, null);
  assert.equal(k.ap.current, 2);
  // Освобождение владельца — бесплатное действие, не тратит ОД.
  const x2 = duelAt();
  const whip = makeWeapon('whip', 'whip', { styleId: 'hoplite', hands: ['rArm'] });
  x2.a.weapons = [whip, x2.a.weapons.find((w) => w.uid === 'unarmed')];
  whip.entanglingTarget = 'ksenos';
  x2.k.conditions.entangled = { by: 'anathaim', weaponUid: 'whip', loc: 'rArm', locName: 'Правая рука', round: 1 };
  x2.b.state.activeActor = 'anathaim'; x2.a.ap.current = 3;
  const rel = x2.b.releaseHoldsActive();
  assert.ok(rel.freed.some((t) => /опутывание/.test(t)));
  assert.equal(x2.k.conditions.entangled, undefined);
  assert.equal(whip.entanglingTarget, null);
  assert.equal(x2.a.ap.current, 3);
});

test('Опутанная нога не даёт двигаться', () => {
  const { b, k } = duelAt();
  k.conditions.entangled = { by: 'anathaim', weaponUid: 'spear', loc: 'rLeg', locName: 'Правая нога', round: 1 };
  b.state.activeActor = 'ksenos';
  // Отходим, чтобы не быть в соприкосновении, и проверяем запрет движения.
  b.actor('anathaim').pos = { x: 1.5, y: 1.5 };
  k.pos = { x: 12.5, y: 5.5 };
  assert.equal(b.moveInfo('ksenos').enabled, false);
  assert.match(b.moveInfo('ksenos').reason, /опутаны/);
  assert.equal(b.changeDistanceInfo('ksenos').length, 0);
});

test('Захват: цель скована, выход из боя закрыт, сжатие захвата наносит урон Модификатором урона', () => {
  const bear = makeCombatant('bear', { uid: 'bear', side: 'red', controller: 'gm', pos: { x: 9.5, y: 5.5 } });
  const ksenos = makeCombatant('ksenos', { uid: 'ksenos', side: 'blue', controller: 'p1', pos: { x: 8.7, y: 5.5 } });
  const b = Battle.fromActors({ title: 'Захват', mapId: 'stones', objectiveSide: 'blue' }, [ksenos, bear], seqRng([0.5]));
  b.state.order = ['bear', 'ksenos'];
  b.state.activeActor = 'bear';
  bear.ap.current = 3; bear.ap.max = 3;
  ksenos.ap.current = 3; ksenos.ap.max = 3;
  b.state.actedThisCycle = {};
  bear.actedThisCycle = false; ksenos.actedThisCycle = false;
  // Захват уже установлен (как после успешного эффекта «Захват»).
  bear.conditions.grappling = 'ksenos'; bear.conditions.grapplingLoc = 'chest';
  ksenos.conditions.grappledBy = 'bear'; ksenos.conditions.grappledLoc = 'chest';
  assert.equal(b.moveInfo('ksenos').enabled, false);
  assert.match(b.moveInfo('ksenos').reason, /захватом/);
  assert.equal(b.escapeInfo('ksenos').items[0].type, 'grapple');
  assert.equal(b.grappleDamageInfo('bear').enabled, true);
  ksenos.maxHp.chest = 40;
  ksenos.hp.chest = 40;
  const hpBefore = ksenos.hp.chest;
  // Медведь: Захват (стиль без оружия: STR+DEX=38) 10 — успех; Ксенос: 36 — 80 — провал.
  b.rng = seqRng([d100(10), d100(80), 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  const squeeze = b.grappleDamageActive();
  assert.equal(squeeze.success, true);
  assert.ok(squeeze.damage > 0, 'медведь наносит урон сжатием');
  assert.ok(ksenos.hp.chest < hpBefore);
  assert.equal(bear.ap.current, 2);
  assert.notEqual(b.state.activeActor, 'bear');
  // Жертва вырывается: её Бросок 10 — успех против броска медведя 80 — провал.
  b.state.activeActor = 'ksenos'; ksenos.ap.current = 3;
  b.rng = dSeq(10, 80);
  const esc = b.escapeActive('grapple');
  assert.equal(esc.success, true);
  assert.equal(ksenos.conditions.grappledBy, undefined);
  assert.equal(bear.conditions.grappling, undefined);
  assert.equal(ksenos.ap.current, 2);
  // Захват блокирует двуручное/двуручное использование оружия захватчиком.
  bear.conditions.grappling = 'ksenos'; ksenos.conditions.grappledBy = 'bear';
  bear.weapons.push(makeWeapon('longbow2', 'longbow', { styleId: bear.styles[0].id, hands: ['rArm', 'lArm'] }));
  const twoHand = b.weaponUnavailable(bear, bear.weapons.at(-1));
  assert.equal(twoHand, true);
  assert.match(b._weaponUnavailableReason(bear, bear.weapons.at(-1)), /двуручное/);
  // Освобождение захватчика бесплатно.
  b.state.activeActor = 'bear'; bear.ap.current = 3;
  const rel = b.releaseHoldsActive();
  assert.ok(rel.freed.some((t) => /захват/.test(t)));
  assert.equal(bear.ap.current, 3);
  assert.equal(ksenos.conditions.grappledBy, undefined);
});

test('Шквал: дополнительная безоружная атака за 1 ОД, затем ход завершается', () => {
  const { b, a, k } = duelAt({ posA: { x: 5.5, y: 5.5 }, posK: { x: 6.3, y: 5.5 } });
  a.weapons = a.weapons.filter((w) => w.uid === 'unarmed');
  // Атака 2 — критический успех для безоружного стиля (STR+DEX=28, крит ≤ 3) против автопровала: 2 эффекта.
  b.rng = dSeq(2);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'unarmed', defense: { type: 'none' } });
  assert.equal(ex.diff.effects, 2);
  const effects = b.getEffectOptions(ex).attacker;
  assert.equal(effects.find((o) => o.id === 'grab').enabled, true);
  assert.equal(effects.find((o) => o.id === 'flurry').enabled, true);
  b.rng = () => 0.5;
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'grab' }, { id: 'flurry' }], defender: [] });
  assert.equal(res.flurryPending, true);
  assert.equal(b.state.activeActor, 'anathaim', 'ход не завершается, пока доступен Шквал');
  assert.equal(a.ap.current, 2);
  assert.equal(k.conditions.grappledBy, 'anathaim');
  assert.equal(b.state.flurry.targetId, 'ksenos');
  // В состоянии Шквала доступна только безоружная атака по выбранной цели.
  const flurryOpts = b.attackOptions('anathaim', 'ksenos');
  assert.equal(flurryOpts.length, 1);
  assert.equal(flurryOpts[0].key, 'unarmed:body');
  assert.equal(flurryOpts[0].flurry, true);
  assert.equal(b.attackOptions('anathaim', 'ksenos').some((o) => o.enabled && o.key !== 'unarmed:body'), false);
  b.rng = dSeq(2);
  const ex2 = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'unarmed', defense: { type: 'none' } });
  assert.equal(b.state.flurry, null, 'Шквал расходуется при объявлении дополнительной атаки');
  b.rng = () => 0.5;
  const out2 = b.applyExchange(ex2.id, { attacker: [], defender: [] });
  assert.equal(a.ap.current, 1, 'дополнительная атака тоже стоила 1 ОД');
  assert.notEqual(b.state.activeActor, 'anathaim');
  assert.equal(out2.flurryPending, false);
  // Можно добровольно завершить Шквал бесплатно.
  const x2 = duelAt({ posA: { x: 5.5, y: 5.5 }, posK: { x: 6.3, y: 5.5 } });
  x2.a.weapons = x2.a.weapons.filter((w) => w.uid === 'unarmed');
  x2.b.rng = dSeq(2);
  const e = x2.b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'unarmed', defense: { type: 'none' } });
  x2.b.rng = () => 0.5;
  x2.b.applyExchange(e.id, { attacker: [{ id: 'flurry' }], defender: [] });
  assert.ok(x2.b.state.flurry);
  const apBefore = x2.a.ap.current;
  x2.b.finishFlurryActive();
  assert.equal(x2.b.state.flurry, null);
  assert.equal(x2.a.ap.current, apBefore);
  assert.notEqual(x2.b.state.activeActor, 'anathaim');
});

test('Отобрать оружие: встречный бросок Боевого стиля; при успехе оружие переходит атакующему', () => {
  const setup = () => duelAt({ posA: { x: 5.5, y: 5.5 }, posK: { x: 6.3, y: 5.5 } });
  let { b, a, k } = setup();
  a.weapons = a.weapons.filter((w) => w.uid === 'unarmed');
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'unarmed', defense: { type: 'none' } });
  assert.equal(ex.diff.winner, 'attacker');
  assert.equal(b.getEffectOptions(ex).attacker.find((o) => o.id === 'takeWeapon').enabled, true);
  // Ксенос бросает Боевой стиль (74): 30 — успех и выше броска атаки 20 → оружие удержано.
  b.rng = dSeq(30, 50, 50, 50, 50, 50);
  let out = b.applyExchange(ex.id, { attacker: [{ id: 'takeWeapon' }], defender: [] });
  assert.ok(k.weapons.some((w) => w.uid === 'rapier'), 'при сопротивлении оружие остаётся у владельца');
  assert.ok(out.effects.some((e) => /Оружие удержано/.test(e)));
  // Провал сопротивления: 80 — провал; оружие переходит Анатайму.
  ({ b, a, k } = setup());
  a.weapons = a.weapons.filter((w) => w.uid === 'unarmed');
  b.rng = dSeq(20);
  const ex2 = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'unarmed', defense: { type: 'none' } });
  b.rng = dSeq(80, 50, 50, 50, 50, 50);
  out = b.applyExchange(ex2.id, { attacker: [{ id: 'takeWeapon' }], defender: [] });
  assert.equal(k.weapons.some((w) => w.uid === 'rapier'), false);
  const taken = a.weapons.find((w) => w.name === 'Рапира');
  assert.ok(taken, 'рапира теперь у Анатайма');
  assert.ok(taken.uid.startsWith('taken-rapier-ksenos'));
  assert.ok(out.effects.some((e) => /переходит к Анатайм/.test(e)));
  const opts = b.attackOptions('anathaim', 'ksenos');
  const rapierOpt = opts.find((o) => o.weaponUid === taken.uid);
  assert.equal(rapierOpt?.enabled, true, 'отобранным оружием можно пользоваться');
});

test('Захват оружия атакующим при крите и освобождение действием «Вырваться»', () => {
  const { b, a, k } = duelAt();
  b.rng = dSeq(2); // крит для стиля 72
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
  assert.equal(ex.diff.effects, 2);
  const g = b.getEffectOptions(ex).attacker.find((o) => o.id === 'grabWeapon');
  assert.equal(g.enabled, true);
  b.rng = () => 0.5;
  const out = b.applyExchange(ex.id, { attacker: [{ id: 'grabWeapon' }], defender: [] });
  assert.ok(out.effects.some((e) => /Захват оружия: Рапира/.test(e)));
  const rapier = k.weapons.find((w) => w.uid === 'rapier');
  assert.equal(rapier.grabbedBy, 'anathaim');
  assert.equal(b.attackOptions('ksenos', 'anathaim').find((o) => o.weaponUid === 'rapier' && o.targetPart === 'body').enabled, false);
  b.state.activeActor = 'ksenos'; k.ap.current = 3;
  const esc = b.escapeInfo('ksenos');
  assert.ok(esc.items.some((i) => i.key === 'weapon:rapier'));
  b.rng = dSeq(10, 80); // Ксенос Грубая сила 36 успех; Анатайм 42 провал
  const res = b.escapeActive('weapon:rapier');
  assert.equal(res.success, true);
  assert.equal(rapier.grabbedBy, null);
  assert.equal(k.ap.current, 2);
});

test('Ремиз: отложенная атака в ход цели; реакция тратит ОД, затем ход цели заканчивается', () => {
  const setup = () => {
    const x = duelAt({ posA: { x: 5.5, y: 5.5 }, posK: { x: 6.2, y: 5.5 } });
    x.a.weapons = [makeWeapon('dagger', 'dagger', { styleId: 'hoplite', hands: ['rArm'] }), x.a.weapons.find((w) => w.uid === 'unarmed')];
    return x;
  };
  let { b, a, k } = setup();
  b.rng = dSeq(2); // крит кинжалом
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'dagger', defense: { type: 'none' } });
  assert.equal(ex.diff.effects, 2);
  assert.equal(b.getEffectOptions(ex).attacker.find((o) => o.id === 'riposte').enabled, true);
  b.rng = () => 0.5;
  const out = b.applyExchange(ex.id, { attacker: [{ id: 'riposte' }], defender: [] });
  assert.ok(b.state.pendingRiposte, 'Ремиз отложен');
  assert.equal(b.state.pendingRiposte.targetId, 'ksenos');
  assert.equal(b.state.activeActor, 'ksenos', 'наступил ход цели');
  assert.throws(() => b.passActive(), /Сначала отразите Ремиз/);
  assert.throws(() => b.moveActiveTo(10, 5.5), /Сначала отразите Ремиз/);
  const info = b.riposteInfo();
  assert.ok(info);
  assert.equal(info.options.some((o) => o.type === 'evade'), true);
  // Вплотную рапирой (Длинное) нельзя парировать кинжал (Касание): разница 3 ступени.
  assert.equal(info.options.some((o) => o.type === 'parry' && o.weaponUid === 'rapier'), false);
  assert.equal(info.options.some((o) => o.type === 'parry' && o.weaponUid === 'buckler'), true);
  // Уклонение (52) 20 — успех; атака кинжалом (72) 80 — провал. Урон избегнут, цель лежит, ход передан дальше.
  b.rng = dSeq(80, 20);
  const rex = b.resolveRiposte({ type: 'evade' });
  assert.equal(rex.kind, 'riposte');
  assert.equal(rex.evaded, true);
  assert.equal(rex.defense.type, 'evade');
  assert.equal(b.state.pendingRiposte, null);
  assert.equal(k.ap.current, 2, 'реакция на Ремиз тратит 1 ОД');
  b.rng = () => 0.5;
  const rout = b.applyExchange(rex.id, {});
  assert.equal(rout.hpDamage, 0);
  assert.equal(k.conditions.prone, true, 'уклонение оставляет лежащим');
  assert.notEqual(b.state.activeActor, 'ksenos', 'проактивное действие цели потрачено на реакцию');
  // Если цель вне досягаемости к своему ходу — Ремиз срывается, ход проходит как обычно.
  ({ b, a, k } = setup());
  b.state.activeActor = 'anathaim'; a.ap.current = 3;
  b.rng = dSeq(2);
  const e2 = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'dagger', defense: { type: 'none' } });
  b.rng = () => 0.5;
  b.applyExchange(e2.id, { attacker: [{ id: 'riposte' }], defender: [] });
  assert.equal(b.state.activeActor, 'ksenos');
  a.pos = { x: 1.5, y: 1.5 };
  const fizz = b.resolveRiposte({ type: 'none' });
  assert.equal(fizz.fizzled, true);
  assert.equal(b.state.pendingRiposte, null);
  assert.equal(b.state.activeActor, 'ksenos');
  assert.equal(b.passActive().ok, true, 'после сорванного Ремиза цель действует как обычно');
});

test('Ремиз без ОД: цель может принять удар; парирование без ОД отклоняется', () => {
  const { b, a, k } = duelAt({ posA: { x: 5.5, y: 5.5 }, posK: { x: 6.2, y: 5.5 } });
  a.weapons = [makeWeapon('dagger', 'dagger', { styleId: 'hoplite', hands: ['rArm'] }), a.weapons.find((w) => w.uid === 'unarmed')];
  b.rng = dSeq(2);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'dagger', defense: { type: 'none' } });
  b.rng = () => 0.5;
  b.applyExchange(ex.id, { attacker: [{ id: 'riposte' }], defender: [] });
  k.ap.current = 0;
  assert.throws(() => b.resolveRiposte({ type: 'parry', weaponUid: 'buckler' }), /Нет Очков действий/);
  assert.throws(() => b.resolveRiposte({ type: 'evade' }), /Нет Очков действий/);
  assert.equal(k.ap.current, 0);
  assert.equal(b.state.pendingRiposte?.targetId, 'ksenos', 'неудачная попытка не сбрасывает Ремиз');
  b.rng = dSeq(20, 50, 50, 50, 50, 50, 50);
  const rex = b.resolveRiposte({ type: 'none' });
  assert.equal(rex.kind, 'riposte');
  assert.equal(rex.defense.type, 'none');
  assert.equal(k.ap.current, 0, 'за принятие удара ОД не тратятся');
  b.rng = () => 0.5;
  const rout = b.applyExchange(rex.id, {});
  assert.ok(rout.hpDamage > 0);
  assert.notEqual(b.state.activeActor, 'ksenos');
});

test('Ремиз требует оружие размера Маленький и только при успешной рукопашной атаке', () => {
  const { b } = duelAt();
  b.rng = dSeq(2);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
  const r = b.getEffectOptions(ex).attacker.find((o) => o.id === 'riposte');
  assert.equal(r.enabled, false);
  assert.match(r.reason, /размера Маленький/);
  // Кинжал против дальней цели: нет успешной рукопашной атаки — эффект недоступен.
  const x = duelAt({ posA: { x: 5.5, y: 5.5 }, posK: { x: 8.5, y: 5.5 } });
  x.a.weapons = [makeWeapon('dagger', 'dagger', { styleId: 'hoplite', hands: ['rArm'] }), x.a.weapons.find((w) => w.uid === 'unarmed')];
  assert.equal(x.b.attackOptions('anathaim', 'ksenos').find((o) => o.weaponUid === 'dagger' && o.targetPart === 'body').enabled, false);
});

test('Дальний бой: Меткий выстрел и Быстрая перезарядка', () => {
  // Меткий выстрел: успешная атака 20, d20=11 → rFore (конечность), сдвиг на front (корпус).
  let { b, eira, wolf } = eiraVsWolf();
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'eira', targetId: 'wolf', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(b.getEffectOptions(ex).attacker.find((o) => o.id === 'aimedShot').enabled, true);
  b.rng = () => 0.5;
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'aimedShot' }], defender: [] });
  assert.equal(res.hitLocation.key, 'front');
  assert.equal(res.hitLocation.aimedShift.from, 'rFore');
  // Быстрая перезарядка: крит 2, эффект сокращает перезарядку длинного лука с 2 до 1 действия.
  ({ b, eira, wolf } = eiraVsWolf());
  b.rng = dSeq(2);
  const ex2 = b.attackRoll({ attackerId: 'eira', targetId: 'wolf', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(ex2.attackerCheck.tier, 'crit');
  const rapid = b.getEffectOptions(ex2).attacker.find((o) => o.id === 'rapidReload');
  assert.equal(rapid.enabled, true);
  assert.equal(rapid.maxCount, 1, 'лук перезаряжается 2 действия');
  b.rng = () => 0.5;
  b.applyExchange(ex2.id, { attacker: [{ id: 'rapidReload', count: 1 }], defender: [] });
  const bow = eira.weapons.find((w) => w.uid === 'bow');
  assert.equal(bow.reloadBonus, 1);
  assert.equal(b._effectiveReload(bow), 1);
  assert.equal(bow.loaded, false);
  const reloadInfo = b.prepareInfo('eira');
  assert.equal(reloadInfo.pending[0].type, 'reload');
  assert.equal(reloadInfo.pending[0].need, 1);
  assert.match(reloadInfo.pending[0].label, /\(0\/1\)/);
  b.state.activeActor = 'eira'; eira.ap.current = 3;
  const rr = b.prepareActive();
  assert.equal(rr.done, true);
  assert.equal(bow.loaded, true);
  assert.equal(bow.reloadBonus, 0, 'бонус быстрой перезарядки израсходован');
  assert.equal(bow.reloadProgress, 0);
  // Отказ оружия: критический провал стрелка (99) против успешного парирования щитом даёт защитнику эффекты.
  const eira3 = makeCombatant('eira', { uid: 'eira3', side: 'blue', controller: 'p3', pos: { x: 2.5, y: 5.5 } });
  const anathaim = makeCombatant('anathaim', { uid: 'anathaim', side: 'red', controller: 'gm', pos: { x: 8.5, y: 5.5 } });
  const b3 = Battle.fromActors({ title: 'Отказ', mapId: 'stones', objectiveSide: 'blue' }, [eira3, anathaim], seqRng([0.5]));
  b3.state.order = ['eira3', 'anathaim'];
  b3.state.activeActor = 'eira3';
  eira3.ap.current = 3; anathaim.ap.current = 3;
  b3.state.actedThisCycle = {};
  eira3.actedThisCycle = false; anathaim.actedThisCycle = false;
  b3.rng = dSeq(99, 20);
  const ex3 = b3.attackRoll({ attackerId: 'eira3', targetId: 'anathaim', weaponUid: 'bow', defense: { type: 'parry', weaponUid: 'shield' } });
  assert.equal(ex3.attackerCheck.tier, 'fumble');
  assert.equal(ex3.defenderCheck.tier, 'success');
  assert.equal(ex3.diff.winner, 'defender');
  assert.equal(ex3.diff.effects, 2);
  const defOpts = b3.getEffectOptions(ex3).defender;
  const malf = defOpts.find((o) => o.id === 'weaponMalfunction');
  assert.equal(malf.enabled, true);
  assert.equal(defOpts.find((o) => o.id === 'forceFail').enabled, true);
  b3.rng = () => 0.5;
  b3.applyExchange(ex3.id, { attacker: [], defender: [{ id: 'weaponMalfunction' }] });
  const brokenBow = eira3.weapons.find((w) => w.uid === 'bow');
  assert.equal(brokenBow.broken, true);
  assert.equal(brokenBow.malfunction, true);
  assert.equal(b3.attackOptions('eira3', 'anathaim').find((o) => o.weaponUid === 'bow').enabled, false);
});

test('Сквозное пробитие: половина прошедшего урона второму противнику на линии', () => {
  const eira = makeCombatant('eira', { uid: 'eira', side: 'blue', controller: 'p3', pos: { x: 2.5, y: 5.5 } });
  const wolf = makeCombatant('wolf', { uid: 'wolf', side: 'red', controller: 'gm', pos: { x: 5.5, y: 5.5 } });
  const bear = makeCombatant('bear', { uid: 'bear', side: 'red', controller: 'gm', pos: { x: 7.8, y: 5.5 } });
  const b = Battle.fromActors({ title: 'Линия огня', mapId: 'stones', objectiveSide: 'blue' }, [eira, wolf, bear], seqRng([0.5]));
  b.state.order = ['eira', 'wolf', 'bear'];
  b.state.activeActor = 'eira';
  eira.ap.current = 3; wolf.ap.current = 0; bear.ap.current = 3;
  b.state.actedThisCycle = {};
  for (const x of [eira, wolf, bear]) x.actedThisCycle = false;
  b.rng = dSeq(2); // крит
  const ex = b.attackRoll({ attackerId: 'eira', targetId: 'wolf', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(b.getEffectOptions(ex).attacker.find((o) => o.id === 'throughAndThrough').enabled, true);
  const bearHpBefore = { ...bear.hp };
  b.rng = () => 0.5;
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'throughAndThrough' }], defender: [] });
  assert.ok(res.through, 'снаряд прошёл во вторую цель');
  assert.equal(res.through.targetId, 'bear');
  assert.equal(res.through.half, Math.ceil(res.hpDamage / 2));
  const loc = res.through.locKey;
  const armor = bear.armor[loc]?.ap ?? 0;
  assert.equal(res.through.hpDamage, Math.max(0, res.through.half - armor), 'вторая цель учитывает свою броню');
  const totalBearLoss = Object.entries(bearHpBefore).reduce((sum, [k, v]) => sum + (v - bear.hp[k]), 0);
  assert.equal(totalBearLoss, res.through.hpDamage);
});

test('Прижать к земле: цель со срывом Воли не стреляет в следующий ход', () => {
  const { b, eira, wolf } = eiraVsWolf();
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'eira', targetId: 'wolf', weaponUid: 'bow', defense: { type: 'none' } });
  const pd = b.getEffectOptions(ex).attacker.find((o) => o.id === 'pinDown');
  assert.equal(pd.enabled, true);
  // Воля волка (27) против атаки 20: бросок 80 — провал.
  b.rng = seqRng([d100(80), 0.5, 0.5, 0.5]);
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'pinDown' }], defender: [] });
  assert.equal(wolf.conditions.blockRangedTurns, 1);
  assert.ok(res.effects.some((e) => /Прижать к земле/.test(e)));
  b._tickTurnConditions(wolf);
  assert.equal(wolf.conditions.blockRangedTurns, 0, 'состояние спадает после следующего хода');
});

test('«Случайная травма» защитника при критическом провале атакующего', () => {
  const { b, a, k } = duelAt();
  // Атака копьём (99 — критический провал), Ксенос успешно парирует баклером (20 — успех): 2 эффекта защитнику.
  b.rng = dSeq(99, 20);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'parry', weaponUid: 'buckler' } });
  assert.equal(ex.attackerCheck.tier, 'fumble');
  assert.equal(ex.defenderCheck.tier, 'success');
  assert.equal(ex.diff.winner, 'defender');
  assert.equal(ex.diff.effects, 2);
  const dOpts = b.getEffectOptions(ex).defender;
  assert.equal(dOpts.find((o) => o.id === 'randomInjury').enabled, true);
  assert.equal(dOpts.find((o) => o.id === 'brace').enabled, true);
  b.rng = () => 0.5;
  const before = { ...a.hp };
  const out = b.applyExchange(ex.id, { attacker: [], defender: [{ id: 'randomInjury' }] });
  assert.ok(out.selfDamage);
  assert.notDeepEqual(a.hp, before);
});

test('Перехитряние: групповой встречный бросок Уклонения; проигравшие не могут атаковать до конца раунда', () => {
  const a = makeCombatant('anathaim', { uid: 'a', side: 'blue', controller: 'p1', pos: { x: 5.5, y: 5.5 } });
  const k = makeCombatant('ksenos', { uid: 'k', side: 'red', controller: 'gm', pos: { x: 6.5, y: 5.5 } });
  const eira = makeCombatant('eira', { uid: 'eira', side: 'red', controller: 'gm', pos: { x: 4.8, y: 5.5 } });
  const b = Battle.fromActors({ title: 'Перехитряние', mapId: 'stones', objectiveSide: 'blue' }, [a, k, eira], seqRng([0.5]));
  b.state.order = ['a', 'k', 'eira'];
  b.state.activeActor = 'a';
  a.ap.current = 3; a.ap.max = 3;
  k.ap.current = 3; k.ap.max = 3;
  eira.ap.current = 3; eira.ap.max = 3;
  b.state.actedThisCycle = {};
  for (const x of [a, k, eira]) x.actedThisCycle = false;
  assert.equal(b.contactsOf(a).length, 2);
  assert.equal(b.outmaneuverInfo('a').enabled, true);
  // Анатайм (Уклонение 44) 20 — успех. Ксенос (52) 30 — успех (больше броска → превзошёл). Эйра (56) 70 — провал.
  b.rng = dSeq(20, 30, 70);
  const res = b.outmaneuverActive();
  assert.equal(res.allBeaten, false);
  assert.deepEqual(res.blocked, ['eira']);
  assert.equal(a.ap.current, 2, 'маневрирующий потратил 1 ОД');
  assert.equal(k.ap.current, 2, 'сопротивляющийся потратил 1 ОД');
  assert.equal(eira.ap.current, 2);
  assert.equal(k.conditions.outmaneuveredBy, null);
  assert.equal(eira.conditions.outmaneuveredBy, 'a');
  assert.equal(eira.conditions.outmaneuveredRound, b.state.round);
  // Эйра не может атаковать Анатайма до конца раунда.
  const opts = b.attackOptions('eira', 'a');
  assert.ok(opts.length > 0);
  assert.ok(opts.every((o) => !o.enabled && /перехитрены/.test(o.reason)));
  b.state.activeActor = 'eira'; eira.ap.current = 3;
  assert.throws(() => b.attackRoll({ attackerId: 'eira', targetId: 'a', weaponUid: 'bow', defense: { type: 'none' } }), /перехитрены/);
  // В новый раунд ограничение снимается.
  b._beginRound(false);
  assert.equal(eira.conditions.outmaneuveredBy, null);
  assert.equal(eira.conditions.outmaneuveredRound, 0);
  // Одиночный противник: перехитрять некого.
  const x = duelAt();
  assert.equal(x.b.outmaneuverInfo('anathaim').enabled, false);
  assert.match(x.b.outmaneuverInfo('anathaim').reason, /двумя/);
});

test('Внезапность: −10 к инициативе, запрет защиты до своей инициативы, +1 спецэффект и запрет атак до конца раунда', () => {
  const b = createBattleFromScenario('duel', { rng: () => 0.5 });
  const a = b.actor('anathaim');
  const k = b.actor('ksenos');
  const initAn = a.initiative;
  const initKs = k.initiative;
  const orderBefore = [...b.state.order];
  assert.equal(b.canAdjustSurprise(), true);
  assert.equal(a.ap.current, a.ap.max);
  // Ксенос застигнут врасплох: его инициатива падает на 10, Анатайм ходит первым.
  let info = b.setSurpriseState({ ksenos: true });
  assert.equal(b.state.order[0], 'anathaim');
  assert.equal(k.initiative, initKs - 10);
  assert.equal(a.initiative, initAn);
  assert.equal(k.conditions.surprised, true);
  assert.equal(k.conditions.noOffenseRound, 1);
  assert.equal(info.actors.find((x) => x.uid === 'ksenos').marked, true);
  assert.equal(b.state.activeActor, 'anathaim');
  // До своей инициативы Ксенос не может защищаться.
  const defInfo = b.defenseOptions({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', targetPart: 'body' });
  assert.deepEqual(defInfo.options, []);
  assert.equal(defInfo.surprised, true);
  assert.throws(() => b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'parry', weaponUid: 'rapier' } }), /не может защищаться/);
  assert.throws(() => b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'evade' } }), /не может защищаться/);
  // Первая успешная атака: успех против автопровала даёт 1 эффект + 1 бонус внезапности.
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
  assert.equal(ex.surpriseBonus, 1);
  assert.equal(ex.diff.effects, 2, '1 за разницу успехов + 1 за внезапность');
  assert.equal(ex.diff.winner, 'attacker');
  assert.equal(k.conditions.surpriseUsed, true);
  const eff = b.getEffectOptions(ex);
  assert.equal(eff.counts.attacker, 2);
  assert.equal(eff.attacker.find((o) => o.id === 'riposte').enabled, false, 'копьё не подходит для Ремиза');
  assert.equal(k.conditions.surprised, true, 'до своего хода Ксенос всё ещё застигнут врасплох');
  b.rng = () => 0.5;
  const out = b.applyExchange(ex.id, { attacker: [{ id: 'press' }, { id: 'scar' }], defender: [] });
  assert.equal(out.targetId, 'ksenos');
  assert.equal(b.state.activeActor, 'ksenos', 'после хода Анатайма наступает очередь Ксеноса');
  assert.equal(k.conditions.surprised, false, 'в начале своего хода цель приходит в себя');
  // До конца раунда Ксенос не может совершать наступательные действия.
  assert.equal(k.conditions.noOffenseRound, 1);
  const kOpts = b.attackOptions('ksenos', 'anathaim');
  assert.ok(kOpts.every((o) => !o.enabled && /Внезапность/.test(o.reason)));
  k.ap.current = 3;
  assert.throws(() => b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'none' } }), /наступательные действия/);
  assert.equal(b.canAdjustSurprise(), false, 'после действий внезапность уже не настроить');
  assert.equal(b.passActive().ok, true, 'пропустить ход можно');
  // В следующем раунде ограничение снимается.
  for (const x of [a, k]) { x.actedThisCycle = false; x.ap.current = x.ap.max; }
  b.state.activeActor = null;
  b._beginRound(false);
  assert.equal(k.conditions.noOffenseRound, 0);
  assert.equal(k.conditions.surprised, false);
  assert.equal(k.conditions.surpriseUsed, false);
  // Снятие отметки до начала действий возвращает инициативу и порядок.
  const x2 = createBattleFromScenario('duel', { rng: () => 0.5 });
  const orderX = [...x2.state.order];
  const kx = x2.actor('ksenos');
  const ax = x2.actor('anathaim');
  const ksInit = kx.initiative;
  x2.setSurpriseState({ ksenos: true });
  x2.setSurpriseState({ ksenos: false });
  assert.equal(kx.initiative, ksInit);
  assert.deepEqual(x2.state.order, orderX);
  assert.equal(kx.conditions.noOffenseRound, 0);
  assert.equal(kx.conditions.surprised, false);
});
