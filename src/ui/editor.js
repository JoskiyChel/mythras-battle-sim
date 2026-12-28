// Редактор пользовательских бойцов и существ. Хранит черновик в замыкании, сохраняет шаблоны в localStorage.
import { ANATOMY } from '../data/anatomy.js';
import { WEAPONS } from '../data/weapons.js';
import { MOUNTS } from '../data/mounts.js';
import {
  createCustomTemplateId, deleteCustomTemplate, getRoster, reloadCustomTemplates, saveCustomTemplate,
} from '../data/roster.js';
import { parseFormula } from '../core/dice.js';
import {
  actionPoints, armorInitiativePenalty, damageModifier, healingRate, humanHitPoints,
  initiativeBonus, luckPoints,
} from '../core/rules.js';
import { REACH_CATEGORY_NAMES, reachRadius } from '../core/geometry.js';
import { icon, esc } from './icons.js';
import {
  MAGIC_SCHOOLS, MAGIC_SKILLS, SPELL_LISTS, SPELL_SCHOOLS, SPIRITS, SPIRIT_TYPES, SPIRITS_BY_TYPE, THEISM_RANKS,
} from '../data/magic.js';
import { COMBAT_SKILLS } from '../data/skills.js';
import { WEAPON_EFFECT_META, PROPERTY_META } from '../data/weapons.js';

const clone = (v) => structuredClone(v);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const int = (v) => Math.trunc(num(v));

const ART_OPTIONS = [
  ['assets/tokens/anathaim.svg', 'Гоплит'],
  ['assets/tokens/varron.svg', 'Ветеран'],
  ['assets/tokens/eira.svg', 'Охотница'],
  ['assets/tokens/ksenos.svg', 'Дуэлянт'],
  ['assets/tokens/centaur.svg', 'Кентавр'],
  ['assets/tokens/ogre.svg', 'Огр'],
  ['assets/tokens/wolf.svg', 'Волк'],
  ['assets/tokens/bear.svg', 'Медведь'],
  ['assets/tokens/zombie.svg', 'Мертвец'],
];

const SKILL_DEFS = COMBAT_SKILLS.map((s) => [s.id, s.label]);
const WEAPON_EFFECT_OPTIONS = Object.entries(WEAPON_EFFECT_META).map(([id, m]) => [id, m.label]);
const PROPERTY_OPTIONS = Object.entries(PROPERTY_META).map(([id, m]) => [id, m.label]);
const SIZE_NAMES = ['Маленькое', 'Среднее', 'Большое', 'Огромное', 'Громадное'];
const HANDS_OPTIONS = [
  ['r', 'Правая рука'], ['l', 'Левая рука'], ['both', 'Двумя руками'], ['none', 'Без рук (природное)'],
];

function handsValue(hands) {
  const h = hands || [];
  if (h.length >= 2) return 'both';
  if (h[0] === 'rArm') return 'r';
  if (h[0] === 'lArm') return 'l';
  return 'none';
}
function handsFromValue(value) {
  if (value === 'r') return ['rArm'];
  if (value === 'l') return ['lArm'];
  if (value === 'both') return ['rArm', 'lArm'];
  return [];
}

function getAt(obj, path) {
  return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setAt(obj, path, value) {
  const keys = String(path).split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) cur = cur[keys[i]];
  cur[keys[keys.length - 1]] = value;
}

function defaultArmorFor(locations, natural = false) {
  const out = {};
  for (const loc of locations) out[loc.key] = natural ? { ap: 1, enc: 0, natural: true } : { ap: 1, enc: 1, natural: false };
  return out;
}
function defaultHpFor(locations, stats) {
  const total = num(stats.con) + num(stats.siz);
  const base = Math.max(1, Math.ceil(total / 4));
  const out = {};
  for (const loc of locations) {
    out[loc.key] = Math.max(1, loc.type === 'limb' ? base - 1 : loc.vital ? base : base);
  }
  return out;
}

function emptyBaseDef() {
  return {
    name: 'Новое оружие', kind: 'melee', damage: '1d6', size: 1, reach: 2, effects: [], enc: 1,
    ap: 2, hp: 10, natural: false, canParry: true, properties: [], ranged: null, passive: 0,
    description: '',
  };
}
function normalizeBaseDef(def) {
  const b = { ...emptyBaseDef(), ...clone(def || {}) };
  b.name = String(b.name || 'Оружие');
  b.kind = ['melee', 'ranged', 'shield', 'natural'].includes(b.kind) ? b.kind : 'melee';
  b.effects = Array.isArray(b.effects) ? b.effects.filter((x) => typeof x === 'string') : [];
  b.properties = Array.isArray(b.properties) ? b.properties.filter((x) => typeof x === 'string') : [];
  b.size = Math.min(4, Math.max(0, int(b.size)));
  b.enc = Math.max(0, num(b.enc));
  b.ap = Math.max(0, int(b.ap));
  b.hp = Math.max(1, int(b.hp));
  b.natural = b.kind === 'natural';
  b.canParry = b.canParry !== false;
  b.passive = Math.max(0, int(b.passive) || 0);
  if (b.kind === 'ranged') {
    const r = b.ranged || { range: [10, 30, 60], reload: 2, usesDm: false };
    b.ranged = {
      range: [0, 1, 2].map((i) => Math.max(1, int(r.range?.[i] ?? [10, 30, 60][i]))),
      reload: Math.max(1, int(r.reload ?? 2)),
      usesDm: Boolean(r.usesDm), power: num(r.power), impaleSize: r.impaleSize ?? null,
    };
    b.reach = null;
  } else {
    if (b.reach === null || b.reach === undefined || b.reach === '') b.reach = b.kind === 'natural' ? 0 : 2;
    b.reach = Math.min(4, Math.max(0, int(b.reach)));
  }
  return b;
}

function draftFromTemplate(tpl) {
  const stats = { ...tpl.stats };
  const anatomyPreset = tpl.anatomyDef?.locations ? 'custom' : (ANATOMY[tpl.anatomy] ? tpl.anatomy : 'human');
  const sourceLocations = tpl.anatomyDef?.locations ?? ANATOMY[anatomyPreset]?.locations ?? ANATOMY.human.locations;
  const locations = sourceLocations.map((l) => ({ key: l.key, name: l.name, short: l.short || '', type: l.type || 'torso', vital: Boolean(l.vital), range: [l.range?.[0] ?? 1, l.range?.[1] ?? 1] }));
  const hp = {};
  const derived = humanHitPoints(num(stats.con), num(stats.siz));
  for (const loc of locations) hp[loc.key] = tpl.hp?.[loc.key] !== undefined ? tpl.hp[loc.key] : (derived[loc.key] ?? defaultHpFor([loc], stats)[loc.key]);
  const armor = {};
  for (const loc of locations) {
    const a = tpl.armor?.[loc.key] || { ap: 0, enc: 0, natural: tpl.kind === 'creature' };
    armor[loc.key] = { ap: num(a.ap), enc: num(a.enc), natural: Boolean(a.natural) };
  }
  const styles = (tpl.styles?.length ? tpl.styles : [{ id: 'style1', name: 'Свой стиль', value: 50, trait: '' }]).map((st, i) => ({
    id: st.id || `style${i + 1}`, name: st.name || 'Боевой стиль', value: num(st.value), trait: st.trait || '', unarmed: Boolean(st.unarmed),
  }));
  for (let i = 0; i < styles.length; i++) {
    if (!styles.slice(0, i).some((st) => st.id === styles[i].id)) continue;
    let k = i + 1;
    while (styles.some((st) => st.id === `style${k}`)) k++;
    styles[i].id = `style${k}`;
  }
  const skills = {};
  for (const [key] of SKILL_DEFS) skills[key] = num(tpl.skills?.[key]);
  const weapons = (tpl.weapons || []).filter((w) => !w.fallbackUnarmed && !w.unarmed).map((w, i) => {
    const lib = WEAPONS[w.weaponId];
    const def = normalizeBaseDef(w.customBase ?? lib ?? emptyBaseDef());
    const uid = w.uid || `w${i + 1}`;
    return {
      uid, weaponId: w.customBase ? `custom-${uid}` : (lib ? w.weaponId : `custom-${uid}`),
      styleId: styles.some((st) => st.id === w.styleId) ? w.styleId : styles[0].id,
      hands: Array.isArray(w.hands) ? [...w.hands] : ['rArm'],
      usesLibrary: !w.customBase && Boolean(lib),
      baseDef: def,
    };
  });
  return {
    id: tpl.id, name: tpl.name || '', fullName: tpl.fullName || '', epithet: tpl.epithet || '', role: tpl.role || '',
    blurb: tpl.blurb || '', kind: tpl.kind === 'creature' ? 'creature' : 'human', camp: ['hero', 'rival', 'beast'].includes(tpl.camp) ? tpl.camp : 'rival',
    accent: tpl.accent || '#b9563f', art: tpl.art || 'assets/tokens/varron.svg', moveBase: num(tpl.moveBase ?? 6),
    mountId: tpl.mountId && MOUNTS[tpl.mountId] ? tpl.mountId : '', riding: num(tpl.riding),
    anatomyPreset: anatomyPreset, locations, hp, armor, stats, styles, skills, weapons, flags: { undead: Boolean(tpl.flags?.undead) },
    magic: magicDraftFrom(tpl.magic),
  };
}

function magicDraftFrom(src) {
  const skills = {};
  for (const s of MAGIC_SKILLS) skills[s.id] = num(src?.skills?.[s.id]);
  const spells = Object.fromEntries([...SPELL_SCHOOLS.map((s) => [s.id, []]), ['spirits', []]]);
  for (const key of Object.keys(spells)) {
    if (Array.isArray(src?.spells?.[key])) spells[key] = src.spells[key].filter((id) => key === 'spirits' ? SPIRITS.some((s) => s.id === id) : Boolean(SPELL_LISTS[key]?.[id]));
  }
  return {
    skills,
    theismRank: THEISM_RANKS.some((r) => r.id === src?.theismRank) ? src.theismRank : 'lay',
    spells,
  };
}

function blankDraft() {
  const locations = ANATOMY.human.locations.map((l) => ({ key: l.key, name: l.name, short: l.short, type: l.type, vital: Boolean(l.vital), range: [...l.range] }));
  return {
    id: createCustomTemplateId(), name: '', fullName: '', epithet: '', role: '', blurb: '',
    kind: 'human', camp: 'rival', accent: '#b9563f', art: 'assets/tokens/varron.svg', moveBase: 6, mountId: '', riding: 30,
    anatomyPreset: 'human', locations, hp: humanHitPoints(12, 12), armor: defaultArmorFor(locations, false),
    stats: { str: 12, con: 12, siz: 12, dex: 12, int: 12, pow: 12, cha: 11 },
    styles: [{ id: 'style1', name: 'Свой боевой стиль', value: 50, trait: 'Основной стиль', unarmed: false }],
    skills: { athletics: 40, brawn: 40, endurance: 40, evade: 40, willpower: 40, perception: 40, firstAid: 30, acrobatics: 0, unarmed: 0 },
    weapons: [], flags: { undead: false },
    magic: magicDraftFrom(null),
  };
}

