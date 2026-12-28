// Видимость и зона обстрела: лучи из точки наблюдателя упираются в препятствия с укрытием.
// Круги, прямоугольники и многоугольники поддержаны едиными геометрическими примитивами.
import { obstacleKind, rectCorners, polygonPoints } from './geometry.js';

function rayCircleT(ox, oy, dx, dy, cx, cy, r) {
  const fx = ox - cx, fy = oy - cy;
  const b = fx * dx + fy * dy;
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const sq = Math.sqrt(disc);
  const t1 = -b - sq;
  if (t1 >= 0) return t1;
  const t2 = -b + sq;
  return t2 >= 0 ? t2 : Infinity;
}

function raySegmentT(ox, oy, dx, dy, ax, ay, bx, by) {
  const sx = bx - ax, sy = by - ay;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return Infinity;
  const qx = ax - ox, qy = ay - oy;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * dy - qy * dx) / denom;
  return t >= 0 && u >= 0 && u <= 1 ? t : Infinity;
}

function edgeList(o) {
  const kind = obstacleKind(o);
  if (kind === 'rect') {
    const c = rectCorners(o);
    return c.map((p, i) => [p.x, p.y, c[(i + 1) % c.length].x, c[(i + 1) % c.length].y]);
  }
  const pts = polygonPoints(o);
  return pts.map((p, i) => [p.x, p.y, pts[(i + 1) % pts.length].x, pts[(i + 1) % pts.length].y]);
}

/** Ближайшее расстояние по лучу до препятствия; Infinity — если луч не встречает препятствие. */
export function rayObstacleDistance(origin, dx, dy, maxRange, o) {
  if (obstacleKind(o) === 'circle') {
    const t = rayCircleT(origin.x, origin.y, dx, dy, o.x, o.y, Number(o.r) || 0);
    return t <= maxRange ? t : Infinity;
  }
  let best = Infinity;
  for (const [ax, ay, bx, by] of edgeList(o)) {
    const t = raySegmentT(origin.x, origin.y, dx, dy, ax, ay, bx, by);
    if (t < best) best = t;
  }
  return best <= maxRange ? best : Infinity;
}

/** Полигон видимой/простреливаемой области: точки на лучах, обрезанные ближайшим препятствием. */
export function visibilityPolygon(origin, maxRange, obstacles, { rays = 360 } = {}) {
  const pts = [];
  const count = Math.max(24, Math.round(rays));
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const dx = Math.cos(a), dy = Math.sin(a);
    let t = maxRange;
    for (const o of obstacles) {
      const hit = rayObstacleDistance(origin, dx, dy, maxRange, o);
      if (hit < t) t = hit;
    }
    t = Math.max(0, t);
    pts.push({ x: origin.x + dx * t, y: origin.y + dy * t });
  }
  return pts;
}

export function polygonPathData(pts) {
  if (!pts?.length) return '';
  return `M${pts.map((p) => `${Number(p.x.toFixed(3))} ${Number(p.y.toFixed(3))}`).join(' L')} Z`;
}
