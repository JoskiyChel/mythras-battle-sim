import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collidesWithObstacle, straightPathBlocked, obstaclesFromBlocked, distancePointToObstacle, pointInObstacle,
} from '../src/core/geometry.js';
import { buildMoveField, pathFromField, reachableOutline } from '../src/core/navigation.js';
import { visibilityPolygon, polygonPathData } from '../src/core/visibility.js';
import { normalizeCustomMap } from '../src/data/scenarios.js';
import { tokenHtml } from '../src/ui/view.js';
import { fresh, activate } from './helpers.mjs';

const map16 = { cols: 10, rows: 10, blocked: new Set(), coverBlocked: new Set() };

test('Формы препятствий: коллизии, обход стен и область достижимости', () => {
  // Прямоугольная стена поперёк пути: напрямую не пройти, но можно обойти сверху или снизу.
  const wall = [{ kind: 'rect', x: 4.3, y: 5, w: 0.6, h: 4 }];
  assert.equal(collidesWithObstacle(4.3, 5, wall, 0.28), true);
  assert.equal(collidesWithObstacle(2, 5, wall, 0.28), false);
  assert.equal(straightPathBlocked({ x: 2, y: 5 }, { x: 6, y: 5 }, wall, [], 0.28), 'obstacle');
  const field = buildMoveField({ actorPos: { x: 2, y: 5 }, speed: 8, map: map16, obstacles: wall, bodies: [] });
  const route = pathFromField(field, { x: 6, y: 5 });
  assert.ok(route, 'должен найтись маршрут в обход стены');
  assert.ok(route.path.length > 2, 'маршрут содержит точки поворота');
  assert.ok(route.distance > 4.05, 'длина обхода больше прямой');
  assert.ok(route.distance < 7.5, 'обход вокруг стены не абсурдно длинный');
  assert.ok(reachableOutline(field, 8).length >= 1, 'область достижимости очерчена контуром');
  // В пределах 4 м обойти стену нельзя — маршрут не должен находиться.
  const shortField = buildMoveField({ actorPos: { x: 2, y: 5 }, speed: 4, map: map16, obstacles: wall, bodies: [] });
  assert.equal(pathFromField(shortField, { x: 6, y: 5 }), null);

  // Многоугольник: попадание внутрь, пересечение и обход.
  const poly = { kind: 'polygon', points: [{ x: 5, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 6 }, { x: 5, y: 6 }] };
  assert.equal(pointInObstacle(5.5, 5, poly), true);
  assert.equal(collidesWithObstacle(5.5, 5, [poly], 0.28), true);
  assert.equal(distancePointToObstacle(5.5, 7, poly) > 0.9, true);
  assert.equal(straightPathBlocked({ x: 2, y: 5 }, { x: 8, y: 5 }, [poly], [], 0.28), 'obstacle');
  const polyField = buildMoveField({ actorPos: { x: 2, y: 5 }, speed: 9, map: map16, obstacles: [poly], bodies: [] });
  const polyRoute = pathFromField(polyField, { x: 8, y: 5 });
  assert.ok(polyRoute && polyRoute.distance > 6.05 && polyRoute.distance < 9);

  // Повёрнутый прямоугольник: коллизии, обход и валидация карты.
  const rotated = { kind: 'rect', x: 5, y: 5, w: 0.6, h: 3, angle: 45 };
  assert.equal(pointInObstacle(5, 5, rotated), true);
  assert.equal(pointInObstacle(6.2, 5, rotated), false);
  assert.equal(collidesWithObstacle(5, 5, [rotated], 0.28), true);
  assert.equal(straightPathBlocked({ x: 2, y: 5 }, { x: 8, y: 5 }, [rotated], [], 0.28), 'obstacle');
  const rotField = buildMoveField({ actorPos: { x: 2, y: 5 }, speed: 9, map: map16, obstacles: [rotated], bodies: [] });
  const rotRoute = pathFromField(rotField, { x: 8, y: 5 });
  assert.ok(rotRoute && rotRoute.distance > 6.05 && rotRoute.distance < 9.5, 'повёрнутый прямоугольник тоже обходится');
  const rotNorm = normalizeCustomMap({
    name: 'Поворот', image: 'assets/maps/stone-circle.svg', cols: 14, rows: 9,
    obstacles: [{ kind: 'rect', x: 7, y: 4.5, w: 2, h: 3, angle: 45, cover: 'full' }],
  });
  assert.equal(rotNorm.obstacles[0].angle, 45);
  assert.equal(obstaclesFromBlocked(rotNorm)[0].angle, 45);
  assert.throws(() => normalizeCustomMap({
    name: 'Поворот', image: 'assets/maps/stone-circle.svg', cols: 14, rows: 9,
    obstacles: [{ kind: 'rect', x: 0.4, y: 4.5, w: 2, h: 3, angle: 60 }],
  }), /целиком лежать внутри карты/);

  // obstaclesFromBlocked корректно переносит форму и центр в игровой список.
  const map = normalizeCustomMap({
    name: 'Формы', image: 'assets/maps/stone-circle.svg', cols: 14, rows: 9,
    obstacles: [
      { kind: 'rect', x: 5, y: 4, w: 2.4, h: 1.2, cover: 'full' },
      { kind: 'polygon', points: [{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 2, y: 2.5 }], cover: 'half' },
      { x: 9, y: 5, r: 1.1, cover: 'none' },
    ],
  });
  assert.equal(map.obstacles.length, 3);
  assert.equal(map.obstacles[0].kind, 'rect');
  assert.equal(map.obstacles[1].kind, 'polygon');
  const list = obstaclesFromBlocked(map);
  assert.equal(list.length, 3);
  assert.equal(list.find((o) => o.kind === 'rect').w, 2.4);
  assert.equal(list.find((o) => o.kind === 'polygon').points.length, 3);
  assert.ok(Math.abs(list[2].r - 1.1) < 1e-9);
});

