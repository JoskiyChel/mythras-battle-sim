import {
  actionPoints,
  armorInitiativePenalty,
  damageModifier,
  encumbranceLevel,
  healingRate,
  humanHitPoints,
  initiativeBonus,
  luckPoints,
} from '../core/rules.js';
import { ANATOMY } from './anatomy.js';
import { makeUnarmedWeapon, makeWeapon, WEAPONS } from './weapons.js';
import { defaultMagicState, devotionReserveMax, normalizeMagic } from './magic.js';
import { getMount } from './mounts.js';

function armorSet(defaultSpec, overrides = {}) {
  const out = {};
  for (const key of ['rLeg', 'lLeg', 'abdomen', 'chest', 'rArm', 'lArm', 'head']) {
    const spec = overrides[key] ?? defaultSpec;
    out[key] = { ap: spec.ap, maxAp: spec.ap, enc: spec.enc ?? 1, maxEnc: spec.enc ?? 1, natural: Boolean(spec.natural) };
  }
  return out;
}

function customArmor(entries) {
  const out = {};
  for (const [key, spec] of Object.entries(entries)) {
    out[key] = { ap: spec.ap, maxAp: spec.ap, enc: spec.enc ?? 0, maxEnc: spec.enc ?? 0, natural: Boolean(spec.natural) };
  }
  return out;
}

const blurbTutorial =
  'Молодая меэрская воительница. Дисциплинированная гоплитская школа, копьё и большой щит.';
const blurbVarron =
  'Ветеран пограничных легионов. Неспешен, но за скутумом и длинным мечом стоит как стена.';
const blurbEira =
  'Охотница из северных рощ. Длинный лук бьёт издалека, кинжал выручает вплотную.';
const blurbKsenos =
  'Надменный аристократ и мастер рапиры. Живёт за счёт скорости, точного укола и баклера.';

