import { rectCorners } from '../core/geometry.js';

export const CONTROLLERS = Object.freeze([
  { id: 'p1', name: 'Игрок 1', short: 'И1', color: '#d7a65a' },
  { id: 'p2', name: 'Игрок 2', short: 'И2', color: '#d18a56' },
  { id: 'p3', name: 'Игрок 3', short: 'И3', color: '#9fbd8b' },
  { id: 'p4', name: 'Игрок 4', short: 'И4', color: '#a996c9' },
  { id: 'gm', name: 'Мастер', short: 'М', color: '#cf6b5c' },
]);

export const SIDES = Object.freeze({
  blue: { id: 'blue', name: 'Знамя Зари', short: 'Отряд', color: '#3b86a6', glow: '#79c3df' },
  red: { id: 'red', name: 'Багровый Рок', short: 'Противник', color: '#a6403d', glow: '#ec7b6a' },
});

function blocked(list) {
  return new Set(list);
}

export const MAPS = Object.freeze({
  stones: {
    id: 'stones',
    name: 'Круг духов',
    subtitle: 'Вересковая пустошь · закат',
    image: 'assets/maps/stone-circle.svg',
    cols: 16,
    rows: 10,
    blocked: blocked(['3,2', '7,1', '11,2', '13,4', '12,7', '8,8', '4,8', '2,6', '1,4']),
    coverBlocked: blocked(['3,2', '7,1', '11,2', '13,4', '12,7', '8,8', '4,8', '2,6', '1,4']),
    terrainLabels: ['стоячие камни', 'вереск', 'руны'],
  },
  bridge: {
    id: 'bridge',
    name: 'Старый мост',
    subtitle: 'Лесная река · туман',
    image: 'assets/maps/old-bridge.svg',
    cols: 16,
    rows: 10,
    blocked: blocked([
      '7,0', '8,0', '7,1', '8,1', '7,2', '8,2', '7,3', '8,3',
      '7,6', '8,6', '7,7', '8,7', '7,8', '8,8', '7,9', '8,9',
      '1,1', '1,8', '14,1', '14,8', '13,2', '2,8', '10,1', '5,8',
    ]),
    coverBlocked: blocked(['1,1', '1,8', '14,1', '14,8', '13,2', '2,8', '10,1', '5,8']),
    terrainLabels: ['река', 'мост', 'чаща'],
  },
  forest: {
    id: 'forest',
    name: 'Ольшаник',
    subtitle: 'Глухая чаща · сумерки',
    image: 'assets/maps/forest-lair.svg',
    cols: 16,
    rows: 10,
    blocked: blocked([
      '0,0', '1,0', '0,1', '0,9', '1,9', '0,8', '15,0', '14,0', '15,1', '15,9', '14,9', '15,8',
      '4,0', '7,0', '10,0', '12,0', '3,9', '6,9', '9,9', '12,9', '5,2', '10,4',
    ]),
    coverBlocked: blocked([
      '0,0', '1,0', '0,1', '0,9', '1,9', '0,8', '15,0', '14,0', '15,1', '15,9', '14,9', '15,8',
      '4,0', '7,0', '10,0', '12,0', '3,9', '6,9', '9,9', '12,9', '5,2', '10,4',
    ]),
    terrainLabels: ['ольхи', 'лесная подстилка', 'родник'],
  },
});

/** Встроенные фоны карт: единственный источник для редактора карт и проверки normalizeCustomMap. */
export const BUILTIN_MAP_IMAGES = Object.freeze(Object.values(MAPS).map((m) => m.image));
export const BUILTIN_MAP_BACKGROUNDS = Object.freeze(Object.values(MAPS).map((m) => ({ image: m.image, name: m.name })));

// ─────────────────────────── Пользовательские карты боя ───────────────────────────
const CUSTOM_MAPS_KEY = 'mythras-blades-custom-maps-v1';
const MAP_COLS_RANGE = [8, 24];
const MAP_ROWS_RANGE = [6, 16];
const MAX_MAP_OBSTACLES = 60;
let customMaps = {};