function applyAnatomyPreset(d, preset) {
  if (!['human', 'wolf', 'bear', 'centaur', 'custom'].includes(preset)) preset = 'human';
  d.anatomyPreset = preset;
  if (preset === 'custom') {
    const base = d.locations?.length ? d.locations : ANATOMY.wolf.locations.map((l) => ({ ...l, range: [...l.range] }));
    d.locations = base.map((l) => ({ ...l }));
    d.hp = {};
    for (const loc of d.locations) d.hp[loc.key] = d.hp?.[loc.key] ?? defaultHpFor([loc], d.stats)[loc.key];
    const armor = {};
    for (const loc of d.locations) armor[loc.key] = d.armor?.[loc.key] ? { ...d.armor[loc.key] } : { ap: 1, enc: 0, natural: true };
    d.armor = armor;
    return;
  }
  const defs = ANATOMY[preset].locations;
  d.locations = defs.map((l) => ({ key: l.key, name: l.name, short: l.short, type: l.type, vital: Boolean(l.vital), range: [...l.range] }));
  d.hp = preset === 'human' ? humanHitPoints(num(d.stats.con), num(d.stats.siz)) : defaultHpFor(d.locations, d.stats);
  const naturalDefault = preset !== 'human';
  d.armor = defaultArmorFor(d.locations, naturalDefault);
  if (preset === 'human') d.kind = 'human';
  if (preset !== 'human' && d.kind === 'human') d.kind = 'creature';
  if (!d.art || !ART_OPTIONS.some(([p]) => p === d.art)) d.art = preset === 'human' ? d.art : `assets/tokens/${preset}.svg`;
}

function formulaError(formula) {
  const text = String(formula ?? '').trim();
  if (!text) return 'Формула урона не указана.';
  try {
    const terms = parseFormula(text);
    if (!terms.length) return 'Формула урона пустая.';
    let max = 0;
    for (const t of terms) {
      if (t.flat !== undefined) max += t.sign * t.flat;
      else {
        if (!(t.count >= 1 && t.count <= 30) || !(t.sides >= 2 && t.sides <= 1000)) return `Некорректные кости в формуле «${text}».`;
        max += t.count * t.sides;
      }
    }
    if (max <= 0) return 'Некорректная формула урона: максимальный урон должен быть больше нуля.';
    return '';
  } catch {
    return `Некорректная формула урона «${text}». Пример: 1d8, 2d6+1, 1d10+1d4.`;
  }
}

function validateDraft(d) {
  const errors = [];
  const name = String(d.name ?? '').trim();
  if (!name) errors.push('Укажите имя бойца.');
  else if (name.length > 40) errors.push('Имя должно быть короче 40 символов.');
  const limits = { str: [1, 200], con: [1, 100], siz: [1, 200], dex: [1, 100], int: [1, 100], pow: [1, 100], cha: [1, 100] };
  for (const [key, [lo, hi]] of Object.entries(limits)) {
    const v = Number(d.stats?.[key]);
    if (d.stats?.[key] === '' || !Number.isInteger(v) || v < lo || v > hi) errors.push(`${key.toUpperCase()}: целое число от ${lo} до ${hi}.`);
  }
  if (d.moveBase === '' || !Number.isInteger(Number(d.moveBase)) || Number(d.moveBase) < 1 || Number(d.moveBase) > 20) errors.push('Скорость ходьбы: целое число метров от 1 до 20.');
  if (d.riding === '' || !Number.isInteger(Number(d.riding)) || Number(d.riding) < 0 || Number(d.riding) > 300) errors.push('Верховая езда: целое число от 0 до 300.');
  if (d.mountId && !MOUNTS[d.mountId]) errors.push('Неизвестный скакун.');
  if (!d.locations?.length) errors.push('Нужна хотя бы одна локация попадания.');
  const keys = new Set();
  const owner = new Array(21).fill(null);
  const ownerCount = new Array(21).fill(0);
  let baseRangesValid = true;
  let locKeysOk = true;
  for (const [i, loc] of (d.locations || []).entries()) {
    const k = String(loc.key ?? '');
    if (!/^[A-Za-z][A-Za-z0-9_]{1,23}$/.test(k)) { errors.push(`Локация №${i + 1}: ключ должен начинаться с латинской буквы и содержать 2–24 латинских символа, цифры или _.`); locKeysOk = false; }
    else if (keys.has(k)) { errors.push(`Локация №${i + 1}: ключ «${k}» уже используется.`); locKeysOk = false; }
    else keys.add(k);
    if (!String(loc.name ?? '').trim()) errors.push(`Локация №${i + 1}: укажите название.`);
    if (!String(loc.short ?? '').trim()) errors.push(`Локация №${i + 1}: укажите сокращение.`);
    const lo = Number(loc.range?.[0]); const hi = Number(loc.range?.[1]);
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 1 || hi > 20 || lo > hi) {
      errors.push(`Локация «${loc.name || k || i + 1}»: диапазон d20 должен быть целыми числами от 1 до 20, начало не больше конца.`); baseRangesValid = false; continue;
    }
    for (let v = lo; v <= hi; v++) { ownerCount[v] += 1; if (owner[v] === null) owner[v] = i; }
  }
  if (baseRangesValid && (d.locations || []).length) {
    if (ownerCount.slice(1).some((v) => v === 0)) errors.push('Диапазоны локаций должны без пропусков покрывать все значения d20 от 1 до 20.');
    if (ownerCount.slice(1).some((v) => v > 1)) {
      const overlaps = new Set();
      for (let v = 1; v <= 20; v++) {
        if (ownerCount[v] <= 1) continue;
        const names = d.locations.filter((loc) => {
          const lo = Number(loc.range?.[0]); const hi = Number(loc.range?.[1]);
          return Number.isInteger(lo) && Number.isInteger(hi) && v >= lo && v <= hi;
        }).map((loc) => loc.name || loc.key || '?');
        if (names.length > 1) overlaps.add(names.join(' и '));
      }
      errors.push(`Диапазоны локаций пересекаются: ${[...overlaps].join('; ')}.`);
    }
  }
  if (d.anatomyPreset !== 'human') {
    for (const loc of d.locations || []) {
      if (!locKeysOk) continue;
      const hp = Number(d.hp?.[loc.key]);
      if (d.hp?.[loc.key] === undefined || d.hp?.[loc.key] === '' || !Number.isInteger(hp) || hp < 1 || hp > 999) errors.push(`Локация «${loc.name || loc.key}»: ОЗ должно быть целым числом от 1 до 999.`);
    }
  }
  for (const loc of d.locations || []) {
    if (!locKeysOk) continue;
    const a = d.armor?.[loc.key];
    if (!a) { errors.push(`Нет брони для локации «${loc.name || loc.key}».`); continue; }
    const ap = Number(a.ap); const enc = Number(a.enc);
    if (a.ap === '' || !Number.isInteger(ap) || ap < 0 || ap > 30) errors.push(`Локация «${loc.name || loc.key}»: AP должно быть целым числом от 0 до 30.`);
    if (a.enc === '' || !Number.isInteger(enc) || enc < 0 || enc > 50) errors.push(`Локация «${loc.name || loc.key}»: ENC должно быть целым числом от 0 до 50.`);
  }
  const styleIds = new Set();
  if (!d.styles?.length) errors.push('Нужен хотя бы один боевой стиль.');
  for (const [i, s] of (d.styles || []).entries()) {
    if (!String(s.name ?? '').trim()) errors.push(`Стиль №${i + 1}: укажите название.`);
    const v = Number(s.value);
    if (s.value === '' || !Number.isInteger(v) || v < 0 || v > 300) errors.push(`Стиль «${s.name || i + 1}»: значение должно быть целым числом от 0 до 300.`);
    if (!s.id || styleIds.has(s.id)) errors.push(`Стиль «${s.name || i + 1}»: внутренний идентификатор отсутствует или повторяется.`); else styleIds.add(s.id);
  }
  for (const [key, label] of SKILL_DEFS) {
    const v = Number(d.skills?.[key]);
    if (d.skills?.[key] === '' || !Number.isInteger(v) || v < 0 || v > 300) errors.push(`${label}: целое число от 0 до 300.`);
  }
  if (d.magic) {
    for (const s of MAGIC_SKILLS) {
      const v = Number(d.magic.skills?.[s.id]);
      if (d.magic.skills?.[s.id] === '' || !Number.isInteger(v) || v < 0 || v > 300) errors.push(`${s.name}: целое число от 0 до 300.`);
    }
    if (!THEISM_RANKS.some((r) => r.id === d.magic.theismRank)) errors.push('Магия: выберите ранг в культе для теизма.');
    for (const [school, catalog] of Object.entries(SPELL_LISTS)) {
      for (const id of d.magic.spells?.[school] || []) {
        if (!catalog[id]) errors.push(`Магия: неизвестное заклинание «${id}» в разделе ${school}.`);
      }
    }
    for (const id of d.magic.spells?.spirits || []) {
      if (!SPIRITS.some((s) => s.id === id)) errors.push(`Магия: неизвестный дух «${id}».`);
    }
  }
  const uids = new Set();
  for (const [i, w] of (d.weapons || []).entries()) {
    const title = w.baseDef?.name || `оружие №${i + 1}`;
    if (!w.uid || uids.has(w.uid)) errors.push(`Оружие «${title}»: внутренний идентификатор оружия повторяется.`); else uids.add(w.uid);
    if (!styleIds.has(w.styleId)) errors.push(`Оружие «${title}»: выберите боевой стиль.`);
    const b = w.baseDef || {};
    if (!String(b.name ?? '').trim()) errors.push(`Оружие №${i + 1}: укажите название.`);
    const fe = formulaError(b.damage);
    if (fe) errors.push(`Оружие «${title}»: ${fe}`);
    if (b.size === '' || !Number.isInteger(Number(b.size)) || Number(b.size) < 0 || Number(b.size) > 4) errors.push(`Оружие «${title}»: размер должен быть от Маленького (0) до Громадного (4).`);
    if (b.enc === '' || !Number.isInteger(Number(b.enc)) || Number(b.enc) < 0 || Number(b.enc) > 100) errors.push(`Оружие «${title}»: ENC должно быть целым числом от 0 до 100.`);
    if (b.ap === '' || !Number.isInteger(Number(b.ap)) || Number(b.ap) < 0 || Number(b.ap) > 30) errors.push(`Оружие «${title}»: AP должно быть целым числом от 0 до 30.`);
    if (b.hp === '' || !Number.isInteger(Number(b.hp)) || Number(b.hp) < 1 || Number(b.hp) > 999) errors.push(`Оружие «${title}»: прочность (ОЗ) должна быть целым числом от 1 до 999.`);
    if (b.kind === 'ranged') {
      const r = b.ranged || {};
      if (!Array.isArray(r.range) || r.range.length !== 3 || r.range.some((v) => !Number.isInteger(Number(v)) || Number(v) < 1 || Number(v) > 1000)) {
        errors.push(`Оружие «${title}»: укажите три целых дистанции (близкая, эффективная, дальняя) от 1 до 1000 м.`);
      } else {
        const [a, e, f] = r.range.map(Number);
        if (!(a <= e && e <= f)) errors.push(`Оружие «${title}»: дистанции не должны убывать: близкая ≤ эффективная ≤ дальняя.`);
      }
      if (r.reload === '' || !Number.isInteger(Number(r.reload)) || Number(r.reload) < 1 || Number(r.reload) > 10) errors.push(`Оружие «${title}»: перезарядка должна быть целым числом от 1 до 10 действий.`);
    } else {
      if (b.reach === '' || !Number.isInteger(Number(b.reach)) || Number(b.reach) < 0 || Number(b.reach) > 4) errors.push(`Оружие «${title}»: досягаемость должна быть от Касания (0) до Очень длинной (4).`);
      if (b.kind !== 'natural') {
        const hands = handsValue(w.hands);
        if (hands === 'none') errors.push(`Оружие «${title}»: выберите, какой рукой или двумя руками им пользуются.`);
        if (b.kind === 'shield' && (b.passive === '' || !Number.isInteger(Number(b.passive)) || Number(b.passive) < 0 || Number(b.passive) > 5)) errors.push(`Оружие «${title}»: пассивный блок щита — целое число от 0 до 5.`);
      }
    }
  }
  return errors;
}

