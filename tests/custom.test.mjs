import test from 'node:test';
import assert from 'node:assert/strict';
import { STATE_VERSION } from '../src/core/state.js';

// Изолированное хранилище для Node: roster.js и editor.js используют localStorage браузера.
class MemoryStorage {
  constructor() { this.map = new Map(); this.failWrites = false; }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.map.set(key, String(value));
  }
  removeItem(key) { this.map.delete(key); }
  clear() { this.map.clear(); }
}
const storage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

const roster = await import('../src/data/roster.js');
const weapons = await import('../src/data/weapons.js');
const { restoreBattle, createCustomBattle, createBattleFromScenario } = await import('../src/core/battle.js');
const editor = await import('../src/ui/editor.js');
const { ANATOMY } = await import('../src/data/anatomy.js');
const { parseFormula } = await import('../src/core/dice.js');

function blankWeapon(overrides = {}) {
  return {
    name: 'Оружие', kind: 'melee', damage: '1d6', size: 1, reach: 2, effects: [], enc: 1, ap: 2, hp: 8,
    natural: false, canParry: true, properties: [], ranged: null, passive: 0, description: '', ...overrides,
  };
}

function beastDraft() {
  const d = editor.blankDraft();
  d.name = 'Грор-кровожад';
  d.fullName = 'Грор из пепельных топей';
  d.epithet = 'Порождение чащи';
  d.role = 'Хищный зверь';
  d.blurb = 'Огромный зверь с костяными когтями и хвостом-хлыстом.';
  d.kind = 'creature'; d.camp = 'beast'; d.stats = { str: 25, con: 15, siz: 28, dex: 12, int: 8, pow: 10, cha: 6 };
  d.moveBase = 7;
  d.anatomyPreset = 'custom';
  d.locations = [
    { key: 'rLeg', name: 'Правая задняя нога', short: 'ПЗН', type: 'limb', vital: false, range: [1, 4] },
    { key: 'lLeg', name: 'Левая задняя нога', short: 'ЛЗН', type: 'limb', vital: false, range: [5, 8] },
    { key: 'rear', name: 'Задняя часть корпуса', short: 'Зад', type: 'torso', vital: false, range: [9, 12] },
    { key: 'front', name: 'Грудь', short: 'Гру', type: 'vital', vital: true, range: [13, 16] },
    { key: 'head', name: 'Голова', short: 'Гол', type: 'vital', vital: true, range: [17, 20] },
  ];
  d.hp = { rLeg: 9, lLeg: 9, rear: 12, front: 14, head: 11 };
  d.armor = {
    rLeg: { ap: 2, enc: 0, natural: true }, lLeg: { ap: 2, enc: 0, natural: true }, rear: { ap: 3, enc: 0, natural: true },
    front: { ap: 3, enc: 0, natural: true }, head: { ap: 2, enc: 0, natural: true },
  };
  d.styles = [
    { id: 'beast', name: 'Ярость чащи', value: 68, trait: 'Хищник', unarmed: false },
    { id: 'claws', name: 'Лапы и когти', value: 55, trait: 'Быстрые удары', unarmed: true },
  ];
  d.skills = { athletics: 62, brawn: 74, endurance: 64, evade: 35, willpower: 48, perception: 56, firstAid: 0, acrobatics: 0, unarmed: 55 };
  d.weapons = [
    { uid: 'w1', weaponId: 'custom-w1', styleId: 'beast', hands: [], usesLibrary: false, baseDef: blankWeapon({ name: 'Костяные когти', kind: 'natural', damage: '1d10+1', size: 2, reach: 1, effects: ['bleed', 'impale'], enc: 0, ap: 3, hp: 999, natural: true, canParry: true, properties: [] }) },
    { uid: 'w2', weaponId: 'custom-w2', styleId: 'beast', hands: ['rArm', 'lArm'], usesLibrary: false, baseDef: blankWeapon({ name: 'Хвост-хлыст', kind: 'melee', damage: '1d8', size: 1, reach: 3, effects: ['entangle'], enc: 0, ap: 4, hp: 12, natural: true, canParry: false, properties: ['flexible', 'entangling'] }) },
    { uid: 'w3', weaponId: 'custom-w3', styleId: 'beast', hands: ['rArm', 'lArm'], usesLibrary: false, baseDef: blankWeapon({ name: 'Плевок желчью', kind: 'ranged', damage: '1d6', size: 1, reach: null, effects: ['impale'], enc: 0, ap: 2, hp: 4, ranged: { range: [5, 15, 30], reload: 2, usesDm: false, power: 0, impaleSize: null }, passive: 0 }) },
  ];
  return d;
}