export const BUILTIN_ROSTER = Object.freeze({
  anathaim: {
    id: 'anathaim',
    name: 'Анатайм',
    fullName: 'Анатайм из Меэроса',
    epithet: 'Гоплит-застрельщик',
    kind: 'human',
    camp: 'hero',
    role: 'Щит и копьё',
    art: 'assets/tokens/anathaim.svg',
    accent: '#c98d4b',
    blurb: blurbTutorial,
    stats: { str: 12, con: 13, siz: 10, dex: 16, int: 14, pow: 12, cha: 11 },
    moveBase: 6,
    mountId: 'warhorse', riding: 50,
    magic: { skills: { folk: 45 }, spells: { folk: ['folkSharp', 'folkWard', 'folkHeal'] } },
    anatomy: 'human',
    armor: armorSet({ ap: 1, enc: 1 }, {
      abdomen: { ap: 4, enc: 3 }, chest: { ap: 4, enc: 3 }, head: { ap: 4, enc: 3 },
    }),
    styles: [{ id: 'hoplite', name: 'Меэрская пехота', value: 72, trait: 'Бой в строю' }],
    skills: { athletics: 50, brawn: 42, endurance: 54, evade: 44, willpower: 46, perception: 46, firstAid: 52 },
    weapons: [
      { uid: 'spear', weaponId: 'shortSpear', styleId: 'hoplite', hands: ['rArm'] },
      { uid: 'shield', weaponId: 'hopliteShield', styleId: 'hoplite', hands: ['lArm'] },
      { uid: 'sword', weaponId: 'shortSword', styleId: 'hoplite', hands: ['rArm'] },
    ],
    defaultSide: 'blue',
    defaultController: 'p1',
    power: 5,
  },
  varron: {
    id: 'varron',
    name: 'Варрон',
    fullName: 'Варрон по прозвищу «Стена»',
    epithet: 'Ветеран легионов',
    kind: 'human',
    camp: 'hero',
    role: 'Тяжёлая пехота',
    art: 'assets/tokens/varron.svg',
    accent: '#b9563f',
    blurb: blurbVarron,
    stats: { str: 15, con: 14, siz: 14, dex: 13, int: 12, pow: 13, cha: 10 },
    moveBase: 6,
    magic: { skills: { devotion: 55, exhortation: 55 }, theismRank: 'priest', spells: { theism: ['miracleHealWound', 'miracleLightning', 'miracleShield', 'miracleTrueshot', 'miracleSpiritBlock'] } },
    anatomy: 'human',
    armor: armorSet({ ap: 3, enc: 1 }, {
      chest: { ap: 5, enc: 3 }, abdomen: { ap: 5, enc: 3 }, head: { ap: 4, enc: 2 },
      rArm: { ap: 3, enc: 1 }, lArm: { ap: 3, enc: 1 }, rLeg: { ap: 3, enc: 1 }, lLeg: { ap: 3, enc: 1 },
    }),
    styles: [{ id: 'phalanx', name: 'Стена щитов', value: 78, trait: 'Защитный склад ума' }],
    skills: { athletics: 44, brawn: 58, endurance: 62, evade: 34, willpower: 52, perception: 44, firstAid: 40 },
    weapons: [
      { uid: 'sword', weaponId: 'longSword', styleId: 'phalanx', hands: ['rArm'] },
      { uid: 'shield', weaponId: 'scutum', styleId: 'phalanx', hands: ['lArm'] },
    ],
    defaultSide: 'blue',
    defaultController: 'p2',
    power: 5,
  },
  eira: {
    id: 'eira',
    name: 'Эйра',
    fullName: 'Эйра Тонкий Лук',
    epithet: 'Охотница',
    kind: 'human',
    camp: 'hero',
    role: 'Стрелок',
    art: 'assets/tokens/eira.svg',
    accent: '#6a9270',
    blurb: blurbEira,
    stats: { str: 10, con: 12, siz: 11, dex: 17, int: 13, pow: 11, cha: 12 },
    moveBase: 6,
    mountId: 'rounsey', riding: 45,
    magic: {
      skills: { folk: 55, trance: 45, binding: 55 },
      spells: {
        folk: ['folkSharp', 'folkFireblade', 'folkFirearrow', 'folkHeal', 'folkWard'],
        spirits: ['nature_stag', 'healer_herb', 'fetch_wolf', 'ancestor_sage'],
      },
    },
    anatomy: 'human',
    armor: armorSet({ ap: 2, enc: 1 }),
    styles: [{ id: 'marksman', name: 'Мастер-лучник', value: 76, trait: 'Меткий стрелок' }],
    skills: { athletics: 48, brawn: 30, endurance: 50, evade: 56, willpower: 44, perception: 54, firstAid: 46 },
    weapons: [
      { uid: 'bow', weaponId: 'longbow', styleId: 'marksman', hands: ['rArm', 'lArm'] },
      { uid: 'dagger', weaponId: 'dagger', styleId: 'marksman', hands: ['rArm'] },
    ],
    defaultSide: 'blue',
    defaultController: 'p3',
    power: 4,
  },
  ksenos: {
    id: 'ksenos',
    name: 'Ксенос',
    fullName: 'Ксенос из дома Валериев',
    epithet: 'Аристократ-дуэлянт',
    kind: 'human',
    camp: 'rival',
    role: 'Мастер клинка',
    art: 'assets/tokens/ksenos.svg',
    accent: '#8f4055',
    blurb: blurbKsenos,
    stats: { str: 12, con: 12, siz: 12, dex: 17, int: 13, pow: 12, cha: 14 },
    moveBase: 6,
    magic: {
      skills: { mysticism: 65, meditation: 55, invocation: 55, shaping: 50 },
      spells: {
        mysticism: ['mysticStyle', 'mysticDamage', 'mysticSpeed', 'mysticArrows', 'mysticPain'],
        sorcery: ['sorceryResistDamage', 'sorceryBoostDamage', 'sorceryBypassArmor', 'sorceryAccelerate', 'sorcerySlow'],
      },
    },
    anatomy: 'human',
    armor: armorSet({ ap: 2, enc: 1 }, { head: { ap: 4, enc: 1 } }),
    styles: [{ id: 'duelist', name: 'Школа тонкого клинка', value: 74, trait: 'Отличная работа ног' }],
    skills: { athletics: 45, brawn: 36, endurance: 48, evade: 52, willpower: 48, perception: 48, firstAid: 32 },
    weapons: [
      { uid: 'rapier', weaponId: 'rapier', styleId: 'duelist', hands: ['rArm'] },
      { uid: 'buckler', weaponId: 'buckler', styleId: 'duelist', hands: ['lArm'] },
    ],
    defaultSide: 'red',
    defaultController: 'gm',
    power: 5,
  },
  wolf: {
    id: 'wolf',
    name: 'Волк',
    fullName: 'Серый волк',
    epithet: 'Стайный хищник',
    kind: 'creature',
    camp: 'beast',
    role: 'Быстрый хищник',
    art: 'assets/tokens/wolf.svg',
    accent: '#6d8c92',
    blurb: 'Голодный волк леса. Бьёт быстро, но хрупок: один точный удар может решить исход.',
    stats: { str: 8, con: 11, siz: 8, dex: 11, int: 13, pow: 7, cha: 6 },
    moveBase: 8,
    anatomy: 'wolf',
    armor: customArmor({
      rLeg: { ap: 1, natural: true }, lLeg: { ap: 1, natural: true }, rear: { ap: 1, natural: true },
      front: { ap: 1, natural: true }, rFore: { ap: 1, natural: true }, lFore: { ap: 1, natural: true }, head: { ap: 1, natural: true },
    }),
    hp: { rLeg: 4, lLeg: 4, rear: 5, front: 6, rFore: 4, lFore: 4, head: 4 },
    styles: [{ id: 'pack', name: 'Стайный хищник', value: 59, trait: '' }],
    skills: { athletics: 59, brawn: 36, endurance: 62, evade: 52, willpower: 44, perception: 60, firstAid: 10 },
    weapons: [{ uid: 'bite', weaponId: 'wolfBite', styleId: 'pack', hands: [] }],
    defaultSide: 'red',
    defaultController: 'gm',
    power: 3,
  },
  bear: {
    id: 'bear',
    name: 'Медведь',
    fullName: 'Старый бурый медведь',
    epithet: 'Хозяин чащи',
    kind: 'creature',
    camp: 'beast',
    role: 'Колосс',
    art: 'assets/tokens/bear.svg',
    accent: '#a56a3f',
    blurb: 'Рёв, когти и толстая шкура. Опасен даже для вооружённого отряда; держите дистанцию и не давайте окружить.',
    stats: { str: 25, con: 13, siz: 34, dex: 13, int: 13, pow: 7, cha: 8 },
    moveBase: 8,
    anatomy: 'bear',
    armor: customArmor({
      rLeg: { ap: 3, natural: true }, lLeg: { ap: 3, natural: true }, rear: { ap: 3, natural: true }, front: { ap: 3, natural: true },
      rFore: { ap: 3, natural: true }, lFore: { ap: 3, natural: true }, head: { ap: 3, natural: true },
    }),
    hp: { rLeg: 10, lLeg: 10, rear: 11, front: 12, rFore: 10, lFore: 10, head: 10 },
    styles: [{ id: 'maul', name: 'Медвежья ярость', value: 78, trait: '' }],
    skills: { athletics: 68, brawn: 79, endurance: 66, evade: 46, willpower: 44, perception: 60, firstAid: 5 },
    weapons: [
      { uid: 'claw', weaponId: 'bearClaw', styleId: 'maul', hands: [] },
      { uid: 'bite', weaponId: 'bearBite', styleId: 'maul', hands: [] },
    ],
    defaultSide: 'red',
    defaultController: 'gm',
    power: 9,
  },
  centaur: {
    id: 'centaur',
    name: 'Кентавр',
    fullName: 'Кентавр-налётчик',
    epithet: 'Воин табуна',
    kind: 'creature',
    camp: 'beast',
    role: 'Конный стрелок и копейщик',
    art: 'assets/tokens/centaur.svg',
    accent: '#83934f',
    blurb: 'Быстрый, гордый и опасный на средней дистанции. Может быть и копейщиком с пелтой, и лучником.',
    stats: { str: 17, con: 11, siz: 29, dex: 11, int: 13, pow: 16, cha: 11 },
    moveBase: 12,
    magic: { skills: { trance: 45, binding: 45 }, spells: { spirits: ['nature_stag', 'fetch_wolf', 'nature_grove', 'predator_lynx'] } },
    anatomy: 'centaur',
    armor: customArmor({
      rLeg: { ap: 1, natural: true }, lLeg: { ap: 1, natural: true }, rear: { ap: 1, natural: true }, front: { ap: 1, natural: true },
      rFore: { ap: 1, natural: true }, lFore: { ap: 1, natural: true }, chest: { ap: 0 }, rArm: { ap: 0 }, lArm: { ap: 0 }, head: { ap: 0 },
    }),
    hp: { rLeg: 8, lLeg: 8, rear: 9, front: 10, rFore: 8, lFore: 8, chest: 7, rArm: 4, lArm: 4, head: 5 },
    styles: [{ id: 'raider', name: 'Воин-кентавр', value: 68, trait: '' }],
    skills: { athletics: 58, brawn: 70, endurance: 52, evade: 62, willpower: 62, perception: 49, firstAid: 40 },
    weapons: [
      { uid: 'spear', weaponId: 'shortSpear', styleId: 'raider', hands: ['rArm'] },
      { uid: 'shield', weaponId: 'pelta', styleId: 'raider', hands: ['lArm'] },
      { uid: 'bow', weaponId: 'shortBow', styleId: 'raider', hands: ['rArm', 'lArm'] },
    ],
    defaultSide: 'red',
    defaultController: 'gm',
    power: 6,
  },
  ogre: {
    id: 'ogre',
    name: 'Огр',
    fullName: 'Голодный огр',
    epithet: 'Громила с дубиной',
    kind: 'creature',
    camp: 'beast',
    role: 'Тяжёлый боец',
    art: 'assets/tokens/ogre.svg',
    accent: '#9a7a55',
    blurb: 'Медлительный, но чудовищно сильный. Каждый его удар способен сломать кость или щит.',
    stats: { str: 19, con: 16, siz: 25, dex: 11, int: 10, pow: 11, cha: 7 },
    moveBase: 8,
    anatomy: 'human',
    armor: armorSet({ ap: 2, enc: 2 }),
    styles: [{ id: 'smash', name: 'Большие бьющие штуки', value: 70, trait: '' }],
    skills: { athletics: 50, brawn: 84, endurance: 62, evade: 42, willpower: 42, perception: 38, firstAid: 15 },
    weapons: [{ uid: 'club', weaponId: 'ogreClub', styleId: 'smash', hands: ['rArm', 'lArm'] }],
    defaultSide: 'red',
    defaultController: 'gm',
    power: 8,
  },
  zombie: {
    id: 'zombie',
    name: 'Зомби',
    fullName: 'Восставший мертвец',
    epithet: 'Нежить',
    kind: 'creature',
    camp: 'beast',
    role: 'Неутомимый враг',
    art: 'assets/tokens/zombie.svg',
    accent: '#7f7b90',
    blurb: 'Не чувствует боли и усталости. Серьёзные раны его не останавливают — нужно добить или сокрушить жизненно важную локацию.',
    stats: { str: 9, con: 9, siz: 11, dex: 9, int: 11, pow: 9, cha: 9 },
    moveBase: 6,
    anatomy: 'human',
    armor: armorSet({ ap: 0, enc: 0 }),
    styles: [{ id: 'hunger', name: 'Голодные руки', value: 58, trait: '' }],
    skills: { athletics: 38, brawn: 40, endurance: 58, evade: 38, willpower: 48, perception: 40, firstAid: 5 },
    weapons: [{ uid: 'fists', weaponId: 'zombieFist', styleId: 'hunger', hands: [] }],
    flags: { undead: true },
    defaultSide: 'red',
    defaultController: 'gm',
    power: 2,
  },
});

