// Планирование движения по свободному полю в обход препятствий и расчёт области достижимости.
// Сетка используется только как внутренний инструмент поиска: позиции бойцов и цели остаются в метрах.
import {
  ACTOR_RADIUS, MAP_MARGIN, collidesWithObstacle, distance as geoDistance, insideBounds, straightPathBlocked,
} from './geometry.js';

export const NAV_CELL = 0.2;
const SQRT2 = Math.SQRT2;

class MinHeap {
  constructor() { this.items = []; }
  push(cost, node) {
    const a = this.items;
    a.push([cost, node]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.items;
    if (!a.length) return null;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Строит поле кратчайших путей от позиции бойца до клеток сетки в пределах speed (+ запас на финальный отрезок).
 * Возвращает объект с dist/prev/passable, который переиспользуется для всех точек при наведении и для контура достижимости.
 */
export function buildMoveField({ actorPos, speed, map, obstacles, bodies, cell = NAV_CELL, extra = 0.8 }) {
  const cols = Math.max(1, Math.ceil(map.cols / cell));
  const rows = Math.max(1, Math.ceil(map.rows / cell));
  const n = cols * rows;
  const passable = new Uint8Array(n);
  const center = (ix, iy) => ({ x: (ix + 0.5) * cell, y: (iy + 0.5) * cell });
  const bodyR = (b) => b.r ?? 0.46;
  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      const p = center(ix, iy);
      if (!insideBounds(p.x, p.y, map, MAP_MARGIN)) continue;
      if (collidesWithObstacle(p.x, p.y, obstacles, ACTOR_RADIUS)) continue;
      if (bodies.some((b) => Math.hypot(p.x - b.x, p.y - b.y) < bodyR(b) - 1e-6)) continue;
      passable[iy * cols + ix] = 1;
    }
  }
  const idxOf = (p) => {
    const ix = Math.max(0, Math.min(cols - 1, Math.floor(p.x / cell)));
    const iy = Math.max(0, Math.min(rows - 1, Math.floor(p.y / cell)));
    return iy * cols + ix;
  };
  // Стартовая клетка: ближайшая проходимая, до центра которой есть прямой путь от бойца.
  let startNode = -1;
  let startCost = 0;
  {
    const sx = Math.floor(actorPos.x / cell), sy = Math.floor(actorPos.y / cell);
    let best = Infinity;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const ix = sx + dx, iy = sy + dy;
        if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) continue;
        const node = iy * cols + ix;
        if (!passable[node]) continue;
        const p = center(ix, iy);
        if (straightPathBlocked(actorPos, p, obstacles, bodies, ACTOR_RADIUS) !== null) continue;
        const d = geoDistance(actorPos, p);
        if (d < best) { best = d; startNode = node; startCost = d; }
      }
    }
  }
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const maxCost = speed + extra;
  if (startNode >= 0) {
    const heap = new MinHeap();
    dist[startNode] = startCost;
    heap.push(startCost, startNode);
    while (heap.items.length) {
      const [cost, node] = heap.pop();
      if (cost !== dist[node]) continue;
      if (cost > maxCost) break;
      const ix = node % cols, iy = (node - ix) / cols;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = ix + dx, ny = iy + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const nIdx = ny * cols + nx;
          if (!passable[nIdx]) continue;
          if (dx !== 0 && dy !== 0) {
            // Не срезаем углы препятствий по диагонали.
            if (!passable[iy * cols + nx] || !passable[ny * cols + ix]) continue;
          }
          const next = cost + (dx !== 0 && dy !== 0 ? SQRT2 : 1) * cell;
          if (next < dist[nIdx] - 1e-9 && next <= maxCost + cell) {
            dist[nIdx] = next;
            prev[nIdx] = node;
            heap.push(next, nIdx);
          }
        }
      }
    }
  }
  return { cols, rows, cell, dist, prev, passable, startNode, startPos: { x: actorPos.x, y: actorPos.y }, obstacles, bodies, map, speed, maxCost, center, idxOf };
}

function buildCandidatePoints(field, target) {
  const { cols, rows, cell, center, dist, passable, obstacles, bodies, idxOf } = field;
  const base = idxOf(target);
  const bx = base % cols, by = (base - bx) / cols;
  const best = [];
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const ix = bx + dx, iy = by + dy;
      if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) continue;
      const node = iy * cols + ix;
      if (!passable[node] || !Number.isFinite(dist[node])) continue;
      const p = center(ix, iy);
      if (collidesWithObstacle(target.x, target.y, obstacles, ACTOR_RADIUS)) continue;
      if (bodies.some((b) => Math.hypot(target.x - b.x, target.y - b.y) < (b.r ?? 0.46) - 1e-6)) continue;
      if (straightPathBlocked(p, target, obstacles, bodies, ACTOR_RADIUS) !== null) continue;
      best.push({ node, total: dist[node] + geoDistance(p, target), center: p });
    }
  }
  best.sort((a, b) => a.total - b.total);
  return best[0] ?? null;
}

