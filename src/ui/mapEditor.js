// Редактор карт боя: фон, размеры поля, препятствия и укрытия (круг, прямоугольник, произвольная форма),
// мультивыделение и массовое изменение/удаление препятствий.
import {
  MAPS, BUILTIN_MAP_BACKGROUNDS, createCustomMapId, deleteCustomMap, getCustomMap, getCustomMaps, saveCustomMap,
} from '../data/scenarios.js';
import { icon, esc } from './icons.js';
import { obstacleShapeSvg, obstacleKind, obstacleBounds, shapeCenter } from './shapes.js';
import { distancePointToObstacle, pointSegmentProjection, rectCorners } from '../core/geometry.js';

const BG_OPTIONS = BUILTIN_MAP_BACKGROUNDS.map((m) => [m.image, m.name]);
const COLS_RANGE = [8, 24];
const ROWS_RANGE = [6, 16];
const MAX_OBSTACLES = 60;
const round2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const cloneObstacle = (o) => (obstacleKind(o) === 'polygon' ? { kind: 'polygon', points: o.points.map((p) => ({ x: p.x, y: p.y })), cover: o.cover || 'half' } : { ...o });

function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

// Упрощение ломаной (Дуглас — Пекер): убирает слишком частые точки, сохраняя форму.
function simplifyPolyline(points, tolerance = 0.08) {
  if (points.length <= 3) return points;
  const sqTol = tolerance * tolerance;
  function sqSegDist(p, a, b) {
    let x = a.x, y = a.y;
    let dx = b.x - x, dy = b.y - y;
    if (dx !== 0 || dy !== 0) {
      const t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) { x = b.x; y = b.y; } else if (t > 0) { x += dx * t; y += dy * t; }
    }
    dx = p.x - x; dy = p.y - y;
    return dx * dx + dy * dy;
  }
  function step(first, last, out) {
    let maxD = sqTol, index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(points[i], points[first], points[last]);
      if (d > maxD) { index = i; maxD = d; }
    }
    if (index !== -1) { step(first, index, out); out.push(points[index]); step(index, last, out); }
  }
  const closed = [...points, points[0]];
  const out = [closed[0]];
  // Для замкнутого контура упрощаем две половины отдельно.
  const half = Math.floor(closed.length / 2);
  const firstHalf = closed.slice(0, half + 1);
  const secondHalf = closed.slice(half);
  if (firstHalf.length > 2) {
    const tmp = [firstHalf[0]];
    // локальная функция для подмассива
    const rec = (arr, first, last, o) => {
      let maxD = sqTol, index = -1;
      for (let i = first + 1; i < last; i++) {
        const d = sqSegDist(arr[i], arr[first], arr[last]);
        if (d > maxD) { index = i; maxD = d; }
      }
      if (index !== -1) { rec(arr, first, index, o); o.push(arr[index]); rec(arr, index, last, o); }
    };
    rec(firstHalf, 0, firstHalf.length - 1, tmp);
    tmp.push(firstHalf[firstHalf.length - 1]);
    const tmp2 = [secondHalf[0]];
    if (secondHalf.length > 2) rec(secondHalf, 0, secondHalf.length - 1, tmp2);
    tmp2.push(secondHalf[secondHalf.length - 1]);
    out.push(...tmp.slice(1), ...tmp2.slice(1));
  } else out.push(...closed.slice(1));
  // убираем замыкающую точку, совпадающую с первой
  if (out.length > 1 && Math.hypot(out[out.length - 1].x - out[0].x, out[out.length - 1].y - out[0].y) < 1e-6) out.pop();
  // страховка от чрезмерного числа вершин: равномерная выборка до 64
  if (out.length > 64) {
    const picked = [];
    for (let i = 0; i < 64; i++) picked.push(out[Math.floor((i / 64) * out.length)]);
    return picked;
  }
  return out.length >= 3 ? out : points.slice(0, 64);
}

function clampObstacleToMap(o, cols, rows) {
  const kind = obstacleKind(o);
  if (kind === 'circle') {
    o.x = round2(clamp(o.x, 0, cols));
    o.y = round2(clamp(o.y, 0, rows));
    return;
  }
  const b = obstacleBounds(o);
  let dx = 0, dy = 0;
  if (b.minX < 0) dx = -b.minX; else if (b.maxX > cols) dx = cols - b.maxX;
  if (b.minY < 0) dy = -b.minY; else if (b.maxY > rows) dy = rows - b.maxY;
  if (!dx && !dy) return;
  if (kind === 'rect') { o.x = round2(o.x + dx); o.y = round2(o.y + dy); }
  else if (kind === 'polygon') for (const p of o.points) { p.x = round2(p.x + dx); p.y = round2(p.y + dy); }
}

