// Контрактные тесты каталогов и реестров.
// Они ловят «тихую» поломку контента: элемент добавлен в данные, но не описан метаданными,
// не имеет обработчика, ссылается на несуществующий шаблон/карту или ломает встроенного бойца.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { parseFormula } from '../src/core/dice.js';
import {
  WEAPONS, WEAPON_EFFECT_META, PROPERTY_META, WEAPON_EFFECT_LABELS, WEAPON_EFFECT_SHORT_LABELS, PROPERTY_LABELS,
} from '../src/data/weapons.js';
import {
  MAGIC_SKILLS, MAGIC_SCHOOLS, SPELL_SCHOOLS, SPELL_LISTS, ALL_SPELLS, SPIRITS, SPIRIT_TYPES, SPIRITS_BY_TYPE,
  SPIRIT_ABILITY_KINDS, THEISM_RANKS,
} from '../src/data/magic.js';
import { BUILTIN_ROSTER } from '../src/data/roster.js';
import {
  MAPS, SCENARIOS, BUILTIN_MAP_IMAGES, BUILTIN_MAP_BACKGROUNDS, normalizeCustomMap,
} from '../src/data/scenarios.js';
import { COMBAT_SKILLS, COMBAT_SKILL_IDS, SHEET_SKILLS } from '../src/data/skills.js';
import { buildTemplate, draftFromTemplate, validateDraft } from '../src/ui/editor.js';

const WEAPON_KINDS = new Set(['melee', 'ranged', 'shield', 'natural']);
const SPELL_TARGETS = new Set(['self', 'selfOrAlly', 'enemy', 'weapon']);
const META_STATUSES = new Set(['engine', 'narrative', 'constraint']);

test('Контракт оружия: поля, метки эффектов и свойств согласованы', () => {
  for (const [id, w] of Object.entries(WEAPONS)) {
    assert.equal(w.id, id, `${id}: id не совпадает с ключом каталога`);
    assert.ok(w.name && w.name.trim(), `${id}: нет названия`);
    assert.ok(WEAPON_KINDS.has(w.kind), `${id}: неизвестный тип оружия ${w.kind}`);
    assert.ok(Array.isArray(parseFormula(w.damage)) && parseFormula(w.damage).length > 0, `${id}: формула урона «${w.damage}» не разбирается`);
    assert.ok(Number.isInteger(w.size) && w.size >= 0 && w.size <= 4, `${id}: размер вне 0..4`);
    assert.ok(Number.isFinite(w.enc) && w.enc >= 0, `${id}: некорректный ENC`);
    assert.ok(Number.isInteger(w.ap) && w.ap >= 0 && Number.isInteger(w.hp) && w.hp >= 1, `${id}: некорректные AP/HP`);
    for (const effect of w.effects || []) {
      assert.ok(WEAPON_EFFECT_META[effect], `${id}: эффект «${effect}» отсутствует в WEAPON_EFFECT_META`);
      assert.equal(WEAPON_EFFECT_META[effect].status, 'engine', `${id}: эффект «${effect}» помечен как неисполняемый движком`);
    }
    for (const prop of w.properties || []) {
      assert.ok(PROPERTY_META[prop], `${id}: свойство «${prop}» отсутствует в PROPERTY_META`);
    }
    if (w.kind === 'ranged') {
      assert.ok(w.ranged && Array.isArray(w.ranged.range) && w.ranged.range.length === 3, `${id}: нет трёх дистанций`);
      assert.ok(w.ranged.range.every((v) => v > 0) && w.ranged.range[0] <= w.ranged.range[1] && w.ranged.range[1] <= w.ranged.range[2], `${id}: дистанции должны возрастать`);
      assert.ok(Number.isFinite(w.ranged.reload) && w.ranged.reload >= 1, `${id}: некорректная перезарядка`);
      assert.equal(w.reach, null, `${id}: у дистанционного оружия не должно быть досягаемости`);
    } else {
      assert.ok(Number.isInteger(w.reach) && w.reach >= 0 && w.reach <= 4, `${id}: досягаемость вне 0..4`);
    }
    if (w.kind === 'shield') assert.ok(Number.isInteger(w.passive) && w.passive >= 0, `${id}: у щита нет passive`);
  }
  for (const [id, meta] of Object.entries(WEAPON_EFFECT_META)) {
    assert.ok(meta.label && meta.label.trim(), `WEAPON_EFFECT_META.${id}: нет метки`);
    assert.ok(META_STATUSES.has(meta.status), `WEAPON_EFFECT_META.${id}: неизвестный статус ${meta.status}`);
    assert.equal(WEAPON_EFFECT_LABELS[id], meta.label);
    assert.ok(WEAPON_EFFECT_SHORT_LABELS[id]);
  }
  for (const [id, meta] of Object.entries(PROPERTY_META)) {
    assert.ok(meta.label && meta.label.trim(), `PROPERTY_META.${id}: нет метки`);
    assert.ok(META_STATUSES.has(meta.status), `PROPERTY_META.${id}: неизвестный статус ${meta.status}`);
    if (meta.status === 'narrative') assert.ok(meta.note && meta.note.trim(), `PROPERTY_META.${id}: нарративное свойство должно объяснять, почему оно не влияет на расчёты`);
    assert.equal(PROPERTY_LABELS[id], meta.label);
  }
});