test('Валидация пользовательских карт: прямоугольники и многоугольники', () => {
  const base = { name: 'Формы', image: 'assets/maps/stone-circle.svg', cols: 14, rows: 9 };
  assert.throws(() => normalizeCustomMap({ ...base, obstacles: [{ kind: 'rect', x: 0.5, y: 4, w: 2, h: 1 }] }), /целиком лежать внутри карты/);
  assert.throws(() => normalizeCustomMap({ ...base, obstacles: [{ kind: 'rect', x: 5, y: 4, w: 0.1, h: 1 }] }), /не меньше 0,3/);
  assert.throws(() => normalizeCustomMap({ ...base, obstacles: [{ kind: 'polygon', points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }] }), /трёх вершин/);
  assert.throws(() => normalizeCustomMap({ ...base, obstacles: [{ kind: 'polygon', points: [{ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 1 }] }] }), /слишком мал/);
  assert.throws(() => normalizeCustomMap({ ...base, obstacles: [{ kind: 'polygon', points: [{ x: 1, y: 1 }, { x: 20, y: 1 }, { x: 2, y: 2 }] }] }), /внутри карты/);
});

test('Видимость и зона обстрела: лучи останавливаются на укрытиях, оставляя тень', () => {
  const origin = { x: 2, y: 5 };
  const circle = { x: 4, y: 5, r: 0.8, cover: 'full' };
  const poly = visibilityPolygon(origin, 10, [circle], { rays: 360 });
  assert.equal(poly.length, 360);
  assert.ok(Math.abs(poly[0].x - 3.2) < 0.06, 'луч вправо упирается в круг: 2 + (4 − 0.8 − 2) = 3.2');
  assert.ok(Math.hypot(poly[90].x - 2, poly[90].y - 5) > 9.9, 'луч вверх не встречает препятствие');
  assert.match(polygonPathData(poly), /^M.* Z$/);

  const rect = { kind: 'rect', x: 4, y: 5, w: 0.6, h: 4 };
  const poly2 = visibilityPolygon(origin, 10, [rect], { rays: 360 });
  assert.ok(Math.abs(poly2[0].x - 3.7) < 0.08, 'луч вправо упирается в левую грань прямоугольника');
  assert.ok(Math.hypot(poly2[90].x - 2, poly2[90].y - 5) > 9.9, 'над прямоугольником луч свободен');

  const polygon = { kind: 'polygon', points: [{ x: 4, y: 3 }, { x: 4.6, y: 3 }, { x: 4.6, y: 7 }, { x: 4, y: 7 }] };
  const poly3 = visibilityPolygon(origin, 10, [polygon], { rays: 360 });
  assert.ok(Math.abs(poly3[0].x - 4) < 0.08, 'многоугольник тоже даёт тень');
  const rotated = [{ kind: 'rect', x: 5, y: 5, w: 0.6, h: 3, angle: 45 }];
  const rotShadow = visibilityPolygon(origin, 10, rotated, { rays: 360 });
  assert.ok(rotShadow[0].x < 4.7 && rotShadow[0].x > 4.3, 'луч вправо упирается в повёрнутый прямоугольник');
  const freeRay = visibilityPolygon(origin, 10, rotated, { rays: 360 })[90];
  assert.ok(Math.hypot(freeRay.x - 2, freeRay.y - 5) > 9.9, 'мимо повёрнутого прямоугольника луч проходит');
});