export function createCustomMapId() {
  return `custom-map-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Проверяет и нормализует пользовательскую карту. Бросает Error с понятной причиной. */
export function normalizeCustomMap(input, { keepId = true } = {}) {
  if (!input || typeof input !== 'object') throw new Error('Некорректные данные карты.');
  const name = String(input.name ?? '').trim();
  if (!name) throw new Error('Укажите название карты.');
  if (name.length > 48) throw new Error('Название карты должно быть короче 48 символов.');
  const subtitle = String(input.subtitle ?? '').trim().slice(0, 96);
  const cols = Number(input.cols);
  const rows = Number(input.rows);
  if (!Number.isInteger(cols) || cols < MAP_COLS_RANGE[0] || cols > MAP_COLS_RANGE[1]) throw new Error(`Ширина карты: целое число от ${MAP_COLS_RANGE[0]} до ${MAP_COLS_RANGE[1]} метров.`);
  if (!Number.isInteger(rows) || rows < MAP_ROWS_RANGE[0] || rows > MAP_ROWS_RANGE[1]) throw new Error(`Высота карты: целое число от ${MAP_ROWS_RANGE[0]} до ${MAP_ROWS_RANGE[1]} метров.`);
  const image = String(input.image ?? '').trim();
  if (!image) throw new Error('Выберите фон карты или загрузите своё изображение.');
  const isBuiltinBackground = BUILTIN_MAP_IMAGES.includes(image);
  const isUploadedBackground = /^data:image\/(png|jpeg|webp);base64,/.test(image);
  if (!isBuiltinBackground && !isUploadedBackground) throw new Error('Фон карты должен быть встроенным фоном или загруженным PNG / JPEG / WebP.');
  const rawObstacles = Array.isArray(input.obstacles) ? input.obstacles : [];
  if (rawObstacles.length > MAX_MAP_OBSTACLES) throw new Error(`На карте не может быть больше ${MAX_MAP_OBSTACLES} препятствий.`);
  const r2 = (v) => Math.round(v * 100) / 100;
  const polygonArea = (pts) => {
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      s += a.x * b.y - b.x * a.y;
    }
    return Math.abs(s) / 2;
  };
  const obstacles = rawObstacles.map((o, i) => {
    const cover = ['none', 'half', 'full'].includes(o?.cover) ? o.cover : 'half';
    if (o?.kind === 'rect') {
      const x = Number(o.x), y = Number(o.y), w = Number(o.w), h = Number(o.h);
      if (![x, y, w, h].every(Number.isFinite)) throw new Error(`Препятствие №${i + 1}: координаты, ширина и высота должны быть числами.`);
      const angleRaw = o.angle === undefined ? 0 : Number(o.angle);
      if (!Number.isFinite(angleRaw)) throw new Error(`Препятствие №${i + 1}: угол поворота должен быть числом.`);
      const angle = ((angleRaw % 360) + 360) % 360;
      if (w < 0.3 || h < 0.3) throw new Error(`Препятствие №${i + 1}: стороны прямоугольника должны быть не меньше 0,3 м.`);
      const corners = rectCorners({ x, y, w, h, angle });
      if (corners.some((c) => c.x < -0.01 || c.x > cols + 0.01 || c.y < -0.01 || c.y > rows + 0.01)) throw new Error(`Препятствие №${i + 1}: прямоугольник должен целиком лежать внутри карты ${cols}×${rows} м.`);
      return { kind: 'rect', x: r2(x), y: r2(y), w: r2(w), h: r2(h), angle: r2(angle), cover };
    }
    if (o?.kind === 'polygon') {
      const rawPts = Array.isArray(o.points) ? o.points : [];
      if (rawPts.length < 3) throw new Error(`Препятствие №${i + 1}: у многоугольника должно быть не меньше трёх вершин.`);
      if (rawPts.length > 64) throw new Error(`Препятствие №${i + 1}: у многоугольника слишком много вершин (максимум 64).`);
      const points = rawPts.map((p, j) => {
        const px = Number(p?.x), py = Number(p?.y);
        if (![px, py].every(Number.isFinite)) throw new Error(`Препятствие №${i + 1}, вершина ${j + 1}: координаты должны быть числами.`);
        if (px < 0 || px > cols || py < 0 || py > rows) throw new Error(`Препятствие №${i + 1}, вершина ${j + 1}: точка должна лежать внутри карты ${cols}×${rows} м.`);
        return { x: r2(px), y: r2(py) };
      });
      if (polygonArea(points) < 0.02) throw new Error(`Препятствие №${i + 1}: многоугольник слишком мал.`);
      return { kind: 'polygon', points, cover };
    }
    const x = Number(o?.x), y = Number(o?.y), r = Number(o?.r);
    if (![x, y, r].every(Number.isFinite)) throw new Error(`Препятствие №${i + 1}: координаты и радиус должны быть числами.`);
    if (r < 0.3 || r > 4) throw new Error(`Препятствие №${i + 1}: радиус должен быть от 0,3 до 4 м.`);
    if (x < 0 || x > cols || y < 0 || y > rows) throw new Error(`Препятствие №${i + 1}: центр должен лежать внутри карты ${cols}×${rows} м.`);
    return { x: r2(x), y: r2(y), r: r2(r), cover };
  });
  const rawLabels = Array.isArray(input.terrainLabels) ? input.terrainLabels : String(input.terrainLabels ?? '').split(',');
  const terrainLabels = [...new Set(rawLabels.map((s) => String(s ?? '').trim()).filter(Boolean))];
  if (terrainLabels.length > 12) throw new Error('Не больше 12 тегов местности.');
  if (terrainLabels.some((s) => s.length > 30)) throw new Error('Каждый тег местности должен быть короче 30 символов.');
  const blockedRaw = input.blocked instanceof Set ? [...input.blocked] : (Array.isArray(input.blocked) ? input.blocked : []);
  const blocked = [];
  for (const key of blockedRaw) {
    const [cx, cy] = String(key).split(',').map(Number);
    if (Number.isInteger(cx) && Number.isInteger(cy) && cx >= 0 && cx < cols && cy >= 0 && cy < rows) blocked.push(`${cx},${cy}`);
  }
  const id = keepId && /^custom-map-[a-z0-9-]+$/i.test(String(input.id ?? '')) ? String(input.id) : createCustomMapId();
  return { id, custom: true, name, subtitle, image, cols, rows, blocked, obstacles, terrainLabels };
}

function loadCustomMaps() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(CUSTOM_MAPS_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return {};
    const out = {};
    for (const [id, m] of Object.entries(data)) {
      try {
        const normalized = normalizeCustomMap({ ...m, id }, { keepId: true });
        normalized.blocked = new Set(normalized.blocked);
        out[normalized.id] = normalized;
      } catch { /* повреждённая карта пропускается */ }
    }
    return out;
  } catch {
    return {};
  }
}

function persistCustomMaps() {
  try {
    if (typeof localStorage === 'undefined') return true;
    const plain = {};
    for (const [id, m] of Object.entries(customMaps)) {
      plain[id] = { ...m, blocked: [...(m.blocked || [])] };
    }
    localStorage.setItem(CUSTOM_MAPS_KEY, JSON.stringify(plain));
    return localStorage.getItem(CUSTOM_MAPS_KEY) !== null;
  } catch {
    return false;
  }
}

function cloneMap(m) {
  return { ...m, blocked: new Set(m.blocked || []), obstacles: (m.obstacles || []).map((o) => ({ ...o })), terrainLabels: [...(m.terrainLabels || [])] };
}

reloadCustomMaps();

export function reloadCustomMaps() {
  customMaps = loadCustomMaps();
}

export function getMapList() {
  return [...Object.values(MAPS), ...Object.values(customMaps).map(cloneMap)];
}

export function getCustomMaps() {
  return Object.values(customMaps).map(cloneMap);
}

export function getCustomMap(id) {
  return customMaps[id] ? cloneMap(customMaps[id]) : null;
}

/** Сохраняет пользовательскую карту (создаёт или заменяет). При переполнении хранилища старые карты не теряются. */
export function saveCustomMap(input) {
  const normalized = normalizeCustomMap(input, { keepId: true });
  const map = { ...normalized, blocked: new Set(normalized.blocked) };
  const previous = customMaps[map.id];
  customMaps[map.id] = map;
  if (!persistCustomMaps()) {
    if (previous) customMaps[map.id] = previous;
    else delete customMaps[map.id];
    throw new Error('Не удалось сохранить карту: хранилище браузера переполнено или недоступно. Уменьшите размер фона или удалите старые карты — уже сохранённые карты не пострадали.');
  }
  return map.id;
}

export function deleteCustomMap(id) {
  if (!customMaps[id]) return false;
  const previous = customMaps[id];
  delete customMaps[id];
  if (!persistCustomMaps()) {
    customMaps[id] = previous;
    throw new Error('Не удалось удалить карту: хранилище недоступно.');
  }
  return true;
}

function cellBlockedByObstacle(map, x, y) {
  for (const o of map.obstacles || []) {
    if (Math.hypot(x + 0.5 - o.x, y + 0.5 - o.y) < o.r + 0.3) return true;
  }
  return false;
}

export const SCENARIOS = Object.freeze([
  {
    id: 'duel',
    number: '01',
    title: 'Поединок чести',
    subtitle: 'У Круга духов',
    mapId: 'stones',
    mode: 'tutorial',
    tutorial: true,
    badge: 'Обучение',
    difficulty: 1,
    players: 1,
    tone: 'gold',
    objectiveSide: 'blue',
    description: 'Анатайм и Ксенос сошлись на рассвете. Один точный удар, один спецэффект — и чья-то школа окажется сильнее.',
    goal: 'Выведите Ксеноса из боя: тяжёлая рана, сдача или смерть.',
    intro: 'Идеальная партия для первого знакомства: один боец под вашим управлением против Ксеноса, которым распоряжается Мастер.',
    combatants: [
      { uid: 'anathaim', templateId: 'anathaim', name: 'Анатайм', side: 'blue', controller: 'p1', pos: { x: 7.5, y: 5.5 } },
      { uid: 'ksenos', templateId: 'ksenos', name: 'Ксенос', side: 'red', controller: 'gm', pos: { x: 9.5, y: 5.5 } },
    ],
  },
  {
    id: 'bridge',
    number: '02',
    title: 'Кентавры у брода',
    subtitle: 'Старый мост на границе леса',
    mapId: 'bridge',
    mode: 'scenario',
    tutorial: false,
    badge: 'Отряд',
    difficulty: 2,
    players: 3,
    tone: 'moss',
    objectiveSide: 'blue',
    description: 'Три налётчика перекрыли переправу. Придержите строй, пока Эйра ищет цель, а кентавры осыпают берег стрелами.',
    goal: 'Обратите в бегство или выведите из боя всех кентавров.',
    intro: 'Три героя под управлением игроков против трёх кентавров Мастера. Река делит поле: мост — узкое место, стрелы летят через воду.',
    combatants: [
      { uid: 'anathaim', templateId: 'anathaim', name: 'Анатайм', side: 'blue', controller: 'p1', pos: { x: 3.5, y: 4.5 } },
      { uid: 'varron', templateId: 'varron', name: 'Варрон', side: 'blue', controller: 'p2', pos: { x: 4.5, y: 7.5 } },
      { uid: 'eira', templateId: 'eira', name: 'Эйра', side: 'blue', controller: 'p3', pos: { x: 3.5, y: 2.5 } },
      { uid: 'centaurA', templateId: 'centaur', name: 'Кентавр-копейщик', side: 'red', controller: 'gm', pos: { x: 10.5, y: 5.5 } },
      { uid: 'centaurB', templateId: 'centaur', name: 'Кентавр-налётчик', side: 'red', controller: 'gm', pos: { x: 12.5, y: 7.5 } },
      { uid: 'centaurC', templateId: 'centaur', name: 'Кентавр-лучница', side: 'red', controller: 'gm', pos: { x: 12.5, y: 3.5 } },
    ],
  },
  {
    id: 'bear',
    number: '03',
    title: 'Хозяин чащи',
    subtitle: 'Ольшаник за мельницей',
    mapId: 'forest',
    mode: 'scenario',
    tutorial: false,
    badge: 'Опасно',
    difficulty: 3,
    players: 3,
    tone: 'blood',
    objectiveSide: 'blue',
    description: 'Медведь поднялся на задние лапы, а из-за деревьев уже крадётся волк. Охота превратилась в борьбу за жизнь.',
    goal: 'Убейте или обратите в бегство медведя и волка.',
    intro: 'Сложная партия: у медведя огромные Очки здоровья и урон +1d12, а волк спешит добить упавших. Используйте копья, щиты и дистанцию.',
    combatants: [
      { uid: 'anathaim', templateId: 'anathaim', name: 'Анатайм', side: 'blue', controller: 'p1', pos: { x: 3.5, y: 5.5 } },
      { uid: 'varron', templateId: 'varron', name: 'Варрон', side: 'blue', controller: 'p2', pos: { x: 4.5, y: 7.5 } },
      { uid: 'eira', templateId: 'eira', name: 'Эйра', side: 'blue', controller: 'p3', pos: { x: 2.5, y: 3.5 } },
      { uid: 'bear', templateId: 'bear', name: 'Медведь', side: 'red', controller: 'gm', pos: { x: 11.5, y: 5.5 } },
      { uid: 'wolf', templateId: 'wolf', name: 'Волк', side: 'red', controller: 'gm', pos: { x: 11.5, y: 7.5 } },
    ],
  },
]);

export function getMap(id) {
  return MAPS[id] ?? customMaps[id] ?? MAPS.stones;
}

export function getScenario(id) {
  return SCENARIOS.find((s) => s.id === id) ?? null;
}

export function controllerById(id) {
  return CONTROLLERS.find((c) => c.id === id) ?? CONTROLLERS[0];
}

export function sideById(id) {
  return SIDES[id] ?? SIDES.blue;
}

/** Свободные клетки, отсортированные от левого края к правому. */
export function spawnCells(map, side) {
  const free = [];
  for (let y = 0; y < map.rows; y++) {
    for (let x = 0; x < map.cols; x++) {
      if (!map.blocked.has(`${x},${y}`) && !cellBlockedByObstacle(map, x, y)) free.push({ x, y });
    }
  }
  const center = (map.cols - 1) / 2;
  const score = (c) => {
    const dx = side === 'blue' ? c.x : map.cols - 1 - c.x;
    const dy = Math.abs(c.y - (map.rows - 1) / 2);
    return dx * 10 + dy;
  };
  free.sort((a, b) => score(a) - score(b) || a.y - b.y);
  // Берём не слишком близко к краю и распределяем по трём колонкам.
  const base = side === 'blue' ? 2 : map.cols - 5;
  const preferred = [];
  for (let dx = 0; dx <= 2; dx++) {
    for (let dy = 0; dy < map.rows; dy++) {
      const ys = [Math.floor(map.rows / 2), Math.floor(map.rows / 2) + 1, Math.floor(map.rows / 2) - 1, Math.floor(map.rows / 2) + 2, Math.floor(map.rows / 2) - 2, 0, map.rows - 1, Math.floor(map.rows / 2) + 3, Math.floor(map.rows / 2) - 3, 1, map.rows - 2, 3, map.rows - 4];
      const x = base + (side === 'blue' ? dx : -dx);
      const y = ys[dy % ys.length];
      const key = `${x},${y}`;
      if (x >= 0 && x < map.cols && y >= 0 && y < map.rows && !map.blocked.has(key) && !cellBlockedByObstacle(map, x, y) && !preferred.some((p) => p.x === x && p.y === y)) {
        preferred.push({ x, y });
      }
    }
  }
  const seen = new Set();
  const ordered = [...preferred, ...free].filter((c) => {
    const k = `${c.x},${c.y}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // Сначала предлагаем «разреженные» клетки: между соседними токенами хотя бы одна пустая клетка.
  // Это не даёт отряду скучиваться в колонну и перекрывать портреты, а остальные клетки идут запасными.
  const spread = [];
  const rest = [];
  for (const cell of ordered) {
    const interior = cell.x > 0 && cell.x < map.cols - 1 && cell.y > 0 && cell.y < map.rows - 1;
    if (interior && spread.every((s) => Math.max(Math.abs(s.x - cell.x), Math.abs(s.y - cell.y)) >= 2)) spread.push(cell);
    else rest.push(cell);
  }
  return [...spread, ...rest];
}