test('Контракт навыков: единый реестр, встроенные бойцы не используют неизвестные навыки', () => {
  assert.equal(new Set(COMBAT_SKILL_IDS).size, COMBAT_SKILLS.length, 'id навыков должны быть уникальны');
  assert.ok(SHEET_SKILLS.length > 0, 'лист бойца должен показывать хотя бы один навык');
  assert.deepEqual(SHEET_SKILLS.map((s) => s.id), COMBAT_SKILLS.filter((s) => s.sheet).map((s) => s.id));
  for (const skill of COMBAT_SKILLS) {
    assert.ok(skill.label && skill.label.trim(), `${skill.id}: нет метки навыка`);
    assert.equal(typeof skill.sheet, 'boolean', `${skill.id}: sheet должен быть boolean`);
  }
  for (const [id, tpl] of Object.entries(BUILTIN_ROSTER)) {
    for (const key of Object.keys(tpl.skills || {})) {
      assert.ok(COMBAT_SKILL_IDS.includes(key), `${id}: неизвестный навык «${key}»`);
    }
  }
});

test('Контракт магии: школы, каталоги, заклинания и иконки согласованы', () => {
  const skillIds = MAGIC_SKILLS.map((s) => s.id);
  const schoolIds = MAGIC_SCHOOLS.map((s) => s.id);
  assert.equal(new Set(schoolIds).size, MAGIC_SCHOOLS.length, 'id школ должны быть уникальны');

  const sprite = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const school of MAGIC_SCHOOLS) {
    assert.ok(school.name && school.sectionTitle && school.uiIcon, `${school.id}: не хватает метаданных UI`);
    assert.ok(['spells', 'spirits'].includes(school.kind), `${school.id}: kind должен быть spells или spirits`);
    assert.ok(Array.isArray(school.skillIds) && school.skillIds.length > 0, `${school.id}: не указаны навыки`);
    for (const sk of school.skillIds) assert.ok(skillIds.includes(sk), `${school.id}: неизвестный магический навык ${sk}`);
    assert.ok(sprite.includes(`id="i-${school.uiIcon}"`), `${school.id}: иконка #i-${school.uiIcon} отсутствует в index.html`);
    if (school.kind === 'spells') {
      assert.ok(school.editorTitle && Number.isFinite(school.editorOrder), `${school.id}: школа заклинаний должна иметь editorTitle/editorOrder`);
    }
  }
  for (const s of MAGIC_SKILLS) {
    assert.ok(MAGIC_SCHOOLS.some((school) => school.skillIds.includes(s.id)), `навык ${s.id} не принадлежит ни одной школе`);
  }
  assert.deepEqual(SPELL_SCHOOLS.map((s) => s.id), MAGIC_SCHOOLS.filter((s) => s.kind === 'spells').map((s) => s.id));
  assert.deepEqual(Object.keys(SPELL_LISTS).sort(), SPELL_SCHOOLS.map((s) => s.id).sort(), 'SPELL_LISTS должен совпадать со школами заклинаний');
  const order = SPELL_SCHOOLS.map((s) => s.editorOrder);
  assert.equal(new Set(order).size, order.length, 'editorOrder школ должен быть уникальным');

  const seen = new Set();
  for (const [schoolId, catalog] of Object.entries(SPELL_LISTS)) {
    assert.ok(catalog && typeof catalog === 'object', `${schoolId}: нет каталога заклинаний`);
    for (const [id, spell] of Object.entries(catalog)) {
      assert.equal(spell.id, id, `${id}: id не совпадает с ключом каталога`);
      assert.equal(spell.school, schoolId, `${id}: school не совпадает с каталогом ${schoolId}`);
      assert.ok(spell.name && spell.name.trim(), `${id}: нет названия`);
      assert.ok(spell.desc && spell.desc.trim(), `${id}: нет описания`);
      assert.ok(SPELL_TARGETS.has(spell.target), `${id}: неизвестная цель заклинания ${spell.target}`);
      assert.ok(!seen.has(id), `${id}: заклинание встречается в каталогах дважды`);
      seen.add(id);
    }
  }
  assert.deepEqual(Object.keys(ALL_SPELLS).sort(), [...seen].sort(), 'ALL_SPELLS должен быть объединением каталогов без потерь и дублей');
  for (const rank of THEISM_RANKS) assert.ok(rank.id && rank.name, 'у ранга теизма нет id/name');
});

