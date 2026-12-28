import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattleFromScenario, createCustomBattle } from '../src/core/battle.js';
import { makeWeapon } from '../src/data/weapons.js';

function seqRng(values) {
  let i = 0;
  const rng = () => values[Math.min(i++, values.length - 1)];
  rng.calls = () => i;
  return rng;
}
const d100 = (roll) => Math.max(0, Math.min(0.999999, (roll - 1) / 100 + 0.0001));
const dSeq = (...rolls) => seqRng(rolls.map(d100));
const fresh = (scenario = 'duel', rng = () => 0.5) => createBattleFromScenario(scenario, { rng });
function activate(b, uid, ap = 3) {
  b.state.activeActor = uid;
  b.state.finished = false;
  const a = b.actor(uid);
  a.ap.current = ap;
  a.actedThisCycle = false;
  return a;
}
const totalHp = (a) => Object.values(a.hp).reduce((s, v) => s + v, 0);

function custom(roster, rng = () => 0.5) {
  return createCustomBattle({ mapId: 'stones', title: 'Тест', roster: roster.map((r, i) => ({ controller: r.side === 'red' ? 'gm' : 'p1', ...r })) }, { rng });
}

test('Укрытие: геометрия, частичное/полное укрытие, поглощение урона и обход укрытия огнестрелом', () => {
  const b = fresh('duel');
  const a = b.actor('anathaim');
  const k = b.actor('ksenos');
  // Камень в клетке 7,1 (центр 7.5,1.5); цель вплотную за ним, стрелок по другую сторону.
  a.pos = { x: 4.0, y: 1.5 };
  k.pos = { x: 8.4, y: 1.5 };
  let cover = b._coverAgainst(a, k);
  assert.equal(cover.level, 'full');
  assert.equal(cover.key, '7,1');
  const stone = b._obstacles().find((o) => o.key === '7,1');
  stone.cover = 'half';
  cover = b._coverAgainst(a, k);
  assert.equal(cover.level, 'half');
  assert.equal(cover.ap, 5);
  // Если цель отошла от камня — укрытия нет.
  k.pos = { x: 11.0, y: 5.2 };
  assert.equal(b._coverAgainst(a, k).level, 'none');
  // Частичное укрытие: в скрытую локацию (нога) урон сначала гасит укрытие.
  k.pos = { x: 8.4, y: 1.5 };
  a.weapons.push(makeWeapon('bow', 'longbow', { styleId: 'hoplite', hands: ['rArm', 'lArm'] }));
  activate(b, 'anathaim');
  b.rng = dSeq(30);
  let ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(ex.cover.level, 'half');
  // Локация d20=1 (rLeg, покрыта частичным укрытием): 0.0 → 1; урон 1d8=8 (0.99), DM −1d2=2 (0.99) → 6; укрытие гасит 5, броня ноги 2 → 0? Проверим поглощение.
  b.rng = seqRng([0.0, 0.99, 0.99, 0.99, 0.99, 0.99]);
  let res = b.applyExchange(ex.id, {});
  assert.equal(res.hitLocation.key, 'rLeg');
  assert.equal(res.damage.coverAbsorbed, 5, 'частичное укрытие поглощает до 5 урона');
  assert.equal(res.hpDamage, 1, 'после укрытия остаётся 3 урона, броня ноги 2 AP пропускает 1');
  // Полное укрытие даёт −1 ступень к атаке и поглощает 8.
  stone.cover = 'full';
  activate(b, 'anathaim');
  b.actor('anathaim').weapons.find((w) => w.uid === 'bow').loaded = true;
  b.rng = dSeq(30);
  ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(ex.cover.level, 'full');
  assert.ok(ex.attackerCheck.grade <= 0, 'полное укрытие ужесточает бросок на ступень');
  b.rng = seqRng([0.0, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99]);
  res = b.applyExchange(ex.id, {});
  assert.equal(res.damage.coverAbsorbed, 8);
  // Обход укрытия огнестрелом: укрытие не участвует в расчёте.
  const gunner = makeWeapon('musket', 'musket', { styleId: 'hoplite', hands: ['rArm', 'lArm'] });
  a.weapons.push(gunner);
  activate(b, 'anathaim');
  b.rng = dSeq(30);
  ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'musket', defense: { type: 'none' } });
  const opt = b.getEffectOptions(ex).attacker.find((o) => o.id === 'bypassCover');
  assert.equal(opt.enabled, true, 'огнестрельное оружие может обойти укрытие');
  b.rng = seqRng([0.99, 0.99, 0.99, 0.99]); // локация 20 (голова), 2d6 = 12
  res = b.applyExchange(ex.id, { attacker: [{ id: 'bypassCover' }] });
  assert.equal(res.damage.coverAbsorbed, 0, 'Обход укрытия игнорирует защиту укрытия');
  assert.ok(res.hpDamage > 0);
});