export function findFreeCell(map, occupied, preferredSide = 'blue') {
  const cells = spawnCells(map, preferredSide);
  return cells.find((c) => !occupied.has(`${c.x},${c.y}`)) ?? null;
}

export const QUICK_LESSONS = Object.freeze([
  {
    title: '1 · Инициатива',
    text: 'В начале боя каждый бросает 1d10 и прибавляет бонус инициативы (среднее DEX и INT/INS минус штраф за доспехи). Порядок сохраняется до конца схватки.',
  },
  {
    title: '2 · Раунд, цикл, ход',
    text: 'Раунд — 5 секунд. Он делится на циклы. В каждом цикле у каждого бойца есть один ход, пока не кончатся Очки действий (ОД). Защита тоже тратит ОД и может произойти в чужой ход.',
  },
  {
    title: '3 · Атака и защита',
    text: 'Атакующий бросает d100 против боевого стиля, защищающийся — против стиля (парирование) или Уклонения. Разница уровней успеха даёт спецэффекты победителю обмена.',
  },
  {
    title: '4 · Спецэффекты',
    text: 'Победитель выбирает эффекты до броска урона: «Пронзание», «Кровотечение», «Оглушение локации», «Обезоружить» и другие. Атака при этом всё равно может попасть, даже если защитник выиграл обмен.',
  },
  {
    title: '5 · Урон и раны',
    text: 'К оружию прибавляется модификатор урона. Парирование уменьшает урон по разнице размеров, затем вычитается броня локации (d20). Серьёзная рана — ОЗ локации 0 или ниже, тяжёлая — минус максимум локации.',
  },
  {
    title: '6 · Досягаемость и свободное поле',
    text: 'Бойцы стоят в любой точке поля в метрах, без клеток. Категория досягаемости оружия задаёт радиус: Касание 0,8 м, Короткое 1,2 м, Среднее 1,8 м, Длинное 2,8 м, Очень длинное 3,8 м. При разнице в две ступени и больше длинное оружие держит короткое на расстоянии; вплотную длинное оружие бьёт только древком (1d3+1) и не может парировать. Дистанцию меняют действием «Изменить дистанцию» или спецэффектами «Близкая дистанция» и «Открыть дистанцию».',
  },
]);
