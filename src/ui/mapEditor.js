// Редактор карт боя: фон, размеры поля в метрах, круглые препятствия и теги местности.
import {
  MAPS, createCustomMapId, deleteCustomMap, getCustomMap, getCustomMaps, saveCustomMap,
} from '../data/scenarios.js';
import { icon, esc } from './icons.js';

const BG_OPTIONS = [
  ['assets/maps/stone-circle.svg', 'Круг духов'],
  ['assets/maps/old-bridge.svg', 'Старый мост'],
  ['assets/maps/forest-lair.svg', 'Ольшаник'],
];
const COLS_RANGE = [8, 24];
const ROWS_RANGE = [6, 16];
const MAX_OBSTACLES = 60;
const round2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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
        <div class="map-editor-main">
          <div class="map-editor-stage">
            <div class="map-canvas-box" id="mapCanvasBox"><svg id="mapCanvas" class="map-canvas" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none"></svg></div>
            <div class="map-editor-hint">${icon('info')} Клик по пустому месту добавляет круглое препятствие радиусом 1 м. Тяните препятствие, чтобы двигать его. Препятствия блокируют движение и расстановку, но не линию огня. Координаты — в метрах, начало в левом верхнем углу.</div>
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
    return shellHtml({ eyebrow: 'Редактор карт боя', title: 'Карта сражения', subtitle: 'Фон, размеры поля, круглые препятствия и подписи местности', iconName: 'grid', body, footer });
  }

  function syncToolbar(root) {
    const set = (sel, value) => { const el = root.querySelector(sel); if (el) el.value = value; };
    set('#mapName', st.draft.name);
    set('#mapSubtitle', st.draft.subtitle);
    set('#mapCols', st.draft.cols);
    set('#mapRows', st.draft.rows);
    set('#mapLabels', (st.draft.terrainLabels || []).join(', '));
  }

  function renderBgRow(root) {
    const wrap = root.querySelector('#mapBgRow');
    if (!wrap) return;
    const items = BG_OPTIONS.map(([img, label]) => `<button class="map-bg-choice${st.draft.image === img ? ' is-selected' : ''}" type="button" data-bg="${esc(img)}" title="${esc(label)}"><img src="${esc(img)}" alt=""><span>${esc(label)}</span></button>`).join('');
    const custom = String(st.draft.image || '').startsWith('data:') ? `<div class="map-bg-choice is-selected is-custom" title="Загруженный фон"><img src="${esc(st.draft.image)}" alt=""><span>Свой фон</span></div>` : '';
    wrap.innerHTML = items + custom;
  }

  function renderCanvas(root) {
    const svg = root.querySelector('#mapCanvas');
    const box = root.querySelector('#mapCanvasBox');
    if (!svg || !box) return;
    const { cols, rows, obstacles, image } = st.draft;
    const grid = [];
    for (let x = 1; x < cols; x++) grid.push(`<line class="me-grid" x1="${x}" y1="0" x2="${x}" y2="${rows}"></line>`);
    for (let y = 1; y < rows; y++) grid.push(`<line class="me-grid" x1="0" y1="${y}" x2="${cols}" y2="${y}"></line>`);
    const obs = obstacles.map((o, i) => `<g class="me-obstacle me-cover-${o.cover || 'half'}${i === st.selected ? ' is-selected' : ''}" data-obstacle="${i}">
      <circle class="me-obstacle-body" cx="${o.x}" cy="${o.y}" r="${o.r}"></circle>
      ${i === st.selected ? `<circle class="me-obstacle-handle" cx="${o.x}" cy="${o.y}" r="0.16"></circle>` : ''}
    </g>`).join('');
    svg.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
    svg.innerHTML = `<image class="me-bg" href="${esc(image)}" x="0" y="0" width="${cols}" height="${rows}" preserveAspectRatio="none"></image>${grid.join('')}${obs}`;
    box.style.aspectRatio = `${cols} / ${rows}`;
    const badge = root.querySelector('#mapSelectedBadge');
    if (badge) badge.textContent = st.selected !== null && obstacles[st.selected] ? `выбрано №${st.selected + 1}` : '';
  }

  function sideHtml() {
    const { obstacles, cols, rows } = st.draft;
    const selected = st.selected;
    const o = selected !== null ? obstacles[selected] : null;
    const controls = o ? `
      <div class="map-ob-controls">
        <label class="field"><span class="field-label">X, м</span><input class="input" type="number" data-ob="x" min="0" max="${cols}" step="0.1" value="${o.x}"></label>
        <label class="field"><span class="field-label">Y, м</span><input class="input" type="number" data-ob="y" min="0" max="${rows}" step="0.1" value="${o.y}"></label>
        <label class="field"><span class="field-label">Радиус, м</span><input class="input" type="number" data-ob="r" min="0.3" max="4" step="0.1" value="${o.r}"></label>
      </div>
      <div class="map-editor-buttons"><button class="btn btn-sm btn-outline" type="button" id="mapDelObstacle">${icon('x')} Удалить препятствие</button></div>` : `<div class="map-empty-hint">${icon('alert')}<span>Препятствие не выбрано. Кликните по полю, чтобы добавить новое, или по кругу, чтобы выбрать существующее.</span></div>`;
    const coverSelect = o ? `<label class="field map-ob-cover"><span class="field-label">Укрытие для стрельбы</span><select class="select" data-ob="cover">
        <option value="none" ${(o.cover || 'half') === 'none' ? 'selected' : ''}>Без укрытия (только препятствие)</option>
        <option value="half" ${(o.cover || 'half') === 'half' ? 'selected' : ''}>Частичное: скрывает низ тела (5 AP), «Укрыться» → полное</option>
        <option value="full" ${o.cover === 'full' ? 'selected' : ''}>Полное: −1 ступень к выстрелам, 8 AP</option>
      </select></label>` : '';
    return `<div class="map-side-head"><strong>${icon('grid')} Препятствия</strong><span class="chip chip--sm">${obstacles.length} / ${MAX_OBSTACLES}</span></div>
      <div class="map-side-summary">Поле ${cols}×${rows} м · клеток сетки ${cols * rows}</div>
      ${controls}${coverSelect}
      <div class="map-editor-hint">${icon('info')} Радиус — от 0,3 до 4 м. Препятствия хранятся как круги в метрах и не привязаны к клеткам. Не ставьте их вплотную к краям, если хотите оставить место для старта бойцов.</div>`;
  }

  function renderSide(root) {
    const side = root.querySelector('#mapSide');
    if (side) side.innerHTML = sideHtml();
  }

  function updateSideValues(root) {
    const o = st.selected !== null ? st.draft.obstacles[st.selected] : null;
    if (!o) return;
    ['x', 'y', 'r'].forEach((k) => {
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
  }

  function mapPointFromEvent(root, e) {
    const svg = root.querySelector('#mapCanvas');
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * st.draft.cols;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * st.draft.rows;
    return { x, y };
  }

  function bind(root) {
    const on = (sel, evt, fn) => { const el = root.querySelector(sel); if (el) el.addEventListener(evt, fn); };
    on('#mapName', 'input', (e) => { st.draft.name = e.target.value; });
    on('#mapSubtitle', 'input', (e) => { st.draft.subtitle = e.target.value; });
    on('#mapLabels', 'input', (e) => {
      st.draft.terrainLabels = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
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
      for (const o of st.draft.obstacles) {
        o.x = round2(clamp(o.x, 0, st.draft.cols));
        o.y = round2(clamp(o.y, 0, st.draft.rows));
      }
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
      let hit = -1;
      for (let i = st.draft.obstacles.length - 1; i >= 0; i--) {
        const o = st.draft.obstacles[i];
        if (Math.hypot(p.x - o.x, p.y - o.y) <= Math.max(0.35, o.r)) { hit = i; break; }
      }
      if (hit >= 0) {
        st.selected = hit;
        st.drag = { index: hit, dx: p.x - st.draft.obstacles[hit].x, dy: p.y - st.draft.obstacles[hit].y };
      } else {
        if (st.draft.obstacles.length >= MAX_OBSTACLES) {
          notify(`На карте уже ${MAX_OBSTACLES} препятствий — это максимум.`, 'danger');
          return;
        }
        const o = { x: round2(clamp(p.x, 0, st.draft.cols)), y: round2(clamp(p.y, 0, st.draft.rows)), r: 1, cover: 'half' };
        st.draft.obstacles.push(o);
        st.selected = st.draft.obstacles.length - 1;
        st.drag = { index: st.selected, dx: 0, dy: 0 };
      }
      try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
      e.preventDefault();
      renderCanvas(root);
      renderSide(root);
    });
    svg?.addEventListener('pointermove', (e) => {
      if (!st.drag) return;
      const p = mapPointFromEvent(root, e);
      const o = st.draft.obstacles[st.drag.index];
      if (!o) return;
      o.x = round2(clamp(p.x - st.drag.dx, 0, st.draft.cols));
      o.y = round2(clamp(p.y - st.drag.dy, 0, st.draft.rows));
      renderCanvas(root);
      updateSideValues(root);
    });
    const endDrag = () => { st.drag = null; };
    svg?.addEventListener('pointerup', endDrag);
    svg?.addEventListener('pointercancel', endDrag);

    const side = root.querySelector('#mapSide');
    side?.addEventListener('input', (e) => {
      const key = e.target?.dataset?.ob;
      if (!key) return;
      const o = st.selected !== null ? st.draft.obstacles[st.selected] : null;
      if (!o) return;
      const v = Number(e.target.value);
      if (!Number.isFinite(v)) return;
      if (key === 'x') o.x = round2(clamp(v, 0, st.draft.cols));
      else if (key === 'y') o.y = round2(clamp(v, 0, st.draft.rows));
      else if (key === 'r') o.r = round2(clamp(v, 0.3, 4));
      renderCanvas(root);
    });
    side?.addEventListener('change', (e) => {
      const key = e.target?.dataset?.ob;
      if (!key) return;
      const o = st.selected !== null ? st.draft.obstacles[st.selected] : null;
      if (key === 'cover') {
        if (o) { o.cover = ['none', 'half', 'full'].includes(e.target.value) ? e.target.value : 'half'; renderCanvas(root); }
        return;
      }
      if (o) e.target.value = key === 'r' ? o.r : o[key];
    });
    side?.addEventListener('click', (e) => {
      if (!e.target.closest('#mapDelObstacle')) return;
      if (st.selected !== null) {
        st.draft.obstacles.splice(st.selected, 1);
        st.selected = null;
        renderCanvas(root);
        renderSide(root);
      }
    });

    const saved = root.querySelector('#mapSavedList');
    saved?.addEventListener('click', (e) => {
      const openBtn = e.target.closest('[data-map-open]');
      if (openBtn) {
        const m = getCustomMap(openBtn.dataset.mapOpen);
        if (!m) { notify('Карта не найдена.', 'danger'); return; }
        st.draft = { id: m.id, name: m.name, subtitle: m.subtitle, image: m.image, cols: m.cols, rows: m.rows, obstacles: m.obstacles.map((o) => ({ ...o })), terrainLabels: [...(m.terrainLabels || [])] };
        st.editingId = m.id;
        st.selected = null;
        st.armedDelete = null;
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
        const saved = getCustomMap(id);
        const cb = st.onClose;
        notify(`Карта «${saved.name}» сохранена: ${saved.cols}×${saved.rows} м, препятствий ${saved.obstacles.length}.`, 'gold', 'grid', 4200);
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
      ? { id: existing.id, name: existing.name, subtitle: existing.subtitle, image: existing.image, cols: existing.cols, rows: existing.rows, obstacles: existing.obstacles.map((o) => ({ ...o })), terrainLabels: [...(existing.terrainLabels || [])] }
      : blankDraft();
    st = { draft, editingId: existing ? existing.id : null, selected: null, drag: null, armedDelete: null, saved: getCustomMaps(), onClose };
    modalOpen(layoutShell(), { size: 'xl', kind: 'mapEditor', closable: true, onClose: () => api.onCancel?.() });
    const root = els.modalRoot;
    bind(root);
    syncToolbar(root);
    renderAll(root);
  }

  return { openMapEditor };
}
