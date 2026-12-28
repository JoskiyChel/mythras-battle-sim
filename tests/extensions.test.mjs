import test from 'node:test';
import assert from 'node:assert/strict';
import { registerEffect, unregisterEffect, getEffectExtension, getEffectExtensions } from '../src/core/combat/effects.js';
import { registerSpellExtension, unregisterSpellExtension, getSpellExtension } from '../src/core/magic/registry.js';
import { MAGIC_DERIVED_MODIFIERS } from '../src/core/magic/derived.js';
import { fresh, dSeq, activate } from './helpers.mjs';

test('Реестр спецэффектов: расширение появляется в опциях и проходит onSelect → modifyDamage → onFinish', () => {
  const calls = [];
  registerEffect({
    id: 'testBandage', name: 'Тестовая перевязка', side: 'attacker', desc: 'Эффект из реестра расширений.',
    available: (ctx) => ctx.attSuccess,
    reason: () => 'Нужна успешная атака',
    onSelect: () => calls.push('select'),
    modifyDamage: (ctx) => { calls.push('damage'); ctx.hpDamage = Math.max(0, ctx.hpDamage - 1); ctx.notes.push('Тестовая перевязка: −1 урон'); },
    onFinish: () => calls.push('finish'),
  });
  try {
    const b = fresh('duel', dSeq(1));
    activate(b, 'anathaim');
    b.rng = dSeq(1);
    const ex = b.attackRoll({ attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', defense: { type: 'none' } });
    const options = b.getEffectOptions(ex);
    const opt = options.attacker.find((o) => o.id === 'testBandage');
    assert.ok(opt, 'зарегистрированный эффект должен попасть в список опций');
    assert.equal(opt.enabled, true);
    assert.equal(opt.name, 'Тестовая перевязка');
    assert.equal(opt.desc, 'Эффект из реестра расширений.');
    assert.equal(opt.group, 'offense');
    b.rng = dSeq(50, 50, 50, 50, 50, 50);
    const res = b.applyExchange(ex.id, { attacker: [{ id: 'testBandage' }], defender: [] });
    assert.deepEqual(calls, ['select', 'damage', 'finish']);
    assert.ok(res.damage.notes.some((n) => n.includes('Тестовая перевязка: −1 урон')));
    assert.equal(getEffectExtension('testBandage').id, 'testBandage');
    assert.throws(() => registerEffect({ id: 'testBandage', name: 'Дубль', side: 'attacker', available: () => true }), /уже зарегистрирован/);
  } finally {
    unregisterEffect('testBandage');
  }
  assert.equal(getEffectExtension('testBandage'), null);
  assert.deepEqual(getEffectExtensions(), []);
});

test('Реестр заклинаний: расширение перехватывает каст, получает общие проверки и завершает ход', () => {
  let executed = false;
  registerSpellExtension({
    id: 'folkWard', school: 'folk', input: { target: 'self' },
    execute(ctx) {
      executed = true;
      assert.equal(ctx.actor.uid, 'anathaim');
      assert.equal(ctx.spell.id, 'folkWard');
      ctx.log({ type: 'magic', tone: 'gold', title: 'Тестовое заклинание', text: 'ok' });
      ctx.finish();
      return { success: true, text: 'Тестовое расширение сработало', cost: 0 };
    },
  });
  registerSpellExtension({ id: 'testUnknownSpell', school: 'theism', execute: () => ({ success: true, text: 'x' }) });
  try {
    const b = fresh('duel', () => 0.5);
    const a = activate(b, 'anathaim');
    const res = b.castFolkSpell('folkWard', {});
    assert.equal(executed, true);
    assert.equal(res.text, 'Тестовое расширение сработало');
    assert.equal(res.spell, 'Защита');
    assert.equal(a.ap.current, 2, 'общий путь каста тратит 1 ОД');
    assert.ok(getSpellExtension('folkWard'));
    // Расширение всё равно должно быть известно бойцу по каталогу.
    assert.throws(() => b.castMiracle('testUnknownSpell', {}), /Неизвестное заклинание/);
    // Неактивный боец не может кастовать через реестр.
    b.state.activeActor = 'ksenos';
    assert.throws(() => b.castFolkSpell('folkWard', { actorId: 'anathaim' }), /ход/);
  } finally {
    unregisterSpellExtension('folkWard');
    unregisterSpellExtension('testUnknownSpell');
  }
  assert.equal(getSpellExtension('folkWard'), null);
});

test('Реестр производных модификаторов магии: каждая запись применяется к базовым значениям', () => {
  for (const [key, def] of Object.entries(MAGIC_DERIVED_MODIFIERS)) {
    assert.equal(typeof def.apply, 'function', `${key}: нужен apply(target, value, ctx)`);
    assert.ok(def.label, `${key}: нужна метка`);
  }
  assert.deepEqual(Object.keys(MAGIC_DERIVED_MODIFIERS).sort(), ['dmSteps', 'evadeMul', 'speed', 'styleMul']);
  const target = { styles: [{ id: 's1', value: 60 }], skills: { evade: 40 }, moveBase: 6, dm: { formula: '0', label: '0' } };
  const ctx = { baseStyle: (id) => (id === 's1' ? 60 : undefined), baseEvade: 40, baseMove: 6, baseDm: { formula: '0', label: '0' } };
  MAGIC_DERIVED_MODIFIERS.styleMul.apply(target, 1.5, ctx);
  MAGIC_DERIVED_MODIFIERS.evadeMul.apply(target, 1.5, ctx);
  MAGIC_DERIVED_MODIFIERS.speed.apply(target, 2, ctx);
  MAGIC_DERIVED_MODIFIERS.dmSteps.apply(target, 1, ctx);
  assert.equal(target.styles[0].value, 90);
  assert.equal(target.skills.evade, 60);
  assert.equal(target.moveBase, 8);
  assert.equal(target.dm.formula, '+1d2');
});