test('Редактор: корректный шаблон существа проходит проверку, сохраняется и создаёт бойца', () => {
  storage.clear();
  roster.reloadCustomTemplates();
  const d = beastDraft();
  assert.deepEqual(editor.validateDraft(d), []);
  const preview = editor.computePreview(d);
  assert.equal(preview.hp.front, 14);
  assert.equal(preview.apBase, 2);
  assert.equal(preview.armorPenalty, 0, 'вся броня природная');
  const tpl = editor.buildTemplate(d);
  assert.match(tpl.id, /^custom-/);
  assert.equal(tpl.custom, true);
  assert.equal(tpl.kind, 'creature');
  assert.equal(tpl.camp, 'beast');
  assert.equal(tpl.anatomy, 'custom');
  assert.deepEqual(tpl.anatomyDef.locations.map((l) => l.key), ['rLeg', 'lLeg', 'rear', 'front', 'head']);
  assert.deepEqual(tpl.anatomyDef.locations[3], { key: 'front', name: 'Грудь', short: 'Гру', type: 'vital', vital: true, range: [13, 16] });
  assert.deepEqual(tpl.hp, { rLeg: 9, lLeg: 9, rear: 12, front: 14, head: 11 });
  assert.equal(tpl.defaultSide, 'red');
  assert.equal(tpl.defaultController, 'gm');
  assert.equal(tpl.weapons.length, 3);
  assert.equal(tpl.weapons[0].customBase.kind, 'natural');
  assert.equal(tpl.weapons[0].customBase.natural, true);
  assert.equal(tpl.weapons[0].customBase.name, 'Костяные когти');
  assert.equal(tpl.weapons[2].customBase.ranged.range[2], 30);
  assert.equal(tpl.weapons[2].customBase.reach, null);

  const saved = roster.saveCustomTemplate(tpl);
  assert.equal(saved.id, tpl.id);
  assert.ok(storage.getItem('mythras-blades-custom-templates-v1').includes('Грор-кровожад'));
  assert.equal(roster.getRosterList().length, 10);
  assert.equal(roster.getAllTemplates()[tpl.id].name, 'Грор-кровожад');
  assert.equal(roster.getCustomTemplates().length, 1);

  const actor = roster.makeCombatant(tpl.id, { uid: 'gr', side: 'red', controller: 'gm', pos: { x: 5, y: 5 } });
  assert.equal(actor.name, 'Грор-кровожад');
  assert.equal(actor.custom, true);
  assert.equal(actor.locations.length, 5);
  assert.deepEqual(actor.maxHp, tpl.hp);
  assert.deepEqual(actor.hp, tpl.hp);
  assert.equal(actor.armor.front.ap, 3);
  assert.equal(actor.armor.front.natural, true);
  assert.equal(actor.armorPenalty, 0, 'природная броня не даёт штрафа инициативы');
  assert.ok(actor.weapons.some((w) => w.name === 'Костяные когти' && w.kind === 'natural' && w.canParry === true));
  assert.ok(actor.weapons.some((w) => w.name === 'Плевок желчью' && w.kind === 'ranged' && w.loaded === true && w.ranged.reload === 2));
  const fallback = actor.weapons.find((w) => w.fallbackUnarmed);
  assert.ok(fallback, 'безоружный удар добавлен');
  assert.equal(actor.styles.find((s) => s.id === 'claws').unarmed, true);

  // Собственный бой с этим шаблоном.
  const battle = createCustomBattle({
    mapId: 'stones', title: 'Логово Грора',
    roster: [
      { templateId: 'anathaim', side: 'blue', controller: 'p1' },
      { templateId: tpl.id, side: 'red', controller: 'gm' },
    ],
  }, { rng: () => 0.5 });
  const gror = battle.state.actors.find((a) => a.templateId === tpl.id);
  assert.ok(gror);
  assert.equal(gror.custom, true);
  assert.equal(gror.maxHp.front, 14);
  assert.equal(battle.state.actors.find((a) => a.templateId === 'anathaim').name, 'Анатайм');
  assert.ok(createBattleFromScenario('duel', { rng: () => 0.5 }));

  // Удаление шаблона.
  assert.equal(roster.deleteCustomTemplate(tpl.id), true);
  assert.equal(roster.getRoster(tpl.id), null);
  assert.equal(roster.getRosterList().length, 9);
  assert.equal(roster.deleteCustomTemplate(tpl.id), false);
});