test('Действие «Укрыться»: вход за 1 ОД поднимает частичное укрытие до полного, движение сбрасывает', () => {
  const b = fresh('duel');
  const a = activate(b, 'anathaim');
  // Камень 13,4 (центр 13.5,4.5).
  a.pos = { x: 12.9, y: 4.5 };
  const info = b.takeCoverInfo('anathaim');
  assert.equal(info.enabled, true);
  assert.equal(info.obstacle.key, '13,4');
  let r = b.takeCoverActive();
  assert.equal(r.ok, true);
  assert.equal(a.conditions.inCover.key, '13,4');
  assert.equal(a.ap.current, 2, 'укрытие стоит 1 ОД');
  // Пока боец укрылся, атака с другой стороны камня считается по полному укрытию.
  const k = b.actor('ksenos');
  k.pos = { x: 15.5, y: 4.5 };
  const obs = b._obstacles().find((o) => o.key === '13,4');
  obs.cover = 'half';
  assert.equal(b._coverAgainst(k, a).level, 'full', 'укрывшийся за частичным укрытием считается в полном укрытии');
  // Покинуть укрытие — свободно, ОД не тратится.
  b.state.activeActor = 'anathaim';
  r = b.takeCoverActive();
  assert.equal(r.left, true);
  assert.equal(a.conditions.inCover, null);
  assert.equal(a.ap.current, 2);
  // Движение сбрасывает укрытие и приседание.
  activate(b, 'anathaim');
  a.conditions.inCover = { key: '13,4' };
  a.conditions.crouching = true;
  a.pos = { x: 3.0, y: 5.5 };
  const mv = b.moveActiveTo(3.6, 5.5);
  assert.equal(mv.ok, true);
  assert.equal(a.conditions.inCover, null);
  assert.equal(a.conditions.crouching, false);
});

