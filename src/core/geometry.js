// Геометрия свободного поля: координаты в метрах, без клеток.
export const ACTOR_RADIUS = 0.28;
export const MAP_MARGIN = 0.32;
export const OBSTACLE_RADIUS = 0.48;
export const EPSILON = 1e-6;

/** Категории досягаемости: 0 — Касание, 1 — Короткое, 2 — Среднее, 3 — Длинное, 4 — Очень длинное. */
export const REACH_RADIUS = Object.freeze([0.8, 1.2, 1.8, 2.8, 3.8]);
export const REACH_CATEGORY_NAMES = Object.freeze(['Касание', 'Короткое', 'Среднее', 'Длинное', 'Очень длинное']);

export function reachRadius(category) {
  const idx = Math.max(0, Math.min(REACH_RADIUS.length - 1, Number(category) || 0));
  return REACH_RADIUS[idx];
}

export function distance(a, b) {
  return Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0));
}

export function clonePos(p) {
  return { x: p.x, y: p.y };
}

export function roundPos(p, digits = 3) {
  const k = 10 ** digits;
  return { x: Math.round(p.x * k) / k, y: Math.round(p.y * k) / k };
}

/** Расстояние от точки P до отрезка AB и параметр t (0..1) ближайшей точки. */
export function pointSegmentProjection(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 <= EPSILON) return { dist: Math.hypot(px - ax, py - ay), t: 0, x: ax, y: ay };
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx;
  const y = ay + t * dy;
  return { dist: Math.hypot(px - x, py - y), t, x, y };
}

export function segmentCircleIntersects(x1, y1, x2, y2, cx, cy, r) {
  return pointSegmentProjection(cx, cy, x1, y1, x2, y2).dist < r - EPSILON;
}

/** Круги-препятствия из заблокированных клеток карты (центр клетки, радиус 0.48 м). */
export function obstaclesFromBlocked(map, cache = null) {
  if (cache && cache.map === map) return cache.list;
  const list = [];
  for (const key of map.blocked || []) {
    const [cx, cy] = String(key).split(',').map(Number);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
    const cover = map.coverBlocked?.has?.(key) ? 'full' : 'none';
    list.push({ x: cx + 0.5, y: cy + 0.5, r: OBSTACLE_RADIUS, key, cover });
  }
  // Свободно поставленные круглые препятствия из редактора карт (координаты в метрах).
  for (const [i, o] of (map.obstacles || []).entries()) {
    const x = Number(o?.x), y = Number(o?.y), r = Number(o?.r);
    if (![x, y, r].every(Number.isFinite) || r <= 0) continue;
    list.push({ x, y, r, key: `obstacle-${i}`, cover: ['none', 'half', 'full'].includes(o?.cover) ? o.cover : 'half' });
  }
  return list;
}

export function insideBounds(x, y, map, margin = MAP_MARGIN) {
  return x >= margin && x <= map.cols - margin && y >= margin && y <= map.rows - margin;
}

export function collidesWithObstacle(x, y, obstacles, radius = ACTOR_RADIUS) {
  return obstacles.some((o) => Math.hypot(x - o.x, y - o.y) < o.r + radius - EPSILON);
}

/** Свободен ли прямой отрезок от старта до финиша с учётом круглых препятствий и тел. */
export function straightPathBlocked(from, to, obstacles, bodies = [], radius = ACTOR_RADIUS) {
  for (const o of obstacles) {
    if (segmentCircleIntersects(from.x, from.y, to.x, to.y, o.x, o.y, o.r + radius)) return 'obstacle';
  }
  for (const b of bodies) {
    const rr = b.r ?? 0.46;
    const startNear = Math.hypot(from.x - b.x, from.y - b.y) < rr + EPSILON;
    const endNear = Math.hypot(to.x - b.x, to.y - b.y) < rr + EPSILON;
    if (startNear) {
      // Не считаем стартовое тело препятствием, если отходим от него; но нельзя проходить сквозь него дальше.
      const proj = pointSegmentProjection(b.x, b.y, from.x, from.y, to.x, to.y);
      if (proj.t > 0.05 && proj.dist < rr + EPSILON) return 'body';
    } else if (endNear || segmentCircleIntersects(from.x, from.y, to.x, to.y, b.x, b.y, rr)) {
      return 'body';
    }
    const d = Math.hypot(to.x - b.x, to.y - b.y);
    if (d < rr - EPSILON) return 'body';
  }
  return null;
}

/** Ближайшая точка, в которой цель можно поставить, сдвигаясь по направлению dir на distance. */
export function slideDisplacement(from, dir, distance, obstacleTest, { step = 0.05 } = {}) {
  const len = Math.hypot(dir.x, dir.y) || 1;
  const ux = dir.x / len;
  const uy = dir.y / len;
  let moved = 0;
  let pos = { x: from.x, y: from.y };
  const steps = Math.floor(distance / step + EPSILON);
  for (let i = 0; i < steps; i++) {
    const nx = pos.x + ux * step;
    const ny = pos.y + uy * step;
    if (!obstacleTest(nx, ny)) break;
    pos = { x: nx, y: ny };
    moved += step;
  }
  return { pos, moved, blocked: distance - moved > step + EPSILON };
}

/** Позиция на луче от центра на расстоянии radius. */
export function pointOnRay(center, target, radius) {
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  const len = Math.hypot(dx, dy);
  if (len <= EPSILON) return { x: center.x + radius, y: center.y };
  return { x: center.x + (dx / len) * radius, y: center.y + (dy / len) * radius };
}

/** Угол между направлением A→B и A→C в радианах. */
export function angleBetween(ax, ay, bx, by, cx, cy) {
  const d1x = bx - ax;
  const d1y = by - ay;
  const d2x = cx - ax;
  const d2y = cy - ay;
  const len1 = Math.hypot(d1x, d1y);
  const len2 = Math.hypot(d2x, d2y);
  if (len1 <= EPSILON || len2 <= EPSILON) return Math.PI;
  const cos = Math.max(-1, Math.min(1, (d1x * d2x + d1y * d2y) / (len1 * len2)));
  return Math.acos(cos);
}