test('Редактор: черновик из сохранённого шаблона обратим и сохраняет вложенные структуры', () => {
  storage.clear();
  roster.reloadCustomTemplates();
  const original = editor.buildTemplate(beastDraft());
  roster.saveCustomTemplate(original);
  const d = editor.draftFromTemplate(roster.getRoster(original.id));
  assert.equal(d.name, 'Грор-кровожад');
  assert.equal(d.kind, 'creature');
  assert.equal(d.anatomyPreset, 'custom');
  assert.equal(d.locations.length, 5);
  assert.equal(d.hp.front, 14);
  assert.equal(d.armor.rear.ap, 3);
  assert.equal(d.weapons.length, 3);
  assert.equal(d.weapons[0].usesLibrary, false);
  assert.equal(d.weapons[0].baseDef.kind, 'natural');
  assert.deepEqual(d.weapons[1].baseDef.effects, ['entangle']);
  assert.equal(d.weapons[2].baseDef.ranged.reload, 2);
  assert.equal(d.styles.find((s) => s.id === 'claws').unarmed, true);
  assert.deepEqual(editor.validateDraft(d), []);
  const again = editor.buildTemplate({ ...d, id: original.id });
  assert.equal(again.name, original.name);
  assert.deepEqual(again.hp, original.hp);
  assert.deepEqual(again.anatomyDef, original.anatomyDef);
  assert.deepEqual(again.weapons.map((w) => w.customBase.name), original.weapons.map((w) => w.customBase.name));
  assert.deepEqual(again.weapons[2].customBase.ranged, original.weapons[2].customBase.ranged);
  const preview = editor.computePreview(d);
  assert.equal(preview.hp.head, 11);
  assert.equal(preview.speed, 7);
});

test('Редактор: встроенные шаблоны тоже читаются в черновик без ошибок (для копирования)', () => {
  storage.clear();
  roster.reloadCustomTemplates();
  for (const id of ['anathaim', 'eira', 'wolf', 'bear', 'centaur']) {
    const d = editor.draftFromTemplate(roster.getRoster(id));
    assert.equal(d.name, roster.getRoster(id).name);
    assert.deepEqual(editor.validateDraft(d), [], `${id}: черновик встроенного шаблона должен быть корректен`);
    assert.ok(d.weapons.every((w) => !w.baseDef.fallbackUnarmed));
    const tpl = editor.buildTemplate({ ...d, id: roster.createCustomTemplateId(), name: `${d.name} (копия)` });
    const actor = (() => { roster.saveCustomTemplate(tpl); return roster.makeCombatant(tpl.id, { uid: 'x' }); })();
    assert.ok(actor.weapons.length >= 2, `${id}: у копии есть оружие и кулаки`);
    assert.ok(Object.values(actor.maxHp).every((n) => n > 0));
    roster.deleteCustomTemplate(tpl.id);
  }
});