/** Восстанавливает сглаженный путь до конкретной точки; null, если путь не найден в исследованной области. */
export function pathFromField(field, target) {
  if (!field || field.startNode < 0) return null;
  const cand = buildCandidatePoints(field, target);
  if (!cand) return null;
  const raw = [];
  let node = cand.node;
  let guard = 0;
  while (node >= 0 && guard++ < field.cols * field.rows + 5) {
    const ix = node % field.cols, iy = (node - ix) / field.cols;
    raw.push(field.center(ix, iy));
    if (node === field.startNode) break;
    node = field.prev[node];
  }
  if (node !== field.startNode) return null;
  raw.reverse();
  const points = [];
  const pushPoint = (p) => {
    const last = points[points.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-4) points.push({ x: p.x, y: p.y });
  };
  pushPoint(field.startPos);
  for (const p of raw) pushPoint(p);
  pushPoint(target);
  // Стягивание пути по прямой видимости (string pulling): убираем зигзаги сетки.
  const smooth = [];
  let i = 0;
  while (i < points.length - 1) {
    let j = points.length - 1;
    while (j > i + 1 && straightPathBlocked(points[i], points[j], field.obstacles, field.bodies, ACTOR_RADIUS) !== null) j--;
    smooth.push(points[j]);
    i = j;
  }
  const full = [points[0], ...smooth];
  let total = 0;
  for (let k = 1; k < full.length; k++) total += geoDistance(full[k - 1], full[k]);
  return { path: full, distance: total, gridDistance: cand.total };
}

/** Замкнутые контуры области, достижимой за speed метров пути (с учётом обхода препятствий). */
export function reachableOutline(field, speed) {
  const { cols, rows, cell, dist, passable } = field;
  const reach = (ix, iy) => ix >= 0 && iy >= 0 && ix < cols && iy < rows && passable[iy * cols + ix] && dist[iy * cols + ix] <= speed + 1e-6;
  const edges = [];
  const addEdge = (a, b) => edges.push({ a, b, used: false });
  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      if (!reach(ix, iy)) continue;
      const x0 = ix * cell, x1 = (ix + 1) * cell, y0 = iy * cell, y1 = (iy + 1) * cell;
      if (!reach(ix, iy - 1)) addEdge({ x: x0, y: y0 }, { x: x1, y: y0 });
      if (!reach(ix + 1, iy)) addEdge({ x: x1, y: y0 }, { x: x1, y: y1 });
      if (!reach(ix, iy + 1)) addEdge({ x: x1, y: y1 }, { x: x0, y: y1 });
      if (!reach(ix - 1, iy)) addEdge({ x: x0, y: y1 }, { x: x0, y: y0 });
    }
  }
  const key = (p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`;
  const adj = new Map();
  edges.forEach((e, i) => {
    for (const v of [e.a, e.b]) {
      const k = key(v);
      if (!adj.has(k)) adj.set(k, []);
      adj.get(k).push(i);
    }
  });
  const loops = [];
  for (let ei = 0; ei < edges.length; ei++) {
    if (edges[ei].used) continue;
    const startEdge = edges[ei];
    startEdge.used = true;
    const startKey = key(startEdge.a);
    const loop = [startEdge.a, startEdge.b];
    let cur = startEdge.b;
    let prevKey = key(startEdge.a);
    let guard = 0;
    while (key(cur) !== startKey && guard++ < edges.length + 2) {
      const curKey = key(cur);
      const options = (adj.get(curKey) || []).filter((idx) => !edges[idx].used);
      if (!options.length) break;
      const nextIdx = options[0];
      edges[nextIdx].used = true;
      const next = key(edges[nextIdx].a) === curKey ? edges[nextIdx].b : edges[nextIdx].a;
      loop.push(next);
      prevKey = curKey;
      cur = next;
      void prevKey;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

export function outlineToPathData(loops) {
  return loops.map((loop) => `M${loop.map((p) => `${Number(p.x.toFixed(3))} ${Number(p.y.toFixed(3))}`).join(' L')} Z`).join(' ');
}