function computePreview(d) {
  const stats = d.stats || {};
  const str = num(stats.str), con = num(stats.con), siz = num(stats.siz), dex = num(stats.dex), intel = num(stats.int), pow = num(stats.pow);
  const armorRules = {};
  let armorEnc = 0;
  for (const loc of d.locations || []) {
    const a = d.armor?.[loc.key] || { ap: 0, enc: 0, natural: true };
    armorRules[loc.key] = { ap: num(a.ap), enc: num(a.enc), maxEnc: num(a.enc), natural: Boolean(a.natural) };
    if (!a.natural) armorEnc += num(a.enc);
  }
  const armorPenalty = armorInitiativePenalty(armorRules);
  const weaponsEnc = (d.weapons || []).reduce((sum, w) => sum + (w.baseDef?.kind === 'natural' ? 0 : num(w.baseDef?.enc)), 0);
  const load = armorEnc / 2 + weaponsEnc;
  const enc = load > str * 3 ? 'overloaded' : load > str * 2 ? 'burdened' : 'none';
  const moveBase = num(d.moveBase);
  const speed = Math.max(0, enc === 'overloaded' ? Math.floor(moveBase / 2) : enc === 'burdened' ? moveBase - 2 : moveBase);
  const hpDerived = humanHitPoints(con, siz);
  const hp = {};
  for (const loc of d.locations || []) hp[loc.key] = d.anatomyPreset === 'human' ? (hpDerived[loc.key] ?? 1) : int(d.hp?.[loc.key]);
  return {
    str, con, siz, dex, intel, pow, apBase: actionPoints(intel, dex),
    initiative: initiativeBonus(dex, intel, armorPenalty), dm: damageModifier(str, siz), luck: luckPoints(pow),
    healing: healingRate(con), armorPenalty, load, enc, speed, hp, armorRules,
  };
}

function serializeBase(w) {
  const b = w.baseDef;
  const out = {
    id: w.weaponId, name: String(b.name || 'Оружие').trim(), kind: b.kind, damage: String(b.damage || '1d3').trim(),
    size: int(b.size), reach: b.kind === 'ranged' ? null : int(b.reach), effects: [...(b.effects || [])],
    enc: num(b.enc), ap: int(b.ap), hp: int(b.hp), natural: b.kind === 'natural', canParry: Boolean(b.canParry),
    properties: [...(b.properties || [])], description: String(b.description || ''),
  };
  if (b.kind === 'ranged') out.ranged = {
    range: (b.ranged?.range || [10, 30, 60]).map((v) => int(v)), reload: int(b.ranged?.reload ?? 2),
    usesDm: Boolean(b.ranged?.usesDm), power: num(b.ranged?.power), impaleSize: b.ranged?.impaleSize ?? null,
  };
  if (b.kind === 'shield' || int(b.passive) > 0) out.passive = int(b.passive);
  return out;
}

function buildTemplate(d) {
  const preset = d.anatomyPreset;
  const side = d.camp === 'hero' ? 'blue' : 'red';
  const tpl = {
    id: d.id,
    custom: true,
    name: String(d.name).trim(),
    fullName: String(d.fullName || '').trim() || String(d.name).trim(),
    epithet: String(d.epithet || '').trim(),
    role: String(d.role || '').trim() || (d.kind === 'creature' ? 'Существо' : 'Боец'),
    blurb: String(d.blurb || '').trim(),
    kind: d.kind === 'creature' ? 'creature' : 'human',
    camp: d.camp,
    accent: d.accent || '#b9563f',
    art: d.art || 'assets/tokens/varron.svg',
    defaultSide: side,
    defaultController: side === 'blue' ? 'p1' : 'gm',
    stats: {
      str: int(d.stats.str), con: int(d.stats.con), siz: int(d.stats.siz), dex: int(d.stats.dex),
      int: int(d.stats.int), pow: int(d.stats.pow), cha: int(d.stats.cha),
    },
    moveBase: int(d.moveBase),
    mountId: d.mountId && MOUNTS[d.mountId] ? d.mountId : null,
    riding: int(d.riding),
    anatomy: preset === 'custom' ? 'custom' : preset,
    armor: {},
    styles: d.styles.map((s) => ({ id: s.id, name: String(s.name).trim(), value: int(s.value), trait: String(s.trait || '').trim(), ...(s.unarmed ? { unarmed: true } : {}) })),
    skills: Object.fromEntries(SKILL_DEFS.map(([k]) => [k, int(d.skills[k])])),
    magic: {
      skills: Object.fromEntries(MAGIC_SKILLS.map((s) => [s.id, int(d.magic?.skills?.[s.id])])),
      theismRank: THEISM_RANKS.some((r) => r.id === d.magic?.theismRank) ? d.magic.theismRank : 'lay',
      spells: Object.fromEntries([
        ...SPELL_SCHOOLS.map((s) => [s.id, [...(d.magic?.spells?.[s.id] || [])]]),
        ['spirits', [...(d.magic?.spells?.spirits || [])]],
      ]),
    },
    weapons: d.weapons.map((w) => {
      const natural = w.baseDef.kind === 'natural';
      const hands = natural ? [] : [...(w.hands || [])];
      if (w.usesLibrary) return { uid: w.uid, weaponId: w.weaponId, styleId: w.styleId, hands };
      return { uid: w.uid, weaponId: w.weaponId, styleId: w.styleId, hands, customBase: serializeBase(w) };
    }),
    flags: { ...(d.flags || {}) },
  };
  if (preset === 'custom') {
    tpl.anatomyDef = {
      locations: d.locations.map((loc) => ({
        key: String(loc.key), name: String(loc.name).trim(), short: String(loc.short || '').trim(), type: loc.type || 'torso',
        vital: loc.type === 'vital' || Boolean(loc.vital), range: [int(loc.range[0]), int(loc.range[1])],
      })),
    };
  }
  if (preset !== 'human') tpl.hp = Object.fromEntries(d.locations.map((loc) => [loc.key, int(d.hp[loc.key])]));
  for (const loc of d.locations) {
    const a = d.armor[loc.key];
    tpl.armor[loc.key] = { ap: int(a.ap), enc: int(a.enc), ...(a.natural ? { natural: true } : {}) };
  }
  return tpl;
}

// ─────────────────────────── HTML редактора ───────────────────────────

function inputField(label, path, value, { type = 'text', number = false, min, max, step, hint = '', placeholder = '', list = null } = {}) {
  const extra = [
    number ? 'data-edit-number="1"' : '',
    min !== undefined ? `min="${min}"` : '', max !== undefined ? `max="${max}"` : '', step !== undefined ? `step="${step}"` : '',
    list ? `data-edit-list="${list}" value="${esc(value)}"` : `value="${esc(value ?? '')}"`,
    placeholder ? `placeholder="${esc(placeholder)}"` : '',
  ].filter(Boolean).join(' ');
  return `<label class="editor-field"><span class="field-label">${esc(label)}</span><input class="input" type="${type}" data-edit-path="${esc(path)}" ${extra}>${hint ? `<small class="editor-hint">${esc(hint)}</small>` : ''}</label>`;
}

function selectField(label, path, value, options, { structural = false, hint = '' } = {}) {
  return `<label class="editor-field"><span class="field-label">${esc(label)}</span><select class="select" data-edit-path="${esc(path)}" ${structural ? 'data-edit-structural="1"' : ''}>${options.map((o) => {
    const v = Array.isArray(o) ? o[0] : o.value; const t = Array.isArray(o) ? o[1] : o.label;
    return `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(t)}</option>`;
  }).join('')}</select>${hint ? `<small class="editor-hint">${esc(hint)}</small>` : ''}</label>`;
}

function checkboxField(label, path, checked, { hint = '', list = null, value = '' } = {}) {
  return `<label class="editor-check"><input type="checkbox" data-edit-path="${esc(path)}" ${list ? `data-edit-list="${list}" value="${esc(value)}"` : ''} ${checked ? 'checked' : ''}><span><strong>${esc(label)}</strong>${hint ? `<small>${esc(hint)}</small>` : ''}</span></label>`;
}

function textareaField(label, path, value, hint = '') {
  return `<label class="editor-field editor-field--wide"><span class="field-label">${esc(label)}</span><textarea class="input editor-textarea" data-edit-path="${esc(path)}" rows="2">${esc(value ?? '')}</textarea>${hint ? `<small class="editor-hint">${esc(hint)}</small>` : ''}</label>`;
}