test('Контракт духов: типы, силы и расчётные характеристики согласованы', () => {
  const typeIds = Object.keys(SPIRIT_TYPES);
  assert.ok(typeIds.length > 0);
  const spiritIds = new Set();
  const usedKinds = new Set();
  for (const typeId of typeIds) {
    assert.equal((SPIRITS_BY_TYPE[typeId] || []).length, 2, `у типа ${typeId} должно быть 2 духа`);
  }
  for (const sp of SPIRITS) {
    assert.ok(!spiritIds.has(sp.id), `дух ${sp.id} повторяется`);
    spiritIds.add(sp.id);
    assert.ok(SPIRIT_TYPES[sp.type], `${sp.id}: неизвестный тип ${sp.type}`);
    assert.ok(sp.name && sp.desc, `${sp.id}: нет имени или описания`);
    assert.ok(Number.isFinite(sp.pow) && sp.pow >= 1, `${sp.id}: некорректный POW`);
    assert.equal(sp.intensity, Math.max(1, Math.floor((sp.pow - 1) / 6)), `${sp.id}: неверная Интенсивность`);
    assert.equal(typeof sp.hostile, 'boolean', `${sp.id}: hostile должен быть boolean`);
    assert.ok(sp.ability && SPIRIT_ABILITY_KINDS.includes(sp.ability.kind), `${sp.id}: неизвестный вид силы ${sp.ability?.kind}`);
    usedKinds.add(sp.ability.kind);
  }
  for (const kind of SPIRIT_ABILITY_KINDS) assert.ok(usedKinds.has(kind), `вид силы духа «${kind}» не используется ни одним духом`);
});

test('Контракт шаблонов: каждый встроенный боец проходит валидацию редактора', () => {
  assert.ok(Object.keys(BUILTIN_ROSTER).length > 0);
  for (const [id, tpl] of Object.entries(BUILTIN_ROSTER)) {
    const draft = draftFromTemplate(tpl);
    const errors = validateDraft(draft);
    assert.deepEqual(errors, [], `${id}: встроенный шаблон должен быть валиден: ${errors.join('; ')}`);
    for (const w of tpl.weapons || []) {
      assert.ok(w.weaponId && (WEAPONS[w.weaponId] || w.customBase), `${id}: оружие ${w.weaponId} не найдено ни в бестиарии, ни в customBase`);
      assert.ok((tpl.styles || []).some((s) => s.id === w.styleId), `${id}: стиль ${w.styleId} не найден`);
    }
  }
});

