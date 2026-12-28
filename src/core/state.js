// Состояние боя: версия схемы, миграции и единый нормализатор сохранённых акторов.
// fromActors/restoreBattle используют STATE_VERSION и prepareSavedState; makeCombatant — CONDITION_DEFAULTS.
import { normalizeMagic, devotionReserveMax } from '../data/magic.js';
import { getMount } from '../data/mounts.js';
import { makeUnarmedWeapon } from '../data/weapons.js';

export const STATE_VERSION = 3;

/** Полный набор условий бойца со значениями по умолчанию (единый источник для новых бойцов и старых сохранений). */
export const CONDITION_DEFAULTS = Object.freeze({
  dead: false, unconscious: false, incapacitated: false, prone: false, surrendered: false, fled: false,
  bleeding: false, dying: null, stabilized: false, lastWound: null,
  stunnedLimbs: {}, disabledLimbs: {},
  blockAttackTurns: 0, blockCastTurns: 0, blockRangedTurns: 0, blindedTurns: 0, rootedTurns: 0, braced: false,
  grappledBy: null, grappling: null, entangled: null,
  outmaneuveredBy: null, outmaneuveredRound: 0, riposte: null,
  scars: [],
  surprised: false, surpriseUsed: false, noOffenseRound: 0,
  mounted: false, crouching: false, inCover: null, casting: null, counters: [],
});

/**
 * Миграции состояния по одной версии: ключ — версия, из которой мигрируем.
 * Новая версия состояния = новая запись здесь + обновление STATE_VERSION.
 */
export const STATE_MIGRATIONS = Object.freeze({
  1: (state) => {
    // v1 → v2: координаты из старых клеток переведены в метры со сдвигом на полклетки.
    for (const actor of state.actors) actor.pos = { x: (actor.pos?.x ?? 0) + 0.5, y: (actor.pos?.y ?? 0) + 0.5 };
  },
  2: (state) => {
    // v2 → v3: структурных изменений нет; версия фиксирует единый нормализатор условий и магии.
    void state;
  },
});

/** Применяет все миграции к сырому состоянию (plain object). Возвращает новый объект. */
export function migrateState(raw) {
  const copy = structuredClone(raw);
  let version = Number(copy.version) || 1;
  const seen = [];
  while (version < STATE_VERSION) {
    const migrate = STATE_MIGRATIONS[version];
    if (!migrate) throw new Error(`Нет миграции сохранения с версии ${version}.`);
    migrate(copy);
    seen.push(version);
    version += 1;
    copy.version = version;
  }
  return { state: copy, migratedFrom: seen.length ? seen[0] : null };
}

/** Нормализует поле conditions, не теряя уже сохранённые данные. */
export function normalizeConditions(c) {
  for (const [k, v] of Object.entries(CONDITION_DEFAULTS)) {
    if (c[k] === undefined) c[k] = typeof v === 'object' && v !== null ? structuredClone(v) : v;
  }
  return c;
}

/** Приводит сохранённого актора к актуальной форме (условия, магия, оружие, скакун). */
export function normalizeSavedActor(actor) {
  actor.conditions = normalizeConditions(actor.conditions ?? (actor.conditions = {}));
  actor.skills = actor.skills ?? {};
  if (actor.turnStart === undefined) actor.turnStart = null;
  if (actor.riding === undefined) actor.riding = Number(actor.skills?.riding) || 0;
  if (actor.mountId === undefined) actor.mountId = null;
  if (actor.mount === undefined) actor.mount = actor.mountId && getMount(actor.mountId) ? structuredClone(getMount(actor.mountId)) : null;
  if (actor.mount && !Number.isFinite(actor.mount.hp)) actor.mount.hp = actor.mount.hp?.max ?? actor.mount.maxHp ?? 0;
  normalizeMagic(actor);
  if (!actor.magic.devotionReserve || actor.magic.devotionReserve.max === undefined) {
    const reserve = devotionReserveMax(actor.stats?.pow ?? 0, actor.magic.theismRank);
    actor.magic.devotionReserve = { current: reserve, max: reserve };
  }
  if (actor.magic.devotionReserve.current === undefined) actor.magic.devotionReserve.current = actor.magic.devotionReserve.max;
  if (actor.magic.devotionReserve.max === undefined) actor.magic.devotionReserve.max = actor.magic.devotionReserve.current;
  for (const w of actor.weapons ?? []) {
    if (w.reloadBonus === undefined) w.reloadBonus = 0;
    if (w.grabbedBy === undefined) w.grabbedBy = null;
    if (w.embeddedIn === undefined) w.embeddedIn = null;
    if (w.entanglingTarget === undefined) w.entanglingTarget = null;
  }
  if (!(actor.weapons ?? []).some((w) => w.fallbackUnarmed || w.unarmed)) {
    actor.weapons = actor.weapons ?? [];
    actor.weapons.push(makeUnarmedWeapon());
  }
  return actor;
}

/** Полная подготовка сохранения боя к восстановлению. */
export function prepareSavedState(raw) {
  if (!raw || !Array.isArray(raw.actors)) throw new Error('Некорректное сохранение боя.');
  const { state: copy } = migrateState(raw);
  copy.pendingExchange = null;
  copy.flurry = copy.flurry ?? null;
  copy.pendingRiposte = copy.pendingRiposte ?? null;
  copy.riposteSeq = copy.riposteSeq ?? 0;
  for (const actor of copy.actors) normalizeSavedActor(actor);
  copy.version = STATE_VERSION;
  return copy;
}
