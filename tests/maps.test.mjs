import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAPS, createCustomMapId, deleteCustomMap, getCustomMaps, getMap, getMapList, normalizeCustomMap,
  reloadCustomMaps, saveCustomMap, spawnCells,
} from '../src/data/scenarios.js';
import { obstaclesFromBlocked } from '../src/core/geometry.js';
import { createCustomBattle } from '../src/core/battle.js';

const CUSTOM_KEY = 'mythras-blades-custom-maps-v1';
const store = new Map();
let failWrites = false;
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { if (failWrites) throw new Error('QuotaExceededError'); store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
  clear: () => { store.clear(); },
};

function resetMaps() {
  store.delete(CUSTOM_KEY);
  failWrites = false;
  reloadCustomMaps();
}

const validMap = (over = {}) => ({
  id: 'custom-map-test-1',
  name: 'Руины у реки',
  subtitle: 'Закат · туман',
  image: 'assets/maps/stone-circle.svg',
  cols: 14,
  rows: 9,
  obstacles: [{ x: 4.5, y: 4.5, r: 1.5 }, { x: 10, y: 5, r: 1 }],
  terrainLabels: ['руины', 'камыш', 'руины'],
  ...over,
});

test('Реестр карт: сохранение, загрузка, список, удаление и неизменность встроенных карт', () => {
  resetMaps();
  assert.equal(Object.isFrozen(MAPS), true);
  assert.equal(getMapList().length, 3, 'три встроенные карты');
  const id = saveCustomMap(validMap());
  assert.equal(id, 'custom-map-test-1');
  const list = getMapList();
  assert.equal(list.length, 4);
  const custom = list.find((m) => m.id === id);
  assert.equal(custom.custom, true);
  assert.equal(custom.name, 'Руины у реки');
  assert.equal(custom.image, 'assets/maps/stone-circle.svg');
  assert.deepEqual(custom.terrainLabels, ['руины', 'камыш'], 'дубли тегов убираются');
  assert.equal(custom.obstacles.length, 2);
  // getMap отдаёт копию с Set для совместимости с движком.
  const got = getMap(id);
  assert.equal(got.id, id);
  assert.equal(got.blocked instanceof Set, true);
  assert.equal(got.obstacles[0].x, 4.5);
  assert.equal(getMap('нет-такой-карты').id, 'stones', 'неизвестный id откатывается к встроенной карте');
  // Сохранено в localStorage без Set.
  const raw = JSON.parse(store.get(CUSTOM_KEY));
  assert.equal(raw[id].name, 'Руины у реки');
  assert.ok(Array.isArray(raw[id].blocked));
  // Перечитывание из хранилища.
  reloadCustomMaps();
  assert.equal(getCustomMaps().length, 1);
  assert.equal(getMap(id).cols, 14);
  // Замена существующей карты.
  saveCustomMap(validMap({ id, name: 'Руины — обновлённая', cols: 16 }));
  assert.equal(getCustomMaps().length, 1);
  assert.equal(getMap(id).cols, 16);
  assert.equal(getMap(id).name, 'Руины — обновлённая');
  // Удаление.
  assert.equal(deleteCustomMap(id), true);
  assert.equal(getCustomMaps().length, 0);
  assert.equal(getMap(id).id, 'stones');
  assert.equal(deleteCustomMap('custom-map-test-1'), false);
  assert.equal(JSON.parse(store.get(CUSTOM_KEY))[id], undefined);
});

test('Новая карта получает уникальный id вида custom-map-*, встроенные карты не перезаписываются по id', () => {
  resetMaps();
  assert.match(createCustomMapId(), /^custom-map-[a-z0-9-]+$/);
  const normalized = normalizeCustomMap(validMap({ id: 'stones' }));
  assert.match(normalized.id, /^custom-map-/);
  assert.equal(MAPS.stones.name, 'Круг духов');
});