test('Стрельба в толпу: штраф, случайное попадание в постороннего при провале, отсутствие спецэффектов', () => {
  const roster = [
    { templateId: 'eira', uid: 'archer', side: 'blue', pos: { x: 2.2, y: 5 }, controller: 'p1' },
    { templateId: 'anathaim', uid: 'bystander', side: 'blue', pos: { x: 4.5, y: 5 }, controller: 'p2' },
    { templateId: 'ksenos', uid: 'target', side: 'red', pos: { x: 6.5, y: 5 }, controller: 'gm' },
  ];
  let b = custom(roster);
  const archer = b.actor('archer');
  // Убедимся, что линия от лучницы к цели проходит через союзника.
  const info = b._crowdInfo(archer, b.actor('target'));
  assert.equal(info.penalty, 1);
  assert.ok(info.bystanders.some((x) => x.uid === 'bystander'));
  activate(b, 'archer');
  // Бросок 90: без штрафа толпы (навык 114% с бонусом размера) — успех; со штрафом −1 (навык 76%) — провал → попадание в постороннего.
  // Бросок 60: при штрафе −1 (навык 76 × 0.67 = 51) — провал, без штрафа (навык 76) — успех.
  b.rng = seqRng([d100(60), 0.99, 0.99, 0.99, 0.99, 0.99, 0.99]);
  const ex = b.attackRoll({ attackerId: 'archer', targetId: 'target', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(ex.stray, true, 'провал без штрафа за толпу перенаправлен в постороннего');
  assert.equal(ex.targetId, 'bystander');
  assert.equal(ex.originalTargetId, 'target');
  assert.equal(ex.crowdPenalty, 1);
  assert.equal(b.getEffectOptions(ex).counts.attacker, 0, 'посторонний не получает спецэффектов');
  const allyBefore = totalHp(b.actor('bystander'));
  const targetBefore = b.actor('target').hp.chest;
  const res = b.applyExchange(ex.id, {});
  assert.ok(res.hpDamage > 0, 'посторонний получает урон');
  assert.ok(totalHp(b.actor('bystander')) < allyBefore, 'урон достался союзнику');
  assert.equal(b.actor('target').hp.chest, targetBefore, 'намеченная цель не пострадала');
  // Без посторонних тот же бросок 60 — обычный успех по цели.
  b = custom([roster[0], roster[2]]);
  activate(b, 'archer');
  b.rng = dSeq(60);
  const ex2 = b.attackRoll({ attackerId: 'archer', targetId: 'target', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(Boolean(ex2.stray), false);
  assert.equal(ex2.crowdPenalty, 0);
  assert.equal(ex2.attackerSuccess, true);
  // Критический провал (100) никогда не превращается в попадание в постороннего.
  b = custom(roster);
  activate(b, 'archer');
  b.rng = dSeq(100);
  const ex3 = b.attackRoll({ attackerId: 'archer', targetId: 'target', weaponUid: 'bow', defense: { type: 'none' } });
  assert.equal(Boolean(ex3.stray), false);
  assert.equal(ex3.attackerCheck.tier, 'fumble');
});

test('Пассивный блок обычным оружием: свободное действие, охрана одной локации, урон снижается', () => {
  const setup = (withGuard) => {
    const b = fresh('duel', () => 0.5);
    const a = b.actor('anathaim');
    const k = b.actor('ksenos');
    a.pos = { x: 5.0, y: 5.0 };
    k.pos = { x: 6.0, y: 5.0 };
    if (withGuard) {
      activate(b, 'anathaim', 0); // ОД может быть 0: стойка — свободное действие
      const opts = b.guardOptions('anathaim');
      const swordOpt = opts.find((o) => o.weaponUid === 'sword');
      assert.ok(swordOpt, 'обычный меч предложен для пассивного блока');
      assert.equal(swordOpt.presets.length, a.locations.length, 'по одному пресету на каждую локацию');
      assert.ok(swordOpt.presets.some((p) => p.id === 'loc:chest'));
      b.setGuardActive('sword', 'loc:chest');
      assert.deepEqual(a.guard, { weaponUid: 'sword', locs: ['chest'], presetId: 'loc:chest' });
      assert.equal(a.ap.current, 0);
    }
    activate(b, 'ksenos');
    b.rng = dSeq(30);
    const ex = b.attackRoll({ attackerId: 'ksenos', targetId: 'anathaim', weaponUid: 'rapier', defense: { type: 'none' } });
    // Грудная клетка: d20=10 (0.45); урон рапиры 1d8=8 (0.99), DM −1d2=2 (0.99).
    b.rng = seqRng([0.45, 0.99, 0.99, 0.99, 0.99]);
    return b.applyExchange(ex.id, {});
  };
  const plain = setup(false);
  const guarded = setup(true);
  assert.equal(guarded.hitLocation.key, 'chest');
  assert.ok(guarded.hpDamage < plain.hpDamage, 'пассивный блок мечом снижает урон как парирование по размеру');
  assert.match(guarded.damage.notes.join(' '), /пассивный блок \(Короткий меч\)/);
});

test('Приседание: щит пассивно прикрывает вдвое больше локаций; атака охраняемым оружием снимает стойку', () => {
  const b = fresh('duel');
  const a = activate(b, 'anathaim');
  const opts1 = b.guardOptions('anathaim');
  const shield1 = opts1.find((o) => o.weaponUid === 'shield');
  const lowBefore = shield1.presets.find((p) => p.id === 'low');
  assert.equal(lowBefore.locs.length, 4, 'гоплитский щит (пассивный блок 4) прикрывает 4 локации');
  b.setGuardActive('shield', 'low');
  const apBefore = a.ap.current;
  const r = b.toggleCrouchActive();
  assert.equal(r.crouching, true);
  assert.equal(a.ap.current, apBefore, 'приседание — свободное действие');
  assert.equal(a.guard.locs.length, 7, 'присев за щитом, боец прикрывает вдвое больше локаций (7 из 7)');
  const shield2 = b.guardOptions('anathaim').find((o) => o.weaponUid === 'shield');
  assert.equal(shield2.passive, 7, 'вместимость удвоена (4 → 8), но у человека всего 7 локаций');
  // Атака щитом снимает стойку (и приседание не мешает).
  activate(b, 'anathaim');
  b.actor('ksenos').pos = { x: 8.5, y: 5.5 };
  a.pos = { x: 7.5, y: 5.5 };
  b.rng = dSeq(20);
  b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'shield', defense: { type: 'none' } });
  assert.equal(a.guard, null, 'удар охраняемым щитом снимает пассивный блок');
});

test('Убить бесшумно: только с чертой «Убийство», Маленьким оружием и по застигнутой врасплох цели; авто-провал Выносливости', () => {
  const b = fresh('duel');
  const a = activate(b, 'anathaim');
  a.styles[0].trait = 'Убийство';
  const dagger = makeWeapon('dagger', 'dagger', { styleId: 'hoplite', hands: ['rArm'] });
  a.weapons.push(dagger);
  const k = b.actor('ksenos');
  a.pos = { x: 5.5, y: 5.5 };
  k.pos = { x: 6.5, y: 5.5 };
  k.conditions.surprised = true;
  k.conditions.surpriseUsed = false;
  k.hp.head = 0;
  b.rng = dSeq(20);
  let ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'dagger', targetPart: 'body', defense: { type: 'none' } });
  let opts = b.getEffectOptions(ex).attacker;
  assert.equal(opts.find((o) => o.id === 'killSilently').enabled, true);
  assert.ok(ex.firstSurpriseAttack, 'это первая атака по застигнутой врасплох цели');
  assert.equal(ex.surpriseBonus, 1);
  // Локация голова (выбор): 1d4+1 = 5 (0.99), броня головы 4 → 1 урона; голова 0 → −1 hp (серьёзное ранение).
  b.rng = seqRng([0.99, 0.99, 0.99, 0.99, 0.99]);
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'killSilently' }, { id: 'chooseLocation', location: 'head' }] });
  assert.equal(res.hitLocation.key, 'head');
  assert.equal(res.silentKill, true);
  assert.equal(k.conditions.silencedRound, b.state.round, 'жертва не может поднять тревогу до конца раунда');
  assert.equal(k.conditions.unconscious, true, 'серьёзное ранение головы: Выносливость провалена автоматически');
  // Без черты эффект недоступен.
  const b2 = fresh('duel');
  const a2 = activate(b2, 'anathaim');
  a2.weapons.push(makeWeapon('dagger', 'dagger', { styleId: 'hoplite', hands: ['rArm'] }));
  const k2 = b2.actor('ksenos');
  a2.pos = { x: 5.5, y: 5.5 }; k2.pos = { x: 6.5, y: 5.5 };
  k2.conditions.surprised = true; k2.conditions.surpriseUsed = false;
  b2.rng = dSeq(20);
  const ex2 = b2.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'dagger', defense: { type: 'none' } });
  const opt2 = b2.getEffectOptions(ex2).attacker.find((o) => o.id === 'killSilently');
  assert.equal(opt2.enabled, false);
  assert.match(opt2.reason, /Убийство/);
});