function previewHtml(d) {
  const p = computePreview(d);
  const sideClass = d.camp === 'hero' ? 'blue' : 'red';
  const campName = d.camp === 'hero' ? 'Знамя Зари · герой' : d.camp === 'beast' ? 'Багровый Рок · зверь' : 'Багровый Рок · соперник';
  const hpRows = (d.locations || []).map((loc) => `<div class="editor-prev-loc"><span>${esc(loc.name || loc.key)}</span><b>${p.hp[loc.key] ?? '—'} ОЗ</b><span class="muted">AP ${p.armorRules[loc.key]?.ap ?? 0}${p.armorRules[loc.key]?.natural ? ' · прир.' : ''}</span></div>`).join('');
  const weaponRows = (d.weapons || []).map((w) => {
    const b = w.baseDef;
    const reach = b.kind === 'ranged' ? `дальность ${(b.ranged?.range || []).join('/')} м` : `${REACH_CATEGORY_NAMES[int(b.reach)] || '—'} · ${reachRadius(int(b.reach)).toFixed(1)} м`;
    return `<div class="editor-prev-weapon"><strong>${esc(b.name || 'Оружие')}</strong><span>${esc(b.damage || '—')} · ${esc(SIZE_NAMES[int(b.size)] || '—')} · ${esc(reach)}${b.kind === 'shield' && int(b.passive) > 0 ? ` · пассивный блок ${int(b.passive)}` : ''}</span></div>`;
  }).join('');
  const stylesRows = (d.styles || []).map((s) => `<div class="editor-prev-style"><span>${esc(s.name || 'Стиль')}${s.unarmed ? ' <em>· без оружия</em>' : ''}</span><b>${esc(s.value ?? '—')}%</b></div>`).join('');
  return `<div class="editor-preview-card">
    <div class="editor-preview-hero editor-preview-hero--${sideClass}">
      <div class="editor-preview-portrait"><img src="${esc(d.art)}" alt=""></div>
      <div><span class="editor-preview-camp">${icon(d.kind === 'creature' ? 'paw' : 'helmet')} ${esc(campName)}</span>
        <strong class="editor-preview-name">${esc(String(d.name || '').trim() || 'Без имени')}</strong>
        <span class="editor-preview-role">${esc(d.epithet || d.role || (d.kind === 'creature' ? 'Существо' : 'Боец'))}</span>
        <span class="chips">${d.kind === 'creature' ? '<span class="chip chip--sm">Существо</span>' : '<span class="chip chip--sm">Человек</span>'}${d.flags?.undead ? '<span class="chip chip--sm chip--blood">Нежить</span>' : ''}<span class="chip chip--sm">d20: локации</span></span>
      </div>
    </div>
    <div class="editor-preview-stats">
      <div><small>Очки действий</small><strong>${p.apBase}</strong></div>
      <div><small>Инициатива</small><strong>${p.initiative >= 0 ? '+' : ''}${p.initiative}</strong></div>
      <div><small>Мод. урона</small><strong>${esc(p.dm.label)}</strong></div>
      <div><small>Удача</small><strong>${p.luck}</strong></div>
      <div><small>Заживление</small><strong>${p.healing}</strong></div>
      <div><small>Штраф брони</small><strong>−${p.armorPenalty}</strong></div>
      <div><small>Скорость</small><strong>${p.speed} м</strong></div>
      <div><small>Нагрузка</small><strong>${Number.isInteger(p.load) ? p.load : p.load.toFixed(1)} / ${p.str * 2}</strong></div>
    </div>
    ${p.enc !== 'none' ? `<div class="editor-preview-warning">${icon('alert')} ${p.enc === 'overloaded' ? 'Перегружен: скорость вдвое, проверки «Очень трудно».' : 'Обременён: скорость −2 м, проверки «Трудно».'}</div>` : ''}
    <div class="editor-preview-section"><h4>Локации и броня</h4><div class="editor-prev-locs">${hpRows || '<span class="muted">Локации не заданы</span>'}</div></div>
    <div class="editor-preview-section"><h4>Оружие <span class="muted">${(d.weapons || []).length ? `· ${d.weapons.length} + кулаки` : '· только кулаки'}</span></h4>${weaponRows || '<div class="muted">Без оружия: движок добавит безоружный удар 1d3 (Касание).</div>'}</div>
    <div class="editor-preview-section"><h4>Боевые стили</h4>${stylesRows || '<span class="muted">Нет стилей</span>'}</div>
    ${(() => {
    const mg = d.magic;
    if (!mg) return '';
    const names = SPELL_SCHOOLS.flatMap((sc) => (mg.spells?.[sc.id] || []).map((id) => SPELL_LISTS[sc.id]?.[id]?.name)).filter(Boolean);
    const spNames = (mg.spells?.spirits || []).map((id) => SPIRITS.find((s) => s.id === id)?.name).filter(Boolean);
    const anySkill = Object.values(mg.skills || {}).some((v) => num(v) > 0);
    if (!names.length && !spNames.length && !anySkill) return '';
    const rank = THEISM_RANKS.find((r) => r.id === mg.theismRank) ?? THEISM_RANKS[0];
    const reserve = Math.floor(num(d.stats?.pow) * (rank.reserve || 0));
    const limit = 3 * Math.max(0, Math.ceil(num(mg.skills?.binding) / 10));
    return `<div class="editor-preview-section"><h4>Магия <span class="muted">· MP ${num(d.stats?.pow)}${reserve ? ` · резерв ${reserve}` : ''}${limit ? ` · духи до POW ${limit}` : ''}</span></h4>
      ${names.length ? `<div class="editor-prev-magic"><small>Заклинания:</small> ${names.map((n) => esc(n)).join(', ')}</div>` : ''}
      ${spNames.length ? `<div class="editor-prev-magic"><small>Духи:</small> ${spNames.map((n) => esc(n)).join(', ')}</div>` : ''}
    </div>`;
  })()}
    <div class="editor-hint" style="margin-top:9px">${icon('info')} В бою этому бойцу будут доступны безоружные удары, захваты, Шквал, «Отобрать оружие» и «Выскользнуть».</div>
  </div>`;
}

function locationRowsHtml(d) {
  const custom = d.anatomyPreset === 'custom';
  if (d.anatomyPreset === 'human') {
    return `<div class="editor-note">${icon('info')} Стандартная анатомия человека: 7 локаций. ОЗ рассчитываются автоматически из CON + SIZ; можно настроить броню.</div>`;
  }
  if (!custom) {
    return `<div class="editor-note">${icon('info')} Анатомия «${esc(d.anatomyPreset)}» взята из бестиария. ОЗ и броню можно менять; чтобы свободно перекраивать локации, выберите вариант «Своя анатомия».</div>`;
  }
  return `<div class="editor-note">${icon('info')} Своя анатомия: диапазоны d20 должны без пропусков и пересечений покрывать 1–20. Для особых правил захвата и опутывания используйте ключи <code>rArm</code>, <code>lArm</code>, <code>rLeg</code>, <code>lLeg</code>, <code>rFore</code>, <code>lFore</code>, <code>rear</code>, <code>front</code>, <code>chest</code>, <code>head</code>.</div>`;
}