test('Редактор: проверка ловит ошибки имени, характеристик, анатомии и оружия', () => {
  const d = editor.blankDraft();
  let errors = editor.validateDraft(d);
  assert.ok(errors.some((e) => /Укажите имя/.test(e)));
  d.name = 'Тест';
  d.stats.str = 0; d.stats.dex = 150; d.stats.con = ''; d.moveBase = 0;
  errors = editor.validateDraft(d);
  assert.ok(errors.some((e) => /STR/.test(e)));
  assert.ok(errors.some((e) => /DEX/.test(e)));
  assert.ok(errors.some((e) => /CON/.test(e)));
  assert.ok(errors.some((e) => /Скорость/.test(e)));
  // Возвращаем нормальные значения.
  const good = beastDraft();
  // Пропуск в покрытии d20.
  let broken = structuredClone(good);
  broken.locations[4].range = [18, 20];
  assert.ok(editor.validateDraft(broken).some((e) => /без пропусков/.test(e)));
  // Пересечение диапазонов.
  broken = structuredClone(good);
  broken.locations[1].range = [4, 8];
  assert.ok(editor.validateDraft(broken).some((e) => /пересекаются/.test(e)));
  // Дубликат ключа и неправильный ключ.
  broken = structuredClone(good);
  broken.locations[1].key = 'rLeg';
  assert.ok(editor.validateDraft(broken).some((e) => /уже используется/.test(e)));
  broken = structuredClone(good);
  broken.locations[0].key = '1 leg';
  assert.ok(editor.validateDraft(broken).some((e) => /ключ/.test(e)));
  // Неверные ОЗ существа и броня.
  broken = structuredClone(good);
  broken.hp.head = 0;
  broken.armor.front.ap = -1;
  broken.armor.rear.enc = 'abc';
  errors = editor.validateDraft(broken);
  assert.ok(errors.some((e) => /ОЗ/.test(e)));
  assert.ok(errors.some((e) => /AP/.test(e)));
  assert.ok(errors.some((e) => /ENC/.test(e)));
  // Стили и навыки.
  broken = structuredClone(good);
  broken.styles[0].value = 400;
  broken.styles[1].name = '';
  broken.skills.evade = -5;
  errors = editor.validateDraft(broken);
  assert.ok(errors.some((e) => /значение/.test(e)));
  assert.ok(errors.some((e) => /Стиль №2/.test(e)));
  assert.ok(errors.some((e) => /Уклонение/.test(e)));
  // Оружие: формулы, размер, стиль, дистанции, хват.
  broken = structuredClone(good);
  broken.weapons[0].baseDef.damage = '2d';
  broken.weapons[0].baseDef.size = 9;
  broken.weapons[0].styleId = 'missing';
  broken.weapons[2].baseDef.ranged.range = [20, 10, 30];
  broken.weapons[2].baseDef.ranged.reload = 0;
  broken.weapons[1].baseDef.reach = 7;
  errors = editor.validateDraft(broken);
  assert.ok(errors.some((e) => /оружия: Некорректная формула|Некорректная формула урона/.test(e)));
  assert.ok(errors.some((e) => /размер должен быть/.test(e)));
  assert.ok(errors.some((e) => /выберите боевой стиль/.test(e)));
  assert.ok(errors.some((e) => /не должны убывать/.test(e)));
  assert.ok(errors.some((e) => /перезарядка/.test(e)));
  assert.ok(errors.some((e) => /досягаемость/.test(e)));
  // Формулы урона: хорошие и плохие.
  assert.deepEqual(editor.validateDraft({ ...structuredClone(good), weapons: [] }), [], 'бой без оружия допустим — будут кулаки');
  for (const goodFormula of ['1d3', '1d8+1', '2d6+1d4', '3', '1d10-1']) {
    const x = structuredClone(good); x.weapons[0].baseDef.damage = goodFormula;
    assert.deepEqual(editor.validateDraft(x), [], `формула ${goodFormula} допустима`);
    assert.ok(parseFormula(goodFormula).length > 0);
  }
  for (const badFormula of ['', '1d', 'abc', '1d0', '0', '1d8+']) {
    const x = structuredClone(good); x.weapons[0].baseDef.damage = badFormula;
    assert.ok(editor.validateDraft(x).some((e) => /формул/i.test(e)), `формула «${badFormula}» должна отклоняться`);
  }
});