test('Подготовить контрприём: предугаданный эффект сорван, контрманёвр срабатывает автоматически и тратит заготовку', () => {
  const b = fresh('duel');
  const a = b.actor('anathaim');
  const k = b.actor('ksenos');
  a.pos = { x: 5.0, y: 5.0 };
  k.pos = { x: 6.0, y: 5.0 };
  // 1) Ксенос успешно парирует и выбирает «Подготовить контрприём» против «Кровотечения» (выбить оружие).
  activate(b, 'anathaim');
  b.rng = dSeq(80); // атака провалена
  b.rng = seqRng([d100(80), d100(5)]); // атака 80 — провал, парирование 5 — крит (порог крита 8)
  let ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'sword', defense: { type: 'parry', weaponUid: 'buckler' } });
  assert.equal(ex.attackerCheck.tier, 'fail');
  assert.equal(ex.defenderCheck.tier, 'crit');
  const dOpts = b.getEffectOptions(ex).defender;
  const pc = dOpts.find((o) => o.id === 'prepareCounter');
  assert.equal(pc.enabled, true);
  assert.ok(pc.params.find((p) => p.key === 'counterEffectId').options.some((o) => o.value === 'bleed'));
  assert.ok(pc.params.find((p) => p.key === 'counterMoveId').options.some((o) => o.value === 'disarm'));
  const prep = b.applyExchange(ex.id, { defender: [{ id: 'prepareCounter', counterEffectId: 'bleed', counterMoveId: 'disarm' }] });
  assert.equal(prep.counterPrepared.effectId, 'bleed');
  assert.equal(k.conditions.counters.length, 1);
  // 2) Анатайм применяет «Кровотечение» — контрприём срабатывает: эффект сорван, оружие выбито.
  activate(b, 'anathaim');
  b.rng = dSeq(20);
  ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'sword', defense: { type: 'none' } });
  assert.equal(b.getEffectOptions(ex).attacker.find((o) => o.id === 'bleed').enabled, true);
  b.rng = seqRng([0.99, 0.99, 0.99, 0.99]); // голова, урон 1d6=6, DM −1d2=2 → 4
  const kHpBefore = totalHp(k);
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'bleed' }] });
  assert.equal(res.counterTriggered.effectId, 'bleed');
  assert.equal(res.counterTriggered.move, 'disarm');
  assert.equal(a.weapons.find((w) => w.uid === 'sword').dropped, true, 'оружие атакующего выбито автоматически');
  assert.equal(k.conditions.bleeding, false, 'предугаданный эффект не сработал');
  assert.ok(totalHp(k) < kHpBefore, 'сам удар при этом наносит урон');
  assert.equal(k.conditions.counters.length, 0, 'заготовка израсходована');
  // 3) Без подходящей заготовки эффект срабатывает как обычно.
  activate(b, 'anathaim');
  // Вернём оружие в руку для проверки.
  const sword = a.weapons.find((w) => w.uid === 'sword');
  sword.dropped = false;
  b.rng = dSeq(20);
  ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'sword', defense: { type: 'none' } });
  b.rng = seqRng([0.45, 0.99, 0.99, 0.99]);
  const res2 = b.applyExchange(ex.id, { attacker: [{ id: 'bleed' }] });
  assert.equal(res2.counterTriggered, undefined);
  assert.equal(k.conditions.bleeding, true, 'без заготовки Кровотечение срабатывает');
});