test('Валидация карты: имя, размеры, фон, препятствия и теги', () => {
  resetMaps();
  assert.throws(() => saveCustomMap(validMap({ name: '   ' })), /Укажите название карты/);
  assert.throws(() => saveCustomMap(validMap({ name: 'а'.repeat(49) })), /короче 48/);
  for (const cols of [7, 25, 12.5, 'abc']) assert.throws(() => normalizeCustomMap(validMap({ cols })), /Ширина карты/);
  for (const rows of [5, 17, 9.5]) assert.throws(() => normalizeCustomMap(validMap({ rows })), /Высота карты/);
  assert.throws(() => normalizeCustomMap(validMap({ image: '' })), /Выберите фон карты/);
  assert.throws(() => normalizeCustomMap(validMap({ image: 'assets/maps/evil.svg' })), /Фон карты/);
  assert.throws(() => normalizeCustomMap(validMap({ image: 'javascript:alert(1)' })), /Фон карты/);
  assert.equal(normalizeCustomMap(validMap({ image: 'data:image/jpeg;base64,AAAA' })).image, 'data:image/jpeg;base64,AAAA');
  assert.throws(() => normalizeCustomMap(validMap({ obstacles: [{ x: 2, y: 2, r: 0.1 }] })), /радиус должен быть от 0,3 до 4/);
  assert.throws(() => normalizeCustomMap(validMap({ obstacles: [{ x: 2, y: 2, r: 4.5 }] })), /радиус должен быть от 0,3 до 4/);
  assert.throws(() => normalizeCustomMap(validMap({ obstacles: [{ x: -1, y: 2, r: 1 }] })), /внутри карты/);
  assert.throws(() => normalizeCustomMap(validMap({ obstacles: [{ x: 2, y: 10, r: 1 }] })), /внутри карты/);
  assert.throws(() => normalizeCustomMap(validMap({ obstacles: [{ x: 'a', y: 2, r: 1 }] })), /должны быть числами/);
  assert.throws(() => normalizeCustomMap(validMap({ obstacles: Array.from({ length: 61 }, (_, i) => ({ x: 1 + (i % 10), y: 1, r: 0.4 })) })), /больше 60 препятствий/);
  assert.throws(() => normalizeCustomMap(validMap({ terrainLabels: Array.from({ length: 13 }, (_, i) => `тег${i}`) })), /Не больше 12/);
  assert.throws(() => normalizeCustomMap(validMap({ terrainLabels: ['x'.repeat(31)] })), /короче 30/);
  const ok = normalizeCustomMap(validMap({ obstacles: [{ x: 3, y: 4, r: 1 }, { x: 14, y: 9, r: 4 }] }));
  assert.equal(ok.obstacles.length, 2);
  assert.equal(ok.obstacles[0].x, 3);
  assert.equal(getCustomMaps().length, 0, 'невалидные карты не попали в реестр');
});

test('Переполнение хранилища при сохранении не теряет уже сохранённые карты', () => {
  resetMaps();
  saveCustomMap(validMap({ id: 'custom-map-keep', name: 'Старая карта' }));
  failWrites = true;
  assert.throws(() => saveCustomMap(validMap({ id: 'custom-map-new', name: 'Новая карта' })), /Не удалось сохранить карту/);
  assert.equal(getCustomMaps().length, 1);
  assert.equal(getMap('custom-map-keep').name, 'Старая карта');
  // Неудачная замена не должна затирать старую версию.
  assert.throws(() => saveCustomMap(validMap({ id: 'custom-map-keep', name: 'Испорченная замена' })), /Не удалось сохранить карту/);
  assert.equal(getMap('custom-map-keep').name, 'Старая карта');
  assert.throws(() => deleteCustomMap('custom-map-keep'), /Не удалось удалить карту/);
  assert.equal(getCustomMaps().length, 1);
  failWrites = false;
  assert.equal(getMap('custom-map-keep').name, 'Старая карта');
  reloadCustomMaps();
  assert.equal(getMap('custom-map-keep').name, 'Старая карта', 'в localStorage осталась прежняя версия');
});

test('Геометрия и бой на пользовательской карте: круглые препятствия блокируют движение и расстановку', () => {
  resetMaps();
  const id = saveCustomMap(validMap({ id: 'custom-map-battle', cols: 16, rows: 10, obstacles: [{ x: 8, y: 5, r: 1.4 }] }));
  const map = getMap(id);
  const obstacles = obstaclesFromBlocked(map);
  assert.equal(obstacles.length, 1);
  assert.deepEqual({ x: obstacles[0].x, y: obstacles[0].y, r: obstacles[0].r }, { x: 8, y: 5, r: 1.4 });
  const cells = spawnCells(map, 'blue');
  assert.ok(cells.length > 0);
  assert.equal(cells.some((c) => Math.hypot(c.x + 0.5 - 8, c.y + 0.5 - 5) < 1.4 + 0.3), false, 'клетки спавна не пересекают препятствие');
  const battle = createCustomBattle({
    mapId: id,
    title: 'Бой в руинах',
    roster: [
      { templateId: 'anathaim', side: 'blue', controller: 'p1' },
      { templateId: 'ksenos', side: 'red', controller: 'gm' },
    ],
  }, { rng: () => 0.5 });
  assert.equal(battle.state.mapId, id);
  assert.equal(battle.map.name, 'Руины у реки');
  assert.equal(battle.map.obstacles.length, 1);
  assert.equal(battle._obstacles().length, 1);
  for (const a of battle.state.actors) {
    const d = Math.hypot(a.pos.x - 8, a.pos.y - 5);
    assert.ok(d >= 1.4 + 0.28 - 0.001, `${a.name} не должен стоять внутри препятствия (${d.toFixed(2)} м)`);
    assert.ok(a.pos.x >= 0.32 && a.pos.x <= 16 - 0.32 && a.pos.y >= 0.32 && a.pos.y <= 10 - 0.32);
  }
  // Встать в центр препятствия или внутрь его круга нельзя.
  const blue = battle.state.actors.find((a) => a.side === 'blue');
  assert.ok(blue);
  const center = battle.canMoveTo(blue.uid, 8, 5);
  assert.equal(center.ok, false, 'нельзя встать в центр препятствия');
  assert.match(center.reason, /препятствие/);
  assert.equal(battle.canMoveTo(blue.uid, 8.0, 4.0).ok, false, 'нельзя встать внутрь круга препятствия');
});