test('Шаблон без оружия сохраняется, а боец получает безоружный удар и стиль по умолчанию', () => {
  storage.clear(); roster.reloadCustomTemplates();
  const d = editor.blankDraft();
  d.name = 'Тень'; d.anatomyPreset = 'custom';
  d.locations = [{ key: 'body', name: 'Тело', short: 'Тел', type: 'vital', vital: true, range: [1, 20] }];
  d.hp = { body: 8 }; d.armor = { body: { ap: 0, enc: 0, natural: true } };
  d.styles = [{ id: 'style1', name: 'Без оружия', value: 60, trait: '', unarmed: true }];
  d.weapons = [];
  assert.deepEqual(editor.validateDraft(d), []);
  const tpl = editor.buildTemplate(d);
  assert.equal(tpl.hp.body, 8);
  assert.equal(tpl.anatomyDef.locations[0].key, 'body');
  roster.saveCustomTemplate(tpl);
  const actor = roster.makeCombatant(tpl.id, { uid: 'shadow' });
  assert.equal(actor.weapons.length, 1);
  assert.equal(actor.weapons[0].fallbackUnarmed, true);
  assert.equal(actor.weapons[0].styleId, 'style1');
  assert.equal(actor.locations.length, 1);
  assert.equal(actor.maxHp.body, 8);
  roster.deleteCustomTemplate(tpl.id);
});

test('Сохранение в переполненное хранилище не теряет ранее сохранённые шаблоны', () => {
  storage.clear(); roster.reloadCustomTemplates();
  const first = editor.buildTemplate({ ...beastDraft(), id: roster.createCustomTemplateId(), name: 'Первый' });
  roster.saveCustomTemplate(first);
  assert.equal(roster.getRosterList().length, 10);
  const before = storage.getItem('mythras-blades-custom-templates-v1');
  storage.failWrites = true;
  try {
    const second = editor.buildTemplate({ ...beastDraft(), id: roster.createCustomTemplateId(), name: 'Второй' });
    assert.throws(() => roster.saveCustomTemplate(second), /Не удалось сохранить/);
    const updated = { ...first, name: 'Изменённый' };
    assert.throws(() => roster.saveCustomTemplate(updated), /Не удалось сохранить/);
  } finally {
    storage.failWrites = false;
  }
  assert.equal(storage.getItem('mythras-blades-custom-templates-v1'), before);
  assert.equal(roster.getRosterList().length, 10);
  assert.equal(roster.getRoster(first.id).name, 'Первый', 'неудачное обновление откатывается');
  roster.deleteCustomTemplate(first.id);
  assert.equal(roster.getRosterList().length, 9);
});