test('Бой: укрытие и огневая зона работают с прямоугольными и многоугольными препятствиями', () => {
  const b = fresh('duel', () => 0.5);
  const a = b.actor('anathaim');
  a.pos = { x: 2, y: 5 };
  const k = b.actor('ksenos');
  k.pos = { x: 5.4, y: 5 };
  // Подменяем кэш препятствий для проверки формы без изменения карты.
  b._obstacleCache = { map: b.map, list: [{ kind: 'rect', x: 4.3, y: 5, w: 0.6, h: 3, key: 'wall', cover: 'half' }] };
  const cover = b._coverAgainst(a, k);
  assert.equal(cover.level, 'half', 'прямоугольная стена даёт частичное укрытие цели за ней');
  b._obstacleCache = { map: b.map, list: [{ kind: 'polygon', points: [{ x: 4, y: 3 }, { x: 4.6, y: 3 }, { x: 4.6, y: 7 }, { x: 4, y: 7 }], x: 4.3, y: 5, key: 'poly', cover: 'full' }] };
  assert.equal(b._coverAgainst(a, k).level, 'full', 'многоугольник с полным укрытием даёт полное укрытие');
  b.state.activeActor = 'anathaim';
  const badgeHtml = tokenHtml(b, k, { mode: 'target', selectedId: null });
  assert.match(badgeHtml, /class="token-cover"/, 'в режиме выбора цели токен в укрытии получает видимый бейдж');
  assert.match(badgeHtml, /Полное укрытие/);

  // Огневая зона: у Эйры есть лук; добавляем ей укрытие прямо по курсу и проверяем тень.
  const b2 = fresh('bridge', () => 0.5);
  const e = b2.actor('eira');
  e.pos = { x: 2, y: 5 };
  const baseZone = b2.fireZone('eira');
  assert.ok(baseZone && baseZone.range >= 100 && /^M/.test(baseZone.pathData));
  b2._obstacleCache = { map: b2.map, list: [{ x: 4.5, y: 5, r: 0.7, cover: 'full', key: 'rock' }] };
  const zone = b2.fireZone('eira');
  const hitDist = Math.hypot(zone.polygon[0].x - e.pos.x, zone.polygon[0].y - e.pos.y);
  assert.ok(hitDist < 3, 'огонь вправо обрезан препятствием: 4.5 − 0.7 − 2 = 1.8');
  assert.ok(Math.hypot(zone.polygon[90].x - e.pos.x, zone.polygon[90].y - e.pos.y) > 100, 'вверх препятствий нет');
  // У Анатайма нет стрелкового оружия, но есть метательное копьё — зона по максимальной дистанции броска (30 м).
  const a3 = b2.actor('anathaim');
  const throwZone = b2.fireZone('anathaim');
  assert.ok(throwZone && throwZone.range === 30, 'метательное оружие даёт зону по максимальной дистанции броска');
  const bowZone = b2.fireZone('eira', 'bow');
  assert.equal(bowZone?.range, 250, 'зона для конкретного оружия считается по его дальности');
  assert.equal(b2.fireZone('anathaim', 'shield'), null, 'щит не даёт зоны обстрела');
  // Боец без стрелкового и метательного оружия зоны обстрела не имеет.
  a3.weapons = a3.weapons.filter((w) => !(w.properties || []).includes('thrown') && w.kind !== 'ranged');
  assert.equal(b2.fireZone('anathaim'), null);
});