export function createMapEditor(api) {
  let st = null;
  const { els, shellHtml, modalOpen, closeModal, notify } = api;

  function blankDraft() {
    return {
      id: createCustomMapId(), name: '', subtitle: '', image: BG_OPTIONS[0][0], cols: 14, rows: 9,
      obstacles: [], terrainLabels: [],
    };
  }

  function layoutShell() {
    const body = `
      <div class="map-editor">
        <div class="map-editor-toolbar">
          <label class="editor-field"><span class="field-label">Название карты *</span><input class="input" id="mapName" type="text" maxlength="48" placeholder="Например: Руины у реки" autocomplete="off"></label>
          <label class="editor-field"><span class="field-label">Подзаголовок</span><input class="input" id="mapSubtitle" type="text" maxlength="96" placeholder="Время суток, погода, настроение" autocomplete="off"></label>
          <label class="editor-field editor-field--narrow"><span class="field-label">Ширина, м</span><input class="input" id="mapCols" type="number" min="${COLS_RANGE[0]}" max="${COLS_RANGE[1]}" step="1"></label>
          <label class="editor-field editor-field--narrow"><span class="field-label">Высота, м</span><input class="input" id="mapRows" type="number" min="${ROWS_RANGE[0]}" max="${ROWS_RANGE[1]}" step="1"></label>
          <label class="editor-field map-editor-labels"><span class="field-label">Теги местности (через запятую)</span><input class="input" id="mapLabels" type="text" placeholder="руины, камыш, туман" autocomplete="off"></label>
        </div>
        <div class="map-editor-bg-row">
          <span class="field-label">Фон боя</span>
          <div class="map-bg-choices" id="mapBgRow"></div>
          <label class="editor-upload map-bg-upload" title="Загрузить своё изображение фона"><input type="file" id="mapBgUpload" accept="image/png,image/jpeg,image/webp"><span>${icon('plus')} Свой фон</span><small>PNG / JPEG / WebP · уменьшится до 1280 px</small></label>
        </div>
        <div class="map-editor-tools">
          <div class="map-tool-group" role="group" aria-label="Инструмент рисования препятствий">
            <span class="field-label">Инструмент</span>
            <button class="btn btn-sm btn-outline is-active" type="button" data-map-tool="select" title="Выделять, перемещать и создавать круг кликом; тяните по пустому месту для рамки выделения">${icon('move')} Выделить</button>
            <button class="btn btn-sm btn-outline" type="button" data-map-tool="circle" title="Потяните, чтобы нарисовать круг">${icon('target')} Круг</button>
            <button class="btn btn-sm btn-outline" type="button" data-map-tool="rect" title="Потяните, чтобы нарисовать прямоугольник">${icon('grid')} Прямоугольник</button>
            <button class="btn btn-sm btn-outline" type="button" data-map-tool="lasso" title="Зажмите кнопку мыши и обведите область: контур замкнётся автоматически">${icon('sparkle')} Лассо</button>
          </div>
          <div class="map-tool-options">
            <label class="field map-tool-snap"><span class="field-label">Привязка</span><select class="select" id="mapSnap"><option value="0" selected>Без привязки</option><option value="0.25">0,25 м</option><option value="0.5">0,5 м</option><option value="1">1 м</option></select></label>
            <label class="field map-tool-cover"><span class="field-label">Укрытие новых</span><select class="select" id="mapNewCover"><option value="none">Без укрытия</option><option value="half" selected>Частичное</option><option value="full">Полное</option></select></label>
            <div class="map-tool-buttons"><button class="btn btn-sm btn-outline" type="button" id="mapUndo" title="Отменить (Ctrl+Z)">${icon('undo')} Отменить</button><button class="btn btn-sm btn-outline" type="button" id="mapRedo" title="Повторить (Ctrl+Y)">${icon('undo')} Повторить</button></div>
          </div>
        </div>
        <div class="map-editor-main">
          <div class="map-editor-stage">
            <div class="map-canvas-box" id="mapCanvasBox"><svg id="mapCanvas" class="map-canvas" tabindex="0" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none"></svg></div>
            <div class="map-editor-hint">${icon('info')} <span><b>Выделить:</b> клик по препятствию выбирает его (Shift/Ctrl — добавить к выделению), перетаскивание двигает выбранные; клик по пустому месту создаёт круг радиусом 1 м, протяжка по пустому — рамка выделения. <b>Круг</b>, <b>Прямоугольник</b> и <b>Лассо</b> создают фигуру протяжкой. У выбранного прямоугольника есть ручка поворота, у многоугольника — вершины для перетаскивания (Shift+клик удаляет вершину, двойной клик по грани добавляет). Горячие клавиши: V/C/R/L — инструменты, Delete — удалить, Ctrl+D — дублировать, Ctrl+Z/Y — отмена/повтор, Ctrl+A — выделить все. Препятствия блокируют движение; укрытие half/full создаёт тень для стрельбы.</span></div>
          </div>
          <aside class="map-editor-side">
            <div id="mapSide"></div>
            <div class="map-editor-saved">
              <h4>${icon('grid')} Сохранённые карты</h4>
              <div id="mapSavedList"></div>
            </div>
          </aside>
        </div>
      </div>`;
    const footer = `<div class="modal-foot-note">Карты хранятся локально в браузере и сразу доступны в конструкторе боя.<br><b style="color:var(--gold-hi)">1 м сетки = 1 м свободного поля</b></div>
      <div class="modal-foot-actions">
        <button class="btn btn-outline" type="button" id="mapNewBtn">${icon('plus')} Новая</button>
        <button class="btn btn-outline" type="button" data-modal-close>${icon('x')} Отмена</button>
        <button class="btn btn-gold" type="button" id="mapSaveBtn">${icon('check')} Сохранить карту</button>
      </div>`;
    return shellHtml({ eyebrow: 'Редактор карт боя', title: 'Карта сражения', subtitle: 'Фон, размеры поля, препятствия, укрытия и подписи местности', iconName: 'grid', body, footer });
  }

  function syncToolbar(root) {
    const set = (sel, value) => { const el = root.querySelector(sel); if (el) el.value = value; };
    set('#mapName', st.draft.name);
    set('#mapSubtitle', st.draft.subtitle);
    set('#mapCols', st.draft.cols);
    set('#mapRows', st.draft.rows);
    set('#mapLabels', (st.draft.terrainLabels || []).join(', '));
    set('#mapNewCover', st.newCover);
    set('#mapSnap', String(st.snap || 0));
    root.querySelectorAll('[data-map-tool]').forEach((b) => b.classList.toggle('is-active', b.dataset.mapTool === st.tool));
    root.querySelector('#mapCanvasBox')?.classList.toggle('is-select-tool', st.tool === 'select');
    updateHistoryButtons(root);
  }

  function renderBgRow(root) {
    const wrap = root.querySelector('#mapBgRow');
    if (!wrap) return;
    const items = BG_OPTIONS.map(([img, label]) => `<button class="map-bg-choice${st.draft.image === img ? ' is-selected' : ''}" type="button" data-bg="${esc(img)}" title="${esc(label)}"><img src="${esc(img)}" alt=""><span>${esc(label)}</span></button>`).join('');
    const custom = String(st.draft.image || '').startsWith('data:') ? `<div class="map-bg-choice is-selected is-custom" title="Загруженный фон"><img src="${esc(st.draft.image)}" alt=""><span>Свой фон</span></div>` : '';
    wrap.innerHTML = items + custom;
  }

  const selectedIndices = () => [...st.selected].sort((a, b) => a - b);
  const primaryIndex = () => {
    const list = selectedIndices();
    return list.length ? list[list.length - 1] : null;
  };
  const selectOnly = (i) => { st.selected = new Set(i === null || i === undefined ? [] : [i]); };
  const toggleSelected = (i) => {
    if (st.selected.has(i)) st.selected.delete(i); else st.selected.add(i);
  };
  const snapPoint = (p) => {
    const step = Number(st.snap) || 0;
    if (!step) return p;
    return {
      x: round2(clamp(Math.round(p.x / step) * step, 0, st.draft.cols)),
      y: round2(clamp(Math.round(p.y / step) * step, 0, st.draft.rows)),
    };
  };
  const historySnapshot = () => ({ obstacles: structuredClone(st.draft.obstacles), selected: selectedIndices() });
  function updateHistoryButtons(root = els.modalRoot) {
    if (!root) return;
    const undo = root.querySelector('#mapUndo');
    const redo = root.querySelector('#mapRedo');
    if (undo) undo.disabled = st.undoStack.length === 0;
    if (redo) redo.disabled = st.redoStack.length === 0;
  }
  function pushHistory() {
    st.undoStack.push(historySnapshot());
    if (st.undoStack.length > 50) st.undoStack.shift();
    st.redoStack = [];
    updateHistoryButtons();
  }
  function applyHistorySnapshot(snap) {
    const root = els.modalRoot;
    st.draft.obstacles = structuredClone(snap.obstacles);
    st.selected = new Set((snap.selected || []).filter((i) => i >= 0 && i < st.draft.obstacles.length));
    st.preview = null;
    st.marquee = null;
    st.drag = null;
    st.pending = null;
    renderCanvas(root);
    renderSide(root);
    updateHistoryButtons(root);
  }
  function undoAction() {
    if (!st?.undoStack?.length) return;
    st.redoStack.push(historySnapshot());
    applyHistorySnapshot(st.undoStack.pop());
  }
  function redoAction() {
    if (!st?.redoStack?.length) return;
    st.undoStack.push(historySnapshot());
    applyHistorySnapshot(st.redoStack.pop());
  }
  function setTool(tool) {
    if (!['select', 'circle', 'rect', 'lasso'].includes(tool)) return;
    st.tool = tool;
    st.preview = null;
    st.marquee = null;
    syncToolbar(els.modalRoot);
    renderCanvas(els.modalRoot);
  }
  function deleteSelected() {
    const indices = selectedIndices();
    if (!indices.length) return;
    pushHistory();
    for (let k = indices.length - 1; k >= 0; k--) st.draft.obstacles.splice(indices[k], 1);
    st.selected = new Set();
    renderCanvas(els.modalRoot);
    renderSide(els.modalRoot);
    updateHistoryButtons();
  }
  function duplicateSelected() {
    const indices = selectedIndices();
    if (!indices.length) return;
    const free = MAX_OBSTACLES - st.draft.obstacles.length;
    if (free <= 0) { notify(`На карте уже ${MAX_OBSTACLES} препятствий — дублировать больше некуда.`, 'danger'); return; }
    const todo = indices.slice(0, free);
    pushHistory();
    const added = [];
    for (const idx of todo) {
      const src = st.draft.obstacles[idx];
      if (!src) continue;
      const copy = cloneObstacle(src);
      if (obstacleKind(copy) === 'polygon') {
        for (const p of copy.points) { p.x = round2(p.x + 0.6); p.y = round2(p.y + 0.6); }
      } else {
        copy.x = round2(copy.x + 0.6);
        copy.y = round2(copy.y + 0.6);
      }
      clampObstacleToMap(copy, st.draft.cols, st.draft.rows);
      st.draft.obstacles.push(copy);
      added.push(st.draft.obstacles.length - 1);
    }
    st.selected = new Set(added);
    renderCanvas(els.modalRoot);
    renderSide(els.modalRoot);
    updateHistoryButtons();
    notify(`Дублировано препятствий: ${added.length}${todo.length < indices.length ? ` (лимит ${MAX_OBSTACLES})` : ''}.`, 'info', 'copy', 2200);
  }

  function renderCanvas(root) {
    const svg = root.querySelector('#mapCanvas');
    const box = root.querySelector('#mapCanvasBox');
    if (!svg || !box) return;
    const { cols, rows, obstacles, image } = st.draft;
    const grid = [];
    for (let x = 1; x < cols; x++) grid.push(`<line class="me-grid" x1="${x}" y1="0" x2="${x}" y2="${rows}"></line>`);
    for (let y = 1; y < rows; y++) grid.push(`<line class="me-grid" x1="0" y1="${y}" x2="${cols}" y2="${y}"></line>`);
    const obs = obstacles.map((o, i) => {
      const sel = st.selected.has(i);
      const c = shapeCenter(o);
      const kind = obstacleKind(o);
      let handles = '';
      if (sel && st.tool === 'select' && st.selected.size === 1 && kind === 'polygon') {
        handles = o.points.map((p, j) => `<circle class="me-vertex-handle" data-vertex="${j}" cx="${p.x}" cy="${p.y}" r="0.11"></circle>`).join('');
      } else if (sel && st.tool === 'select' && st.selected.size === 1 && kind === 'rect') {
        const a = (Number(o.angle) || 0) * Math.PI / 180;
        const cs = Math.cos(a), sn = Math.sin(a);
        const topX = o.x + (o.h / 2) * sn, topY = o.y - (o.h / 2) * cs;
        const hx = o.x + (o.h / 2 + 0.32) * sn, hy = o.y - (o.h / 2 + 0.32) * cs;
        handles = `<line class="me-rotate-line" x1="${round2(topX)}" y1="${round2(topY)}" x2="${round2(hx)}" y2="${round2(hy)}"></line><circle class="me-rotate-handle" cx="${round2(hx)}" cy="${round2(hy)}" r="0.12"></circle>`;
      } else if (sel && st.tool === 'select') {
        handles = `<circle class="me-obstacle-handle" cx="${round2(c.x)}" cy="${round2(c.y)}" r="0.14"></circle>`;
      }
      return `<g class="me-obstacle me-cover-${o.cover || 'half'}${sel ? ' is-selected' : ''}" data-obstacle="${i}">
        ${obstacleShapeSvg(o, { className: 'me-obstacle-body' })}
        ${handles}
      </g>`;
    }).join('');
    let preview = '';
    if (st.preview) {
      const p = st.preview;
      const temp = p.kind === 'rect'
        ? { kind: 'rect', x: (p.x0 + p.x1) / 2, y: (p.y0 + p.y1) / 2, w: Math.abs(p.x1 - p.x0), h: Math.abs(p.y1 - p.y0) }
        : p.kind === 'polygon' ? { kind: 'polygon', points: p.points } : { x: p.x0, y: p.y0, r: p.r };
      preview = `<g class="me-preview">${obstacleShapeSvg(temp, { className: 'me-obstacle-body' })}</g>`;
    }
    let marquee = '';
    if (st.marquee) {
      const m = st.marquee;
      marquee = `<rect class="me-marquee" x="${round2(Math.min(m.x0, m.x1))}" y="${round2(Math.min(m.y0, m.y1))}" width="${round2(Math.abs(m.x1 - m.x0))}" height="${round2(Math.abs(m.y1 - m.y0))}"></rect>`;
    }
    svg.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
    svg.innerHTML = `<image class="me-bg" href="${esc(image)}" x="0" y="0" width="${cols}" height="${rows}" preserveAspectRatio="none"></image>${grid.join('')}${obs}${preview}${marquee}`;
    box.style.aspectRatio = `${cols} / ${rows}`;
    const badge = root.querySelector('#mapSelectedBadge');
    if (badge) badge.textContent = st.selected.size > 1 ? `выбрано: ${st.selected.size}` : st.selected.size === 1 ? `выбрано №${primaryIndex() + 1}` : '';
  }

  const shapeLabel = (o) => {
    const k = obstacleKind(o);
    return k === 'rect' ? 'прямоугольник' : k === 'polygon' ? 'многоугольник' : 'круг';
  };

  function sideHtml() {
    const { obstacles, cols, rows } = st.draft;
    const selected = selectedIndices();
    const o = selected.length === 1 ? obstacles[selected[0]] : null;
    const kinds = new Set(selected.map((i) => obstacles[i] && obstacles[i].cover || 'half'));
    const coverValue = kinds.size === 1 ? [...kinds][0] : '';
    const coverSelect = selected.length ? `<label class="field map-ob-cover"><span class="field-label">${selected.length > 1 ? `Укрытие выбранных (${selected.length})` : 'Укрытие для стрельбы'}</span><select class="select" data-ob="cover">
        ${selected.length > 1 && kinds.size > 1 ? '<option value="" selected>— выберите тип для всех —</option>' : ''}
        <option value="none" ${coverValue === 'none' ? 'selected' : ''}>Без укрытия (только препятствие)</option>
        <option value="half" ${coverValue === 'half' ? 'selected' : ''}>Частичное: скрывает низ тела (5 AP), «Укрыться» → полное</option>
        <option value="full" ${coverValue === 'full' ? 'selected' : ''}>Полное: −1 ступень к выстрелам, 8 AP</option>
      </select></label>` : '';
    let controls = '';
    if (o) {
      const kind = obstacleKind(o);
      if (kind === 'circle') {
        controls = `<div class="map-ob-controls">
          <label class="field"><span class="field-label">X, м</span><input class="input" type="number" data-ob="x" min="0" max="${cols}" step="0.1" value="${o.x}"></label>
          <label class="field"><span class="field-label">Y, м</span><input class="input" type="number" data-ob="y" min="0" max="${rows}" step="0.1" value="${o.y}"></label>
          <label class="field"><span class="field-label">Радиус, м</span><input class="input" type="number" data-ob="r" min="0.3" max="4" step="0.1" value="${o.r}"></label>
        </div>`;
      } else if (kind === 'rect') {
        controls = `<div class="map-ob-controls">
          <label class="field"><span class="field-label">X, м</span><input class="input" type="number" data-ob="x" min="0" max="${cols}" step="0.1" value="${o.x}"></label>
          <label class="field"><span class="field-label">Y, м</span><input class="input" type="number" data-ob="y" min="0" max="${rows}" step="0.1" value="${o.y}"></label>
          <label class="field"><span class="field-label">Ширина, м</span><input class="input" type="number" data-ob="w" min="0.3" max="${cols}" step="0.1" value="${o.w}"></label>
          <label class="field"><span class="field-label">Высота, м</span><input class="input" type="number" data-ob="h" min="0.3" max="${rows}" step="0.1" value="${o.h}"></label>
          <label class="field"><span class="field-label">Угол, °</span><input class="input" type="number" data-ob="angle" min="-360" max="360" step="1" value="${Number(o.angle) || 0}"></label>
        </div>`;
      } else {
        controls = `<div class="map-empty-hint" style="margin-top:0">${icon('info')}<span>Многоугольник: вершин ${o.points.length}. Белые точки на холсте — вершины: перетаскивайте их мышью; Shift+клик по вершине удаляет её (минимум 3), двойной клик по грани добавляет новую. Сам многоугольник можно двигать целиком.</span></div>`;
      }
    } else if (selected.length > 1) {
      controls = `<div class="map-empty-hint" style="margin-top:0">${icon('check')}<span>Выбрано препятствий: ${selected.length}. Можно сменить укрытие для всех сразу или удалить их одной кнопкой.</span></div>`;
    } else {
      controls = `<div class="map-empty-hint">${icon('alert')}<span>Препятствие не выбрано. Кликните по полю, чтобы добавить круг радиусом 1 м, или выберите инструмент «Круг», «Прямоугольник» или «Лассо».</span></div>`;
    }
    const actions = selected.length ? `
      <div class="map-editor-buttons">
        <button class="btn btn-sm btn-outline" type="button" id="mapDuplicate">${icon('copy')} ${selected.length > 1 ? `Дублировать (${selected.length})` : 'Дублировать'}</button>
        <button class="btn btn-sm btn-outline" type="button" id="mapDelObstacle">${icon('x')} ${selected.length > 1 ? `Удалить выбранные (${selected.length})` : 'Удалить препятствие'}</button>
      </div>` : '';
    return `<div class="map-side-head"><strong>${icon('grid')} Препятствия</strong><span class="chip chip--sm">${obstacles.length} / ${MAX_OBSTACLES}</span></div>
      <div class="map-side-summary">Поле ${cols}×${rows} м · выбранная форма: ${o ? shapeLabel(o) : selected.length > 1 ? `${selected.length} шт.` : '—'}</div>
      <div class="map-editor-buttons" style="margin:0 0 8px">
        <button class="btn btn-sm btn-outline" type="button" id="mapSelectAll">${icon('check')} Выделить все</button>
        <button class="btn btn-sm btn-outline" type="button" id="mapClearSelection" ${selected.length ? '' : 'disabled'}>${icon('x')} Снять выделение</button>
      </div>
      ${controls}${coverSelect}${actions}
      <div class="map-editor-hint">${icon('info')} Круг — радиус от 0,3 до 4 м. Прямоугольники (с поворотом) и многоугольники задаются протяжкой и хранятся в метрах. Препятствия с укрытием half/full перекрывают линию обстрела (тень на зоне стрельбы).</div>`;
  }

  function renderSide(root) {
    const side = root.querySelector('#mapSide');
    if (side) side.innerHTML = sideHtml();
  }

  function updateSideValues(root) {
    const idx = primaryIndex();
    const o = idx !== null ? st.draft.obstacles[idx] : null;
    if (!o || st.selected.size !== 1) return;
    ['x', 'y', 'r', 'w', 'h', 'angle'].forEach((k) => {
      if (o[k] === undefined) return;
      const el = root.querySelector(`[data-ob="${k}"]`);
      if (el && document.activeElement !== el) el.value = o[k];
    });
  }

  function savedHtml() {
    if (!st.saved.length) return `<div class="muted" style="font-size:12px">Своих карт пока нет. Настройте поле и нажмите «Сохранить карту» — она появится в конструкторе боя рядом со встроенными.</div>`;
    return st.saved.map((m) => {
      const armed = st.armedDelete === m.id;
      return `<div class="map-saved-row${st.editingId === m.id ? ' is-current' : ''}">
        <img src="${esc(m.image)}" alt="">
        <div class="map-saved-info"><strong>${esc(m.name)}</strong><small>${m.cols}×${m.rows} м · препятствий: ${m.obstacles.length}${st.editingId === m.id ? ' · открыта' : ''}</small></div>
        <div class="map-saved-actions">
          <button class="btn btn-sm btn-outline" type="button" data-map-open="${esc(m.id)}">${icon('settings')} Открыть</button>
          <button class="btn btn-sm ${armed ? 'btn-danger' : 'btn-outline'}" type="button" data-map-delete="${esc(m.id)}">${armed ? 'Точно?' : icon('x')}</button>
        </div>
      </div>`;
    }).join('');
  }

  function renderSaved(root) {
    const list = root.querySelector('#mapSavedList');
    if (list) list.innerHTML = savedHtml();
  }

  function renderAll(root) {
    renderBgRow(root);
    renderCanvas(root);
    renderSide(root);
    renderSaved(root);
    syncToolbar(root);
  }

  function mapPointFromEvent(root, e) {
    const svg = root.querySelector('#mapCanvas');
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * st.draft.cols;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * st.draft.rows;
    return { x: clamp(x, 0, st.draft.cols), y: clamp(y, 0, st.draft.rows) };
  }

  function hitIndex(root, p) {
    for (let i = st.draft.obstacles.length - 1; i >= 0; i--) {
      const o = st.draft.obstacles[i];
      if (distancePointToObstacle(p.x, p.y, o) <= 0.14 || (obstacleKind(o) === 'circle' && Math.hypot(p.x - o.x, p.y - o.y) <= Math.max(0.35, o.r))) return i;
    }
    return -1;
  }

  function addObstacle(o) {
    if (st.draft.obstacles.length >= MAX_OBSTACLES) {
      notify(`На карте уже ${MAX_OBSTACLES} препятствий — это максимум.`, 'danger');
      return false;
    }
    pushHistory();
    o.cover = st.newCover;
    st.draft.obstacles.push(o);
    selectOnly(st.draft.obstacles.length - 1);
    if (st.tool !== 'select') {
      st.tool = 'select';
      syncToolbar(els.modalRoot);
    }
    return true;
  }

  function finishMoveDrag(root, p) {
    const drag = st.drag;
    if (!drag || drag.mode !== 'move') return;
    let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    for (const item of drag.items) {
      const o = st.draft.obstacles[item.index];
      if (!o) continue;
      if (o.kind === 'polygon') {
        const b = item.bounds;
        dx = clamp(dx, -b.minX, st.draft.cols - b.maxX);
        dy = clamp(dy, -b.minY, st.draft.rows - b.maxY);
      } else if (o.kind === 'rect') {
        const b = item.bounds;
        dx = clamp(dx, -b.minX, st.draft.cols - b.maxX);
        dy = clamp(dy, -b.minY, st.draft.rows - b.maxY);
      }
    }
    for (const item of drag.items) {
      const o = st.draft.obstacles[item.index];
      const orig = drag.orig.get(item.index);
      if (!o || !orig) continue;
      if (o.kind === 'polygon') {
        for (let i = 0; i < o.points.length; i++) { o.points[i].x = round2(orig.points[i].x + dx); o.points[i].y = round2(orig.points[i].y + dy); }
      } else {
        o.x = round2(orig.x + dx);
        o.y = round2(orig.y + dy);
        if (o.kind === 'circle') o.x = clamp(o.x, 0, st.draft.cols), o.y = clamp(o.y, 0, st.draft.rows);
        else clampObstacleToMap(o, st.draft.cols, st.draft.rows);
      }
    }
    renderCanvas(root);
    updateSideValues(root);
  }

  function bind(root) {
    const on = (sel, evt, fn) => { const el = root.querySelector(sel); if (el) el.addEventListener(evt, fn); };
    on('#mapName', 'input', (e) => { st.draft.name = e.target.value; });
    on('#mapSubtitle', 'input', (e) => { st.draft.subtitle = e.target.value; });
    on('#mapLabels', 'input', (e) => {
      st.draft.terrainLabels = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
    });
    on('#mapNewCover', 'change', (e) => { st.newCover = ['none', 'half', 'full'].includes(e.target.value) ? e.target.value : 'half'; });
    on('#mapSnap', 'change', (e) => { st.snap = [0, 0.25, 0.5, 1].includes(Number(e.target.value)) ? Number(e.target.value) : 0; });
    on('#mapUndo', 'click', () => undoAction());
    on('#mapRedo', 'click', () => redoAction());
    root.querySelectorAll('[data-map-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setTool(btn.dataset.mapTool);
      });
    });
    const sizeHandler = (key, range) => (e) => {
      const v = Number(e.target.value);
      if (!Number.isInteger(v) || v < range[0] || v > range[1]) {
        notify(`${key === 'cols' ? 'Ширина' : 'Высота'} карты: целое число от ${range[0]} до ${range[1]} м.`, 'danger', 'alert', 3200);
        e.target.value = st.draft[key];
        return;
      }
      if (st.draft[key] === v) return;
      st.draft[key] = v;
      for (const o of st.draft.obstacles) clampObstacleToMap(o, st.draft.cols, st.draft.rows);
      renderCanvas(root);
      renderSide(root);
    };
    on('#mapCols', 'change', sizeHandler('cols', COLS_RANGE));
    on('#mapRows', 'change', sizeHandler('rows', ROWS_RANGE));

    const bgRow = root.querySelector('#mapBgRow');
    bgRow?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bg]');
      if (!btn) return;
      st.draft.image = btn.dataset.bg;
      renderBgRow(root);
      renderCanvas(root);
    });
    on('#mapBgUpload', 'change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { notify('Фон: подойдёт PNG, JPEG или WebP.', 'danger'); e.target.value = ''; return; }
      if (file.size > 6 * 1024 * 1024) { notify('Файл больше 6 МБ — выберите изображение поменьше.', 'danger'); e.target.value = ''; return; }
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          try {
            const maxW = 1280;
            let w = img.naturalWidth || img.width || 640;
            let h = img.naturalHeight || img.height || 400;
            if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
            h = Math.min(h, 960);
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#14130f';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            st.draft.image = canvas.toDataURL('image/jpeg', 0.82);
            renderBgRow(root);
            renderCanvas(root);
            notify(`Свой фон загружен (${w}×${h} px, сжат в JPEG).`, 'info', 'grid', 3200);
          } catch (err) {
            console.error(err);
            notify('Не удалось подготовить фон.', 'danger');
          }
        };
        img.onerror = () => notify('Не удалось прочитать изображение.', 'danger');
        img.src = reader.result;
      };
      reader.onerror = () => notify('Не удалось прочитать файл.', 'danger');
      reader.readAsDataURL(file);
      e.target.value = '';
    });

    const svg = root.querySelector('#mapCanvas');
    svg?.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const p = mapPointFromEvent(root, e);
      try { svg.focus({ preventScroll: true }); } catch { /* noop */ }
      st.ghost = null;
      if (st.tool === 'select') {
        const vh = e.target?.closest?.('.me-vertex-handle');
        if (vh && st.selected.size === 1) {
          const idx = primaryIndex();
          const o = st.draft.obstacles[idx];
          const vi = Number(vh.dataset.vertex);
          if (o && obstacleKind(o) === 'polygon' && Number.isInteger(vi)) {
            if (e.shiftKey || e.ctrlKey || e.metaKey) {
              if (o.points.length > 3 && polygonArea(o.points) >= 0.02) {
                pushHistory();
                o.points.splice(vi, 1);
                renderCanvas(root);
                renderSide(root);
              }
            } else {
              st.drag = { mode: 'vertex', index: idx, vertex: vi, historyPushed: false };
              try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
            }
            e.preventDefault();
            return;
          }
        }
        const rh = e.target?.closest?.('.me-rotate-handle');
        if (rh && st.selected.size === 1) {
          const idx = primaryIndex();
          const o = st.draft.obstacles[idx];
          if (o && obstacleKind(o) === 'rect') {
            st.drag = {
              mode: 'rotate', index: idx, historyPushed: false,
              startPointerAngle: Math.atan2(p.y - o.y, p.x - o.x), startAngle: Number(o.angle) || 0,
            };
            try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
            renderCanvas(root);
            e.preventDefault();
            return;
          }
        }
        const hit = hitIndex(root, p);
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        if (hit >= 0) {
          if (additive) {
            toggleSelected(hit);
            renderCanvas(root);
            renderSide(root);
            e.preventDefault();
            return;
          }
          if (!st.selected.has(hit)) selectOnly(hit);
          const items = selectedIndices().map((index) => {
            const o = st.draft.obstacles[index];
            return { index, bounds: obstacleBounds(o) };
          });
          st.drag = {
            mode: 'move', start: snapPoint(p), items, historyPushed: false,
            orig: new Map(selectedIndices().map((index) => { const o = st.draft.obstacles[index]; return [index, cloneObstacle(o)]; })),
          };
          renderCanvas(root);
          renderSide(root);
        } else if (additive) {
          const ps = snapPoint(p);
          st.marquee = { x0: ps.x, y0: ps.y, x1: ps.x, y1: ps.y, additive: true };
          st.drag = { mode: 'marquee' };
          st.marqueeStart = snapPoint(p);
        } else {
          st.pending = { start: snapPoint(p) };
        }
        try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
        e.preventDefault();
        return;
      }
      if (st.tool === 'circle') {
        const ps = snapPoint(p);
        st.preview = { kind: 'circle', x0: ps.x, y0: ps.y, x1: ps.x, y1: ps.y, r: 0.3 };
        st.drag = { mode: 'shape-circle', start: ps };
      } else if (st.tool === 'rect') {
        const ps = snapPoint(p);
        st.preview = { kind: 'rect', x0: ps.x, y0: ps.y, x1: ps.x, y1: ps.y };
        st.drag = { mode: 'shape-rect', start: ps };
      } else if (st.tool === 'lasso') {
        const ps = snapPoint(p);
        st.preview = { kind: 'polygon', points: [{ x: round2(ps.x), y: round2(ps.y) }] };
        st.drag = { mode: 'shape-lasso', start: ps };
      }
      try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
      e.preventDefault();
      renderCanvas(root);
    });

    svg?.addEventListener('pointermove', (e) => {
      if (!st.pending && !st.drag) return;
      const raw = mapPointFromEvent(root, e);
      const p = snapPoint(raw);
      if (st.pending && !st.drag) {
        const s = st.pending.start;
        if (Math.hypot(p.x - s.x, p.y - s.y) > 0.12) {
          st.marquee = { x0: s.x, y0: s.y, x1: p.x, y1: p.y, additive: false };
          st.drag = { mode: 'marquee' };
          st.pending = null;
          renderCanvas(root);
        }
        return;
      }
      const drag = st.drag;
      if (!drag) return;
      const ensureHistory = () => {
        if (!drag.historyPushed && drag.mode !== 'marquee' && drag.mode !== 'shape-circle' && drag.mode !== 'shape-rect' && drag.mode !== 'shape-lasso') {
          pushHistory();
          drag.historyPushed = true;
        }
      };
      if (drag.mode === 'move') {
        ensureHistory();
        finishMoveDrag(root, p);
      } else if (drag.mode === 'vertex') {
        const o = st.draft.obstacles[drag.index];
        if (!o || !o.points?.[drag.vertex]) return;
        const next = { x: round2(p.x), y: round2(p.y) };
        if (o.points.some((pt, i) => i !== drag.vertex && Math.hypot(pt.x - next.x, pt.y - next.y) < 0.02)) return;
        const testPts = o.points.map((pt, i) => (i === drag.vertex ? next : pt));
        if (polygonArea(testPts) < 0.02) return;
        ensureHistory();
        o.points[drag.vertex] = next;
        renderCanvas(root);
      } else if (drag.mode === 'rotate') {
        const o = st.draft.obstacles[drag.index];
        if (!o) return;
        const cur = Math.atan2(raw.y - o.y, raw.x - o.x);
        let deg = (drag.startAngle + (cur - drag.startPointerAngle) * 180 / Math.PI) % 360;
        if (deg < 0) deg += 360;
        if (st.snap) deg = Math.round(deg / 5) * 5;
        deg = round2(((deg % 360) + 360) % 360);
        if (Math.abs(deg - (Number(o.angle) || 0)) < 0.01) return;
        ensureHistory();
        o.angle = deg;
        clampObstacleToMap(o, st.draft.cols, st.draft.rows);
        renderCanvas(root);
        updateSideValues(root);
      } else if (drag.mode === 'marquee') {
        if (st.marquee) { st.marquee.x1 = p.x; st.marquee.y1 = p.y; renderCanvas(root); }
      } else if (drag.mode === 'shape-circle') {
        const start = drag.start;
        const dist = Math.hypot(p.x - start.x, p.y - start.y);
        const rad = st.snap && dist > 0.15 ? Math.round(dist / st.snap) * st.snap : dist;
        st.preview = { kind: 'circle', x0: start.x, y0: start.y, x1: p.x, y1: p.y, r: clamp(rad, 0.3, 4) };
        renderCanvas(root);
      } else if (drag.mode === 'shape-rect') {
        st.preview = { kind: 'rect', x0: drag.start.x, y0: drag.start.y, x1: p.x, y1: p.y };
        renderCanvas(root);
      } else if (drag.mode === 'shape-lasso') {
        if (st.preview?.kind === 'polygon') {
          const last = st.preview.points[st.preview.points.length - 1];
          if (Math.hypot(p.x - last.x, p.y - last.y) >= 0.18 && st.preview.points.length < 400) {
            st.preview.points.push({ x: round2(p.x), y: round2(p.y) });
            renderCanvas(root);
          }
        }
      }
    });

    const finishMarquee = () => {
      const m = st.marquee;
      st.marquee = null;
      if (!m) return;
      const minX = Math.min(m.x0, m.x1), maxX = Math.max(m.x0, m.x1), minY = Math.min(m.y0, m.y1), maxY = Math.max(m.y0, m.y1);
      if (maxX - minX < 0.08 && maxY - minY < 0.08) return;
      if (!m.additive) st.selected = new Set();
      st.draft.obstacles.forEach((o, i) => {
        const b = obstacleBounds(o);
        if (b.minX <= maxX && b.maxX >= minX && b.minY <= maxY && b.maxY >= minY) st.selected.add(i);
      });
    };

    const finishShape = (root, p) => {
      const drag = st.drag;
      const preview = st.preview;
      st.preview = null;
      if (!drag) return;
      if (drag.mode === 'shape-circle') {
        const dist = Math.hypot(p.x - drag.start.x, p.y - drag.start.y);
        const snappedDist = st.snap && dist > 0.15 ? Math.round(dist / st.snap) * st.snap : dist;
        const r = dist < 0.15 ? 1 : round2(clamp(snappedDist, 0.3, 4));
        if (addObstacle({ x: round2(drag.start.x), y: round2(drag.start.y), r })) notify(`Круг радиусом ${r} м добавлен.`, 'info', 'target', 1800);
      } else if (drag.mode === 'shape-rect') {
        if (!preview) return;
        const w = round2(Math.abs(preview.x1 - preview.x0)), h = round2(Math.abs(preview.y1 - preview.y0));
        if (w < 0.3 || h < 0.3) { notify('Прямоугольник: потяните мышь, чтобы задать ширину и высоту (минимум 0,3 м).', 'info', 'grid', 2600); return; }
        const cx = round2((preview.x0 + preview.x1) / 2), cy = round2((preview.y0 + preview.y1) / 2);
        if (addObstacle({ kind: 'rect', x: cx, y: cy, w, h })) notify(`Прямоугольник ${w}×${h} м добавлен.`, 'info', 'grid', 1800);
      } else if (drag.mode === 'shape-lasso') {
        const raw = preview?.points || [];
        const pts = simplifyPolyline(raw, 0.08).map((q) => ({ x: round2(clamp(q.x, 0, st.draft.cols)), y: round2(clamp(q.y, 0, st.draft.rows)) }));
        if (pts.length < 3 || polygonArea(pts) < 0.05) { notify('Лассо: обведите область мышью, чтобы получился замкнутый контур.', 'info', 'sparkle', 2600); return; }
        if (addObstacle({ kind: 'polygon', points: pts })) notify(`Многоугольник добавлен: вершин ${pts.length}.`, 'info', 'sparkle', 1800);
      }
    };

    const endPointer = (e, cancelled = false) => {
      if (!st.pending && !st.drag) return;
      const p = snapPoint(mapPointFromEvent(root, e));
      const wasPending = st.pending;
      const drag = st.drag;
      st.pending = null;
      if (drag?.mode === 'move') {
        finishMoveDrag(root, p);
      } else if (drag?.mode === 'marquee' || st.marquee) {
        if (!cancelled) finishMarquee();
        st.marquee = null;
      } else if (drag && drag.mode.startsWith('shape-')) {
        if (cancelled) st.preview = null;
        else finishShape(root, p);
      } else if (wasPending && !cancelled) {
        // Клик по пустому месту в режиме «Выделить» — старое привычное создание круга радиусом 1 м.
        const start = wasPending.start;
        if (addObstacle({ x: round2(start.x), y: round2(start.y), r: 1 })) notify('Круг радиусом 1 м добавлен. Выберите инструмент «Круг», «Прямоугольник» или «Лассо» для фигур протяжкой.', 'info', 'target', 2200);
      }
      st.drag = null;
      renderCanvas(root);
      renderSide(root);
    };
    svg?.addEventListener('pointerup', (e) => endPointer(e, false));
    svg?.addEventListener('pointercancel', (e) => endPointer(e, true));

    const side = root.querySelector('#mapSide');
    side?.addEventListener('focusin', (e) => {
      const key = e.target?.dataset?.ob;
      if (key && key !== 'cover') pushHistory();
    });
    side?.addEventListener('input', (e) => {
      const key = e.target?.dataset?.ob;
      if (!key || key === 'cover') return;
      const idx = primaryIndex();
      const o = idx !== null ? st.draft.obstacles[idx] : null;
      if (!o || st.selected.size !== 1) return;
      const v = Number(e.target.value);
      if (!Number.isFinite(v)) return;
      const kind = obstacleKind(o);
      if (key === 'x') o.x = round2(clamp(v, 0, st.draft.cols));
      else if (key === 'y') o.y = round2(clamp(v, 0, st.draft.rows));
      else if (key === 'r' && kind === 'circle') o.r = round2(clamp(v, 0.3, 4));
      else if (key === 'w' && kind === 'rect') o.w = round2(clamp(v, 0.3, st.draft.cols));
      else if (key === 'h' && kind === 'rect') o.h = round2(clamp(v, 0.3, st.draft.rows));
      else if (key === 'angle' && kind === 'rect') o.angle = round2(((v % 360) + 360) % 360);
      else return;
      if (kind !== 'circle') clampObstacleToMap(o, st.draft.cols, st.draft.rows);
      renderCanvas(root);
      updateSideValues(root);
    });
    side?.addEventListener('change', (e) => {
      const key = e.target?.dataset?.ob;
      if (key !== 'cover') return;
      const value = ['none', 'half', 'full'].includes(e.target.value) ? e.target.value : 'half';
      if (!e.target.value) return;
      pushHistory();
      for (const idx of selectedIndices()) {
        const o = st.draft.obstacles[idx];
        if (o) o.cover = value;
      }
      renderCanvas(root);
      renderSide(root);
      updateHistoryButtons(root);
    });
    side?.addEventListener('click', (e) => {
      if (e.target.closest('#mapSelectAll')) {
        st.selected = new Set(st.draft.obstacles.map((_, i) => i));
        renderCanvas(root);
        renderSide(root);
        return;
      }
      if (e.target.closest('#mapClearSelection')) {
        st.selected = new Set();
        renderCanvas(root);
        renderSide(root);
        return;
      }
      if (e.target.closest('#mapDuplicate')) { duplicateSelected(); return; }
      if (e.target.closest('#mapDelObstacle')) deleteSelected();
    });

    svg?.addEventListener('dblclick', (e) => {
      if (st.tool !== 'select' || st.selected.size !== 1) return;
      const idx = primaryIndex();
      const o = st.draft.obstacles[idx];
      if (!o || obstacleKind(o) !== 'polygon') return;
      const p = snapPoint(mapPointFromEvent(root, e));
      let best = null;
      for (let i = 0; i < o.points.length; i++) {
        const a = o.points[i], b = o.points[(i + 1) % o.points.length];
        const proj = pointSegmentProjection(p.x, p.y, a.x, a.y, b.x, b.y);
        if (proj.dist <= 0.35 && (!best || proj.dist < best.dist)) best = { i, dist: proj.dist, x: round2(proj.x), y: round2(proj.y) };
      }
      if (!best || o.points.length >= 64) return;
      const testPts = [...o.points.slice(0, best.i + 1), { x: best.x, y: best.y }, ...o.points.slice(best.i + 1)];
      if (polygonArea(testPts) < 0.02) return;
      pushHistory();
      o.points = testPts;
      renderCanvas(root);
      renderSide(root);
    });

    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || e.target?.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = String(e.key || '').toLowerCase();
      if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) redoAction(); else undoAction(); return; }
      if (mod && key === 'y') { e.preventDefault(); redoAction(); return; }
      if (mod && key === 'd') { e.preventDefault(); duplicateSelected(); return; }
      if (mod && key === 'a') {
        e.preventDefault();
        st.selected = new Set(st.draft.obstacles.map((_, i) => i));
        renderCanvas(root);
        renderSide(root);
        return;
      }
      if (key === 'delete' || key === 'backspace') { e.preventDefault(); deleteSelected(); return; }
      if (!mod && !e.altKey) {
        const map = { v: 'select', c: 'circle', r: 'rect', l: 'lasso', '1': 'select', '2': 'circle', '3': 'rect', '4': 'lasso' };
        if (map[key]) { e.preventDefault(); setTool(map[key]); }
      }
    };
    root.addEventListener('keydown', onKeyDown);

    const saved = root.querySelector('#mapSavedList');
    saved?.addEventListener('click', (e) => {
      const openBtn = e.target.closest('[data-map-open]');
      if (openBtn) {
        const m = getCustomMap(openBtn.dataset.mapOpen);
        if (!m) { notify('Карта не найдена.', 'danger'); return; }
        st.draft = { id: m.id, name: m.name, subtitle: m.subtitle, image: m.image, cols: m.cols, rows: m.rows, obstacles: m.obstacles.map(cloneObstacle), terrainLabels: [...(m.terrainLabels || [])] };
        st.editingId = m.id;
        st.selected = new Set();
        st.undoStack = [];
        st.redoStack = [];
        st.armedDelete = null;
        st.preview = null;
        st.marquee = null;
        st.drag = null;
        st.pending = null;
        syncToolbar(root);
        renderAll(root);
        notify(`Карта «${m.name}» открыта.`, 'info', 'grid', 2400);
        return;
      }
      const delBtn = e.target.closest('[data-map-delete]');
      if (delBtn) {
        const id = delBtn.dataset.mapDelete;
        if (st.armedDelete !== id) { st.armedDelete = id; renderSaved(root); return; }
        try {
          deleteCustomMap(id);
          st.armedDelete = null;
          if (st.editingId === id) { st.editingId = null; st.draft.id = createCustomMapId(); }
          st.saved = getCustomMaps();
          renderSaved(root);
          notify('Карта удалена.', 'info', 'x', 2600);
        } catch (err) {
          notify(err.message || 'Не удалось удалить карту.', 'danger', 'alert', 4600);
        }
      }
    });

    on('#mapNewBtn', 'click', () => openMapEditor(null, { onClose: st?.onClose ?? null }));
    on('#mapSaveBtn', 'click', () => {
      try {
        const id = saveCustomMap({ ...st.draft, id: st.editingId || st.draft.id });
        const savedMap = getCustomMap(id);
        const cb = st.onClose;
        notify(`Карта «${savedMap.name}» сохранена: ${savedMap.cols}×${savedMap.rows} м, препятствий ${savedMap.obstacles.length}.`, 'gold', 'grid', 4200);
        closeModal({ force: true, silent: true });
        st = null;
        cb?.(id);
      } catch (err) {
        notify(err.message || 'Не удалось сохранить карту.', 'danger', 'alert', 5400);
      }
    });
  }

  function openMapEditor(mapId = null, { onClose = null } = {}) {
    const existing = mapId ? getCustomMap(mapId) : null;
    const draft = existing
      ? { id: existing.id, name: existing.name, subtitle: existing.subtitle, image: existing.image, cols: existing.cols, rows: existing.rows, obstacles: existing.obstacles.map(cloneObstacle), terrainLabels: [...(existing.terrainLabels || [])] }
      : blankDraft();
    st = { draft, editingId: existing ? existing.id : null, selected: new Set(), drag: null, pending: null, preview: null, marquee: null, tool: 'select', newCover: 'half', snap: 0, undoStack: [], redoStack: [], armedDelete: null, saved: getCustomMaps(), onClose };
    modalOpen(layoutShell(), { size: 'xl', kind: 'mapEditor', closable: true, onClose: () => api.onCancel?.() });
    const root = els.modalRoot;
    bind(root);
    syncToolbar(root);
    renderAll(root);
  }

  return { openMapEditor };
}