test('Контракт магии и редактора: все школы проходят цикл draft → buildTemplate → draft без потерь', () => {
  for (const school of SPELL_SCHOOLS) {
    const spellId = Object.keys(SPELL_LISTS[school.id])[0];
    const draft = draftFromTemplate(BUILTIN_ROSTER.anathaim);
    draft.magic.spells[school.id] = [spellId];
    const errors = validateDraft(draft);
    assert.deepEqual(errors, [], `${school.id}: черновик с заклинанием ${spellId} должен быть валиден: ${errors.join('; ')}`);
    const tpl = buildTemplate(draft);
    assert.deepEqual(tpl.magic.spells[school.id], [spellId], `${school.id}: buildTemplate потерял заклинание`);
    const again = draftFromTemplate(tpl);
    assert.deepEqual(again.magic.spells[school.id], [spellId], `${school.id}: draftFromTemplate потерял заклинание`);
  }
});

test('Контракт сценариев и карт: ссылки, границы и фоны согласованы', () => {
  for (const [id, map] of Object.entries(MAPS)) {
    assert.equal(map.id, id);
    assert.ok(map.name && map.subtitle, `${id}: нет названия/подзаголовка карты`);
    assert.ok(existsSync(new URL(`../${map.image}`, import.meta.url)), `${id}: файл фона ${map.image} не найден`);
    assert.ok(Number.isInteger(map.cols) && Number.isInteger(map.rows) && map.cols > 0 && map.rows > 0, `${id}: некорректные размеры`);
    assert.ok(Array.isArray(map.terrainLabels), `${id}: нет тегов местности`);
  }
  assert.deepEqual(BUILTIN_MAP_IMAGES, Object.values(MAPS).map((m) => m.image));
  assert.deepEqual(BUILTIN_MAP_BACKGROUNDS.map((m) => m.image), BUILTIN_MAP_IMAGES);
  for (const image of BUILTIN_MAP_IMAGES) {
    const ok = normalizeCustomMap({ name: 'Проверка', image, cols: 16, rows: 10 });
    assert.equal(ok.image, image, `normalizeCustomMap должен принимать встроенный фон ${image}`);
  }
  assert.doesNotThrow(() => normalizeCustomMap({ name: 'Проверка', image: 'data:image/png;base64,AAAA', cols: 16, rows: 10 }));
  assert.throws(() => normalizeCustomMap({ name: 'Проверка', image: 'assets/maps/unknown.svg', cols: 16, rows: 10 }), /Фон карты/);

  const scenarioIds = new Set();
  for (const sc of SCENARIOS) {
    assert.ok(!scenarioIds.has(sc.id), `сценарий ${sc.id} повторяется`);
    scenarioIds.add(sc.id);
    assert.ok(sc.title && sc.subtitle, `${sc.id}: нет названия/подзаголовка`);
    assert.ok(MAPS[sc.mapId], `${sc.id}: неизвестная карта ${sc.mapId}`);
    assert.ok(['tutorial', 'scenario'].includes(sc.mode), `${sc.id}: mode должен быть tutorial или scenario`);
    assert.equal(typeof sc.tutorial, 'boolean', `${sc.id}: tutorial должен быть boolean`);
    assert.equal(sc.mode === 'tutorial', sc.tutorial, `${sc.id}: mode и tutorial противоречат друг другу`);
    const map = MAPS[sc.mapId];
    assert.ok(Array.isArray(sc.combatants) && sc.combatants.length > 0, `${sc.id}: нет бойцов`);
    const uids = new Set();
    const sides = new Set();
    for (const c of sc.combatants) {
      assert.ok(!uids.has(c.uid), `${sc.id}: uid ${c.uid} повторяется`);
      uids.add(c.uid);
      sides.add(c.side);
      assert.ok(c.templateId && (BUILTIN_ROSTER[c.templateId] || Object.keys(BUILTIN_ROSTER).includes(c.templateId)), `${sc.id}: неизвестный шаблон ${c.templateId}`);
      assert.ok(c.pos && Number.isFinite(c.pos.x) && Number.isFinite(c.pos.y), `${sc.id}: нет координат у ${c.uid}`);
      assert.ok(c.pos.x >= 0 && c.pos.x <= map.cols && c.pos.y >= 0 && c.pos.y <= map.rows, `${sc.id}: ${c.uid} вне поля карты`);
    }
    assert.equal(sides.size, 2, `${sc.id}: должны быть обе стороны`);
  }
  assert.ok(SCENARIOS.some((s) => s.tutorial), 'должен быть хотя бы один обучающий сценарий');
});
