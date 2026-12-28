// SVG-представление препятствий карты для игрового поля и редактора карт.
// Поддерживает круги (исторический формат), прямоугольники и многоугольники.
import { obstacleKind, rectCorners, polygonPoints } from '../core/geometry.js';

const n = (v) => Number(Number(v).toFixed(3));

export function obstacleShapeSvg(o, { className = 'field-obstacle', extra = '' } = {}) {
  const kind = obstacleKind(o);
  if (kind === 'rect') {
    const angle = Number(o.angle) || 0;
    const rot = angle ? ` transform="rotate(${n(angle)} ${n(o.x)} ${n(o.y)})"` : '';
    return `<rect class="${className}" data-shape="rect" x="${n(o.x - (o.w || 0) / 2)}" y="${n(o.y - (o.h || 0) / 2)}" width="${n(o.w)}" height="${n(o.h)}" rx="0.08"${rot}${extra}></rect>`;
  }
  if (kind === 'polygon') {
    const pts = polygonPoints(o).map((p) => `${n(p.x)},${n(p.y)}`).join(' ');
    return `<polygon class="${className}" data-shape="polygon" points="${pts}"${extra}></polygon>`;
  }
  return `<circle class="${className}" data-shape="circle" cx="${n(o.x)}" cy="${n(o.y)}" r="${n(o.r)}"${extra}></circle>`;
}

export function obstacleBounds(o) {
  const kind = obstacleKind(o);
  if (kind === 'rect') {
    if (!(Number(o.angle) || 0)) return { minX: o.x - (o.w || 0) / 2, minY: o.y - (o.h || 0) / 2, maxX: o.x + (o.w || 0) / 2, maxY: o.y + (o.h || 0) / 2 };
    const c = rectCorners(o);
    return { minX: Math.min(...c.map((p) => p.x)), minY: Math.min(...c.map((p) => p.y)), maxX: Math.max(...c.map((p) => p.x)), maxY: Math.max(...c.map((p) => p.y)) };
  }
  if (kind === 'polygon') {
    const pts = polygonPoints(o);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  }
  return { minX: o.x - (o.r || 0), minY: o.y - (o.r || 0), maxX: o.x + (o.r || 0), maxY: o.y + (o.r || 0) };
}

export function shapeCenter(o) {
  if (obstacleKind(o) !== 'polygon') return { x: o.x, y: o.y };
  const b = obstacleBounds(o);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

export { obstacleKind, rectCorners, polygonPoints };