test('Восстановление старого сохранения: версия 1, целые клетки, без новых полей и безоружного удара', () => {
  const fresh = createBattleFromScenario('duel', { rng: () => 0.5 });
  const legacy = fresh.exportState();
  legacy.version = 1;
  legacy.pendingRiposte = undefined;
  legacy.riposteSeq = undefined;
  legacy.flurry = undefined;
  for (const a of legacy.actors) {
    a.pos = { x: Math.floor(a.pos.x) + 0.5, y: Math.floor(a.pos.y) + 0.5 };
    // В старой версии сохранения позиции были целыми клетками; имитируем это.
    a.pos = { x: Math.round(a.pos.x - 0.5), y: Math.round(a.pos.y - 0.5) };
    a.weapons = a.weapons.filter((w) => !w.fallbackUnarmed);
    delete a.conditions.braced;
    delete a.conditions.grappledBy;
    delete a.conditions.entangled;
    delete a.conditions.blockRangedTurns;
    delete a.conditions.outmaneuveredBy;
    delete a.conditions.scars;
    for (const w of a.weapons) { delete w.reloadBonus; delete w.grabbedBy; delete w.entanglingTarget; }
  }
  const b = restoreBattle(legacy, () => 0.5);
  assert.equal(b.state.version, STATE_VERSION);
  assert.equal(b.state.pendingExchange, null);
  assert.equal(b.state.pendingRiposte, null);
  assert.equal(b.state.flurry, null);
  const a = b.actor('anathaim');
  const k = b.actor('ksenos');
  assert.deepEqual(a.pos, { x: 7.5, y: 5.5 });
  assert.deepEqual(k.pos, { x: 9.5, y: 5.5 });
  for (const actor of [a, k]) {
    assert.equal(actor.weapons.filter((w) => w.fallbackUnarmed).length, 1);
    assert.equal(actor.conditions.braced, false);
    assert.equal(actor.conditions.grappledBy, null);
    assert.equal(actor.conditions.entangled, null);
    assert.equal(actor.conditions.blockRangedTurns, 0);
    assert.deepEqual(actor.conditions.scars, []);
    assert.ok(actor.weapons.every((w) => w.reloadBonus === 0 && w.grabbedBy === null && w.entanglingTarget === null));
  }
  assert.equal(b.contactsOf(a).length, 1);
  // Сохранение новой версии уже само содержит все поля.
  const b2 = restoreBattle(b.exportState(), () => 0.5);
  assert.notEqual(b2.state.pendingRiposte, undefined);
  assert.equal(b2.state.actors.find((x) => x.uid === 'anathaim').pos.x, 7.5);
});

test('Свойства оружия и пользовательские названия сохраняют особые правила', () => {
  storage.clear(); roster.reloadCustomTemplates();
  const d = editor.blankDraft();
  d.name = 'Щитоносец';
  d.weapons = [
    { uid: 'w1', weaponId: 'custom-w1', styleId: 'style1', hands: ['lArm'], usesLibrary: false, baseDef: blankWeapon({ name: 'Башенный щит', kind: 'shield', damage: '1d4', size: 4, reach: 1, effects: ['push', 'stun'], enc: 4, ap: 8, hp: 22, properties: ['rangedParry', 'passive'], passive: 5 }) },
  ];
  assert.deepEqual(editor.validateDraft(d), []);
  const tpl = editor.buildTemplate(d);
  roster.saveCustomTemplate(tpl);
  const actor = roster.makeCombatant(tpl.id, { uid: 'shield' });
  const shield = actor.weapons.find((w) => w.name === 'Башенный щит');
  assert.ok(shield);
  assert.equal(shield.kind, 'shield');
  assert.equal(shield.passive, 5);
  assert.ok(shield.properties.includes('rangedParry'));
  assert.equal(shield.ap, 8);
  assert.equal(shield.hp, 22);
  assert.deepEqual(shield.hands, ['lArm']);
  const battle = createCustomBattle({ roster: [{ templateId: tpl.id, side: 'blue', controller: 'p1' }, { templateId: 'wolf', side: 'red', controller: 'gm' }] }, { rng: () => 0.5 });
  const blue = battle.state.actors.find((a) => a.templateId === tpl.id);
  battle.state.activeActor = blue.uid;
  blue.ap.current = 3;
  const guardOption = battle.guardOptions(blue.uid);
  assert.ok(guardOption.some((g) => g.passive === 5), 'пользовательский щит даёт пассивный блок');
  roster.deleteCustomTemplate(tpl.id);
});