test('Подменить цель: критический провал атакующего перенаправляется в постороннего в досягаемости', () => {
  const roster = [
    { templateId: 'anathaim', uid: 'attacker', side: 'blue', pos: { x: 5.0, y: 5.0 }, controller: 'p1' },
    { templateId: 'eira', uid: 'bystander', side: 'blue', pos: { x: 4.0, y: 5.0 }, controller: 'p2' },
    { templateId: 'ksenos', uid: 'defender', side: 'red', pos: { x: 6.0, y: 5.0 }, controller: 'gm' },
  ];
  const b = custom(roster);
  activate(b, 'attacker');
  b.rng = seqRng([d100(100), d100(30)]); // атака — критический провал 100, парирование 30 — успех
  const ex = b.attackRoll({ attackerId: 'attacker', targetId: 'defender', weaponUid: 'sword', defense: { type: 'parry', weaponUid: 'buckler' } });
  assert.equal(ex.attackerCheck.tier, 'fumble');
  const dOpt = b.getEffectOptions(ex).defender.find((o) => o.id === 'substituteTarget');
  assert.equal(dOpt.enabled, true);
  assert.ok(dOpt.params[0].options.some((o) => o.value === 'bystander'));
  const defBefore = totalHp(b.actor('defender'));
  const byBefore = totalHp(b.actor('bystander'));
  b.rng = seqRng([0.99, 0.99, 0.99, 0.99, 0.99]); // голова; урон меча 1d6=6, DM −1d2=2 → 4
  const res = b.applyExchange(ex.id, { defender: [{ id: 'substituteTarget', newTargetId: 'bystander' }] });
  assert.equal(res.substituted, true);
  assert.equal(res.targetId, 'bystander');
  assert.equal(res.substitutedFor, 'defender');
  assert.equal(totalHp(b.actor('defender')), defBefore, 'защищающийся не пострадал');
  assert.equal(totalHp(b.actor('bystander')), byBefore - 4, 'посторонний получил 6 урона минус 2 брони головы');
  assert.equal(res.hpDamage, 4);
});

test('Свалить врага: огнестрел/осадное оружие, шок при ранении, лечение Первой помощью', () => {
  const roster = [
    { templateId: 'anathaim', uid: 'gunner', side: 'blue', pos: { x: 3.0, y: 5.0 }, controller: 'p1' },
    { templateId: 'eira', uid: 'medic', side: 'blue', pos: { x: 6.0, y: 6.0 }, controller: 'p2' },
    { templateId: 'ksenos', uid: 'target', side: 'red', pos: { x: 7.0, y: 5.0 }, controller: 'gm' },
  ];
  const b = custom(roster);
  const gunner = b.actor('gunner');
  gunner.weapons.push(makeWeapon('musket', 'musket', { styleId: 'hoplite', hands: ['rArm', 'lArm'] }));
  activate(b, 'gunner');
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'gunner', targetId: 'target', weaponUid: 'musket', defense: { type: 'none' } });
  const opt = b.getEffectOptions(ex).attacker.find((o) => o.id === 'toppleEnemy');
  assert.equal(opt.enabled, true, 'мушкет даёт «Свалить врага»');
  // Локация грудь (0.45 → d20=10), 2d6 = 2+2 = 4, броня груди 2 → 2 лёгкого урона; Выносливость цели 80 — провал.
  b.rng = seqRng([0.45, 0.3, 0.3, d100(80), d100(80), d100(80)]);
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'toppleEnemy' }] });
  const target = b.actor('target');
  assert.ok(res.hpDamage > 0);
  assert.equal(target.conditions.shock, true, 'цель в шоке');
  assert.equal(target.conditions.incapacitated, true, 'цель недееспособна');
  assert.equal(target.conditions.dead, false, 'Свалить врага не убивает');
  assert.ok(target.conditions.shockUntilRound > b.state.round);
  // Если цель проходит Выносливость — шока нет.
  // (отдельный бой, чтобы не возиться с уже оглушённой целью)
  const b2 = custom(roster);
  b2.actor('gunner').weapons.push(makeWeapon('musket', 'musket', { styleId: 'hoplite', hands: ['rArm', 'lArm'] }));
  activate(b2, 'gunner');
  b2.rng = dSeq(20);
  const ex2 = b2.attackRoll({ attackerId: 'gunner', targetId: 'target', weaponUid: 'musket', defense: { type: 'none' } });
  b2.rng = seqRng([0.45, 0.3, 0.3, d100(40), d100(40), d100(40)]); // Выносливость 40 — успех и выше броска атаки (20)
  const res2 = b2.applyExchange(ex2.id, { attacker: [{ id: 'toppleEnemy' }] });
  assert.equal(res2.hpDamage > 0, true);
  assert.equal(b2.actor('target').conditions.shock, undefined);
  // Первая помощь выводит из шока (Эйра рядом с Ксеносом: расстояние 1.41 м — подойдём).
  const medic = b.actor('medic');
  medic.pos = { x: 6.3, y: 5.5 };
  activate(b, 'medic');
  b.rng = dSeq(20);
  const aid = b.firstAidActive('target');
  assert.equal(aid.success, true);
  assert.equal(target.conditions.shock, false);
  assert.equal(target.conditions.incapacitated, false);
});