export const ROSTER = BUILTIN_ROSTER;
export const ROSTER_LIST = Object.values(BUILTIN_ROSTER);

// ─────────────────────────── Пользовательские шаблоны ───────────────────────────
const CUSTOM_KEY = 'mythras-blades-custom-templates-v1';
let customTemplates = {};

function validCustomTemplate(t) {
  return Boolean(t && typeof t === 'object' && /^custom-/.test(String(t.id || '')) && typeof t.name === 'string' && t.stats && t.styles && Array.isArray(t.weapons));
}

function loadCustomTemplates() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return {};
    const out = {};
    for (const [id, tpl] of Object.entries(data)) {
      if (validCustomTemplate(tpl)) out[id] = tpl;
    }
    return out;
  } catch {
    return {};
  }
}

customTemplates = loadCustomTemplates();

function persistCustomTemplates() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_KEY, JSON.stringify(customTemplates));
      if (localStorage.getItem(CUSTOM_KEY) === null) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function reloadCustomTemplates() {
  customTemplates = loadCustomTemplates();
}

/** Все доступные шаблоны: встроенные + созданные в редакторе. */
export function getAllTemplates() {
  return { ...BUILTIN_ROSTER, ...customTemplates };
}

export function getRosterList() {
  return [...Object.values(BUILTIN_ROSTER), ...Object.values(customTemplates)];
}