function locationsTableHtml(d) {
  const custom = d.anatomyPreset === 'custom';
  const derived = humanHitPoints(num(d.stats.con), num(d.stats.siz));
  const rows = (d.locations || []).map((loc, i) => {
    const armor = d.armor?.[loc.key] || { ap: 0, enc: 0, natural: false };
    const head = custom
      ? `<input class="input input--xs" type="text" data-edit-path="locations.${i}.key" data-edit-structural="1" value="${esc(loc.key)}" aria-label="Ключ локации" title="Ключ локации (латиница)">
         <input class="input" type="text" data-edit-path="locations.${i}.name" value="${esc(loc.name)}" aria-label="Название локации">
         <input class="input input--xs" type="text" data-edit-path="locations.${i}.short" value="${esc(loc.short || '')}" aria-label="Сокращение" title="Сокращение">
         <select class="select" data-edit-path="locations.${i}.type" data-edit-structural="1" aria-label="Тип локации">${[['limb', 'Конечность'], ['vital', 'Жизненно важная'], ['torso', 'Корпус']].map(([v, t]) => `<option value="${v}" ${loc.type === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
         <input class="input input--xs" type="number" min="1" max="20" data-edit-number="1" data-edit-path="locations.${i}.range.0" value="${esc(loc.range?.[0] ?? '')}" aria-label="d20 от">
         <input class="input input--xs" type="number" min="1" max="20" data-edit-number="1" data-edit-path="locations.${i}.range.1" value="${esc(loc.range?.[1] ?? '')}" aria-label="d20 до">
         <button class="icon-btn icon-btn--danger editor-row-del" type="button" data-editor-action="remove-location" data-index="${i}" title="Удалить локацию" aria-label="Удалить локацию">${icon('x')}</button>`
      : `<span class="editor-loc-name"><strong>${esc(loc.name)}</strong><small>${esc(loc.key)} · ${loc.type === 'limb' ? 'конечность' : loc.type === 'vital' ? 'жизненно важная' : 'корпус'} · d20 ${loc.range?.[0]}–${loc.range?.[1]}</small></span>`;
    const hpCell = d.anatomyPreset === 'human'
      ? `<span class="editor-derived-hp" title="Рассчитывается из CON + SIZ">${derived[loc.key] ?? '—'}</span>`
      : `<input class="input input--xs" type="number" min="1" max="999" data-edit-number="1" data-edit-path="hp.${loc.key}" value="${esc(d.hp?.[loc.key] ?? '')}" aria-label="ОЗ локации ${esc(loc.name)}">`;
    return `<div class="editor-loc-row${custom ? ' is-custom' : ''}">
      <div class="editor-loc-main">${head}</div>
      <div class="editor-loc-cell"><span class="editor-cell-label">ОЗ</span>${hpCell}</div>
      <div class="editor-loc-cell"><span class="editor-cell-label">AP</span><input class="input input--xs" type="number" min="0" max="30" data-edit-number="1" data-edit-path="armor.${loc.key}.ap" value="${esc(armor.ap ?? 0)}" aria-label="AP ${esc(loc.name)}"></div>
      <div class="editor-loc-cell"><span class="editor-cell-label">ENC</span><input class="input input--xs" type="number" min="0" max="50" data-edit-number="1" data-edit-path="armor.${loc.key}.enc" value="${esc(armor.enc ?? 0)}" aria-label="ENC ${esc(loc.name)}"></div>
      <label class="editor-natural-check" title="Природная броня не добавляет нагрузку и не учитывается в штрафе инициативы"><input type="checkbox" data-edit-path="armor.${loc.key}.natural" ${armor.natural ? 'checked' : ''}><span>Прир.</span></label>
    </div>`;
  }).join('');
  return `<div class="editor-locs">
    <div class="editor-loc-head${custom ? ' is-custom' : ''}"><span>Локация / диапазон d20${custom ? ' / ключ, тип' : ''}</span><span>ОЗ</span><span>AP</span><span>ENC</span><span title="Природная броня">Прир.</span></div>
    ${rows}
    ${custom ? `<button class="btn btn-outline btn-sm" type="button" data-editor-action="add-location">${icon('plus')} Добавить локацию</button>` : ''}
  </div>`;
}

function stylesHtml(d) {
  return `<div class="editor-rows">${(d.styles || []).map((s, i) => `<div class="editor-row editor-row--style">
    <span class="editor-row-num">${i + 1}</span>
    ${inputField('Название стиля', `styles.${i}.name`, s.name, { placeholder: 'Например: Школа клинка' })}
    ${inputField('Значение, %', `styles.${i}.value`, s.value, { type: 'number', number: true, min: 0, max: 300, step: 1 })}
    ${inputField('Черта / specializes', `styles.${i}.trait`, s.trait, { placeholder: 'Необязательно' })}
    <label class="editor-check editor-check--inline" title="Этот стиль используется для безоружных атак"><input type="checkbox" data-edit-path="styles.${i}.unarmed" ${s.unarmed ? 'checked' : ''}><span><strong>Без оружия</strong></span></label>
    <button class="icon-btn icon-btn--danger editor-row-del" type="button" data-editor-action="remove-style" data-index="${i}" title="Удалить стиль" aria-label="Удалить стиль">${icon('x')}</button>
  </div>`).join('')}</div>
  <button class="btn btn-outline btn-sm" type="button" data-editor-action="add-style">${icon('plus')} Добавить боевой стиль</button>`;
}

function skillsHtml(d) {
  return `<div class="editor-skills-grid">${SKILL_DEFS.map(([key, label]) => `<label class="editor-skill"><span>${esc(label)}</span><input class="input input--xs" type="number" min="0" max="300" data-edit-number="1" data-edit-path="skills.${key}" value="${esc(d.skills?.[key] ?? 0)}"></label>`).join('')}</div>
    <div class="editor-hint">${icon('info')} Навыки не привязаны к стилю автоматически: Уклонение, Атлетика, Грубая сила, Выносливость и остальные проверки используют эти значения. Навык «Без оружия» заменяет стиль для кулаков, если он выше STR+DEX.</div>`;
}

function weaponCardHtml(d, w, i) {
  const b = w.baseDef;
  const isRanged = b.kind === 'ranged';
  const isNatural = b.kind === 'natural';
  const isShield = b.kind === 'shield';
  const kinds = [['melee', 'Рукопашное оружие'], ['ranged', 'Дистанционное / метательное'], ['shield', 'Щит'], ['natural', 'Природное оружие']];
  const styleOptions = d.styles.map((s) => [s.id, `${s.name || 'Стиль'} · ${s.value}%`]);
  const effectBoxes = WEAPON_EFFECT_OPTIONS.map(([id, label]) => `<label class="editor-tag-check"><input type="checkbox" data-edit-path="weapons.${i}.baseDef.effects" data-edit-list="1" value="${id}" ${(b.effects || []).includes(id) ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('');
  const propBoxes = PROPERTY_OPTIONS.map(([id, label]) => `<label class="editor-tag-check"><input type="checkbox" data-edit-path="weapons.${i}.baseDef.properties" data-edit-list="1" value="${id}" ${(b.properties || []).includes(id) ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('');
  const reachOptions = REACH_CATEGORY_NAMES.map((name, idx) => [idx, `${idx} · ${name} (${reachRadius(idx).toFixed(1)} м)`]);
  const sizeOptions = SIZE_NAMES.map((name, idx) => [idx, `${idx} · ${name}`]);
  return `<details class="editor-weapon" open data-weapon-index="${i}">
    <summary class="editor-weapon-head">
      <span class="editor-weapon-ico">${icon(isRanged ? 'bow' : isShield ? 'shield' : isNatural ? 'paw' : 'sword')}</span>
      <span><strong>${esc(b.name || 'Оружие')}</strong><small>${esc(b.damage || '—')} · ${esc(SIZE_NAMES[int(b.size)] || '')} · ${isRanged ? `дальность ${(b.ranged?.range || []).join('/')} м` : `${esc(REACH_CATEGORY_NAMES[int(b.reach)] || '')} · ${reachRadius(int(b.reach)).toFixed(1)} м`}${w.usesLibrary ? ' · из бестиария' : ' · своё'}</small></span>
      <button class="icon-btn icon-btn--danger editor-weapon-del" type="button" data-editor-action="remove-weapon" data-index="${i}" title="Удалить оружие" aria-label="Удалить оружие">${icon('x')}</button>
    </summary>
    <div class="editor-weapon-body">
      <div class="editor-grid editor-grid--3">
        ${inputField('Название оружия', `weapons.${i}.baseDef.name`, b.name)}
        ${selectField('Тип', `weapons.${i}.baseDef.kind`, b.kind, kinds, { structural: true })}
        ${inputField('Урон (формула)', `weapons.${i}.baseDef.damage`, b.damage, { placeholder: '1d6, 1d8+1, 2d4', hint: 'Кости + плоские модификаторы; Модификатор урона добавляется в бою.' })}
        ${selectField('Размер', `weapons.${i}.baseDef.size`, int(b.size), sizeOptions)}
        ${isRanged
    ? `${selectField('Использование', `weapons.${i}.baseDef.ranged.usesDm`, b.ranged?.usesDm ? '1' : '0', [['0', 'Без Модификатора урона'], ['1', 'Добавляет Модификатор урона']])}
             ${inputField('Перезарядка, действий', `weapons.${i}.baseDef.ranged.reload`, b.ranged?.reload ?? 2, { type: 'number', number: true, min: 1, max: 10, step: 1 })}`
    : `${selectField('Досягаемость', `weapons.${i}.baseDef.reach`, int(b.reach), reachOptions)}${isShield ? inputField('Пассивный блок, локаций', `weapons.${i}.baseDef.passive`, b.passive ?? 0, { type: 'number', number: true, min: 0, max: 5, step: 1, hint: '0 — щит не даёт пассивного блока.' }) : ''}`}
        ${!isRanged && !isNatural ? selectField('Хват', `weapons.${i}.hands`, handsValue(w.hands), HANDS_OPTIONS, { hint: 'Двуручное оружие недоступно, пока руки заняты захватом.' }) : ''}
        ${selectField('Боевой стиль', `weapons.${i}.styleId`, w.styleId, styleOptions)}
        ${inputField('Прочность (ОЗ)', `weapons.${i}.baseDef.hp`, b.hp, { type: 'number', number: true, min: 1, max: 999, step: 1 })}
        ${inputField('Броня предмета (AP)', `weapons.${i}.baseDef.ap`, b.ap, { type: 'number', number: true, min: 0, max: 30, step: 1 })}
        ${inputField('Вес / ENC', `weapons.${i}.baseDef.enc`, b.enc, { type: 'number', number: true, min: 0, max: 100, step: 1 })}
      </div>
      ${isRanged ? `<div class="editor-grid editor-grid--3">
        ${inputField('Близкая дистанция, м', `weapons.${i}.baseDef.ranged.range.0`, b.ranged?.range?.[0] ?? 10, { type: 'number', number: true, min: 1, max: 1000, step: 1 })}
        ${inputField('Эффективная дистанция, м', `weapons.${i}.baseDef.ranged.range.1`, b.ranged?.range?.[1] ?? 30, { type: 'number', number: true, min: 1, max: 1000, step: 1 })}
        ${inputField('Дальняя дистанция, м', `weapons.${i}.baseDef.ranged.range.2`, b.ranged?.range?.[2] ?? 60, { type: 'number', number: true, min: 1, max: 1000, step: 1, hint: 'На дальней дистанции урон вдвое.' })}
      </div>` : ''}
      <div class="editor-weapon-lines">
        <div class="editor-line"><span class="field-label">Особые эффекты оружия</span><div class="editor-tag-checks">${effectBoxes}</div></div>
        <div class="editor-line"><span class="field-label">Свойства</span><div class="editor-tag-checks">${propBoxes}</div></div>
      </div>
      <div class="editor-grid editor-grid--2">
        ${checkboxField('Можно парировать этим оружием', `weapons.${i}.baseDef.canParry`, b.canParry)}
        ${inputField('Описание (необязательно)', `weapons.${i}.baseDef.description`, b.description || '', { placeholder: 'Короткая строка для карточки оружия' })}
      </div>
      ${w.usesLibrary ? `<div class="editor-hint">${icon('info')} Оружие взято из бестиария. Любое изменение характеристик превратит его в собственную копию для этого бойца.</div>` : ''}
    </div>
  </details>`;
}

function weaponsHtml(d) {
  const cards = (d.weapons || []).map((w, i) => weaponCardHtml(d, w, i)).join('');
  const libOptions = Object.entries(WEAPONS).map(([id, w]) => `<option value="${esc(id)}">${esc(w.name)} · ${esc(w.damage)}</option>`).join('');
  return `<div class="editor-weapons">${cards || `<div class="editor-note">${icon('info')} Оружие не добавлено — боец будет драться кулаками. Можно добавить готовое оружие из бестиария или создать своё.</div>`}</div>
    <div class="editor-add-weapon">
      <label class="editor-field"><span class="field-label">Добавить из бестиария</span><div class="editor-add-row"><select class="select" id="editorLibraryWeapon">${libOptions}</select><button class="btn btn-outline btn-sm" type="button" data-editor-action="add-library-weapon">${icon('plus')} Добавить</button></div></label>
      <button class="btn btn-outline btn-sm" type="button" data-editor-action="add-weapon">${icon('plus')} Создать своё оружие</button>
    </div>`;
}

function magicHtml(d) {
  const m = d.magic || magicDraftFrom(null);
  const rank = THEISM_RANKS.find((r) => r.id === m.theismRank) ?? THEISM_RANKS[0];
  const pow = num(d.stats?.pow);
  const reserve = Math.floor(pow * (rank.reserve || 0));
  const binding = num(m.skills?.binding);
  const limit = 3 * Math.max(0, Math.ceil(binding / 10));
  const knownSpirits = m.spells?.spirits || [];
  const spiritGroups = Object.entries(SPIRIT_TYPES).map(([typeId, type]) => {
    const items = SPIRITS_BY_TYPE[typeId] || [];
    const count = items.filter((sp) => knownSpirits.includes(sp.id)).length;
    const boxes = items.map((sp) => `<label class="editor-tag-check${sp.hostile ? ' is-hostile' : ''}" title="${esc(sp.desc)}"><input type="checkbox" data-edit-path="magic.spells.spirits" data-edit-list="1" value="${esc(sp.id)}" ${knownSpirits.includes(sp.id) ? 'checked' : ''}><span>${esc(sp.name)} <em class="muted">· POW ${sp.pow} · Инт. ${sp.intensity}${sp.hostile ? ' · враждебный' : ''}</em></span></label>`).join('');
    return `<details class="magic-spirit-group"${count ? ' open' : ''}><summary><b>${esc(type.name)}</b> <span class="muted">${count ? `выбрано: ${count}` : ''}</span><small>${esc(type.desc)}</small></summary><div class="magic-pick-list">${boxes}</div></details>`;
  }).join('');
  const spellBoxes = (schoolId) => {
    const chosen = m.spells?.[schoolId] || [];
    return Object.values(SPELL_LISTS[schoolId] || {}).map((sp) => `<label class="editor-tag-check" title="${esc(sp.desc)}"><input type="checkbox" data-edit-path="magic.spells.${schoolId}" data-edit-list="1" value="${esc(sp.id)}" ${chosen.includes(sp.id) ? 'checked' : ''}><span>${esc(sp.name)}</span></label>`).join('');
  };
  const schoolSection = (school) => {
    const skillInputs = (school.skillIds || []).map((id) => {
      const sk = MAGIC_SKILLS.find((x) => x.id === id);
      if (!sk) return '';
      return `<label class="editor-skill"><span>${esc(sk.name)}</span><input class="input" type="number" min="0" max="300" step="1" data-edit-number="1" data-edit-path="magic.skills.${id}" value="${esc(m.skills?.[id] ?? 0)}"></label>`;
    }).join('');
    const isSpirits = school.kind === 'spirits';
    const count = isSpirits ? knownSpirits.length : (m.spells?.[school.id] || []).length;
    const countLabel = isSpirits ? `духов: ${count} из ${SPIRITS.length}` : `заклинаний: ${count}`;
    const content = isSpirits ? `<div class="magic-spirit-groups">${spiritGroups}</div>` : `<div class="magic-pick-list">${spellBoxes(school.id)}</div>`;
    return `<details class="magic-school" open data-magic-school="${school.id}">
      <summary class="magic-school-head">${icon(school.uiIcon)} <strong>${esc(school.editorTitle || school.name)}</strong><span class="magic-school-count">${countLabel}</span></summary>
      <div class="magic-school-body">
        <div class="editor-skills-grid editor-skills-grid--school">${skillInputs}</div>
        ${content}
      </div>
    </details>`;
  };
  const sections = MAGIC_SCHOOLS.slice().sort((a, b) => (a.editorOrder ?? 99) - (b.editorOrder ?? 99)).map(schoolSection).join('');
  const limits = `MP=${pow}; резерв преданности ${reserve} MP (${esc(rank.name)}); предел POW духа ${limit} (Связывание ${binding}%); теизм: Интенсивность ${Math.max(1, Math.floor(num(m.skills?.devotion) / 10))}; колдовство: Интенсивность ${Math.max(1, Math.floor(num(m.skills?.invocation) / 10))}, пул формирования ${Math.ceil(num(m.skills?.shaping) / 10)}; мистицизм: макс. Интенсивность ${Math.floor(num(m.skills?.mysticism) / 20)}, вместимость ${Math.floor(num(m.skills?.meditation) / 10)}, активных талантов до ${Math.floor(pow / 2)}.`;
  return `<div class="magic-rank-row">${selectField('Ранг в культе (для теизма)', 'magic.theismRank', m.theismRank, THEISM_RANKS.map((r) => [r.id, `${r.name} · резерв ${Math.round(r.reserve * 100)}% POW`]))}<div class="editor-field editor-field--note"><span class="field-label">Производные магии</span><small class="editor-hint">${esc(limits)}</small></div></div>
    <div class="editor-hint" style="margin:4px 0 9px">${icon('info')} Каждая школа — отдельный раздел: раскройте его, чтобы задать навыки школы и выбрать заклинания или духов. Заголовок раздела сворачивает и разворачивает его.</div>
    <div class="magic-schools">${sections}</div>
    <div class="editor-hint" style="margin-top:9px">${icon('info')} Бойцы без магических навыков и существ играются как обычно. MP восстанавливаются только в новом бою; снятие своей магии в бою — свободное действие.</div>`;
}

function editorHtml(d, existingId, deleteArmed) {
  const errors = validateDraft(d);
  const artChoices = ART_OPTIONS.map(([path, label]) => `<button class="editor-token-choice${d.art === path ? ' is-selected' : ''}" type="button" data-editor-art="${esc(path)}" title="${esc(label)}"><img src="${esc(path)}" alt="${esc(label)}"></button>`).join('');
  const customArt = String(d.art || '').startsWith('data:') ? `<div class="editor-token-custom is-selected" title="Ваше изображение"><img src="${esc(d.art)}" alt="Загруженный портрет"><span>Загружено</span></div>` : '';
  return `<div class="editor" id="editorRoot">
    <div class="editor-topline">
      <div class="editor-topline-text">${existingId ? `${icon('settings')} Редактируется собственный шаблон` : `${icon('sparkle')} Новый собственный шаблон · ещё не сохранён`}<small>Всё хранится локально в браузере и сразу появляется в конструкторе боя.</small></div>
      <div class="editor-topline-actions">
        <button class="btn btn-outline btn-sm" type="button" data-editor-action="new">${icon('plus')} Новый</button>
        <button class="btn btn-outline btn-sm" type="button" data-editor-action="duplicate">${icon('copy')} Дублировать</button>
      </div>
    </div>
    <div class="editor-layout">
      <div class="editor-form" id="editorForm">
        <section class="editor-section">
          <div class="editor-section-head"><span class="editor-section-num">1</span><div><h3>Имя и образ</h3><p>Кто это и как он выглядит на поле</p></div></div>
          <div class="editor-grid editor-grid--3">
            ${inputField('Имя *', 'name', d.name, { placeholder: 'Например: Морра' })}
            ${inputField('Полное имя', 'fullName', d.fullName, { placeholder: 'Морра из Топей' })}
            ${inputField('Роль / тип', 'role', d.role, { placeholder: 'Стрелок, зверь, вождь…' })}
            ${inputField('Эпитет', 'epithet', d.epithet, { placeholder: 'Краткая подпись под именем' })}
            ${selectField('Вид', 'kind', d.kind, [['human', 'Человек'], ['creature', 'Существо / зверь']])}
            ${selectField('Лагерь и сторона по умолчанию', 'camp', d.camp, [['hero', 'Знамя Зари · герой (игрок)'], ['rival', 'Багровый Рок · соперник (Мастер)'], ['beast', 'Багровый Рок · зверь (Мастер)']])}
            ${selectField('Акцентный цвет', 'accent', d.accent, [['#c98d4b', 'Золото'], ['#b9563f', 'Киноварь'], ['#6a9270', 'Мох'], ['#8f4055', 'Багрянец'], ['#5f86a6', 'Сталь'], ['#8d72a8', 'Слива']])}
            ${inputField('Базовая скорость, м', 'moveBase', d.moveBase, { type: 'number', number: true, min: 1, max: 20, step: 1, hint: 'До штрафов брони, усталости и перегруза' })}
            ${inputField('Верховая езда, %', 'riding', d.riding ?? 30, { type: 'number', number: true, min: 0, max: 300, step: 1, hint: 'Ограничивает боевые стили верхом без черты «Конный бой»' })}
            ${selectField('Скакун', 'mountId', d.mountId ?? '', [['', 'Без скакуна'], ...Object.values(MOUNTS).map((m) => [m.id, `${m.name} · скорость ${m.move} м · SIZ ${m.siz} · ${m.hp} ОЗ`])], { hint: 'В бою можно сесть в седло: «Ещё → Сесть в седло» (1 ОД)' })}
          </div>
          <div class="editor-grid editor-grid--2" style="margin-top:9px">
            ${textareaField('Описание для листа бойца', 'blurb', d.blurb, 'Пара строк о происхождении и манере боя.')}
            <div class="editor-field"><span class="field-label">Портрет</span>
              <div class="editor-token-picker">${customArt}${artChoices}
                <label class="editor-upload" title="Загрузить свою картинку"><input type="file" id="editorArtUpload" accept="image/png,image/jpeg,image/webp"><span>${icon('plus')} Своё изображение</span><small>JPG / PNG / WebP, обрежется в квадрат 256×256</small></label>
              </div>
              <small class="editor-hint">Нажмите на портрет, чтобы выбрать его для бойца.</small>
            </div>
          </div>
          <div class="editor-grid editor-grid--2" style="margin-top:4px">
            ${checkboxField('Нежить', 'flags.undead', d.flags?.undead, { hint: 'Игнорирует последствия серьёзных ран; тяжёлое ранение конечности разрушает её, торса или головы — уничтожает.' })}
          </div>
        </section>

        <section class="editor-section">
          <div class="editor-section-head"><span class="editor-section-num">2</span><div><h3>Характеристики</h3><p>От них считаются ОД, инициатива, урон, удача и лечение</p></div></div>
          <div class="editor-stats-grid">
            ${[['str', 'STR · Сила', 1, 200], ['con', 'CON · Телосложение', 1, 100], ['siz', 'SIZ · Размер', 1, 200], ['dex', 'DEX · Ловкость', 1, 100], ['int', 'INT / INS · Интеллект', 1, 100], ['pow', 'POW · Воля', 1, 100], ['cha', 'CHA · Харизма', 1, 100]].map(([key, label, min, max]) => `<label class="editor-stat"><span>${esc(label)}</span><input class="input" type="number" min="${min}" max="${max}" step="1" data-edit-number="1" data-edit-path="stats.${key}" value="${esc(d.stats?.[key] ?? '')}"></label>`).join('')}
          </div>
          <div class="editor-derived-line" id="editorDerivedLine">${previewDerivedLine(d)}</div>
        </section>

        <section class="editor-section">
          <div class="editor-section-head"><span class="editor-section-num">3</span><div><h3>Анатомия и броня</h3><p>Локации попадания d20, их ОЗ и защита</p></div></div>
          <div class="editor-grid editor-grid--2">
            ${selectField('Анатомия', 'anatomyPreset', d.anatomyPreset, [['human', 'Человек · 7 стандартных локаций'], ['wolf', 'Волк / хищник · 7 локаций'], ['bear', 'Медведь / тяжёлый зверь · 7 локаций'], ['centaur', 'Кентавр · 10 локаций'], ['custom', 'Своя анатомия (свободно)']], { structural: true })}
            <div class="editor-field editor-field--note"><span class="field-label">Подсказка</span><small class="editor-hint">${d.anatomyPreset === 'human' ? 'ОЗ человека = функция CON + SIZ; изменяйте характеристики — ОЗ пересчитается.' : d.anatomyPreset === 'custom' ? 'Задайте локации, их диапазоны d20, ОЗ, AP, ENC и природную броню.' : 'ОЗ можно настроить под свой бестиарий; броня и природная защита редактируются.'}</small></div>
          </div>
          ${locationRowsHtml(d)}
          ${locationsTableHtml(d)}
        </section>

        <section class="editor-section">
          <div class="editor-section-head"><span class="editor-section-num">4</span><div><h3>Боевые стили и навыки</h3><p>Стиль определяет шанс атаки и парирования оружием</p></div></div>
          ${stylesHtml(d)}
          <div class="editor-subhead">Навыки</div>
          ${skillsHtml(d)}
        </section>

        <section class="editor-section">
          <div class="editor-section-head"><span class="editor-section-num">5</span><div><h3>Оружие</h3><p>Рукопашное, дистанционное, щиты и природное оружие существ</p></div></div>
          ${weaponsHtml(d)}
        </section>

        <section class="editor-section">
          <div class="editor-section-head"><span class="editor-section-num">6</span><div><h3>Магия</h3><p>Народная магия, теизм, мистицизм, колдовство и связанные духи анимиста</p></div></div>
          ${magicHtml(d)}
        </section>
      </div>
      <aside class="editor-side">
        <div class="editor-side-sticky">
          <div class="editor-preview" id="editorPreview">${previewHtml(d)}</div>
          <div class="editor-errors" id="editorErrors">${editorErrorsHtml(errors)}</div>
          <div class="editor-side-hint">${icon('info')} Проверка шаблона выполняется сразу. Кнопка сохранения станет активной, когда все поля корректны.</div>
        </div>
      </aside>
    </div>
    <div class="editor-footer" id="editorFooter">
      <div class="editor-footer-left">
        ${existingId ? `<button class="btn btn-outline btn-sm editor-delete-btn${deleteArmed ? ' is-armed' : ''}" type="button" data-editor-action="delete">${icon('x')} ${deleteArmed ? 'Нажмите ещё раз, чтобы удалить' : 'Удалить шаблон'}</button>` : ''}
        <span class="editor-footer-status" id="editorSaveStatus">${errors.length ? `Есть замечания: ${errors.length}` : 'Шаблон корректен'}</span>
      </div>
      <div class="modal-foot-actions">
        <button class="btn btn-outline" type="button" data-modal-close>${icon('x')} Отмена</button>
        <button class="btn btn-gold" type="button" id="editorSaveBtn" data-editor-action="save" ${errors.length ? 'disabled' : ''}>${icon('check')} ${existingId ? 'Сохранить изменения' : 'Сохранить бойца'}</button>
      </div>
    </div>
  </div>`;
}

function previewDerivedLine(d) {
  const p = computePreview(d);
  return `<span>ОД <b>${p.apBase}</b></span><span>Инициатива <b>${p.initiative >= 0 ? '+' : ''}${p.initiative}</b></span><span>Мод. урона <b>${esc(p.dm.label)}</b></span><span>Удача <b>${p.luck}</b></span><span>Заживление <b>${p.healing}</b></span><span>Броня <b>−${p.armorPenalty}</b></span><span>Скорость <b>${p.speed} м</b></span>`;
}

function editorErrorsHtml(errors) {
  if (!errors.length) return `<div class="editor-ok">${icon('check')} <strong>Всё готово.</strong> Шаблон можно сохранять.</div>`;
  return `<div class="editor-error-title">${icon('alert')} Исправьте до сохранения:</div><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`;
}

// ─────────────────────────── Контроллер редактора ───────────────────────────

export function createEditor({ modalOpen, closeModal, shellHtml, notify, closeBuilderAfterEditor = null }) {
  let draft = null;
  let existingId = null;
  let deleteArmed = false;
  let returnOptions = null;
  let rootHandler = null;
  let libWeaponEl = null;

  function markDraftName() {
    draft.name = String(draft.name || '');
  }

  function findWeaponFromPath(path) {
    const m = /^weapons\.(\d+)\./.exec(String(path));
    return m ? draft.weapons[Number(m[1])] : null;
  }

  function markWeaponEdited(w, index) {
    if (!w) return;
    if (w.usesLibrary) {
      w.usesLibrary = false;
      const newId = `custom-${w.uid}`;
      w.weaponId = newId;
      w.baseDef.id = newId;
    }
    if (index !== undefined && draft.weapons[index]) draft.weapons[index] = w;
  }

  function nextWeaponUid() {
    let n = 1;
    while (draft.weapons.some((w) => w.uid === `w${n}`)) n++;
    return `w${n}`;
  }
  function nextStyleId() {
    let n = 1;
    while (draft.styles.some((s) => s.id === `style${n}`)) n++;
    return `style${n}`;
  }
  function defaultHandsForBase(base) {
    if (base.kind === 'natural') return [];
    return ['rArm'];
  }
  function newCustomWeapon() {
    const uid = nextWeaponUid();
    const base = normalizeBaseDef(emptyBaseDef());
    return { uid, weaponId: `custom-${uid}`, styleId: draft.styles[0]?.id || '', hands: ['rArm'], usesLibrary: false, baseDef: { ...base, id: `custom-${uid}` } };
  }

  function applyKindChange(index, kind) {
    const w = draft.weapons[index];
    if (!w) return;
    const b = w.baseDef;
    b.kind = kind;
    if (kind === 'ranged') {
      b.natural = false;
      b.reach = null;
      if (!b.ranged) b.ranged = { range: [10, 30, 60], reload: 2, usesDm: false, power: 0, impaleSize: null };
      w.hands = ['rArm'];
    } else if (kind === 'natural') {
      b.natural = true;
      b.reach = b.reach == null ? 0 : b.reach;
      b.enc = 0;
      b.hp = Math.max(1, int(b.hp) || 999);
      if (int(b.hp) < 900) b.hp = 999;
      b.canParry = false;
      b.passive = 0;
      b.ranged = null;
      w.hands = [];
    } else {
      b.natural = false;
      b.ranged = null;
      if (b.reach == null) b.reach = 2;
      if (kind === 'shield') { b.passive = int(b.passive) > 0 ? int(b.passive) : 2; b.canParry = true; }
      else b.passive = 0;
      if (!w.hands?.length) w.hands = ['rArm'];
    }
    markWeaponEdited(w, index);
  }

  function addLocation() {
    const locs = draft.locations;
    let best = -1; let bestWidth = 0;
    for (let i = 0; i < locs.length; i++) {
      const lo = Number(locs[i].range?.[0]); const hi = Number(locs[i].range?.[1]);
      if (Number.isInteger(lo) && Number.isInteger(hi) && hi - lo > bestWidth) { best = i; bestWidth = hi - lo; }
    }
    let n = 1; while (locs.some((l) => l.key === `loc${n}`)) n++;
    const key = `loc${n}`;
    const hpDefault = Math.max(1, Math.round(defaultHpFor(locs, draft.stats)[locs[0]?.key] || 5));
    const newLoc = { key, name: `Локация ${n}`, short: `Л${n}`, type: 'limb', vital: false, range: [1, 1] };
    if (best >= 0 && bestWidth >= 1) {
      const target = locs[best];
      const lo = int(target.range[0]); const hi = int(target.range[1]);
      const mid = Math.floor((lo + hi) / 2);
      target.range = [lo, mid];
      newLoc.range = [mid + 1, hi];
    }
    locs.push(newLoc);
    draft.hp[key] = hpDefault;
    draft.armor[key] = { ap: 0, enc: 0, natural: true };
  }

  function removeLocation(index) {
    if ((draft.locations || []).length <= 1) { notify('Нельзя удалить последнюю локацию.', 'danger'); return; }
    const loc = draft.locations[index];
    draft.locations.splice(index, 1);
    if (loc) { delete draft.hp[loc.key]; delete draft.armor[loc.key]; }
  }

  function renderEditor() {
    if (!draft) return;
    const prevLayout = document.querySelector('.editor-layout');
    const prevScroll = prevLayout ? prevLayout.scrollTop : 0;
    modalOpen(shellHtml({
      eyebrow: 'Редактор персонажей',
      title: existingId ? 'Редактирование бойца' : 'Новый боец или существо',
      subtitle: 'Свободные характеристики, анатомия, броня, стили и оружие. Шаблон сохраняется в этом браузере.',
      iconName: 'settings',
      body: editorHtml(draft, existingId, deleteArmed),
      footer: '',
    }), {
      size: 'editor', kind: 'editor', closable: true,
      onClose: () => {
        const opts = returnOptions;
        returnOptions = null;
        draft = null;
        existingId = null;
        opts?.onClose?.();
      },
    });
    libWeaponEl = document.getElementById('editorLibraryWeapon');
    const nextLayout = document.querySelector('.editor-layout');
    if (nextLayout && prevScroll > 0) nextLayout.scrollTop = prevScroll;
    const root = document.getElementById('editorRoot');
    if (root) {
      rootHandler = (e) => handleEditorEvent(e);
      root.addEventListener('click', rootHandler);
      root.addEventListener('input', rootHandler);
      root.addEventListener('change', rootHandler);
    }
  }

  function updateLive() {
    if (!draft) return;
    const preview = document.getElementById('editorPreview');
    if (preview) preview.innerHTML = previewHtml(draft);
    const derived = document.getElementById('editorDerivedLine');
    if (derived) derived.innerHTML = previewDerivedLine(draft);
    const errEl = document.getElementById('editorErrors');
    const errors = validateDraft(draft);
    if (errEl) errEl.innerHTML = editorErrorsHtml(errors);
    const saveBtn = document.getElementById('editorSaveBtn');
    if (saveBtn) saveBtn.disabled = errors.length > 0;
    const status = document.getElementById('editorSaveStatus');
    if (status) status.textContent = errors.length ? `Есть замечания: ${errors.length}` : 'Шаблон корректен';
    if (errors.length === 0 && deleteArmed) { /* deleting stays armed only until another action */ }
  }

  function refreshWeaponSummary(index) {
    const w = draft.weapons?.[index];
    const card = document.querySelector(`.editor-weapon[data-weapon-index="${index}"]`);
    if (!w || !card) return;
    const b = w.baseDef;
    const strong = card.querySelector('.editor-weapon-head strong');
    const small = card.querySelector('.editor-weapon-head small');
    if (strong) strong.textContent = b.name || 'Оружие';
    if (small) {
      const reachText = b.kind === 'ranged'
        ? `дальность ${(b.ranged?.range || []).join('/')} м`
        : `${REACH_CATEGORY_NAMES[int(b.reach)] || ''} · ${reachRadius(int(b.reach)).toFixed(1)} м`;
      small.textContent = `${b.damage || '—'} · ${SIZE_NAMES[int(b.size)] || ''} · ${reachText}${w.usesLibrary ? ' · из бестиария' : ' · своё'}`;
    }
  }

  function handleLiveInput(target) {
    const path = target.dataset.editPath;
    if (!path) return false;
    // Чекбоксы-списки (эффекты, свойства)
    if (target.dataset.editList) {
      const arr = getAt(draft, path);
      const list = Array.isArray(arr) ? arr : [];
      const val = target.value;
      if (target.checked) { if (!list.includes(val)) list.push(val); }
      else { const idx = list.indexOf(val); if (idx >= 0) list.splice(idx, 1); }
      setAt(draft, path, list);
      const w = findWeaponFromPath(path);
      if (w?.usesLibrary) {
        const idx = Number(/^weapons\.(\d+)/.exec(path)[1]);
        markWeaponEdited(w, idx);
        refreshWeaponSummary(idx);
      }
      updateLive();
      return true;
    }
    if (path.endsWith('.hands')) {
      setAt(draft, path, handsFromValue(target.value));
      updateLive();
      return true;
    }
    if (target.dataset.editNumber) {
      const raw = target.value.trim();
      let val = raw === '' ? '' : Number(raw);
      if (typeof val === 'number' && Number.isNaN(val)) val = raw;
      setAt(draft, path, val);
    } else if (target.type === 'checkbox') {
      setAt(draft, path, target.checked);
    } else {
      setAt(draft, path, target.value);
      if (/^weapons\.\d+\.baseDef\.ranged\.usesDm$/.test(path)) setAt(draft, path, target.value === '1');
      if (/^weapons\.\d+\.baseDef\.kind$/.test(path)) return false; // структурный — обработан в change
    }
    if (/^weapons\.\d+\.baseDef\./.test(path)) {
      const idx = Number(/^weapons\.(\d+)\./.exec(path)[1]);
      const w = draft.weapons[idx];
      if (w && !w.usesLibrary) { w.baseDef.id = `custom-${w.uid}`; }
      if (w?.usesLibrary) {
        markWeaponEdited(w, idx);
      }
      if (w) refreshWeaponSummary(idx);
    }
    updateLive();
    return true;
  }

  function handleStructuralChange(target) {
    const path = target.dataset.editPath || '';
    if (path === 'anatomyPreset') {
      applyAnatomyPreset(draft, target.value);
      deleteArmed = false;
      renderEditor();
      return true;
    }
    if (path.endsWith('.unarmed') && /^styles\./.test(path)) {
      const idx = Number(/^styles\.(\d+)/.exec(path)[1]);
      if (target.checked) draft.styles.forEach((s, i) => { if (i !== idx) s.unarmed = false; });
      else draft.styles[idx].unarmed = false;
      renderEditor();
      return true;
    }
    if (/^weapons\.\d+\.baseDef\.kind$/.test(path)) {
      const idx = Number(/^weapons\.(\d+)\./.exec(path)[1]);
      applyKindChange(idx, target.value);
      renderEditor();
      return true;
    }
    if (/^locations\.\d+\.type$/.test(path)) {
      const idx = Number(/^locations\.(\d+)\./.exec(path)[1]);
      draft.locations[idx].type = target.value;
      draft.locations[idx].vital = target.value === 'vital';
      renderEditor();
      return true;
    }
    if (/^locations\.\d+\.key$/.test(path)) {
      const idx = Number(/^locations\.(\d+)\./.exec(path)[1]);
      const oldKey = draft.locations[idx].key;
      const newKey = target.value;
      if (oldKey !== newKey) {
        if (draft.hp?.[oldKey] !== undefined) { draft.hp[newKey] = draft.hp[oldKey]; delete draft.hp[oldKey]; }
        if (draft.armor?.[oldKey]) { draft.armor[newKey] = draft.armor[oldKey]; delete draft.armor[oldKey]; }
        draft.locations[idx].key = newKey;
      }
      renderEditor();
      return true;
    }
    return false;
  }

  function handleEditorEvent(e) {
    const target = e.target;
    if (e.type === 'input' || e.type === 'change') {
      // 1. Кнопки-плитки портрета обрабатываются по клику, не здесь.
      if (target.id === 'editorArtUpload' && e.type === 'change') { handleArtUpload(target); return; }
      if (target.dataset?.editorArt) return;
      const path = target.dataset?.editPath;
      if (!path) return;
      if (target.type === 'file') return;
      if (e.type === 'input') {
        // Для select/checkbox/файлов используем только change (input у select тоже бывает).
        if (target.tagName === 'SELECT' || target.type === 'checkbox') return;
        // onChange-поля с data-edit-structural обрабатываются в change
        if (target.dataset.editStructural === '1') return;
        // Изменения, требующие перерисовки, откладываем до change
        if (/^weapons\.\d+\.baseDef\.kind$/.test(path) || path === 'anatomyPreset') return;
        if (/^locations\.\d+\.(key|type)$/.test(path)) return;
        if (/^styles\.\d+\.unarmed$/.test(path)) return;
        if (handleLiveInput(target)) {
          // Для live-полей оружия из бестиария handleLiveInput сам вызывает renderEditor
        }
        return;
      }
      // change
      if (target.tagName === 'SELECT' || target.type === 'checkbox' || target.dataset.editStructural === '1') {
        if (handleStructuralChange(target)) return;
      }
      handleLiveInput(target);
      return;
    }
    if (e.type !== 'click') return;
    const artBtn = target.closest('[data-editor-art]');
    if (artBtn) {
      draft.art = artBtn.dataset.editorArt;
      deleteArmed = false;
      renderEditor();
      return;
    }
    const actionBtn = target.closest('[data-editor-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.editorAction;
    if (action === 'add-style') {
      draft.styles.push({ id: nextStyleId(), name: `Стиль ${draft.styles.length + 1}`, value: 50, trait: '', unarmed: false });
      deleteArmed = false;
      renderEditor();
      return;
    }
    if (action === 'remove-style') {
      if (draft.styles.length <= 1) { notify('Нужен хотя бы один боевой стиль.', 'info'); return; }
      const idx = Number(actionBtn.dataset.index);
      const removed = draft.styles.splice(idx, 1)[0];
      const fallback = draft.styles[0].id;
      for (const w of draft.weapons) if (w.styleId === removed.id) w.styleId = fallback;
      deleteArmed = false;
      renderEditor();
      return;
    }
    if (action === 'add-location') {
      addLocation();
      deleteArmed = false;
      renderEditor();
      return;
    }
    if (action === 'remove-location') {
      removeLocation(Number(actionBtn.dataset.index));
      if (rootHandler) renderEditor();
      return;
    }
    if (action === 'add-weapon') {
      draft.weapons.push(newCustomWeapon());
      deleteArmed = false;
      renderEditor();
      return;
    }
    if (action === 'add-library-weapon') {
      const id = libWeaponEl?.value || Object.keys(WEAPONS)[0];
      const lib = WEAPONS[id];
      if (!lib) { notify('Оружие не найдено.', 'danger'); return; }
      const uid = nextWeaponUid();
      draft.weapons.push({ uid, weaponId: id, styleId: draft.styles[0]?.id || '', hands: lib.kind === 'ranged' || lib.kind === 'natural' ? (lib.kind === 'ranged' ? ['rArm'] : []) : ['rArm'], usesLibrary: true, baseDef: normalizeBaseDef(lib) });
      draft.weapons[draft.weapons.length - 1].baseDef.id = id;
      deleteArmed = false;
      renderEditor();
      return;
    }
    if (action === 'remove-weapon') {
      const idx = Number(actionBtn.dataset.index);
      draft.weapons.splice(idx, 1);
      deleteArmed = false;
      renderEditor();
      return;
    }
    if (action === 'new') {
      draft = blankDraft(); existingId = null; deleteArmed = false; returnOptions && (returnOptions.dirty = true);
      renderEditor();
      return;
    }
    if (action === 'duplicate') {
      draft = clone(draft);
      draft.id = createCustomTemplateId();
      draft.name = `${String(draft.name || 'Боец').trim() || 'Боец'} (копия)`;
      existingId = null; deleteArmed = false;
      renderEditor();
      return;
    }
    if (action === 'delete') {
      if (!existingId) return;
      if (!deleteArmed) { deleteArmed = true; renderEditor(); return; }
      try {
        deleteCustomTemplate(existingId);
        notify('Пользовательский шаблон удалён.', 'info', 'x');
        const opts = returnOptions; returnOptions = null;
        draft = null; existingId = null; deleteArmed = false;
        closeModal({ force: true, silent: true });
        opts?.onClose?.();
      } catch (err) {
        notify(err.message || 'Не удалось удалить шаблон.', 'danger');
      }
      return;
    }
    if (action === 'save') {
      const errors = validateDraft(draft);
      if (errors.length) {
        updateLive();
        notify('Шаблон пока не сохранён: исправьте замечания в списке справа.', 'danger');
        return;
      }
      try {
        const tpl = buildTemplate(draft);
        saveCustomTemplate(tpl);
        notify(`Шаблон «${tpl.name}» сохранён и доступен в конструкторе боя.`, 'gold', 'check');
        const opts = returnOptions; returnOptions = null;
        draft = null; existingId = null; deleteArmed = false;
        closeModal({ force: true, silent: true });
        opts?.onClose?.();
      } catch (err) {
        console.error(err);
        notify(err.message || 'Не удалось сохранить шаблон. Проверьте свободное место в localStorage.', 'danger', 'alert', 4800);
      }
      return;
    }
  }

  function handleArtUpload(input) {
    const file = input.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { notify('Выберите изображение PNG, JPG или WebP.', 'danger'); input.value = ''; return; }
    if (file.size > 5 * 1024 * 1024) { notify('Файл больше 5 МБ — выберите изображение поменьше.', 'danger'); input.value = ''; return; }
    const reader = new FileReader();
    reader.onerror = () => { notify('Не удалось прочитать файл изображения.', 'danger'); };
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => { notify('Не удалось распознать изображение.', 'danger'); input.value = ''; };
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = 256; c.height = 256;
          const g = c.getContext('2d');
          g.fillStyle = '#1c1b17';
          g.fillRect(0, 0, 256, 256);
          const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
          const sx = ((img.naturalWidth || img.width) - side) / 2;
          const sy = ((img.naturalHeight || img.height) - side) / 2;
          g.drawImage(img, sx, sy, side, side, 0, 0, 256, 256);
          const data = c.toDataURL('image/jpeg', 0.86);
          if (draft) { draft.art = data; renderEditor(); notify('Портрет загружен и обрезан по центру.', 'gold', 'check', 2400); }
        } catch (err) {
          console.error(err);
          notify('Не удалось обработать изображение.', 'danger');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function openEditor(templateId = null, opts = {}) {
    try {
      reloadCustomTemplates();
    } catch { /* noop */ }
    returnOptions = { ...opts };
    deleteArmed = false;
    if (templateId) {
      const tpl = getRoster(templateId);
      if (!tpl || !tpl.custom) {
        notify('Этот шаблон нельзя редактировать: изменять можно только собственных бойцов.', 'info');
        return;
      }
      draft = draftFromTemplate(tpl);
      existingId = templateId;
    } else {
      existingId = null;
      draft = blankDraft();
    }
    renderEditor();
  }

  function closeEditor() {
    closeModal({ force: true, silent: true });
    const opts = returnOptions;
    returnOptions = null;
    draft = null;
    existingId = null;
    opts?.onClose?.();
  }

  return { openEditor, closeEditor };
}

// Чистые функции редактора экспортируются для модульных тестов и повторного использования.
export { validateDraft, buildTemplate, draftFromTemplate, blankDraft, computePreview };