test('Нырнуть в укрытие: стрелок у препятствия после выстрела снова в укрытии', () => {
  const roster = [
    { templateId: 'eira', uid: 'archer', side: 'blue', pos: { x: 12.9, y: 4.5 }, controller: 'p1' },
    { templateId: 'ksenos', uid: 'target', side: 'red', pos: { x: 6.0, y: 4.5 }, controller: 'gm' },
  ];
  const b = custom(roster);
  const archer = b.actor('archer');
  assert.equal(b.takeCoverInfo('archer').enabled, true);
  activate(b, 'archer');
  b.rng = dSeq(20);
  const ex = b.attackRoll({ attackerId: 'archer', targetId: 'target', weaponUid: 'bow', defense: { type: 'none' } });
  const opt = b.getEffectOptions(ex).attacker.find((o) => o.id === 'diveCover');
  assert.equal(opt.enabled, true, 'стрелок вплотную к укрытию может нырнуть в него после выстрела');
  b.rng = seqRng([0.45, 0.99, 0.99, 0.99, 0.99]);
  const res = b.applyExchange(ex.id, { attacker: [{ id: 'diveCover' }] });
  assert.equal(archer.conditions.inCover.key, '13,4');
  assert.match(res.effects.join(' '), /Нырнуть в укрытие/);
  // Вдали от укрытия эффект недоступен.
  const b2 = fresh('bridge');
  activate(b2, 'eira');
  b2.actor('eira').pos = { x: 3.5, y: 2.5 };
  b2.rng = dSeq(20);
  const ex2 = b2.attackRoll({ attackerId: 'eira', targetId: 'centaurB', weaponUid: 'bow', defense: { type: 'none' } });
  const opt2 = b2.getEffectOptions(ex2).attacker.find((o) => o.id === 'diveCover');
  assert.equal(opt2.enabled, false);
});

test('Конный бой: посадка за 1 ОД, ограничение навыка Верховой ездой, локации d10+10, спешивание', () => {
  const b = fresh('duel');
  const a = activate(b, 'anathaim');
  b.actor('ksenos').pos = { x: 1.5, y: 9.0 };
  assert.ok(a.mount && a.mount.name === 'Боевой конь');
  assert.equal(b.mountInfo('anathaim').enabled, true);
  // Пеший: скорость 6, стиль 72.
  assert.equal(b.moveInfo('anathaim').speed, 6);
  assert.equal(b.styleFor(a, a.weapons[0]).value, 72);
  let r = b.mountActive();
  assert.equal(r.mounted, true);
  assert.equal(a.conditions.mounted, true);
  assert.equal(a.ap.current, 2, 'посадка в седло стоит 1 ОД');
  assert.equal(b.moveInfo('anathaim').speed, 12, 'верхний ход — скорость скакуна');
  const cap = b.styleFor(a, a.weapons.find((w) => w.uid === 'spear'));
  assert.equal(cap.value, 50, 'без черты «Конный бой» боевой навык ограничен Верховой ездой (50)');
  assert.equal(cap.ridingCapped, true);
  // Защитный стиль «Бой в строю» не даёт конного исключения; с чертой «Конный бой» — не ограничивает.
  a.styles[0].trait = 'Конный бой';
  assert.equal(b.styleFor(a, a.weapons.find((w) => w.uid === 'spear')).value, 72);
  a.styles[0].trait = 'Бой в строю';
  // Атака верхом по пешему: локация d10+10 (11–20), а не d20.
  activate(b, 'anathaim');
  a.pos = { x: 7.5, y: 5.5 };
  b.actor('ksenos').pos = { x: 8.5, y: 5.5 };
  b.rng = seqRng([d100(20), 0.0, 0.99, 0.99, 0.99, 0.99]);
  const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
  assert.ok(ex.attackerCheck.skill <= 50);
  const res = b.applyExchange(ex.id, {});
  assert.ok(res.hitLocation.roll >= 11 && res.hitLocation.roll <= 20, `локация верхом d10+10 = ${res.hitLocation.roll}`);
  // Спешивание.
  activate(b, 'anathaim');
  r = b.dismountActive();
  assert.equal(r.mounted, false);
  assert.equal(a.conditions.mounted, false);
  assert.equal(b.moveInfo('anathaim').speed, 6);
});

