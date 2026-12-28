import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattleFromScenario, restoreBattle } from '../src/core/battle.js';
import { STATE_VERSION, STATE_MIGRATIONS, migrateState, prepareSavedState, CONDITION_DEFAULTS } from '../src/core/state.js';

test('Миграции состояния: v1→v3, v2→v3, актуальная версия и восстановление старых сохранений', () => {
  const fresh = createBattleFromScenario('duel', { rng: () => 0.5 });
  const current = fresh.exportState();
  assert.equal(current.version, STATE_VERSION);
  assert.equal(migrateState(current).migratedFrom, null, 'актуальное состояние не должно мигрировать');

  // v2 → v3: структурных изменений нет, но недостающие поля условий восстанавливаются нормализатором.
  const v2 = structuredClone(current);
  v2.version = 2;
  delete v2.actors[0].conditions.blockCastTurns;
  delete v2.actors[0].conditions.lastWound;
  const m2 = migrateState(v2);
  assert.equal(m2.state.version, STATE_VERSION);
  assert.equal(m2.migratedFrom, 2);
  assert.equal(m2.state.actors[0].pos.x, current.actors[0].pos.x, 'миграция v2 не должна сдвигать координаты');
  const restored2 = restoreBattle(v2, () => 0.5);
  assert.equal(restored2.state.version, STATE_VERSION);
  assert.equal(restored2.actor('anathaim').conditions.blockCastTurns, 0);
  assert.equal(restored2.actor('anathaim').conditions.lastWound, null);
  assert.equal(restored2.actor('anathaim').conditions.casting, null);

  // v1 → v3: старые координаты в целых клетках сдвигаются на полклетки, затем применяются остальные миграции.
  const v1 = structuredClone(current);
  v1.version = 1;
  for (const a of v1.actors) a.pos = { x: Math.round(a.pos.x - 0.5), y: Math.round(a.pos.y - 0.5) };
  const m1 = migrateState(v1);
  assert.equal(m1.migratedFrom, 1);
  assert.equal(m1.state.version, STATE_VERSION);
  const restored1 = restoreBattle(v1, () => 0.5);
  assert.deepEqual(restored1.actor('anathaim').pos, fresh.actor('anathaim').pos);
  assert.deepEqual(restored1.actor('ksenos').pos, fresh.actor('ksenos').pos);

  // Реестр миграций покрывает все версии до текущей без пропусков.
  for (let v = 1; v < STATE_VERSION; v++) assert.equal(typeof STATE_MIGRATIONS[v], 'function', `нет миграции с версии ${v}`);
  assert.equal(typeof CONDITION_DEFAULTS.blockCastTurns, 'number');
  assert.equal(typeof CONDITION_DEFAULTS.stunnedLimbs, 'object');
  assert.throws(() => prepareSavedState({ actors: 'нет' }), /Некорректное сохранение/);
});
