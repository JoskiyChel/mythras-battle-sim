// Общие детерминированные хелперы для unit-тестов.
import { createBattleFromScenario } from '../src/core/battle.js';

/** RNG, последовательно возвращающий заданные значения (последнее повторяется). */
export function seqRng(values) {
  let i = 0;
  const rng = () => values[Math.min(i++, values.length - 1)];
  rng.calls = () => i;
  return rng;
}

/** rng(), дающий ровно заданный результат d100: roll = floor(r*100)+1. */
export const d100 = (roll) => Math.max(0, Math.min(0.999999, (roll - 1) / 100 + 0.0001));
export const dSeq = (...rolls) => seqRng(rolls.map(d100));

export const fresh = (scenario = 'duel', rng = () => 0.5) => createBattleFromScenario(scenario, { rng });

/** Делает бойца активным и выдаёт ему ОД для тестового действия. */
export function activate(b, uid, ap = 3) {
  b.state.activeActor = uid;
  b.state.finished = false;
  const a = b.actor(uid);
  a.ap.current = ap;
  a.actedThisCycle = false;
  return a;
}

export const totalHp = (a) => Object.values(a.hp).reduce((s, v) => s + v, 0);