test('Бой двумя оружиями: правило размера второго оружия и Шквал по черте «Пан или пропал»', () => {
  const b = fresh('duel');
  const a = activate(b, 'anathaim');
  a.styles[0].trait = 'Пан или пропал';
  const dagger = makeWeapon('dagger', 'dagger', { styleId: 'hoplite', hands: ['lArm'] });
  a.weapons.push(dagger);
  a.pos = { x: 5.0, y: 5.0 };
  const k = b.actor('ksenos');
  k.pos = { x: 6.0, y: 5.0 };
  assert.ok(b._pairedPartners(a, 'sword').some((w) => w.uid === 'dagger'), 'короткий меч (1) + кинжал (0) — допустимая пара');
  // Два одинаковых не-Маленьких оружия не пара.
  const sword2 = makeWeapon('sword2', 'shortSword', { styleId: 'hoplite', hands: ['lArm'] });
  a.weapons.push(sword2);
  assert.equal(b._pairedPartners(a, 'sword').some((w) => w.uid === 'sword2'), false, 'второе оружие того же размера не подходит');
  a.weapons = a.weapons.filter((w) => w.uid !== 'sword2');
  b.rng = dSeq(20);
  let ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'sword', defense: { type: 'none' } });
  const flOpt = b.getEffectOptions(ex).attacker.find((o) => o.id === 'flurry');
  assert.equal(flOpt.enabled, true, 'с чертой «Пан или пропал» Шквал доступен паре оружия');
  // выбираем Шквал (без урона не важно) — для этого разрешим обмен с Шквалом.
  b.rng = seqRng([0.45, 0.99, 0.99, 0.99, 0.99, 0.99]);
  b.applyExchange(ex.id, { attacker: [{ id: 'flurry' }] });
  // Ход не завершён (flurryPending), можно бить вторым оружием.
  assert.equal(b.state.activeActor, 'anathaim');
  const flOpts = b.attackOptions('anathaim', 'ksenos');
  assert.ok(flOpts.some((o) => o.flurry && o.weaponUid === 'dagger' && o.targetPart === 'body'), 'вариант атаки кинжалом доступен в Шквале');
  assert.equal(flOpts.some((o) => o.flurry && o.weaponUid === 'sword' && o.targetPart === 'body'), false, 'то же оружие нельзя использовать дважды подряд');
  // Атака тем же оружием в Шквале запрещена.
  assert.throws(() => b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'sword', defense: { type: 'none' } }), /Шквал/);
  b.rng = dSeq(20);
  ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'dagger', defense: { type: 'none' } });
  assert.equal(ex.attackerCheck.tier, 'success', 'вторая атака вторым оружием разрешена');
  // Без черты Шквал парой недоступен.
  const b2 = fresh('duel');
  const a2 = activate(b2, 'anathaim');
  a2.weapons.push(makeWeapon('dagger', 'dagger', { styleId: 'hoplite', hands: ['lArm'] }));
  a2.pos = { x: 5.0, y: 5.0 };
  b2.actor('ksenos').pos = { x: 6.0, y: 5.0 };
  b2.rng = dSeq(20);
  const ex2 = b2.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'sword', defense: { type: 'none' } });
  assert.equal(b2.getEffectOptions(ex2).attacker.find((o) => o.id === 'flurry').enabled, false);
});

