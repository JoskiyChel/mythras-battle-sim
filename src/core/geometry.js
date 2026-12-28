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

// ─────────────────────────── Формы препятствий ───────────────────────────
// Круг — исторический формат { x, y, r }. Прямоугольник — { kind:'rect', x, y, w, h } (x,y — центр).
// Многоугольник — { kind:'polygon', points:[{x,y},...], x, y } (x,y — центр габаритов для совместимости).

export function obstacleKind(o) {
  if (!o) return 'circle';
  if (o.kind === 'rect') return 'rect';
  if (o.kind === 'polygon' || (Array.isArray(o.points) && o.points.length >= 3)) return 'polygon';
  return 'circle';
}

export function rectCorners(o) {
  const hw = (Number(o.w) || 0) / 2;
  const hh = (Number(o.h) || 0) / 2;
  return [
    { x: o.x - hw, y: o.y - hh }, { x: o.x + hw, y: o.y - hh },
    { x: o.x + hw, y: o.y + hh }, { x: o.x - hw, y: o.y + hh },
  ];
}

export function polygonPoints(o) {
  return Array.isArray(o?.points) ? o.points : [];
}

function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

export function pointInObstacle(x, y, o) {
  const kind = obstacleKind(o);
  if (kind === 'circle') return Math.hypot(x - o.x, y - o.y) < (Number(o.r) || 0) - EPSILON;
  if (kind === 'rect') return Math.abs(x - o.x) < (Number(o.w) || 0) / 2 - EPSILON && Math.abs(y - o.y) < (Number(o.h) || 0) / 2 - EPSILON;
  const pts = polygonPoints(o);
  return pts.length >= 3 && pointInPolygon(x, y, pts);
}

/** Расстояние от точки до препятствия (отрицательное внутри круга, 0 внутри других форм). */
export function distancePointToObstacle(x, y, o) {
  const kind = obstacleKind(o);
  if (kind === 'circle') return Math.hypot(x - o.x, y - o.y) - (Number(o.r) || 0);
  if (pointInObstacle(x, y, o)) return 0;
  if (kind === 'rect') {
    const dx = Math.max(Math.abs(x - o.x) - (Number(o.w) || 0) / 2, 0);
    const dy = Math.max(Math.abs(y - o.y) - (Number(o.h) || 0) / 2, 0);
    return Math.hypot(dx, dy);
  }
  const pts = polygonPoints(o);
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    best = Math.min(best, pointSegmentProjection(x, y, a.x, a.y, b.x, b.y).dist);
  }
  return Number.isFinite(best) ? best : Infinity;
}

function orient(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

export function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);
  return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
}

export function distanceSegmentToSegment(ax, ay, bx, by, cx, cy, dx, dy) {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    pointSegmentProjection(ax, ay, cx, cy, dx, dy).dist,
    pointSegmentProjection(bx, by, cx, cy, dx, dy).dist,
    pointSegmentProjection(cx, cy, ax, ay, bx, by).dist,
    pointSegmentProjection(dx, dy, ax, ay, bx, by).dist,
  );
}

function shapeEdges(o) {
  if (obstacleKind(o) === 'rect') {
    const c = rectCorners(o);
    return c.map((p, i) => [p.x, p.y, c[(i + 1) % c.length].x, c[(i + 1) % c.length].y]);
  }
  const pts = polygonPoints(o);
  return pts.map((p, i) => [p.x, p.y, pts[(i + 1) % pts.length].x, pts[(i + 1) % pts.length].y]);
}

/** Расстояние от отрезка до препятствия (0, если отрезок пересекает форму или лежит внутри). */
export function distanceSegmentToObstacle(x1, y1, x2, y2, o) {
  const kind = obstacleKind(o);
  if (kind === 'circle') return Math.max(0, pointSegmentProjection(o.x, o.y, x1, y1, x2, y2).dist - (Number(o.r) || 0));
  if (pointInObstacle(x1, y1, o) || pointInObstacle(x2, y2, o)) return 0;
  let best = Infinity;
  for (const [ax, ay, bx, by] of shapeEdges(o)) {
    if (segmentsIntersect(x1, y1, x2, y2, ax, ay, bx, by)) return 0;
    best = Math.min(best, distanceSegmentToSegment(x1, y1, x2, y2, ax, ay, bx, by));
  }
  if (kind === 'rect') {
    best = Math.min(best, distancePointToObstacle(x1, y1, o), distancePointToObstacle(x2, y2, o));
    for (const c of rectCorners(o)) best = Math.min(best, pointSegmentProjection(c.x, c.y, x1, y1, x2, y2).dist);
  }
  return best;
}

/** Пересекает ли отрезок препятствие с зазором pad (радиус движущегося тела). */
export function segmentIntersectsObstacle(x1, y1, x2, y2, o, pad = 0) {
  if (obstacleKind(o) === 'circle') {
    return pointSegmentProjection(o.x, o.y, x1, y1, x2, y2).dist < (Number(o.r) || 0) + pad - EPSILON;
  }
  return distanceSegmentToObstacle(x1, y1, x2, y2, o) < pad - EPSILON;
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
    const cover = ['none', 'half', 'full'].includes(o?.cover) ? o.cover : 'half';
    const kind = obstacleKind(o);
    if (kind === 'circle') {
      const x = Number(o?.x), y = Number(o?.y), r = Number(o?.r);
      if (![x, y, r].every(Number.isFinite) || r <= 0) continue;
      list.push({ x, y, r, key: `obstacle-${i}`, cover });
    } else if (kind === 'rect') {
      const x = Number(o?.x), y = Number(o?.y), w = Number(o?.w), h = Number(o?.h);
      if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
      list.push({ kind: 'rect', x, y, w, h, key: `obstacle-${i}`, cover });
    } else {
      const pts = polygonPoints(o).filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)).map((p) => ({ x: p.x, y: p.y }));
      if (pts.length < 3) continue;
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
      list.push({ kind: 'polygon', points: pts, x, y, key: `obstacle-${i}`, cover });
    }
  }
  return list;
}

export function insideBounds(x, y, map, margin = MAP_MARGIN) {
  return x >= margin && x <= map.cols - margin && y >= margin && y <= map.rows - margin;
}

export function collidesWithObstacle(x, y, obstacles, radius = ACTOR_RADIUS) {
  return obstacles.some((o) => distancePointToObstacle(x, y, o) < radius - EPSILON);
}

/** Свободен ли прямой отрезок от старта до финиша с учётом круглых препятствий и тел. */
export function straightPathBlocked(from, to, obstacles, bodies = [], radius = ACTOR_RADIUS) {
  for (const o of obstacles) {
    if (segmentIntersectsObstacle(from.x, from.y, to.x, to.y, o, radius)) return 'obstacle';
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