export function getCustomTemplates() {
  return Object.values(customTemplates).map((t) => structuredClone(t));
}

export function getRoster(id) {
  return BUILTIN_ROSTER[id] ?? customTemplates[id] ?? null;
}

export function saveCustomTemplate(template) {
  if (!validCustomTemplate(template)) {
    throw new Error('Некорректный шаблон пользовательского бойца.');
  }
  const previous = customTemplates[template.id];
  customTemplates[template.id] = structuredClone(template);
  if (!persistCustomTemplates()) {
    if (previous) customTemplates[template.id] = previous;
    else delete customTemplates[template.id];
    throw new Error('Не удалось сохранить шаблон в localStorage: возможно, переполнено хранилище или браузер запрещает запись. Удалите старые шаблоны или загрузите портрет меньшего размера.');
  }
  return structuredClone(template);
}

export function deleteCustomTemplate(id) {
  if (!customTemplates[id]) return false;
  delete customTemplates[id];
  persistCustomTemplates();
  return true;
}

export function createCustomTemplateId() {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Создаёт боевой экземпляр бойца из шаблона. Возвращает полностью изменяемое состояние.
 */
export function makeCombatant(templateId, { uid, name, side, controller, pos, controllerName } = {}) {
  const tpl = getRoster(templateId);
  if (!tpl) throw new Error(`Неизвестный шаблон бойца: ${templateId}`);
  const baseLocations = tpl.anatomyDef?.locations ?? ANATOMY[tpl.anatomy]?.locations;
  if (!baseLocations || !baseLocations.length) throw new Error(`Неизвестная анатомия: ${tpl.anatomy}`);
  const stats = { ...tpl.stats };
  const armorIn = structuredClone(tpl.armor || {});
  const armor = {};
  const maxHp = tpl.hp ? { ...tpl.hp } : humanHitPoints(stats.con, stats.siz);
  for (const loc of baseLocations) {
    if (maxHp[loc.key] === undefined) throw new Error(`Нет ОЗ для локации ${loc.key} (${templateId})`);
    const a = armorIn[loc.key] ?? { ap: 0, enc: 0, natural: true };
    armor[loc.key] = {
      ap: Math.max(0, Number(a.ap) || 0),
      maxAp: Math.max(0, Number(a.ap) || 0),
      enc: Math.max(0, Number(a.enc) || 0),
      maxEnc: Math.max(0, Number(a.enc) || 0),
      natural: Boolean(a.natural),
    };
  }
  const locations = baseLocations.map((loc) => {
    const copy = { ...loc, maxHp: Math.max(1, Number(maxHp[loc.key]) || 1) };
    maxHp[loc.key] = copy.maxHp;
    return copy;
  });
  const styleList = tpl.styles.map((s) => ({ ...s }));
  const weapons = tpl.weapons.map((w) => makeWeapon(w.uid, w.weaponId, {
    ...(w.customBase ? { customBase: w.customBase } : {}),
    ...(w.overrides || {}),
    styleId: w.styleId,
    hands: [...(w.hands || [])],
  }));
  if (!weapons.some((w) => w.weaponId === 'unarmedStrike' && w.fallbackUnarmed)) {
    const unarmedStyle = styleList.find((st) => st.unarmed);
    const unarmed = makeUnarmedWeapon();
    unarmed.styleId = unarmedStyle?.id ?? '__unarmed';
    weapons.push(unarmed);
  }
  const armorPenalty = armorInitiativePenalty(armor);
  const dm = damageModifier(stats.str, stats.siz);
  const weaponsEnc = weapons.reduce((sum, w) => sum + (w.enc || 0), 0);
  const armorEnc = Object.values(armor).reduce((sum, a) => sum + (a.natural ? 0 : (a.maxEnc ?? 0)), 0);
  const actor = {
    uid: uid ?? `${templateId}-${Math.random().toString(36).slice(2, 8)}`,
    templateId,
    name: name ?? tpl.name,
    fullName: name ?? tpl.fullName ?? tpl.name,
    epithet: tpl.epithet ?? '',
    role: tpl.role ?? '',
    kind: tpl.kind ?? 'human',
    camp: tpl.camp ?? 'hero',
    art: tpl.art ?? (tpl.kind === 'creature' ? 'assets/tokens/wolf.svg' : 'assets/tokens/anathaim.svg'),
    accent: tpl.accent ?? '#c98d4b',
    blurb: tpl.blurb ?? '',
    custom: Boolean(tpl.custom),
    flags: { ...(tpl.flags || {}) },
    stats,
    maxHp,
    hp: { ...maxHp },
    locations,
    armor,
    armorPenalty,
    armorEnc,
    loadEnc: armorEnc / 2 + weaponsEnc,
    encumbrance: 'none',
    apBase: actionPoints(stats.int, stats.dex),
    ap: { current: 0, max: actionPoints(stats.int, stats.dex) },
    initiative: 0,
    initiativeBase: initiativeBonus(stats.dex, stats.int, armorPenalty),
    initiativeBonus: initiativeBonus(stats.dex, stats.int, armorPenalty),
    healingRate: healingRate(stats.con),
    luckMax: luckPoints(stats.pow),
    luck: luckPoints(stats.pow),
    dm,
    moveBase: tpl.moveBase,
    styles: styleList,
    skills: { ...tpl.skills },
    weapons,
    guard: null,
    aimed: false,
    fatigue: 0,
    conditions: {
      prone: false,
      unconscious: false,
      dead: false,
      incapacitated: false,
      surrendered: false,
      fled: false,
      bleeding: false,
      blockAttackTurns: 0,
      blockCastTurns: 0,
      blockRangedTurns: 0,
      blindedTurns: 0,
      rootedTurns: 0,
      stunnedLimbs: {},
      disabledLimbs: {},
      dying: null,
      lastWound: null,
      braced: false,
      grappledBy: null,
      grappling: null,
      entangled: null,
      outmaneuveredBy: null,
      outmaneuveredRound: 0,
      riposte: null,
      scars: [],
      surprised: false,
      surpriseUsed: false,
      noOffenseRound: 0,
      mounted: false,
      crouching: false,
      inCover: null,
      casting: null,
      counters: [],
    },
    delaying: false,
    actedThisCycle: false,
    turnStart: null,
    side: side ?? tpl.defaultSide ?? (tpl.camp === 'hero' ? 'blue' : 'red'),
    controller: controller ?? tpl.defaultController ?? (tpl.camp === 'hero' ? 'p1' : 'gm'),
    controllerName: controllerName ?? null,
    pos: { x: pos?.x ?? 0, y: pos?.y ?? 0 },
    damageDealt: 0,
    damageTaken: 0,
    riding: Math.max(0, Number(tpl.riding) || 0),
    mountId: tpl.mountId ?? null,
    mount: tpl.mountId && getMount(tpl.mountId) ? structuredClone(getMount(tpl.mountId)) : null,
  };
  const pow = Math.max(0, Number(stats.pow) || 0);
  actor.mp = { current: pow, max: pow };
  const magic = defaultMagicState();
  if (tpl.magic) {
    Object.assign(magic.skills, tpl.magic.skills || {});
    magic.theismRank = tpl.magic.theismRank || 'lay';
    for (const key of Object.keys(magic.spells)) {
      if (Array.isArray(tpl.magic.spells?.[key])) magic.spells[key] = [...tpl.magic.spells[key]];
    }
  }
  actor.magic = magic;
  normalizeMagic(actor);
  const reserve = devotionReserveMax(pow, magic.theismRank);
  magic.devotionReserve = { current: reserve, max: reserve };
  actor.encumbrance = encumbranceLevel(actor);
  return actor;
}

export function weaponLabel(weaponId) {
  return WEAPONS[weaponId]?.name ?? weaponId;
}