test('Колдовство: изменённые компоненты готовятся несколько ходов; ранение или движение прерывает каст', () => {
  const b = fresh('duel');
  const k = activate(b, 'ksenos');
  b.rng = dSeq(30);
  // range 2 + duration 1 = 3 очка формирования → 1 ход + 3 дополнительных = 4 действия.
  let r = b.castSorcery('sorceryResistDamage', { targetId: 'ksenos', shaping: { range: 2, duration: 1 } });
  assert.equal(r.casting, true);
  assert.equal(r.turnsLeft, 3);
  assert.equal(k.conditions.casting.turnsLeft, 3);
  assert.equal(k.mp.current, 12, 'MP списываются в последний ход');
  assert.equal(k.ap.current, 2);
  assert.equal(b._spellArmor(k), 0);
  // Нельзя параллельно творить другое заклинание.
  activate(b, 'ksenos');
  assert.throws(() => b.castMysticTalent('mysticStyle'), /уже занят сотворением/);
  // Продолжаем: 3 → 2 (промежуточный ход), деньги не тратятся.
  r = b.continueCastingActive();
  assert.equal(r.continued, true);
  assert.equal(r.turnsLeft, 2);
  assert.equal(k.mp.current, 12);
  // Второй промежуточный: 2 → 1.
  activate(b, 'ksenos');
  r = b.continueCastingActive();
  assert.equal(r.turnsLeft, 1);
  assert.equal(b._spellArmor(k), 0);
  // Последний ход — бросок Призывания и эффект.
  activate(b, 'ksenos');
  r = b.continueCastingActive();
  assert.equal(r.success, true);
  assert.equal(r.cost, 4, '1 MP + 3 очка формирования');
  assert.equal(k.mp.current, 8);
  assert.equal(b._spellArmor(k), 5);
  assert.equal(k.conditions.casting, null);
  // Прерывание ранением: Анатайм бьёт Ксеноса, пока тот готовит чары.
  const b2 = fresh('duel');
  const k2 = activate(b2, 'ksenos');
  b2.rng = dSeq(30);
  b2.castSorcery('sorceryResistDamage', { targetId: 'ksenos', shaping: { range: 1 } });
  assert.ok(k2.conditions.casting);
  const a2 = activate(b2, 'anathaim');
  a2.pos = { x: 5.5, y: 5.5 };
  k2.pos = { x: 6.5, y: 5.5 };
  b2.rng = dSeq(20);
  const ex = b2.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
  b2.rng = seqRng([0.45, 0.99, 0.99, 0.99, 0.99]); // грудь; 1d8+1=9, DM−2=7; броня 2 → 5 урона
  const res = b2.applyExchange(ex.id, {});
  assert.ok(res.hpDamage > 0);
  assert.equal(k2.conditions.casting, null, 'ранение портит заклинание');
  assert.equal(res.spellDisrupted, 'Сопротивление урону');
  assert.equal(k2.mp.current, 12, 'за сорванный каст MP не списаны');
  // Движение тоже прерывает подготовку.
  const b3 = fresh('duel');
  const k3 = activate(b3, 'ksenos');
  b3.actor('anathaim').pos = { x: 2.0, y: 8.0 };
  b3.rng = dSeq(30);
  b3.castSorcery('sorceryResistDamage', { targetId: 'ksenos', shaping: { range: 1 } });
  activate(b3, 'ksenos');
  assert.equal(b3.moveActiveTo(5.6, 5.5).ok, true);
  assert.equal(k3.conditions.casting, null);
});

test('Длительность магии, рассеяние чужого эффекта и расходы', () => {
  const b = fresh('bridge');
  const v = b.actor('varron');
  activate(b, 'varron');
  b.rng = dSeq(20);
  assert.equal(b.castMiracle('miracleShield', {}).success, true);
  const shieldEff = v.magic.effects.find((e) => e.spellId === 'miracleShield');
  assert.equal(shieldEff.expiresRound, b.state.round + 5 * 12, 'Щит действует Интенсивность минут (Преданность 50 → 5 × 12 раундов), а не POW');
  // Истечение срока в начале раунда.
  shieldEff.expiresRound = b.state.round;
  b._beginRound();
  assert.equal(v.magic.effects.some((e) => e.spellId === 'miracleShield'), false);
  assert.equal(b._spellArmor(v), 0);
  // Рассеяние чужого эффекта: Эйра (синий союзник) против Варрона.
  const b2 = fresh('bridge');
  const v2 = b2.actor('varron');
  const e = b2.actor('eira');
  activate(b2, 'varron');
  b2.rng = dSeq(20);
  b2.castMiracle('miracleShield', {});
  const eff = v2.magic.effects.find((x) => x.spellId === 'miracleShield');
  assert.equal(b2._spellArmor(v2), 5);
  activate(b2, 'eira');
  b2.rng = seqRng([d100(10), d100(80)]); // 10 — успех Эйры (55), 80 — провал Варрона
  const disp = b2.dispelMagic(eff.id);
  assert.equal(disp.success, true);
  assert.equal(b2._spellArmor(v2), 0);
  assert.equal(e.ap.current, 2, 'рассеяние стоит 1 ОД');
  assert.equal(v2.magic.effects.length, 0);
  // Неудачное рассеяние: эффект остаётся.
  const b3 = fresh('bridge');
  const v3 = b3.actor('varron');
  activate(b3, 'varron');
  b3.rng = dSeq(20);
  b3.castMiracle('miracleShield', {});
  const eff3 = v3.magic.effects[0];
  activate(b3, 'eira');
  b3.rng = seqRng([d100(80), d100(10)]);
  const disp3 = b3.dispelMagic(eff3.id);
  assert.equal(disp3.success, false);
  assert.equal(b3._spellArmor(v3), 5);
  // Свой эффект рассеивать действием нельзя — только снимать свободно.
  activate(b3, 'varron');
  b3.rng = () => 0.5;
  assert.throws(() => b3.dispelMagic(eff3.id), /снять свободным действием/);
});
