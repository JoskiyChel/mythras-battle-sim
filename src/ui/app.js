// Клинки Мифраса — интерфейс, пошаговые сценарии и связка с боевым движком.
import {
  Battle, BattleError, EFFECT_DESCRIPTIONS, createBattleFromScenario, createCustomBattle, restoreBattle,
} from '../core/battle.js';
import { d3, gradeLabel, isOut, walkSpeed, woundLabel } from '../core/rules.js';
import { getRoster, getRosterList, reloadCustomTemplates } from '../data/roster.js';
import {
  CONTROLLERS, MAPS, SIDES, controllerById, getMap, getMapList, sideById,
} from '../data/scenarios.js';
import { QUICK_LESSONS } from '../data/scenarios.js';
import {
  ALL_SPELLS, FOLK_SPELLS, MIRACLES, MYSTIC_TALENTS, SORCERY_SPELLS, SPELL_LISTS, THEISM_RANKS, getSpell, getSpirit,
} from '../data/magic.js';
import { REACH_CATEGORY_NAMES, reachRadius } from '../core/geometry.js';
import { isEdgedMeleeWeapon } from '../data/weapons.js';
import { icon, esc } from './icons.js';
import { isSoundEnabled, setSoundEnabled, sfx } from './sound.js';
import {
  feedHtml, getTurnState, inspectorHtml, mapMarksHtml, fieldOverlayHtml, rosterHtml, scenarioCardsHtml, tokenHtml, turnbarHtml,
} from './view.js';
import { createEditor } from './editor.js';
import { createMapEditor } from './mapEditor.js';

// ─────────────────────────── DOM и состояние ───────────────────────────
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const SAVE_KEY = 'mythras-blades-save-v1';
const MAX_UNDO = 24;
const rng = Math.random;

const els = {
  landing: $('#landing'),
  game: $('#game'),
  scenarioCards: $('#scenarioCards'),
  continueBtn: $('#continueBtn'),
  continueLabel: $('#continueLabel'),
  modalRoot: $('#modalRoot'),
  toastRoot: $('#toastRoot'),
  rosterList: $('#rosterList'),
  rosterRound: $('#rosterRound'),
  turnbar: $('#turnbar'),
  boardWrap: $('#boardWrap'),
  board: $('#board'),
  mapArt: $('#mapArt'),
  boardMarks: $('#boardMarks'),
  moveLayer: $('#moveLayer'),
  fxLayer: $('#fxLayer'),
  tokenLayer: $('#tokenLayer'),
  boardCaption: $('#boardCaption'),
  boardBanner: $('#boardBanner'),
  boardCancel: $('#boardCancel'),
  boardMapName: $('#boardMapName'),
  eventFeed: $('#eventFeed'),
  inspector: $('#inspector'),
  gameTitle: $('#gameTitle'),
  gameSubtitle: $('#gameSubtitle'),
  undoBtn: $('#undoBtn'),
};

let battle = null;
let saveTimer = null;
let openEditor = null;
let closeEditor = null;
let mapEditor = null;
const ui = {
  screen: 'landing',
  selectedId: null,
  lastActiveId: null,
  mode: 'idle', // idle | target | move
  moveGhost: null,
  undoStack: [],
  modal: null,
  moreOpen: false,
  pendingAttack: null,
  riposteShownId: null,
  builder: null,
  editorReturn: null,
  editorDraft: null,
  editorErrors: [],
  toastTimer: 0,
};

// ─────────────────────────── Мелкие помощники ───────────────────────────
function playSfx(kind) {
  try { sfx(kind); } catch { /* звук не критичен */ }
}

function toast(message, tone = 'info', iconName = null, ms = 3600) {
  if (!els.toastRoot) return;
  const node = document.createElement('div');
  node.className = `toast${tone === 'danger' ? ' toast--danger' : tone === 'gold' ? ' toast--gold' : ''}`;
  const ic = iconName || (tone === 'danger' ? 'alert' : tone === 'gold' ? 'sparkle' : 'info');
  node.innerHTML = `${icon(ic)}<span>${esc(message)}</span>`;
  els.toastRoot.appendChild(node);
  while (els.toastRoot.children.length > 3) els.toastRoot.firstElementChild.remove();
  window.setTimeout(() => {
    node.classList.add('is-leaving');
    window.setTimeout(() => node.remove(), 280);
  }, ms);
}

function controllerName(id, override = null) {
  return override || controllerById(id).name;
}

function readSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !data.state || !Array.isArray(data.state.actors) || !data.state.actors.length) return null;
    return data;
  } catch {
    return null;
  }
}

function refreshContinue() {
  const saved = readSave();
  if (!saved) {
    els.continueBtn.classList.add('is-hidden');
    return;
  }
  const st = saved.state;
  els.continueBtn.classList.remove('is-hidden');
  if (st.finished) {
    const winner = st.winner === 'draw' ? 'ничья' : st.winner === 'blue' ? 'победа Знамени Зари' : 'победа Багрового Рока';
    els.continueLabel.textContent = `Итоги боя · ${st.title} (${winner})`;
  } else {
    els.continueLabel.textContent = `Продолжить бой · ${st.title} · раунд ${st.round}`;
  }
}

function saveNow() {
  if (!battle || ui.screen !== 'game') return;
  if (battle.state.pendingExchange) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ state: battle.exportState(), savedAt: Date.now() }));
  } catch {
    /* приватный режим или переполнение — просто продолжаем без сохранения */
  }
}

function scheduleSave() {
  if (!battle || ui.screen !== 'game' || battle.state.pendingExchange) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, 160);
}

function switchScreen(name) {
  ui.screen = name;
  const inGame = name === 'game';
  els.game.classList.toggle('is-hidden', !inGame);
  els.landing.classList.toggle('is-hidden', inGame);
  document.body.classList.toggle('is-game-active', inGame);
  if (inGame) window.requestAnimationFrame(fitBoard);
}

function isFlowLocked() {
  return Boolean((ui.modal && !ui.modal.closable) || (battle && battle.state.pendingExchange));
}

function updateUndoBtn() {
  if (!els.undoBtn) return;
  const disabled = !battle || ui.screen !== 'game' || ui.undoStack.length === 0 || isFlowLocked();
  els.undoBtn.disabled = disabled;
  els.undoBtn.title = disabled
    ? (isFlowLocked() ? 'Сначала завершите текущий обмен' : 'Нет действий для отмены')
    : `Отменить последнее действие (в стеке ${ui.undoStack.length})`;
}

function pushUndo() {
  if (!battle) return;
  ui.undoStack.push(battle.exportState());
  if (ui.undoStack.length > MAX_UNDO) ui.undoStack.shift();
  updateUndoBtn();
}

function fitBoard() {
  if (!battle || ui.screen !== 'game' || !els.boardWrap) return;
  const w = els.boardWrap.clientWidth;
  const h = els.boardWrap.clientHeight;
  if (w < 40 || h < 40) return;
  const ratio = Math.max(0.8, Math.min(2.6, battle.map.cols / battle.map.rows));
  const width = Math.max(260, Math.floor(Math.min(w - 6, (h - 6) * ratio)));
  const height = Math.max(180, Math.floor(width / ratio));
  els.board.style.width = `${width}px`;
  els.board.style.height = `${height}px`;
  els.board.style.setProperty('--cell', `${width / battle.map.cols}px`);
}

function clearBoardMode() {
  ui.mode = 'idle';
  ui.moveGhost = null;
}

function closeMore() {
  if (!ui.moreOpen) return;
  ui.moreOpen = false;
}

// ─────────────────────────── Модальные окна ───────────────────────────
function modalOpen(innerHtml, { size = 'md', className = '', closable = true, onClose = null, kind = 'modal' } = {}) {
  els.modalRoot.innerHTML = `<div class="modal-backdrop" data-modal-backdrop></div><div class="modal-panel modal-panel--${size}${className ? ` ${className}` : ''}" role="dialog" aria-modal="true">${innerHtml}</div>`;
  els.modalRoot.classList.add('is-open');
  ui.modal = { closable, onClose, kind };
  updateUndoBtn();
  window.requestAnimationFrame(() => {
    const focusEl = els.modalRoot.querySelector('[data-autofocus]');
    if (focusEl && !focusEl.disabled) {
      try { focusEl.focus({ preventScroll: true }); } catch { /* noop */ }
    }
  });
}

function closeModal({ force = false, silent = false } = {}) {
  if (!ui.modal) return;
  if (!ui.modal.closable && !force) return;
  const prev = ui.modal;
  ui.modal = null;
  els.modalRoot.innerHTML = '';
  els.modalRoot.classList.remove('is-open');
  updateUndoBtn();
  if (!silent) {
    try { prev.onClose?.(); } catch (err) { console.error(err); }
  }
}

function shellHtml({ eyebrow = 'Клинки Мифраса', title, subtitle = '', iconName = 'flag', body = '', footer = '', closable = true }) {
  return `<header class="modal-head">
    <div class="modal-head-text">
      <div class="modal-eyebrow">${icon(iconName)} ${esc(eyebrow)}</div>
      <h2 class="modal-title">${esc(title)}</h2>
      ${subtitle ? `<p class="modal-subtitle">${esc(subtitle)}</p>` : ''}
    </div>
    ${closable ? `<button class="modal-close" type="button" data-modal-close aria-label="Закрыть окно">${icon('x')}</button>` : ''}
  </header>
  <div class="modal-body">${body}</div>
  ${footer ? `<footer class="modal-foot">${footer}</footer>` : ''}`;
}

function handleEditorClosed() {
  reloadCustomTemplates();
  els.scenarioCards.innerHTML = scenarioCardsHtml();
  refreshContinue();
  if (ui.editorReturn === 'builder' && ui.builder) {
    renderBuilderModal();
  } else {
    renderLandingIfNeeded();
  }
  ui.editorReturn = null;
}

function renderLandingIfNeeded() {
  // Лендинг всегда обновляется, чтобы счётчик шаблонов и карточки оставались актуальными.
  if (els.scenarioCards) els.scenarioCards.innerHTML = scenarioCardsHtml();
}

function openEditorFromUi(templateId = null, returnTo = 'landing') {
  ui.editorReturn = returnTo;
  openEditor(templateId, { returnTo, onClose: handleEditorClosed });
}

// ─────────────────────────── Игровой экран: отрисовка ───────────────────────────
function renderTopbar() {
  if (!battle) return;
  els.gameTitle.textContent = battle.state.title;
  els.gameSubtitle.textContent = battle.state.subtitle || battle.map.name;
}

function renderRoster() {
  const s = battle.state;
  els.rosterRound.textContent = s.finished ? `Итог · Р${s.round}` : `Р${s.round} · Ц${s.cycle}`;
  const scrollTop = els.rosterList.scrollTop;
  els.rosterList.innerHTML = rosterHtml(battle, ui);
  els.rosterList.scrollTop = scrollTop;
}

function renderTurnbar() {
  els.turnbar.innerHTML = turnbarHtml(battle, ui);
}

function renderBoardDOM() {
  if (!battle) return;
  const map = battle.map;
  if (els.mapArt.getAttribute('src') !== map.image) {
    els.mapArt.src = map.image;
    els.mapArt.alt = `Поле боя: ${map.name}`;
  }
  els.board.style.setProperty('--cols', map.cols);
  els.board.style.setProperty('--rows', map.rows);
  const focus = battle.actor(ui.selectedId) || battle.getActive();
  const reachChip = ui.mode === 'idle' && focus && !isOut(focus)
    ? `<div class="map-chip map-chip--reach"><span>Досягаемость ${esc(focus.name)}: ${esc(REACH_CATEGORY_NAMES[battle._maxMeleeReachCategory(focus)] || '—')} · ${reachRadius(battle._maxMeleeReachCategory(focus)).toFixed(1)} м</span></div>`
    : '';
  els.boardMarks.innerHTML = mapMarksHtml(map) + reachChip;
  els.boardCaption.innerHTML = `${icon('flag')} ${esc(map.name)} <span style="opacity:.55">·</span> ${esc(map.subtitle)}`;
  els.boardMapName.textContent = `${map.name} · свободное поле ${map.cols}×${map.rows} м`;
  els.board.className = `board-frame${ui.mode === 'move' ? ' is-move-mode' : ''}${ui.mode === 'target' ? ' is-target-mode' : ''}`;
  els.moveLayer.innerHTML = fieldOverlayHtml(battle, ui);
  els.tokenLayer.innerHTML = battle.getOrder().map((actor) => tokenHtml(battle, actor, ui)).join('');
  const active = battle.getActive();
  let banner = '';
  if (ui.mode === 'target' && active) {
    banner = `${icon('target')} Выберите цель для <b>${esc(active.name)}</b> — кликните по врагу с красной пунктирной рамкой`;
  } else if (ui.mode === 'move' && active) {
    banner = `${icon('move')} Перемещение: <b>${esc(active.name)}</b> · до ${walkSpeed(active)} м · 1 ОД. Кликните по полю внутри золотого круга — путь должен быть свободен`;
  }
  els.boardBanner.innerHTML = banner;
  els.boardBanner.classList.toggle('is-hidden', !banner);
  els.boardCancel.classList.toggle('is-hidden', ui.mode === 'idle');
  window.requestAnimationFrame(fitBoard);
}

function renderFieldOverlay() {
  if (!battle) return;
  els.moveLayer.innerHTML = fieldOverlayHtml(battle, ui);
}

function renderFeed() {
  els.eventFeed.innerHTML = feedHtml(battle);
}

function renderInspector() {
  const scrollTop = els.inspector.scrollTop;
  els.inspector.innerHTML = inspectorHtml(battle, ui);
  els.inspector.scrollTop = Math.min(scrollTop, Math.max(0, els.inspector.scrollHeight - els.inspector.clientHeight));
}

function renderAll() {
  if (!battle) return;
  const s = battle.state;
  const active = s.activeActor;
  if (active && active !== ui.lastActiveId) {
    ui.lastActiveId = active;
    ui.selectedId = active;
  }
  if (!ui.selectedId || !battle.actor(ui.selectedId)) {
    ui.selectedId = active || s.order[0] || s.actors[0]?.uid || null;
  }
  renderTopbar();
  renderRoster();
  renderTurnbar();
  renderBoardDOM();
  renderFeed();
  renderInspector();
  updateUndoBtn();
  scheduleSave();
  window.setTimeout(maybeOpenRiposte, 0);
}

// ─────────────────────────── Переходы между экранами ───────────────────────────
function startScenario(scenarioId) {
  try {
    closeModal({ force: true, silent: true });
    battle = createBattleFromScenario(scenarioId, { rng });
    afterBattleStart({ greet: true });
  } catch (err) {
    console.error(err);
    toast(err.message || 'Не удалось начать сценарий.', 'danger');
  }
}

function afterBattleStart({ greet = true } = {}) {
  ui.mode = 'idle';
  ui.moveGhost = null;
  ui.moreOpen = false;
  ui.undoStack = [];
  ui.pendingAttack = null;
  ui.riposteShownId = null;
  ui.lastActiveId = null;
  ui.selectedId = battle.state.activeActor || battle.state.order[0] || battle.state.actors[0]?.uid || null;
  switchScreen('game');
  renderAll();
  saveNow();
  playSfx('start');
  if (greet && !battle.state.finished) {
    const active = battle.getActive();
    if (active) toast(`Инициатива определена. Первым ходит ${active.name} — ${controllerById(active.controller).name}.`, 'gold', 'd20', 4800);
  }
}

function showLanding() {
  if (battle && ui.screen === 'game' && !battle.state.pendingExchange) saveNow();
  window.clearTimeout(saveTimer);
  closeModal({ force: true, silent: true });
  battle = null;
  ui.mode = 'idle';
  ui.moveGhost = null;
  ui.moreOpen = false;
  ui.undoStack = [];
  ui.pendingAttack = null;
  ui.riposteShownId = null;
  ui.selectedId = null;
  ui.lastActiveId = null;
  switchScreen('landing');
  refreshContinue();
  window.scrollTo(0, 0);
  playSfx('select');
}

function continueSaved() {
  const saved = readSave();
  if (!saved) {
    refreshContinue();
    toast('Сохранённого боя не найдено.', 'danger');
    return;
  }
  try {
    closeModal({ force: true, silent: true });
    battle = restoreBattle(saved.state, rng);
    afterBattleStart({ greet: false });
    toast(`Бой восстановлен: ${battle.state.title}, раунд ${battle.state.round}.`, 'gold', 'flag');
    if (battle.state.finished) openVictoryModal();
  } catch (err) {
    console.error(err);
    toast('Не удалось загрузить сохранение. Начните новый бой.', 'danger');
  }
}

function undo() {
  if (!battle || isFlowLocked() || !ui.undoStack.length) return;
  const snap = ui.undoStack.pop();
  battle.restore(snap);
  ui.mode = 'idle';
  ui.moveGhost = null;
  ui.moreOpen = false;
  ui.pendingAttack = null;
  ui.riposteShownId = null;
  closeModal({ force: true, silent: true });
  const active = battle.state.activeActor;
  ui.lastActiveId = active;
  ui.selectedId = active || battle.state.order[0] || battle.state.actors[0]?.uid || null;
  renderAll();
  saveNow();
  playSfx('select');
  toast('Последнее действие отменено.', 'info', 'undo', 2200);
}

// ─────────────────────────── Универсальные эффекты интерфейса ───────────────────────────
function simpleAction(action, fn) {
  closeMore();
  clearBoardMode();
  try {
    const result = fn();
    renderAll();
    if (result === true) saveNow();
  } catch (err) {
    if (err instanceof BattleError) toast(err.message, 'danger');
    else { console.error(err); toast('Не удалось выполнить действие.', 'danger'); }
    renderTurnbar();
    renderBoardDOM();
  }
}

// ─────────────────────────── Меню хода и действия ───────────────────────────
function handleTurnAction(action) {
  if (!battle) return;
  if (action === 'victory') { openVictoryModal(); return; }
  if (action === 'more') {
    ui.moreOpen = !ui.moreOpen;
    renderTurnbar();
    return;
  }
  const actor = battle.getActive();
  if (!actor) return;
  if (action === 'attack') {
    closeMore();
    if (ui.mode === 'target') { clearBoardMode(); renderAll(); return; }
    clearBoardMode();
    const st = getTurnState(battle, actor);
    if (actor.ap.current < 1) { toast('Нет Очков действий для атаки.', 'danger'); return; }
    if (!st.attackTargets.length) {
      toast(st.attackReason || 'Нет доступных целей для атаки.', 'danger');
      return;
    }
    ui.mode = 'target';
    ui.selectedId = actor.uid;
    renderAll();
    playSfx('select');
    return;
  }
  if (action === 'move') {
    closeMore();
    if (ui.mode === 'move') { clearBoardMode(); renderAll(); return; }
    clearBoardMode();
    const info = battle.moveInfo(actor.uid);
    if (!info.enabled) { toast(info.reason || 'Перемещение невозможно.', 'danger'); return; }
    if (actor.ap.current < 1) { toast('Нет Очков действий для перемещения.', 'danger'); return; }
    ui.mode = 'move';
    ui.moveGhost = null;
    ui.selectedId = actor.uid;
    renderAll();
    playSfx('select');
    return;
  }
  if (action === 'guard') { closeMore(); clearBoardMode(); openGuardModal(actor.uid); return; }
  if (action === 'magic') { closeMore(); clearBoardMode(); openMagicModal(actor.uid); return; }
  if (action === 'unguard') {
    simpleAction('unguard', () => {
      pushUndo();
      battle.clearGuard();
      toast('Прикрытие щитом снято.', 'info', 'shield', 2400);
      playSfx('tick');
      return true;
    });
    return;
  }
  if (action === 'disengage') { closeMore(); clearBoardMode(); openDisengageModal(actor.uid); return; }
  if (action === 'crouch') {
    simpleAction('crouch', () => {
      pushUndo();
      const r = battle.toggleCrouchActive();
      toast(r.crouching ? 'Боец присел: пассивный блок щитом прикрывает вдвое больше локаций.' : 'Боец выпрямился.', 'info', 'shieldHalf', 2600);
      playSfx('tick');
      return true;
    });
    return;
  }
  if (action === 'takeCover') {
    simpleAction('takeCover', () => {
      pushUndo();
      const r = battle.takeCoverActive();
      toast(r.left ? 'Боец покидает укрытие.' : 'Боец укрылся: стрелки с той стороны считают его в полном укрытии.', 'gold', 'shield', 3200);
      playSfx('select');
      return true;
    });
    return;
  }
  if (action === 'mount') {
    simpleAction('mount', () => {
      pushUndo();
      const info = battle.mountInfo(actor.uid);
      if (info.mounted) { battle.dismountActive(); toast(`Боец спешился.`, 'info', 'paw', 2400); }
      else { battle.mountActive(); toast(`Боец садится на ${info.mountName}. Скорость ${actor.mount.move} м, стиль ограничен Верховая езда.`, 'gold', 'paw', 3600); }
      playSfx('select');
      return true;
    });
    return;
  }
  if (action === 'continueCast') {
    simpleAction('continueCast', () => {
      pushUndo();
      const r = battle.continueCastingActive();
      toast(r.text || (r.continued ? 'Сотворение продолжается.' : r.success ? 'Заклинание сотворено.' : 'Заклинание не сработало.'), r.continued ? 'info' : r.success ? 'gold' : 'danger', 'sparkle', 4600);
      playSfx(r.continued ? 'tick' : 'dice');
      return true;
    });
    return;
  }
  if (action === 'abortCast') {
    simpleAction('abortCast', () => {
      pushUndo();
      battle.abortCastingActive();
      toast('Сотворение прервано; MP не потрачены.', 'info', 'sparkle', 2600);
      playSfx('tick');
      return true;
    });
    return;
  }
  if (action === 'firstAid') { closeMore(); clearBoardMode(); openFirstAidModal(actor.uid); return; }
  if (action === 'delay') {
    simpleAction('delay', () => {
      pushUndo();
      battle.delayActive();
      toast('Задержка: ОД сохранены для реакций.', 'info', 'hourglass', 2600);
      playSfx('tick');
      return true;
    });
    return;
  }
  if (action === 'pass') {
    simpleAction('pass', () => {
      pushUndo();
      battle.passActive();
      playSfx('tick');
      return true;
    });
    return;
  }
  if (action === 'surrender') { closeMore(); clearBoardMode(); openSurrenderConfirm(actor); return; }
  if (action === 'prepare') {
    closeMore();
    clearBoardMode();
    const beforeActive = actor.uid;
    const firstPending = battle.prepareInfo(beforeActive).pending[0];
    simpleAction('prepare', () => {
      pushUndo();
      const res = battle.prepareActive();
      const task = res.task;
      if (task.type === 'reload') {
        const w = actor.weapons.find((x) => x.uid === task.weaponUid);
        const need = battle._effectiveReload(w);
        toast(res.done ? `${w.name} заряжено.` : `${w.name}: перезарядка ${w.reloadProgress}/${need}. Нужно ещё ${need - w.reloadProgress} ход(а).`, res.done ? 'gold' : 'info', 'reload', 3200);
        playSfx(res.done ? 'reload' : 'tick');
      } else if (task.type === 'extract') {
        toast(res.success ? `${task.weaponName} извлечено из раны${res.extra > 0 ? `: ещё ${res.extra} урона` : ''}.` : `Не удалось извлечь ${task.weaponName}. Попробуйте в следующий ход.`, res.success ? 'gold' : 'danger', 'alert', 4200);
        playSfx(res.success ? 'hit' : 'miss');
      } else if (task.type === 'recover') {
        toast(res.done ? `${task.weaponName} снова в руках.` : `${task.weaponName}: подбор 1/2. Нужно ещё одно действие.`, res.done ? 'gold' : 'info', 'hand', 3200);
        playSfx('reload');
      }
      return true;
    });
    return;
  }
  if (action === 'aim') {
    simpleAction('aim', () => {
      pushUndo();
      battle.aimActive();
      toast('Прицеливание: следующий выстрел легче на одну ступень.', 'info', 'target', 2800);
      playSfx('select');
      return true;
    });
    return;
  }
  if (action === 'standUp') {
    simpleAction('standUp', () => {
      pushUndo();
      const res = battle.standUpActive();
      toast(res.success ? 'Боец встал на ноги.' : 'Противник не дал подняться.', res.success ? 'gold' : 'danger', 'move', 2800);
      playSfx(res.success ? 'select' : 'miss');
      return true;
    });
    return;
  }
  if (action === 'escape') {
    simpleAction('escape', () => {
      pushUndo();
      const res = battle.escapeActive();
      const doneText = res.type === 'weapon' ? 'Оружие вырвано из захвата.' : res.type === 'entangle' ? 'Вы освободились от опутывания.' : 'Вы вырвались из захвата.';
      toast(res.success ? doneText : 'Захват удержан.', res.success ? 'gold' : 'danger', 'hand', 2800);
      playSfx(res.success ? 'select' : 'miss');
      return true;
    });
    return;
  }
  if (action === 'brace') {
    simpleAction('brace', () => {
      pushUndo();
      battle.braceActive();
      toast('Упор принят: SIZ против Отбрасывания увеличен на 50%.', 'gold', 'shield', 2800);
      playSfx('block');
      return true;
    });
    return;
  }
  if (action === 'outmaneuver') {
    simpleAction('outmaneuver', () => {
      pushUndo();
      const res = battle.outmaneuverActive();
      if (res.allBeaten) toast('Перехитряние удалось: все противники сбиты с толку и до конца раунда не могут вас атаковать.', 'gold', 'move', 4200);
      else if (res.blocked.length) toast(`Перехитрены: ${res.blocked.map((id) => battle.actor(id)?.name).join(', ')} — до конца раунда не могут вас атаковать.`, 'gold', 'move', 3800);
      else toast('Противники не поддались: каждый превзошёл ваш бросок Уклонения.', 'danger', 'move', 3600);
      playSfx(res.allBeaten ? 'luck' : 'select');
      return true;
    });
    return;
  }
  if (action === 'releaseHolds') {
    simpleAction('releaseHolds', () => {
      pushUndo();
      const res = battle.releaseHoldsActive();
      toast(`Отпущено: ${res.freed.join(', ')}.`, 'info', 'hand', 3000);
      playSfx('tick');
      return true;
    });
    return;
  }
  if (action === 'finishFlurry') {
    simpleAction('finishFlurry', () => {
      pushUndo();
      battle.finishFlurryActive();
      playSfx('tick');
      return true;
    });
    return;
  }
  if (action === 'entangleTrip') {
    simpleAction('entangleTrip', () => {
      pushUndo();
      const res = battle.entangleTripActive();
      toast(res.success ? `${res.targetName} опрокинут рывком ${res.weaponName || 'оружия'}.` : `${res.targetName} устоял на ногах.`, res.success ? 'gold' : 'danger', 'swap', 3000);
      playSfx(res.success ? 'hit' : 'miss');
      return true;
    });
    return;
  }
  if (action === 'grappleDamage') {
    simpleAction('grappleDamage', () => {
      pushUndo();
      const res = battle.grappleDamageActive();
      toast(res.success ? `Захват сжат: ${res.targetName}, ${res.locName} — ${res.damage > 0 ? `−${res.damage} ОЗ` : 'урон 0'}.` : `${res.targetName} заблокировал сжатие.`, res.success ? 'gold' : 'danger', 'hand', 3200);
      playSfx(res.success ? 'hit' : 'miss');
      return true;
    });
    return;
  }
}

// ─────────────────────────── Выбор цели на поле ───────────────────────────
function onTokenClick(uid) {
  if (!battle) return;
  const actor = battle.actor(uid);
  if (!actor) return;
  if (ui.mode === 'target') {
    const active = battle.getActive();
    if (!active) { clearBoardMode(); renderAll(); return; }
    if (actor.uid === active.uid) { toast('Нельзя атаковать себя. Выберите противника.', 'info'); return; }
    if (actor.side === active.side) { toast('Это союзник. Выберите бойца Багрового Рока.', 'info'); return; }
    if (isOut(actor)) { toast('Цель уже выведена из боя.', 'info'); return; }
    const opts = battle.attackOptions(active.uid, actor.uid);
    if (!opts.some((w) => w.enabled)) {
      const reason = opts.find((w) => w.reason)?.reason || 'Нет подходящего оружия.';
      toast(`${actor.name}: ${reason}`, 'danger', 'target', 3800);
      return;
    }
    clearBoardMode();
    renderAll();
    openAttackModal(active.uid, actor.uid);
    return;
  }
  if (ui.mode === 'move') return;
  ui.selectedId = uid;
  renderAll();
  playSfx('tick');
}

function boardPointFromEvent(e) {
  if (!battle) return null;
  const rect = els.board.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const map = battle.map;
  return {
    x: ((e.clientX - rect.left) / rect.width) * map.cols,
    y: ((e.clientY - rect.top) / rect.height) * map.rows,
  };
}

function updateMoveGhost(e) {
  if (ui.mode !== 'move' || !battle) return;
  const active = battle.getActive();
  if (!active) return;
  if (e.target.closest('.token')) {
    if (ui.moveGhost) { ui.moveGhost = null; renderFieldOverlay(); }
    return;
  }
  const p = boardPointFromEvent(e);
  if (!p) return;
  const check = battle.canMoveTo(active, p.x, p.y);
  const ghost = {
    x: p.x, y: p.y, ok: check.ok, reason: check.reason || '',
    distance: check.ok ? check.distance : Math.hypot(p.x - active.pos.x, p.y - active.pos.y),
  };
  const prev = ui.moveGhost;
  if (prev && prev.ok === ghost.ok && Math.abs(prev.x - ghost.x) < 0.02 && Math.abs(prev.y - ghost.y) < 0.02 && prev.reason === ghost.reason) return;
  ui.moveGhost = ghost;
  renderFieldOverlay();
}

function onBoardMoveClick(x, y) {
  if (ui.mode !== 'move') return;
  const before = battle.exportState();
  try {
    battle.moveActiveTo(x, y);
    pushUndoSnapshot(before);
    clearBoardMode();
    playSfx('tick');
    renderAll();
    saveNow();
  } catch (err) {
    toast(err.message, 'danger');
    ui.moveGhost = null;
    renderFieldOverlay();
  }
}

function pushUndoSnapshot(snapshot) {
  ui.undoStack.push(snapshot);
  if (ui.undoStack.length > MAX_UNDO) ui.undoStack.shift();
  updateUndoBtn();
}

// ─────────────────────────── Атака: выбор цели и оружия ───────────────────────────
function openAttackModal(attackerId, targetId) {
  const attacker = battle.actor(attackerId);
  const target = battle.actor(targetId);
  if (!attacker || !target) return;
  const options = battle.attackOptions(attackerId, targetId);
  const firstEnabled = options.find((w) => w.enabled);
  if (!firstEnabled) { toast('Нет доступного оружия для атаки этой цели.', 'danger'); return; }
  let selectedKey = firstEnabled.key;
  let holdBack = false;

  const weaponRows = options.map((w) => {
    const baseWeapon = attacker.weapons.find((x) => x.uid === w.weaponUid);
    const dmNote = attacker.dm.formula !== '0' && (w.kind !== 'ranged' || baseWeapon?.ranged?.usesDm) ? ` ${attacker.dm.label}` : '';
    const detailBits = [];
    if (w.reason) detailBits.push(`<span class="wp-reason">${esc(w.reason)}</span>`);
    else {
      detailBits.push(esc(w.styleName));
      if (w.gradeText) detailBits.push(esc(w.gradeText));
      if (w.kind === 'ranged' && w.rangeNote) detailBits.push(esc(w.rangeNote));
      if (w.thrown) detailBits.push('метание: оружие покинет руку');
      if (w.aimed) detailBits.push('прицеливание учтено');
      if (w.reachNote) detailBits.push(esc(w.reachNote));
    }
    return `
    <label class="weapon-pick${w.enabled ? '' : ' is-disabled'}${w.key === selectedKey ? ' is-selected' : ''}" data-weapon-row="${esc(w.key)}">
      <input type="radio" name="attack-weapon" value="${esc(w.key)}" ${w.enabled ? '' : 'disabled'} ${w.key === selectedKey ? 'checked' : ''}>
      <span class="wp-main">
        <strong>${esc(w.label || w.name)} <span class="muted" style="font-weight:500;font-size:10px">· ${w.thrown ? 'метательный бросок' : w.kind === 'ranged' ? 'дистанционное' : w.targetPart === 'weapon' ? 'удар по оружию' : 'ближний бой'} · урон ${esc(w.damagePreview)}${esc(dmNote)}</span></strong>
        <span>${detailBits.join(' · ')}</span>
      </span>
      <span class="wp-right"><b>${w.enabled ? `${w.skill}%` : '—'}</b><small>${w.enabled ? 'шанс попадания' : 'недоступно'}</small></span>
    </label>`;
  }).join('');

  const body = `
    <div class="target-strip">
      <img src="${attacker.art}" alt="" style="--sidec:var(--${attacker.side})">
      <div class="target-strip-info"><strong>${esc(attacker.name)}</strong><small>${esc(attacker.fullName || attacker.epithet || '')} · управляет ${esc(attacker.controllerName || controllerById(attacker.controller).name)}</small></div>
      ${icon('arrow-right', 'vs-arrow')}
      <img src="${target.art}" alt="" style="--sidec:var(--${target.side})">
      <div class="target-strip-info"><strong>${esc(target.name)}</strong><small id="attackTargetInfo">${esc(target.epithet || target.role || '')} · ${(firstEnabled.distance ?? 0).toFixed(2)} м</small></div>
    </div>
    <div class="weapon-pick" id="attackWeaponPick">${weaponRows}</div>
    <label class="check-row">
      <input type="checkbox" id="attackHoldBack">
      <span><strong>Сдержанный удар</strong><small>Объявить до броска: урон при попадании уменьшается вдвое. Пригодится, чтобы не убивать противника.</small></span>
    </label>
    <div class="info-callout">${icon('info')}<span>Объявление атаки потратит <b>1 ОД</b> атакующего. Затем защитник решит, парировать, уклониться или принять удар; его реакция тоже стоит 1 ОД.</span></div>`;
  const footer = `
    <div class="modal-foot-note">Атака · 1 ОД<br>Осталось у атакующего: <b style="color:var(--gold-hi)">${attacker.ap.current}/${attacker.ap.max}</b></div>
    <div class="modal-foot-actions">
      <button class="btn btn-outline" type="button" data-modal-close>${icon('x')} Отмена</button>
      <button class="btn btn-gold" type="button" id="attackConfirmBtn" data-autofocus>${icon('sword')} Объявить атаку ${icon('arrow-right')}</button>
    </div>`;
  modalOpen(shellHtml({ eyebrow: 'Боевое действие', title: 'Объявить атаку', subtitle: `${target.name} · ${target.epithet || 'противник'}`, iconName: 'sword', body, footer }), { size: 'md', kind: 'attackPick' });

  const root = els.modalRoot;
  const confirm = $('#attackConfirmBtn', root);
  const pick = $('#attackWeaponPick', root);
  const sync = () => {
    $$('.weapon-pick', pick).forEach((row) => {
      const inp = $('input', row);
      row.classList.toggle('is-selected', Boolean(inp.checked));
    });
    const opt = options.find((w) => w.key === selectedKey);
    confirm.disabled = !opt?.enabled;
  };
  pick.addEventListener('change', (e) => {
    const input = e.target.closest('input[name="attack-weapon"]');
    if (!input) return;
    selectedKey = input.value;
    sync();
    playSfx('tick');
  });
  pick.addEventListener('click', (e) => {
    const row = e.target.closest('.weapon-pick');
    if (row?.classList.contains('is-disabled')) {
      const opt = options.find((w) => w.key === row.dataset.weaponRow);
      toast(opt?.reason || 'Оружие недоступно.', 'info', 'info', 2200);
    }
  });
  $('#attackHoldBack', root).addEventListener('change', (e) => { holdBack = e.target.checked; });
  confirm.addEventListener('click', () => {
    const opt = options.find((w) => w.key === selectedKey);
    if (!opt?.enabled) return;
    beginDefenseStep(attackerId, targetId, opt, holdBack);
  });
}

// ─────────────────────────── Реакция защитника ───────────────────────────
function beginDefenseStep(attackerId, targetId, opt, holdBack) {
  const { weaponUid, targetPart = 'body', thrown = false } = opt;
  const snapshot = battle.exportState();
  ui.pendingAttack = { snapshot, attackerId, targetId, weaponUid, holdBack, targetPart, thrown };
  openDefenseModal();
}

function weaponName(weaponUid) {
  if (!battle) return 'оружие';
  for (const a of battle.state.actors) {
    const w = a.weapons.find((x) => x.uid === weaponUid);
    if (w) return w.name;
  }
  return 'оружие';
}

function openDefenseModal() {
  const pending = ui.pendingAttack;
  if (!pending) return;
  const attacker = battle.actor(pending.attackerId);
  const target = battle.actor(pending.targetId);
  if (!attacker || !target) { ui.pendingAttack = null; return; }
  const weapon = attacker.weapons.find((w) => w.uid === pending.weaponUid);
  const surprised = Boolean(target.conditions.surprised);
  const canReact = target.ap.current > 0 && !surprised;
  const info = canReact
    ? battle.defenseOptions({ attackerId: attacker.uid, targetId: target.uid, weaponUid: pending.weaponUid, targetPart: pending.targetPart, thrown: pending.thrown })
    : { options: [], incomingName: weapon?.name || 'атака', incomingKind: '' };
  const options = info.options || [];
  let selected = '';
  if (canReact) {
    const firstParry = options.find((o) => o.type === 'parry');
    const firstEvade = options.find((o) => o.type === 'evade');
    selected = firstParry ? `parry:${firstParry.weaponUid}` : firstEvade ? 'evade' : 'none';
  } else {
    selected = 'none';
  }
  const ctrl = controllerById(target.controller);
  const optionCards = canReact ? [
    ...options.map((o) => {
      const value = o.type === 'parry' ? `parry:${o.weaponUid}` : o.type;
      return `<label class="defense-option${o.type === 'evade' ? ' defense-none' : ''}" data-defense-option="${esc(value)}">
        <input type="radio" name="defense-choice" value="${esc(value)}" ${value === selected ? 'checked' : ''}>
        <span class="defense-option-body">
          <span class="do-head"><strong>${esc(o.name)}</strong><b>${o.skill}%</b></span>
          <span class="do-head" style="margin-top:4px"><small>${esc(o.note)}</small>${o.grade ? `<span class="chip chip--sm do-grade">${esc(o.gradeText)}</span>` : ''}</span>
        </span>
      </label>`;
    }),
    `<label class="defense-option defense-none" data-defense-option="none">
      <input type="radio" name="defense-choice" value="none" ${selected === 'none' ? 'checked' : ''}>
      <span class="defense-option-body">
        <span class="do-head"><strong>Не защищаться</strong><b>авто</b></span>
        <span class="do-head" style="margin-top:4px"><small>Автоматический провал. Атакующий получит спецэффекты, но не потратит ваши ОД.</small></span>
      </span>
    </label>`,
  ].join('') : '';
  const noApBlock = !canReact && !isOut(target) ? (surprised ? `
    <div class="no-ap-note">${icon('alert')}<div><strong>${esc(target.name)} застигнут врасплох</strong>До наступления своей инициативы цель не может защищаться: реакция недоступна. Первая успешная атака по ней даст дополнительный спецэффект.</div></div>` : `
    <div class="no-ap-note">${icon('alert')}<div><strong>У ${esc(target.name)} не осталось Очков действий</strong>Реакция невозможна — защита считается автоматически провалённой. ${target.luck > 0 && !battle.state.finished ? 'Можно потратить Очко удачи на «Отчаянное усилие» (+1 ОД).' : 'Очков удачи для отчаянного усилия тоже нет.'}</div></div>
    ${target.luck > 0 && !battle.state.finished ? `<div class="modal-foot-actions" style="justify-content:flex-start;margin-top:9px"><button class="btn btn-sm btn-gold" type="button" id="defenseLuckBtn">${icon('clover')} Потратить удачу · +1 ОД</button></div>` : ''}`) : '';
  const body = `
    <div class="duel-strip">
      <div class="duel-person"><img src="${attacker.art}" alt="" style="--sidec:var(--${attacker.side})"><div><strong>${esc(attacker.name)}</strong><small>атакует · <b>${esc(info.incomingName || weapon?.name || 'оружие')}</b></small></div></div>
      <div class="duel-arrow">${icon('arrow-right')}<span>${pending.holdBack ? 'сдержанный удар' : 'реакция'}</span></div>
      <div class="duel-person is-right"><img src="${target.art}" alt="" style="--sidec:var(--${target.side})"><div><strong>${esc(target.name)}</strong><small>защищается · <b>${esc(ctrl.name)}</b></small></div></div>
    </div>
    ${canReact ? `<div class="defense-options" id="defenseOptions">${optionCards}</div>` : noApBlock}
    <div class="info-callout">${icon('info')}<span>${canReact ? 'Выберите одну реакцию. Она потратит <b>1 ОД</b> защитника. Уклонение оставляет лежащим; парирование снижает урон по разнице размеров оружия, но не отменяет успешную атаку.' : 'Удар будет разрешён без броска защиты. Можно отменить атаку до подтверждения — ОД не будут потрачены.'}</span></div>
    ${pending.targetPart === 'weapon' ? `<div class="info-callout">${icon('sword')}<span>Удар направлен по оружию, которым ${esc(target.name)} удерживает дистанцию. При успехе урон пойдёт в прочность этого предмета, а не в тело владельца.</span></div>` : ''}
    ${info.incomingKind === 'ranged' && canReact ? `<div class="info-callout">${icon('bow')}<span>${pending.thrown ? 'Метательный бросок: оружие покинет руку атакующего. Парировать бросок можно щитом (со свойством «Парирует снаряды»); остальные варианты — уклонение или принять удар.' : 'Дистанционная атака: парировать её можно только щитом со свойством «Парирует снаряды». Остальные варианты — уклонение или принять удар.'}</span></div>` : ''}`;
  const footer = `
    <div class="modal-foot-note">Защитник: <b style="color:var(--gold-hi)">${esc(target.name)}</b><br>Управляет: ${esc(ctrl.name)} · ОД ${target.ap.current}/${target.ap.max}</div>
    <div class="modal-foot-actions">
      <button class="btn btn-outline" type="button" data-modal-close>${icon('x')} Отмена</button>
      <button class="btn btn-gold" type="button" id="defenseConfirmBtn" data-autofocus>${icon('shield')} ${canReact ? 'Подтвердить защиту' : 'Принять удар'}</button>
    </div>`;
  modalOpen(shellHtml({ eyebrow: 'Реакция защитника', title: 'Защита от атаки', subtitle: `Защитник — ${ctrl.name}. Передайте устройство за столом.`, iconName: 'shield', body, footer }), {
    size: 'lg', kind: 'defense', closable: true,
    onClose: () => {
      if (ui.pendingAttack) {
        battle.restore(ui.pendingAttack.snapshot);
        ui.pendingAttack = null;
        clearBoardMode();
        renderAll();
      }
    },
  });
  const root = els.modalRoot;
  if (canReact) {
    $$('input[name="defense-choice"]', root).forEach((inp) => {
      inp.addEventListener('change', () => { selected = inp.value; playSfx('tick'); });
    });
    $$('.defense-option', root).forEach((label) => {
      label.addEventListener('click', (e) => {
        if (e.target.closest('input')) return;
        const input = $('input', label);
        if (input) { input.checked = true; selected = input.value; playSfx('tick'); }
      });
    });
  }
  const luckBtn = $('#defenseLuckBtn', root);
  if (luckBtn) luckBtn.addEventListener('click', () => {
    try {
      battle.useLuckForAP(target.uid);
      playSfx('luck');
      toast(`${target.name} тратит Очко удачи: +1 ОД на реакцию.`, 'gold', 'clover', 2600);
      renderAll();
      openDefenseModal();
    } catch (err) { toast(err.message, 'danger'); }
  });
  $('#defenseConfirmBtn', root).addEventListener('click', () => confirmDefense(selected));
}

function confirmDefense(selectedValue) {
  const pending = ui.pendingAttack;
  if (!pending) return;
  let defense = { type: 'none' };
  if (selectedValue && selectedValue.startsWith('parry:')) defense = { type: 'parry', weaponUid: selectedValue.slice(6) };
  else if (selectedValue === 'evade') defense = { type: 'evade' };
  let ex;
  try {
    ex = battle.attackRoll({ attackerId: pending.attackerId, targetId: pending.targetId, weaponUid: pending.weaponUid, targetPart: pending.targetPart, defense, thrown: Boolean(pending.thrown) });
  } catch (err) {
    // Откатываем возможные частичные изменения и закрываем окно.
    try { battle.restore(pending.snapshot); } catch { /* noop */ }
    ui.pendingAttack = null;
    closeModal({ force: true, silent: true });
    clearBoardMode();
    renderAll();
    toast(err.message || 'Атака невозможна.', 'danger');
    return;
  }
  // Снимок до атаки кладём в стек отмены. onClose у обменного окна не вызывается, поэтому сбрасываем pending вручную.
  pushUndoSnapshot(pending.snapshot);
  ui.pendingAttack = null;
  playSfx('dice');
  openExchangeSelect(ex, pending.holdBack);
}

// ─────────────────────────── Ремиз: защита цели в её ход ───────────────────────────
function maybeOpenRiposte() {
  if (!battle || ui.screen !== 'game' || battle.state.finished || ui.modal || ui.pendingAttack || battle.state.pendingExchange) return;
  const info = battle.riposteInfo();
  if (!info) return;
  if (ui.riposteShownId === info.id) return;
  ui.riposteShownId = info.id;
  openRiposteModal(info);
}

function openRiposteModal(info) {
  const attacker = battle.actor(info.attackerId);
  const target = battle.actor(info.targetId);
  if (!attacker || !target) return;
  const ctrl = controllerById(target.controller);
  const canReact = target.ap.current > 0;
  const options = info.options || [];
  let selected = 'none';
  if (canReact) {
    const firstParry = options.find((o) => o.type === 'parry');
    if (firstParry) selected = `parry:${firstParry.weaponUid}`;
    else if (options.some((o) => o.type === 'evade')) selected = 'evade';
  }
  const optionCards = canReact && options.length
    ? `${options.map((o) => {
        const value = o.type === 'parry' ? `parry:${o.weaponUid}` : o.type;
        return `<label class="defense-option${o.type === 'evade' ? ' defense-none' : ''}" data-defense-option="${esc(value)}">
          <input type="radio" name="riposte-choice" value="${esc(value)}" ${value === selected ? 'checked' : ''}>
          <span class="defense-option-body">
            <span class="do-head"><strong>${esc(o.name)}</strong><b>${o.skill}%</b></span>
            <span class="do-head" style="margin-top:4px"><small>${esc(o.note)}</small>${o.grade ? `<span class="chip chip--sm do-grade">${esc(o.gradeText)}</span>` : ''}</span>
          </span>
        </label>`;
      }).join('')}
      <label class="defense-option defense-none" data-defense-option="none">
        <input type="radio" name="riposte-choice" value="none" ${selected === 'none' ? 'checked' : ''}>
        <span class="defense-option-body">
          <span class="do-head"><strong>Принять удар</strong><b>0 ОД</b></span>
          <span class="do-head" style="margin-top:4px"><small>Не тратить ОД и не защищаться. Атакующий получает спецэффекты по разнице успехов.</small></span>
        </span>
      </label>`
    : '';
  const noApBlock = !canReact && target.luck > 0 && !battle.state.finished ? `
    <div class="no-ap-note">${icon('alert')}<div><strong>У ${esc(target.name)} не осталось Очков действий</strong>Реакция на Ремиз невозможна — удар придётся принять. Можно потратить Очко удачи на «Отчаянное усилие» (+1 ОД).</div></div>
    <div class="modal-foot-actions" style="justify-content:flex-start;margin-top:9px"><button class="btn btn-sm btn-gold" type="button" id="riposteLuckBtn">${icon('clover')} Потратить удачу · +1 ОД</button></div>` : '';
  const body = `
    <div class="duel-strip">
      <div class="duel-person"><img src="${attacker.art}" alt="" style="--sidec:var(--${attacker.side})"><div><strong>${esc(attacker.name)}</strong><small>проводит Ремиз · <b>${esc(info.incomingName || info.weaponName)}</b></small></div></div>
      <div class="duel-arrow">${icon('arrow-right')}<span>добивающая атака</span></div>
      <div class="duel-person is-right"><img src="${target.art}" alt="" style="--sidec:var(--${target.side})"><div><strong>${esc(target.name)}</strong><small>цель · <b>${esc(ctrl.name)}</b></small></div></div>
    </div>
    <div class="info-callout" style="margin-top:0">${icon('info')}<span><b>Ремиз</b> — отложенная добивающая атака малым оружием. ${esc(attacker.name)} атакует ${esc(target.name)} в его ход, прежде чем тот успеет объявить действие. ${esc(target.name)} может только защититься реакцией (парирование или уклонение, <b>1 ОД</b>) либо принять удар; после этого его ход заканчивается. Дистанция: ${Number(info.distance || 0).toFixed(2)} м.</span></div>
    ${canReact && options.length ? `<div class="defense-options" id="riposteOptions">${optionCards}</div>` : !canReact ? noApBlock : `<div class="no-ap-note">${icon('info')}<div><strong>Нет подходящей реакции</strong>У ${esc(target.name)} нет оружия, которым можно парировать эту атаку, а уклониться мешают захват или опутывание. Остаётся принять удар.</div></div><div class="defense-options" id="riposteOptions"><label class="defense-option defense-none"><input type="radio" name="riposte-choice" value="none" checked><span class="defense-option-body"><span class="do-head"><strong>Принять удар</strong><b>авто</b></span><span class="do-head" style="margin-top:4px"><small>Защита невозможна.</small></span></span></label></div>`}`;
  const footer = `
    <div class="modal-foot-note">Защитник: <b style="color:var(--gold-hi)">${esc(target.name)}</b><br>Управляет: ${esc(ctrl.name)} · ОД ${target.ap.current}/${target.ap.max}</div>
    <div class="modal-foot-actions"><button class="btn btn-gold" type="button" id="riposteConfirmBtn" data-autofocus>${icon('shield')} ${canReact && options.length ? 'Ответить на Ремиз' : 'Принять удар'}</button></div>`;
  modalOpen(shellHtml({
    eyebrow: 'Ремиз · реакция в чужой ход',
    title: 'Добивающая атака',
    subtitle: `${attacker.name} атакует ${target.name} в его ход. ${ctrl.name} выбирает реакцию.`,
    iconName: 'sword',
    body, footer, closable: false,
  }), { size: 'lg', kind: 'riposte', closable: false });
  const root = els.modalRoot;
  if (canReact && options.length) {
    $$('input[name="riposte-choice"]', root).forEach((inp) => {
      inp.addEventListener('change', () => { selected = inp.value; playSfx('tick'); });
    });
    $$('.defense-option', root).forEach((label) => {
      label.addEventListener('click', (e) => {
        if (e.target.closest('input')) return;
        const input = $('input', label);
        if (input) { input.checked = true; selected = input.value; playSfx('tick'); }
      });
    });
  }
  const luckBtn = $('#riposteLuckBtn', root);
  if (luckBtn) luckBtn.addEventListener('click', () => {
    try {
      battle.useLuckForAP(target.uid);
      playSfx('luck');
      toast(`${target.name} тратит Очко удачи: +1 ОД на защиту от Ремиза.`, 'gold', 'clover', 2600);
      closeModal({ force: true, silent: true });
      renderAll();
      const nextInfo = battle.riposteInfo();
      if (nextInfo) openRiposteModal(nextInfo);
    } catch (err) { toast(err.message, 'danger'); }
  });
  $('#riposteConfirmBtn', root).addEventListener('click', () => {
    let defense = { type: 'none' };
    if (canReact && options.length) {
      if (selected.startsWith('parry:')) defense = { type: 'parry', weaponUid: selected.slice(6) };
      else if (selected === 'evade') defense = { type: 'evade' };
    }
    try {
      const res = battle.resolveRiposte(defense);
      if (res && res.fizzled) {
        closeModal({ force: true, silent: true });
        ui.riposteShownId = null;
        renderAll();
        saveNow();
        toast(res.reason || 'Ремиз сорван — ход цели продолжается.', 'info', 'info', 3200);
        return;
      }
      playSfx('dice');
      openExchangeSelect(res, false);
    } catch (err) {
      toast(err.message || 'Не удалось ответить на Ремиз.', 'danger');
    }
  });
}

// ─────────────────────────── Обмен: броски и выбор эффектов ───────────────────────────
function tierClass(tier) {
  return tier === 'crit' ? 'crit' : tier === 'success' ? 'success' : tier === 'fumble' ? 'fumble' : 'fail';
}

function rollSummaryHtml(ex) {
  const attacker = battle.actor(ex.attackerId);
  const target = battle.actor(ex.targetId);
  const baseWeapon = attacker.weapons.find((w) => w.uid === (ex.baseWeaponUid ?? ex.weaponUid)) ?? attacker.weapons.find((w) => w.uid === ex.weaponUid);
  const attackLabel = ex.mode === 'weapon'
    ? `${ex.attackProfile?.name || baseWeapon?.name || 'оружие'} → ${target.weapons.find((w) => w.uid === ex.targetWeaponUid)?.name || 'оружие'}`
    : (ex.attackProfile?.name || baseWeapon?.name || 'оружие');
  const a = ex.attackerCheck;
  const d = ex.defenderCheck;
  const winner = ex.diff.winner;
  const chips = [];
  if (ex.over100Penalty > 0) chips.push(`<span class="chip chip--sm chip--gold">Навык >100%: оба навыка снижены на ${ex.over100Penalty}</span>`);
  if (ex.aimUsed) chips.push('<span class="chip chip--sm chip--steel">Прицеливание учтено: +1 ступень</span>');
  if (ex.band === 'far') chips.push('<span class="chip chip--sm chip--gold">Дальняя дистанция: урон вдвое</span>');
  if (ex.kind === 'closingCounter') chips.push('<span class="chip chip--sm chip--steel">Атака на сближении: без траты ОД · при любом исходе сближающийся подходит вплотную</span>');
  if (ex.mode === 'haft') chips.push('<span class="chip chip--sm chip--gold">Тесный бой: удар древком 1d3+1, без особых эффектов оружия</span>');
  if (ex.surpriseBonus) chips.push('<span class="chip chip--sm chip--gold">Внезапность: +1 спецэффект к первой успешной атаке</span>');
  if (ex.attackerCheck.grade && ex.attackerCheck.grade !== 0) chips.push(`<span class="chip chip--sm">${esc(gradeLabel(ex.attackerCheck.grade))}</span>`);
  const sideHtml = (actor, label, check, whoText, isAttacker) => {
    const tl = check.auto ? 'auto' : tierClass(check.tier);
    const labelTier = check.tier === 'crit' ? 'tier-crit' : check.tier === 'success' ? 'tier-success' : check.tier === 'fumble' ? 'tier-fumble' : 'tier-fail';
    const isWinner = (winner === 'attacker' && isAttacker) || (winner === 'defender' && !isAttacker);
    return `<div class="roll-side${isWinner ? ' is-winner' : ''}" style="--sidec:var(--${actor.side})">
      <span class="roll-role">${label}</span>
      <span class="roll-who">${esc(whoText)}</span>
      <div class="roll-mid"><div class="die-tile die-tile--${tl} is-rolling"><span class="die-value">${check.auto ? '—' : check.roll}</span></div></div>
      <div class="roll-skill">${check.auto ? 'Без броска' : `цель <b>${check.skill}%</b>${check.baseSkill !== check.skill ? ` (база ${check.baseSkill}%)` : ''}`}</div>
      <span class="roll-tier ${labelTier}">${esc(check.auto ? 'Автопровал' : check.tierLabel)}</span>
    </div>`;
  };
  return `<div class="exchange-summary">
    ${sideHtml(attacker, 'Атака', a, `${attacker.name} · ${attackLabel}`, true)}
    <div class="roll-vs"><b>${ex.diff.effects ? `+${ex.diff.effects}` : '0'}</b><small>${ex.diff.effects === 1 ? 'эффект' : 'эффектов'}</small></div>
    ${sideHtml(target, 'Защита', d, `${target.name} · ${ex.defense.name}`, false)}
    ${chips.length ? `<div class="roll-extra">${chips.join('')}</div>` : ''}
  </div>`;
}

function outcomeBannerHtml(ex) {
  const attacker = battle.actor(ex.attackerId);
  const target = battle.actor(ex.targetId);
  const w = ex.diff.winner;
  if (ex.kind === 'closingCounter') {
    if (w === 'attacker') {
      return `<div class="outcome-banner">
        <div class="outcome-icon">${icon('sword')}</div>
        <div class="outcome-text"><strong>${esc(attacker.name)} встречает ${esc(target.name)} ударом</strong><span>Встречный бросок Боевого стиля против Уклонения сближающегося выигран. Атака попадает; ${esc(target.name)} всё равно завершит сближение, если останется в строю.</span></div>
        <div class="outcome-count"><b>${ex.diff.effects}</b>спецэффект${ex.diff.effects === 1 ? '' : 'а/ов'}</div>
      </div>`;
    }
    return `<div class="outcome-banner is-none">
      <div class="outcome-icon">${icon('move')}</div>
      <div class="outcome-text"><strong>${esc(target.name)} проходит на сближение</strong><span>${esc(attacker.name)} не переиграл Уклонение сближающегося. Удар не нанесён; ${esc(target.name)} всё равно подходит вплотную и получает выгоду короткого оружия.</span></div>
    </div>`;
  }
  if (w === 'attacker') {
    return `<div class="outcome-banner">
      <div class="outcome-icon">${icon('sword')}</div>
      <div class="outcome-text"><strong>${esc(attacker.name)} получает преимущество</strong><span>${ex.attackerCheck.tier === 'crit' ? 'Критический успех' : 'Успешная атака'}${ex.defenderCheck.auto ? ' против незащищавшейся цели' : ` против «${esc(ex.defenderCheck.tierLabel)}»`}. Разница уровней успеха: ${ex.diff.diff}.</span></div>
      <div class="outcome-count"><b>${ex.diff.effects}</b>спецэффект${ex.diff.effects === 1 ? '' : 'а/ов'}</div>
    </div>`;
  }
  if (w === 'defender') {
    const evadeNote = ex.defense.type === 'evade'
      ? ' Атака полностью избегнута: уклонение не наносит урона.'
      : ex.attackerSuccess ? ' Атака всё ещё может попасть — но защитник способен ослабить удар.' : ' Атака не достигла цели.';
    return `<div class="outcome-banner is-defender">
      <div class="outcome-icon">${icon('shield')}</div>
      <div class="outcome-text"><strong>${esc(target.name)} перехватывает инициативу</strong><span>${esc(ex.defense.name)}: ${esc(ex.defenderCheck.tierLabel)} против «${esc(ex.attackerCheck.tierLabel)}». Разница уровней: ${ex.diff.diff}.${evadeNote}</span></div>
      <div class="outcome-count"><b>${ex.diff.effects}</b>спецэффект${ex.diff.effects === 1 ? '' : 'а/ов'}</div>
    </div>`;
  }
  let why = 'Оба бойца показали одинаковый уровень успеха — преимущества нет.';
  if (ex.attackerCheck.tier === 'fail' || ex.attackerCheck.tier === 'fumble') why = 'Атакующий не добился успеха. Если защита тоже не лучше, обмен заканчивается без последствий.';
  else if (ex.defenderCheck.tier === 'fail' || ex.defenderCheck.tier === 'fumble') why = 'Защита провалена, но разницы уровней недостаточно для спецэффекта.';
  else why = 'Уровни успеха равны — преимущества нет.';
  if (ex.evaded) why = 'Уклонение удалось: защитник уходит с линии удара, урон полностью избегнут, и он оказывается лежащим.';
  return `<div class="outcome-banner is-none">
    <div class="outcome-icon">${icon('shield')}</div>
    <div class="outcome-text"><strong>${ex.evaded ? 'Атака избегнута' : 'Обмен без преимущества'}</strong><span>${why}${ex.attackerSuccess && !ex.evaded ? ' Успешная атака всё равно наносит урон.' : ''}</span></div>
  </div>`;
}

function firstSentence(text) {
  const s = String(text || '').split('. ')[0];
  const out = s.endsWith('.') ? s : `${s}.`;
  return out.length > 132 ? `${out.slice(0, 129).trim()}…` : out;
}

function effectCardHtml(opt) {
  const badges = [];
  if (opt.stackable && opt.maxCount > 1) badges.push(`можно ×${opt.maxCount}`);
  if (opt.needsCheck) badges.push('встречный бросок');
  if (opt.onWound) badges.push('при ранении');
  if (opt.special) badges.push('особый');
  if (opt.group === 'defense') badges.push('защитный');
  let controls = '';
  if (opt.id === 'chooseLocation' && opt.enabled) {
    controls = `<div class="effect-controls"><select class="select" data-location-for="${opt.id}" aria-label="Локация попадания" disabled><option value="">Выберите локацию…</option>${(opt.locations || []).map((l) => `<option value="${esc(l.key)}">${esc(l.name)}</option>`).join('')}</select></div>`;
  } else if (opt.params?.length && opt.enabled) {
    controls = `<div class="effect-controls effect-params">${opt.params.map((p) => `<label class="effect-param"><span>${esc(p.label)}</span><select class="select" data-param-for="${opt.id}" data-param-key="${esc(p.key)}">${p.options.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</select></label>`).join('')}</div>`;
  } else if (opt.stackable && opt.maxCount > 1 && opt.enabled) {
    const hint = opt.id === 'rapidReload' ? 'сократить перезарядку' : opt.id === 'aimedShot' ? 'сместить точку попадания' : 'заменить кости максимумом';
    controls = `<div class="effect-controls"><div class="effect-stack"><button type="button" data-step="-1" data-step-id="${opt.id}" aria-label="Меньше раз" disabled>${icon('minus')}</button><span data-count-for="${opt.id}">1</span><button type="button" data-step="1" data-step-id="${opt.id}" aria-label="Больше раз" disabled>${icon('plus')}</button></div><span class="effect-badge">${hint}</span></div>`;
  }
  return `<div class="effect-card${opt.enabled ? '' : ' is-disabled'}" data-effect-card="${opt.id}">
    <input type="checkbox" data-effect-check="${opt.id}" ${opt.enabled ? '' : 'disabled'} aria-label="${esc(opt.name)}" tabindex="${opt.enabled ? '0' : '-1'}">
    <span class="effect-check" aria-hidden="true"></span>
    <span class="effect-name">${esc(opt.name)}</span>
    <span class="effect-badge-row">${badges.map((b) => `<span class="effect-badge">${esc(b)}</span>`).join('')}</span>
    ${opt.enabled ? `<span class="effect-excerpt">${esc(firstSentence(opt.desc))}</span>` : `<span class="effect-reason">${esc(opt.reason || 'Недоступно')}</span>`}
    ${controls}
  </div>`;
}

function effectDetailHtml(opt, fallbackTitle, fallbackText, sideName, showTip = true) {
  if (!opt) {
    return `<div class="effect-detail-kicker">${icon('sparkle')} Подсказка</div><h4>${esc(fallbackTitle)}</h4><p>${esc(fallbackText)}</p>${showTip ? '<div class="effect-detail-tip">Наведите курсор на карточку эффекта, чтобы прочитать полное описание и условие.</div>' : ''}`;
  }
  const meta = [];
  if (opt.needsCheck) meta.push('требует встречного броска');
  if (opt.onWound) meta.push('срабатывает только при ранении');
  if (opt.stackable && opt.maxCount > 1) meta.push(`можно взять до ${opt.maxCount} раз`);
  return `<div class="effect-detail-kicker">${icon(opt.group === 'defense' ? 'shield' : 'sword')} ${esc(sideName)}</div><h4>${esc(opt.name)}</h4><p>${esc(opt.desc)}</p>${opt.enabled ? (meta.length ? `<div class="effect-detail-tip">${esc(meta.join(' · '))}</div>` : '') : `<div class="effect-detail-tip" style="color:#df9a8d">Недоступно: ${esc(opt.reason)}</div>`}`;
}

function openExchangeSelect(ex, holdBack) {
  if (!ex || battle.state.pendingExchange?.id !== ex.id) {
    toast('Обмен ударами уже завершён или устарел.', 'danger');
    return;
  }
  const options = battle.getEffectOptions(ex);
  const winnerSide = options.winner;
  const limit = winnerSide ? options.counts[winnerSide] : 0;
  const sideName = winnerSide === 'attacker' ? 'Атакующий' : winnerSide === 'defender' ? 'Защитник' : 'Обмен';
  const winnerName = options.winnerName || 'нет преимущества';
  const sideOptions = winnerSide ? options[winnerSide] : [];
  const byId = Object.fromEntries(sideOptions.map((o) => [o.id, o]));
  const selected = new Map();
  const attacker = battle.actor(ex.attackerId);
  const target = battle.actor(ex.targetId);
  const cardsHtml = sideOptions.length
    ? sideOptions.map(effectCardHtml).join('')
    : `<div class="effect-empty">${winnerSide ? 'Разница уровней успеха не даёт спецэффектов.' : ex.evaded ? 'Уклонение удалось: урон полностью избегут, а защитник окажется лежащим.' : 'Уровни успеха равны или преимущество недостаточно мало для спецэффекта.'}${ex.attackerSuccess && !ex.evaded ? '<br>Атака успешна — сейчас будет брошен урон.' : ''}</div>`;
  const fallbackTitle = winnerSide ? winnerName : 'Без спецэффектов';
  const fallbackText = winnerSide
    ? (limit > 0 ? `Доступно спецэффектов: ${limit}. Отметьте нужные — можно выбрать меньше. Условия и полное описание появляются здесь.` : 'Разница уровней успеха не даёт спецэффектов. Можно переходить к броску урона.')
    : 'Ни один боец не получил преимущества, достаточного для спецэффекта.';
  const body = `
    ${rollSummaryHtml(ex)}
    ${outcomeBannerHtml(ex)}
    <div class="effects-head"><h3>${winnerSide ? `Спецэффекты · ${esc(sideName)}: ${esc(winnerName)}` : 'Спецэффекты'}</h3><span>Выбрано <b id="effectCount" style="color:var(--gold-hi)">0</b> из ${limit}</span></div>
    <div class="effect-workbench">
      <div class="effect-list" id="effectList">${cardsHtml}</div>
      <aside class="effect-detail" id="effectDetail">${effectDetailHtml(null, winnerSide ? winnerName : fallbackTitle, fallbackText, sideName, sideOptions.length > 0)}</aside>
    </div>`;
  const footer = `
    <div class="modal-foot-note">Выбранные эффекты применяются до броска урона.<br>${winnerSide ? `Победитель обмена — <b style="color:var(--gold-hi)">${esc(winnerName)}</b>.` : 'Преимущества нет — эффекты недоступны.'}</div>
    <div class="modal-foot-actions">
      <button class="btn btn-gold" type="button" id="exchangeApplyBtn" data-autofocus>${icon('d20')} Разрешить обмен</button>
    </div>`;
  const exchangeTitle = ex.kind === 'riposte' ? 'Ремиз: добивающая атака' : ex.kind === 'closingCounter' ? 'Атака на сближении' : winnerSide === 'defender' ? 'Защитник перехватил ход' : 'Обмен ударами';
  modalOpen(shellHtml({ eyebrow: `Раунд ${battle.state.round} · Цикл ${battle.state.cycle}`, title: exchangeTitle, subtitle: `${attacker.name} → ${target.name}`, iconName: 'd20', body, footer, closable: false }), { size: 'lg', kind: 'exchangeSelect', closable: false });
  const root = els.modalRoot;
  const list = $('#effectList', root);
  const detail = $('#effectDetail', root);
  const applyBtn = $('#exchangeApplyBtn', root);
  const countEl = $('#effectCount', root);
  let lastDetailId = null;
  const totalSelected = () => [...selected.values()].reduce((sum, v) => sum + v.count, 0);

  const refresh = () => {
    const total = totalSelected();
    $$('.effect-card', list).forEach((card) => {
      const id = card.dataset.effectCard;
      const opt = byId[id];
      const sel = selected.get(id);
      card.classList.toggle('is-selected', Boolean(sel));
      card.classList.toggle('is-locked', !sel && total >= limit);
      const inp = $('input[type="checkbox"]', card);
      if (inp) inp.checked = Boolean(sel);
      const locSel = $('[data-location-for]', card);
      if (locSel) {
        locSel.disabled = !sel || total === 0;
        locSel.value = sel?.location || '';
      }
      const cnt = $('[data-count-for]', card);
      if (cnt) cnt.textContent = sel?.count || 1;
      $$('[data-step]', card).forEach((btn) => {
        if (!sel) { btn.disabled = true; return; }
        const dir = Number(btn.dataset.step);
        const other = total - sel.count;
        const maxHere = Math.min(opt?.maxCount ?? 1, Math.max(1, limit - other));
        if (dir > 0) btn.disabled = sel.count >= maxHere;
        else btn.disabled = sel.count <= 1;
      });
    });
    if (countEl) countEl.textContent = String(total);
    applyBtn.innerHTML = total > 0
      ? `${icon('d20')} Применить эффекты (${total}/${limit})`
      : `${icon('d20')} ${limit > 0 ? 'Без спецэффектов — разрешить обмен' : 'Разрешить обмен'}`;
  };

  const showDetail = (opt) => {
    if (!opt) return;
    const html = effectDetailHtml(opt, fallbackTitle, fallbackText, sideName);
    if (detail.dataset.effectId === opt.id) return;
    detail.dataset.effectId = opt.id;
    detail.innerHTML = html;
  };

  const toggle = (card) => {
    const id = card.dataset.effectCard;
    const opt = byId[id];
    if (!opt || !opt.enabled) return;
    const sel = selected.get(id);
    if (sel) {
      selected.delete(id);
      playSfx('tick');
      refresh();
      return;
    }
    if (totalSelected() >= limit) {
      toast(`Можно выбрать не более ${limit} спецэффект(ов). Сначала снимите выбор или уменьшите «Максимальный урон».`, 'info', 'info', 3000);
      return;
    }
    selected.set(id, { count: 1, location: '' });
    lastDetailId = id;
    showDetail(opt);
    playSfx('select');
    refresh();
  };

  if (sideOptions.length) {
    list.addEventListener('click', (e) => {
      if (e.target.matches('input[type="checkbox"]')) {
        // Клик с клавиатуры по скрытому чекбоксу: ведём состояние сами, без нативного переключения.
        e.preventDefault();
        const kbCard = e.target.closest('.effect-card');
        if (kbCard) toggle(kbCard);
        return;
      }
      if (e.target.closest('button, select')) return;
      const card = e.target.closest('.effect-card');
      if (!card) return;
      toggle(card);
    });
    list.addEventListener('keydown', (e) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      if (e.target.matches('input[type="checkbox"]')) return; // обработает click от клавиатуры
      const card = e.target.closest('.effect-card');
      if (!card || e.target.closest('select, button')) return;
      e.preventDefault();
      toggle(card);
    });
    list.addEventListener('mouseover', (e) => {
      const card = e.target.closest('.effect-card');
      if (!card) return;
      const opt = byId[card.dataset.effectCard];
      if (opt) showDetail(opt);
    });
    list.addEventListener('focusin', (e) => {
      const card = e.target.closest('.effect-card');
      if (!card) return;
      const opt = byId[card.dataset.effectCard];
      if (opt) showDetail(opt);
    });
    list.addEventListener('change', (e) => {
      const locSel = e.target.closest('[data-location-for]');
      if (!locSel) return;
      const id = locSel.dataset.locationFor;
      const sel = selected.get(id);
      if (sel) { sel.location = locSel.value; playSfx('tick'); }
    });
    list.addEventListener('click', (e) => {
      const stepBtn = e.target.closest('[data-step]');
      if (stepBtn) {
        e.stopPropagation();
        const id = stepBtn.dataset.stepId;
        const sel = selected.get(id);
        const opt = byId[id];
        if (!sel || !opt) return;
        const delta = Number(stepBtn.dataset.step);
        const total = totalSelected();
        const other = total - sel.count;
        const maxHere = Math.min(opt.maxCount ?? 1, Math.max(1, limit - other));
        const next = Math.max(1, Math.min(maxHere, sel.count + delta));
        if (next !== sel.count) { sel.count = next; playSfx('tick'); refresh(); }
        else if (delta > 0) toast(opt.id === 'maxDamage' ? 'Больше костей усилить нельзя: не хватает спецэффектов или костей урона.' : 'Больше раз применить этот эффект нельзя: не хватает спецэффектов или доступных применений.', 'info', 'info', 2500);
        return;
      }
      const locSel = e.target.closest('[data-location-for]');
      if (locSel) e.stopPropagation();
    });
  }

  applyBtn.addEventListener('click', () => {
    const choices = { attacker: [], defender: [] };
    for (const [id, sel] of selected) {
      const opt = byId[id];
      if (!opt) continue;
      const item = { id };
      if (opt.stackable && opt.maxCount > 1) item.count = sel.count;
      if (id === 'chooseLocation') {
        if (!sel.location) {
          toast('Для «Выбора локации» укажите локацию попадания.', 'danger', 'target');
          $('[data-location-for]', list)?.focus();
          return;
        }
        item.location = sel.location;
      }
      if (opt.params?.length) {
        for (const p of opt.params) {
          const selEl = $(`[data-param-for="${id}"][data-param-key="${p.key}"]`, list);
          const value = selEl?.value;
          if (!value) {
            toast(`Для «${opt.name}» выберите параметр: ${p.label}.`, 'danger', 'target');
            return;
          }
          item[p.key] = value;
        }
      }
      choices[winnerSide].push(item);
    }
    applyBtn.disabled = true;
    const ok = finalizeExchange(ex, choices, holdBack);
    if (!ok) applyBtn.disabled = false;
  });
  refresh();
}

function finalizeExchange(ex, choices, holdBack) {
  let result;
  try {
    result = battle.applyExchange(ex.id, { ...choices, holdBack });
  } catch (err) {
    console.error(err);
    toast(err.message || 'Не удалось разрешить обмен.', 'danger');
    return false;
  }
  const normalized = { attacker: result.chosenAttacker || [], defender: result.chosenDefender || [] };
  // Звук по итогу.
  if (result.hpDamage > 0) playSfx(result.wound?.heavy || result.targetOut ? 'crit' : 'hit');
  else if (result.weaponDamage?.broken) playSfx('crit');
  else if (result.weaponDamage) playSfx('block');
  else if (result.chosenDefender.some((e) => e.id === 'enhancedParry') || (ex.defense.type === 'parry' && ex.defenderSuccess)) playSfx('block');
  else playSfx('miss');
  clearBoardMode();
  renderAll();
  saveNow();
  openResultModal(result, ex, normalized);
  return true;
}

function resultRollsHtml(ex) {
  const attacker = battle.actor(ex.attackerId);
  const target = battle.actor(ex.targetId);
  const a = ex.attackerCheck;
  const d = ex.defenderCheck;
  const bits = [];
  const rollBit = (label, name, check, autoLabel = false) => {
    if (check.auto) return `<span class="result-mini-roll">${esc(label)} · ${esc(name)}: <b>—</b> · автопровал</span>`;
    return `<span class="result-mini-roll">${esc(label)} · ${esc(name)}: <b>${check.roll}</b> / ${check.skill}% · ${esc(check.tierLabel)}</span>`;
  };
  bits.push(rollBit('Атака', attacker.name, a));
  if (d.auto) bits.push(`<span class="result-mini-roll">Защита · ${esc(target.name)}: <b>—</b> · не защищается</span>`);
  else bits.push(rollBit('Защита', `${target.name} (${ex.defense.name})`, d));
  if (ex.over100Penalty > 0) bits.push(`<span class="result-mini-roll">Навык >100%: оба снижены на ${ex.over100Penalty}</span>`);
  return bits.join('');
}

function damageBreakdownHtml(result, ex) {
  const d = result.damage;
  if (!d || d.toWeapon) return '';
  const rows = [];
  rows.push(`<div class="dmg-row"><span>Урон оружия и модификатор</span><b>${d.raw}</b></div>`);
  let prev = d.raw;
  if (d.afterHoldBack !== prev) {
    rows.push(`<div class="dmg-row is-minus"><span>Сдержанный удар (÷2)</span><b>${d.afterHoldBack}</b></div>`);
    prev = d.afterHoldBack;
  }
  if (d.afterRange !== prev) {
    rows.push(`<div class="dmg-row is-minus"><span>Дальняя дистанция (÷2)</span><b>${d.afterRange}</b></div>`);
    prev = d.afterRange;
  }
  if (d.afterParry !== prev) {
    rows.push(`<div class="dmg-row is-minus"><span>Парирование защитника</span><b>${d.afterParry}</b></div>`);
    prev = d.afterParry;
  }
  if (d.afterGuard !== prev) {
    rows.push(`<div class="dmg-row is-minus"><span>Пассивный блок</span><b>${d.afterGuard}</b></div>`);
    prev = d.afterGuard;
  }
  if (d.afterCover != null && d.afterCover !== prev) {
    rows.push(`<div class="dmg-row is-minus"><span>Укрытие</span><b>${d.afterCover}</b></div>`);
    prev = d.afterCover;
  }
  if (d.sunder) {
    rows.push(`<div class="dmg-row"><span>Раскалывание: AP ${d.sunder.before} → ${d.sunder.after}</span><b>−${d.armorAbsorbed}</b></div>`);
  } else if (d.armorAbsorbed > 0) {
    rows.push(`<div class="dmg-row is-minus"><span>Броня локации</span><b>−${d.armorAbsorbed}</b></div>`);
  }
  if (!d.sunder && d.armorAbsorbed === 0 && result.hpDamage > 0) {
    rows.push(`<div class="dmg-row"><span>Броня</span><b>не поглотила урон</b></div>`);
  }
  rows.push(`<div class="dmg-row is-total"><span>${result.hpDamage > 0 ? 'Прошло в Очки здоровья' : 'Удар не пробил защиту'}</span><b>${result.hpDamage > 0 ? `−${result.hpDamage}` : '0'}</b></div>`);
  return rows.join('');
}

function openResultModal(result, ex, choices) {
  const attacker = battle.actor(ex.attackerId);
  const target = battle.actor(result.targetId ?? ex.targetId) ?? battle.actor(ex.targetId);
  const baseWeapon = attacker.weapons.find((w) => w.uid === (ex.baseWeaponUid ?? ex.weaponUid)) ?? attacker.weapons.find((w) => w.uid === ex.weaponUid);
  const weaponLabel = ex.mode === 'weapon'
    ? `${ex.attackProfile?.name || baseWeapon?.name || 'оружие'} → ${target.weapons.find((w) => w.uid === ex.targetWeaponUid)?.name || 'оружие'}`
    : (ex.attackProfile?.name || baseWeapon?.name || 'оружие');
  const down = Boolean(result.targetOut || result.attackerOut || result.outcome?.includes('погибает'));
  const hit = result.hpDamage > 0;
  const heroClass = down ? 'is-down' : hit || result.weaponDamage ? '' : 'is-defended';
  const heroIcon = down ? 'skull' : hit || result.weaponDamage ? 'sword' : 'shield';
  const effectsAll = [...(result.chosenAttacker || []), ...(result.chosenDefender || [])];
  const effectChips = effectsAll.length
    ? `<div class="result-effects">${effectsAll.map((e) => `<span class="result-effect-tag${['bleed', 'stun', 'push'].includes(e.id) ? ' result-effect-tag--status' : ''}">${esc(e.name || e.id)}${e.count > 1 ? ` ×${e.count}` : ''}${e.location ? `: ${esc(target.locations?.find((l) => l.key === e.location)?.name || e.location)}` : ''}</span>`).join('')}</div>`
    : '';

  // Левая колонка: броски, эффекты, урон по оружию/случайные травмы.
  const left = [];
  left.push(`<div class="result-block"><div class="result-block-head"><span>Броски обмена</span><span class="muted" style="font-size:9.5px">${esc(ex.defense.name)}</span></div><div class="result-mini-rolls">${resultRollsHtml(ex)}</div>${effectChips}</div>`);
  if (result.weaponDamage) {
    const wd = result.weaponDamage;
    const wdTitle = wd.side === 'target' ? 'Удар по оружию цели' : wd.side === 'attacker' ? 'Оружие цели повреждено' : 'Оружие атакующего повреждено';
    left.push(`<div class="result-block">
      <div class="result-block-head"><span>${wdTitle}</span><b>${esc(wd.weaponName)}</b></div>
      <div class="dmg-table">
        <div class="dmg-row"><span>Урон по предмету</span><b>${wd.raw}</b></div>
        <div class="dmg-row"><span>Прочность оружия</span><b>${wd.beforeHp} → ${wd.afterHp} ОЗ</b></div>
        <div class="dmg-row is-total"><span>${wd.broken ? 'Оружие сломано' : 'Оружие выдержало удар'}</span><b>${wd.broken ? '×' : '−' + wd.applied}</b></div>
      </div>
      ${wd.broken ? `<div class="wound-banner" style="margin-top:7px"><span>${icon('alert')}</span><div><strong>Предмет сломан</strong>Пока оружие или щит не починен, использовать его нельзя.</div></div>` : ''}
    </div>`);
  }
  if (result.selfDamage && result.selfDamage.damage > 0) {
    const sd = result.selfDamage;
    left.push(`<div class="result-block">
      <div class="result-block-head"><span>Случайная травма</span><b>${esc(sd.locName || '—')}</b></div>
      <div class="dmg-table">
        <div class="dmg-row"><span>Урон по себе</span><b class="blood">−${sd.damage}</b></div>
        <div class="dmg-row"><span>Очки здоровья локации</span><b>${sd.hpBefore} → ${sd.hpAfter}</b></div>
        <div class="dmg-row is-total"><span>${sd.dead ? 'Боец погиб' : sd.heavy ? 'Тяжёлое ранение' : sd.serious ? 'Серьёзное ранение' : 'Лёгкое ранение'}</span><b>${esc(woundLabel(sd.woundAfter || 'light'))}</b></div>
      </div>
    </div>`);
  }
  if (result.notes?.length) {
    left.push(`<div class="result-block"><div class="result-block-head"><span>Заметки обмена</span></div><div class="dmg-table">${result.notes.map((n) => `<div class="dmg-row"><span style="flex:1">${esc(n)}</span></div>`).join('')}</div></div>`);
  }
  const stateNotes = [];
  if (result.entangled) stateNotes.push('Опутывание: поражённая локация обездвижена или скована, цель может освободиться действием «Вырваться».');
  if (result.grappled) stateNotes.push('Захват: цель скована, все её проверки навыков на ступень сложнее; вы можете бесплатно отпустить захват.');
  if (result.distanceChange) {
    const by = battle.actor(result.distanceChange.by);
    stateNotes.push(`${result.distanceChange.mode === 'close' ? 'Сближение' : 'Дистанция открыта'}: ${by?.name || 'боец'} перемещается на ${Number(result.distanceChange.distance).toFixed(2)} м от противника.`);
  }
  if (result.withdrew) stateNotes.push('Защитник автоматически отходит вне досягаемости нападающего.');
  if (stateNotes.length) {
    left.push(`<div class="result-block"><div class="result-block-head"><span>Положение после удара</span></div><div class="dmg-table">${stateNotes.map((n) => `<div class="dmg-row"><span style="flex:1">${esc(n)}</span></div>`).join('')}</div></div>`);
  }

  // Правая колонка: удар и ранение.
  const right = [];
  if (result.damage && !result.damage.toWeapon && result.hitLocation) {
    const h = result.hitLocation;
    const d = result.damage;
    const locMeta = target.locations.find((l) => l.key === h.key);
    const dmgBlock = `<div class="result-block">
      <div class="loc-hit">
        <span class="loc-hit-mark">${h.chosen ? icon('target') : (h.roll ?? '?')}</span>
        <div class="loc-hit-info"><strong>${esc(h.name)}</strong><small>${h.chosen ? 'локация выбрана спецэффектом' : `случайная локация · d20 = ${h.roll}`}${locMeta?.type === 'vital' ? ' · жизненно важная' : ''}</small></div>
        <div style="margin-left:auto;text-align:right"><div class="muted" style="font-size:10px">Урон</div><div class="serif" style="font-size:25px;line-height:1;color:var(--gold-hi)">${result.hpDamage > 0 ? `−${result.hpDamage}` : '0'}</div></div>
      </div>
      <div class="dmg-formula">${esc(result.rawDamage?.text || d.text || '')}</div>
      <div class="dmg-table">${damageBreakdownHtml(result, ex)}</div>
    </div>`;
    right.push(dmgBlock);

    const w = result.wound;
    if (w) {
      if (w.dead) {
        right.push(`<div class="wound-banner"><span>${icon('skull')}</span><div><strong>Смертельное ранение: ${esc(w.locName || locMeta?.name || '')}</strong>${w.damage > 0 ? `Нанесено ${w.damage} урона; ` : ''}${target.name} погибает.</div></div>`);
      } else if (w.heavy) {
        right.push(`<div class="wound-banner"><span>${icon('alert')}</span><div><strong>Тяжёлое ранение: ${esc(w.locName || locMeta?.name || '')}</strong>Боец недееспособен и падает.${w.unconscious ? ' Он без сознания.' : ''}${target.conditions.dying ? ' Кровопотеря: без Первой помощи наступит смерть.' : ''}</div></div>`);
      } else if (w.serious) {
        right.push(`<div class="wound-banner"><span>${icon('drop')}</span><div><strong>Серьёзное ранение: ${esc(w.locName || locMeta?.name || '')}</strong>ОЗ локации: ${w.hpBefore} → ${w.hpAfter}.${w.disabledLimb ? ' Конечность не действует.' : ''}${w.unconscious ? ' Боец без сознания.' : ''}${w.struckProne ? ' Боец падает.' : ''}${!target.conditions.dead && !target.conditions.unconscious ? ` Атаковать нельзя ещё ${target.conditions.blockAttackTurns} ход(ов).` : ''}</div></div>`);
      } else if (w.damage > 0) {
        right.push(`<div class="wound-banner wound-banner--light"><span>${icon('heart')}</span><div><strong>Лёгкое ранение: ${esc(w.locName || locMeta?.name || '')}</strong>ОЗ локации: ${w.hpBefore} → ${w.hpAfter}. Боец может продолжать бой без штрафов.</div></div>`);
      }
    }
    if (result.pushed > 0) right.push(`<div class="wound-banner wound-banner--light"><span>${icon('move')}</span><div><strong>Толчок</strong>${esc(target.name)} отброшен на ${result.pushed} м${result.knockback?.fell ? ' и падает' : ''}.</div></div>`);
  } else if (result.chosenAttacker?.some((e) => e.id === 'surrender') || result.chosenDefender?.some((e) => e.id === 'surrender')) {
    // Сдача уже отражена в исходе; отдельный блок не нужен.
  }
  if (!right.length) {
    const msg = result.outcome || 'Обмен завершён.';
    right.push(`<div class="result-block"><div class="result-block-head"><span>Удар не нанесён</span></div><p class="blurb" style="margin:0">${esc(msg)}${result.chosenAttacker?.some((e) => e.id === 'press') ? ' Натиск и другие эффекты без урона всё равно применены.' : ''}</p></div>`);
  }
  if (result.through) {
    const th = result.through;
    right.push(`<div class="wound-banner"><span>${icon('arrow-right')}</span><div><strong>Сквозное пробитие: ${esc(th.targetName || 'вторая цель')}</strong>Локация «${esc(th.locName || th.loc)}»: половина прошедшего урона ${th.half} − броня ${th.armor} → <b>${th.hpDamage > 0 ? `−${th.hpDamage} ОЗ` : 'урон поглощён'}</b>. Особые эффекты на вторую цель не переносятся.</div></div>`);
  }

  const body = `
    <div class="result-hero ${heroClass}">
      <div class="result-icon">${icon(heroIcon)}</div>
      <div class="result-title"><strong>${esc(result.outcome || 'Обмен завершён')}</strong><span>${esc(attacker.name)} → ${esc(target.name)} · ${esc(weaponLabel)} · ${esc(ex.defense.name)}</span></div>
    </div>
    <div class="result-grid">
      <div class="result-col">${left.join('')}</div>
      <div class="result-col">${right.join('')}</div>
    </div>`;
  const footer = `
    <div class="modal-foot-note">${result.finished ? 'Бой завершён. Итоги ждут вас.' : 'Обмен завершён. После возврата к бою его можно отменить кнопкой «Отменить».'}</div>
    <div class="modal-foot-actions"><button class="btn btn-gold" type="button" id="resultContinueBtn" data-autofocus>${icon(result.finished ? 'trophy' : result.flurryPending ? 'sparkle' : 'sword')} ${result.finished ? 'К итогам боя' : result.flurryPending ? 'К Шквалу' : 'К бою'}</button></div>`;
  modalOpen(shellHtml({ eyebrow: 'Разрешение обмена', title: result.finished ? 'Схватка окончена' : 'Результат удара', subtitle: '', iconName: 'd20', body, footer, closable: false }), { size: 'lg', kind: 'result', closable: false });
  $('#resultContinueBtn', els.modalRoot).addEventListener('click', () => {
    closeModal({ force: true, silent: true });
    clearBoardMode();
    if (battle.state.finished) openVictoryModal();
    else renderAll();
  });
}

// ─────────────────────────── Дополнительные действия ───────────────────────────
function openGuardModal(actorId) {
  const actor = battle.actor(actorId);
  if (!actor) return;
  if (battle.state.activeActor !== actorId) { toast('Стойку можно менять только в свой ход.', 'info'); return; }
  const options = battle.guardOptions(actorId);
  if (!options.length) { toast('Нет оружия, доступного для пассивного блока.', 'info'); return; }
  let selectedWeapon = options.find((g) => g.weaponUid === actor.guard?.weaponUid)?.weaponUid || options[0].weaponUid;
  let selectedPreset = actor.guard?.presetId || options[0].presets[0].id;
  const body = `
    <div class="info-callout" style="margin-top:0">${icon('shieldHalf')}<span>Пассивный блок — свободное действие в свой ход: ОД не тратится, ход не заканчивается. Щит прикрывает несколько локаций, обычное оружие ближнего боя — одну выбранную локацию; урон по ним снижается как при парировании оружием этого размера. Присев за щитом, можно удвоить число прикрытых локаций. Активное парирование этим же оружием или удар им снимут стойку.</span></div>
    <div class="stack" id="guardChoices" style="display:flex;flex-direction:column;gap:7px;margin-top:11px">
      ${options.map((g) => `<div class="guard-choice" data-guard-weapon="${esc(g.weaponUid)}">
        <label class="choice-row${g.weaponUid === selectedWeapon ? ' is-selected' : ''}" style="cursor:pointer">
          <input type="radio" name="guard-weapon" value="${esc(g.weaponUid)}" ${g.weaponUid === selectedWeapon ? 'checked' : ''}>
          <span class="choice-icon">${icon('shieldHalf')}</span>
          <span class="choice-text"><strong>${esc(g.weaponName)}</strong><small>Размер ${esc(['Маленький','Средний','Большой','Огромный','Громадный'][g.size])} · ${g.kind === 'shield' ? `пассивно прикрывает ${g.passive} локац.${actor.conditions.crouching ? ' (присев)' : ''} · парирует снаряды` : `обычное оружие · охраняет ${g.presets.find((p) => p.id === selectedPreset && g.weaponUid === selectedWeapon)?.label ?? 'одну локацию'}`}</small></span>
        </label>
        <div class="preset-group">${g.presets.map((p) => `<label class="preset-option"><input type="radio" name="guard-preset-${esc(g.weaponUid)}" value="${esc(p.id)}" ${g.weaponUid === selectedWeapon && p.id === selectedPreset ? 'checked' : ''}><span>${esc(p.label)}</span></label>`).join('')}</div>
      </div>`).join('')}
    </div>`;
  const footer = `
    <div class="modal-foot-note">${actor.guard ? 'Новая стойка заменит текущую.' : 'Стойка действует, пока оружие не использовано для атаки или активного парирования.'}</div>
    <div class="modal-foot-actions">
      <button class="btn btn-outline" type="button" id="guardCrouchBtn">${icon('shieldHalf')} ${actor.conditions.crouching ? 'Выпрямиться' : 'Присесть (удвоить щит)'}</button>
      ${actor.guard ? `<button class="btn btn-outline" type="button" id="guardRemoveBtn">${icon('x')} Снять стойку</button>` : ''}
      <button class="btn btn-gold" type="button" id="guardConfirmBtn" data-autofocus>${icon('shieldHalf')} Установить стойку</button>
    </div>`;
  modalOpen(shellHtml({ eyebrow: 'Свободное действие', title: actor.guard ? 'Сменить стойку' : 'Пассивный блок', subtitle: `${actor.name} · управляет ${actor.controllerName || controllerById(actor.controller).name}`, iconName: 'shieldHalf', body, footer }), { size: 'md', kind: 'guard', closable: true });
  const root = els.modalRoot;
  const syncGuardUI = () => {
    $$('.guard-choice', root).forEach((block) => {
      const uid = block.dataset.guardWeapon;
      const active = uid === selectedWeapon;
      block.querySelector('.choice-row').classList.toggle('is-selected', active);
      const checked = block.querySelector('input[name="guard-weapon"]');
      if (checked) checked.checked = active;
      $$('input[type="radio"]', block).forEach((inp) => {
        if (inp.name.startsWith('guard-preset-')) inp.disabled = !active;
        if (inp.name.startsWith('guard-preset-') && active && inp.value === selectedPreset) inp.checked = true;
      });
    });
  };
  const guardChoices = $('#guardChoices', root);
  guardChoices.addEventListener('change', (e) => {
    const inp = e.target;
    if (inp.name === 'guard-weapon') {
      selectedWeapon = inp.value;
      const opt = options.find((g) => g.weaponUid === selectedWeapon);
      selectedPreset = opt.presets[0].id;
      syncGuardUI();
    } else if (inp.name.startsWith('guard-preset-')) {
      selectedPreset = inp.value;
    }
    playSfx('tick');
  });
  $('#guardConfirmBtn', root).addEventListener('click', () => {
    try {
      pushUndo();
      battle.setGuardActive(selectedWeapon, selectedPreset);
      closeModal({ force: true, silent: true });
      renderAll();
      saveNow();
      playSfx('block');
      toast('Пассивный блок установлен.', 'gold', 'shieldHalf', 2400);
    } catch (err) { toast(err.message, 'danger'); }
  });
  const removeBtn = $('#guardRemoveBtn', root);
  if (removeBtn) removeBtn.addEventListener('click', () => {
    try {
      pushUndo();
      battle.clearGuard();
      closeModal({ force: true, silent: true });
      renderAll();
      saveNow();
      playSfx('tick');
      toast('Стойка снята.', 'info', 'shield', 2200);
    } catch (err) { toast(err.message, 'danger'); }
  });
  $('#guardCrouchBtn', root)?.addEventListener('click', () => {
    try {
      pushUndo();
      const r = battle.toggleCrouchActive();
      renderAll();
      saveNow();
      openGuardModal(actorId);
      toast(r.crouching ? 'Боец присел: щит при пассивном блоке прикрывает вдвое больше локаций.' : 'Боец выпрямился.', 'info', 'shieldHalf', 2600);
    } catch (err) { toast(err.message, 'danger'); }
  });
  syncGuardUI();
}

function openDisengageModal(actorId) {
  const actor = battle.actor(actorId);
  if (!actor) return;
  if (battle.state.activeActor !== actorId) { toast('Действовать может только активный боец.', 'info'); return; }
  const contacts = battle.changeDistanceInfo(actorId);
  if (!contacts.length) { toast('Рядом нет противника в соприкосновении.', 'info'); return; }
  const state = {
    enemyId: contacts[0].uid,
    mode: null,
    reaction: 'evade',
    counterWeaponUid: null,
  };
  const currentEnemy = () => contacts.find((c) => c.uid === state.enemyId) ?? contacts[0];
  const resetForEnemy = (info) => {
    const preferred = info.modes.find((m) => m.id === 'close') ?? info.modes.find((m) => m.id === 'open') ?? info.modes[0];
    state.mode = preferred.id;
    state.counterWeaponUid = info.enemyWeapons[0]?.uid ?? null;
    resetReaction(info);
  };
  const resetReaction = (info) => {
    if (state.mode === 'close' && info.canCounter && !info.canEvadeResist) state.reaction = 'attack';
    else if (info.canEvadeResist) state.reaction = 'evade';
    else state.reaction = 'none';
  };
  resetForEnemy(currentEnemy());

  const footerHtml = () => {
    const enemy = battle.actor(state.enemyId);
    const info = currentEnemy();
    const canStart = info.canShift && actor.ap.current >= 1 && Boolean(state.mode);
    return `<div class="modal-foot-note">Стоимость: <b style="color:var(--gold-hi)">1 ОД</b> · останется ${Math.max(0, actor.ap.current - 1)}<br>${state.reaction === 'evade' && info.canEvadeResist ? `${esc(enemy.name)} потратит 1 ОД на сопротивление.` : state.reaction === 'attack' ? 'Контратака на сближении не тратит ОД противника.' : 'Противник не тратит ОД.'}${battle.flurryInfo(actor.uid).active ? '<br>Текущий Шквал будет завершён.' : ''}</div>
      <div class="modal-foot-actions"><button class="btn btn-outline" type="button" data-modal-close>${icon('x')} Отмена</button><button class="btn btn-gold" type="button" id="disengageConfirmBtn" data-autofocus ${canStart ? '' : 'disabled'}>${icon('swap')} ${state.mode === 'close' ? 'Сблизиться' : state.mode === 'open' ? 'Открыть дистанцию' : 'Разорвать дистанцию'}</button></div>`;
  };

  const bodyHtml = () => {
    const enemy = battle.actor(state.enemyId);
    const info = currentEnemy();
    const enemyRows = contacts.map((c) => `<label class="choice-row${c.uid === state.enemyId ? ' is-selected' : ''}" data-disengage-uid="${esc(c.uid)}">
      <input type="radio" name="disengage-target" value="${esc(c.uid)}" ${c.uid === state.enemyId ? 'checked' : ''}>
      <img src="${battle.actor(c.uid).art}" alt="" style="--sidec:var(--${battle.actor(c.uid).side})">
      <span class="choice-text"><strong>${esc(c.name)}</strong><small>${c.distance.toFixed(2)} м · ваша досягаемость: ${esc(c.actorReachName)} (${reachRadius(c.actorReachCat).toFixed(1)} м) · противника: ${esc(c.enemyReachName)} (${reachRadius(c.enemyReachCat).toFixed(1)} м)<br>${esc(c.relationText)} · ОД противника: ${c.enemyAp}</small></span>
    </label>`).join('');

    const modeCards = info.modes.map((m) => `<label class="defense-option${m.id === state.mode ? ' is-selected' : ''}" data-mode-option="${m.id}">
      <input type="radio" name="distance-mode" value="${m.id}" ${m.id === state.mode ? 'checked' : ''}>
      <span class="defense-option-body"><span class="do-head"><strong>${m.id === 'break' ? 'Разорвать соприкосновение' : m.id === 'close' ? 'Сблизиться' : 'Открыть дистанцию'}</strong><b>1 ОД</b></span><span class="do-head" style="margin-top:4px"><small>${esc(m.desc)}</small></span></span>
    </label>`).join('');

    let reactionHtml = '';
    if (state.mode === 'close') {
      const canCounter = info.canCounter;
      const canResist = info.canEvadeResist;
      const cards = [];
      if (canCounter) {
        cards.push(`<label class="defense-option${state.reaction === 'attack' ? ' is-selected' : ''}" data-reaction-option="attack">
          <input type="radio" name="distance-reaction" value="attack" ${state.reaction === 'attack' ? 'checked' : ''}>
          <span class="defense-option-body"><span class="do-head"><strong>Атаковать на сближении</strong><b>без ОД</b></span><span class="do-head" style="margin-top:4px"><small>${esc(enemy.name)} бьёт выбранным оружием против вашего Уклонения. Попадание наносит урон, но при любом исходе вы завершаете сближение.</small></span></span>
        </label>`);
      }
      cards.push(`<label class="defense-option${state.reaction === 'evade' ? ' is-selected' : ''}${canResist ? '' : ' is-disabled'}" data-reaction-option="evade">
        <input type="radio" name="distance-reaction" value="evade" ${state.reaction === 'evade' ? 'checked' : ''} ${canResist && state.reaction !== 'attack' ? '' : 'disabled'}>
        <span class="defense-option-body"><span class="do-head"><strong>Сопротивляться Уклонением</strong><b>${canResist ? '1 ОД' : 'нет ОД'}</b></span><span class="do-head" style="margin-top:4px"><small>Встречный бросок вашего Уклонения против Уклонения противника. Победа — вы сближаетесь; иначе дистанция не меняется.</small></span></span>
      </label>`);
      cards.push(`<label class="defense-option defense-none${state.reaction === 'none' ? ' is-selected' : ''}" data-reaction-option="none">
        <input type="radio" name="distance-reaction" value="none" ${state.reaction === 'none' ? 'checked' : ''}>
        <span class="defense-option-body"><span class="do-head"><strong>Не мешать</strong><b>0 ОД</b></span><span class="do-head" style="margin-top:4px"><small>Противник позволяет вам подойти вплотную.</small></span></span>
      </label>`);
      reactionHtml = `<div class="builder-col-title" style="margin-top:12px">Реакция противника · ${esc(enemy.name)}</div><div class="defense-options" id="distanceReactions">${cards.join('')}</div>
        ${canCounter ? `<label class="field" style="margin-top:8px"><span class="field-label">Оружие для контратаки</span><select class="select" id="distanceCounterWeapon">${info.enemyWeapons.map((w) => `<option value="${esc(w.uid)}" ${w.uid === state.counterWeaponUid ? 'selected' : ''}>${esc(w.name)} · досягаемость ${esc(REACH_CATEGORY_NAMES[w.reach] || '—')}</option>`).join('')}</select></label>` : ''}
        ${!canCounter && !canResist ? `<div class="info-callout" style="margin-top:8px">${icon('info')}<span>${esc(enemy.name)} не может ни контратаковать, ни сопротивляться: подходящего оружия нет или боец не способен атаковать.</span></div>` : ''}`;
    } else {
      const canResist = info.canEvadeResist;
      const cards = [
        `<label class="defense-option${state.reaction === 'evade' ? ' is-selected' : ''}${canResist ? '' : ' is-disabled'}" data-reaction-option="evade">
          <input type="radio" name="distance-reaction" value="evade" ${state.reaction === 'evade' ? 'checked' : ''} ${canResist ? '' : 'disabled'}>
          <span class="defense-option-body"><span class="do-head"><strong>Сопротивляться Уклонением</strong><b>${canResist ? '1 ОД' : 'нет ОД'}</b></span><span class="do-head" style="margin-top:4px"><small>Встречный бросок Уклонения. Победа противника сохраняет прежнюю дистанцию.</small></span></span>
        </label>`,
        `<label class="defense-option defense-none${state.reaction === 'none' ? ' is-selected' : ''}" data-reaction-option="none">
          <input type="radio" name="distance-reaction" value="none" ${state.reaction === 'none' ? 'checked' : ''}>
          <span class="defense-option-body"><span class="do-head"><strong>Не сопротивляться</strong><b>0 ОД</b></span><span class="do-head" style="margin-top:4px"><small>Противник не мешает вам сменить дистанцию.</small></span></span>
        </label>`,
      ];
      reactionHtml = `<div class="builder-col-title" style="margin-top:12px">Реакция противника · ${esc(enemy.name)}</div><div class="defense-options" id="distanceReactions">${cards.join('')}</div>`;
    }

    let summary = '';
    if (state.mode === 'break') summary = 'Вы выйдете из досягаемости противника. Отход сбрасывает вашу стойку щита, прицеливание и упор.';
    else if (state.mode === 'open') summary = `Вы отойдёте на дистанцию своего длинного оружия (${esc(info.actorReachName)}, ${reachRadius(info.actorReachCat).toFixed(1)} м), чтобы противник снова оказался в невыгодном положении.`;
    else summary = 'Вы окажетесь внутри длинного оружия противника: он сможет бить только древком (1d3+1, без особых эффектов), а вы получите свободу рукопашной.';

    return `<div class="info-callout" style="margin-top:0">${icon('swap')}<span>«Изменить дистанцию» стоит <b>1 ОД</b>. Сближение и открытие дистанции — это встречные броски Уклонения либо контратака противника на сближении. Расстояние измеряется в метрах; при разнице категорий досягаемости менее двух ступеней ограничений нет.</span></div>
      <div class="choice-list" id="disengageList" style="margin-top:11px">${enemyRows}</div>
      <div class="builder-col-title" style="margin-top:12px">Ваше намерение</div>
      <div class="defense-options" id="distanceModes">${modeCards}</div>
      ${info.canShift ? '' : `<div class="no-ap-note" style="margin-top:8px">${icon('alert')}<div><strong>Смена дистанции недоступна</strong>${esc(info.shiftReason || 'Боец лежит, без ног или удерживается захватом.')}</div></div>`}
      ${reactionHtml}
      <div class="info-callout" style="margin-top:10px">${icon('move')}<span>${esc(summary)}</span></div>`;
  };

  const afterPaint = () => {
    const bodyEl = $('#disengageBody', els.modalRoot);
    const footEl = $('#disengageFooter', els.modalRoot);
    if (bodyEl) {
      bodyEl.innerHTML = bodyHtml();
      bodyEl.addEventListener('change', (e) => {
        const inp = e.target;
        if (inp.name === 'disengage-target') {
          state.enemyId = inp.value;
          resetForEnemy(currentEnemy());
        } else if (inp.name === 'distance-mode') {
          state.mode = inp.value;
          resetReaction(currentEnemy());
        } else if (inp.name === 'distance-reaction') {
          state.reaction = inp.value;
        } else if (inp.id === 'distanceCounterWeapon') {
          state.counterWeaponUid = inp.value;
        }
        playSfx('tick');
        afterPaint();
      });
    }
    if (footEl) {
      footEl.innerHTML = footerHtml();
      const btn = $('#disengageConfirmBtn', footEl);
      if (btn) btn.addEventListener('click', () => {
        const infoNow = currentEnemy();
        if (!infoNow.canShift) { toast(infoNow.shiftReason || 'Смена дистанции недоступна.', 'danger'); return; }
        try {
          pushUndo();
          const res = battle.changeDistanceActive(state.enemyId, state.mode, {
            enemyReaction: state.reaction, counterWeaponUid: state.counterWeaponUid,
          });
          closeModal({ force: true, silent: true });
          if (res.pendingExchange) {
            playSfx('dice');
            renderAll();
            openExchangeSelect(res.exchange, false);
            return;
          }
          renderAll();
          saveNow();
          playSfx(res.success && res.moved ? 'select' : 'block');
          if (res.success && res.moved) {
            const msg = state.mode === 'close' ? `${actor.name} сближается: длинное оружие противника теперь стеснено.` : state.mode === 'open' ? `${actor.name} отходит на длину своего оружия.` : `${actor.name} выходит из соприкосновения.`;
            toast(res.auto ? `${msg} (без сопротивления)` : msg, 'gold', 'swap', 3200);
          } else if (res.success && !res.moved) {
            toast('Бросок выигран, но на поле не нашлось свободного места для манёвра.', 'danger', 'swap', 3600);
          } else {
            toast(`${battle.actor(state.enemyId)?.name || 'Противник'} удержал прежнюю дистанцию.`, 'danger', 'swap', 3200);
          }
        } catch (err) {
          console.error(err);
          toast(err.message || 'Не удалось изменить дистанцию.', 'danger');
        }
      });
    }
  };

  modalOpen(shellHtml({
    eyebrow: 'Боевое действие',
    title: 'Изменить дистанцию',
    subtitle: `${actor.name} · управляет ${actor.controllerName || controllerById(actor.controller).name}`,
    iconName: 'swap',
    body: `<div id="disengageBody"></div>`,
    footer: `<div id="disengageFooter" style="display:contents"></div>`,
  }), { size: 'lg', kind: 'disengage', closable: true });
  afterPaint();
}

function openFirstAidModal(actorId) {
  const healer = battle.actor(actorId);
  if (!healer) return;
  if (battle.state.activeActor !== actorId) { toast('Действовать может только активный боец.', 'info'); return; }
  const candidates = battle.firstAidCandidates(actorId);
  if (!candidates.length) { toast('Рядом (≤ 1 м) нет раненых, которым можно помочь.', 'info'); return; }
  let selected = candidates[0].uid;
  const body = `
    <div class="info-callout" style="margin-top:0">${icon('bandage')}<span>«Первая помощь» — действие на <b>1 ОД</b>. Бросок против навыка Первой помощи (${healer.skills.firstAid}%). Успех останавливает кровотечение и стабилизирует тяжёлую рану: боец перестаёт умирать, но остаётся недееспособным.</span></div>
    <div class="choice-list" id="aidList" style="margin-top:11px">
      ${candidates.map((c) => `<label class="choice-row${c.uid === selected ? ' is-selected' : ''}" data-aid-uid="${esc(c.uid)}">
        <input type="radio" name="aid-target" value="${esc(c.uid)}" ${c.uid === selected ? 'checked' : ''}>
        <img src="${battle.actor(c.uid).art}" alt="" style="--sidec:var(--${battle.actor(c.uid).side})">
        <span class="choice-text"><strong>${esc(c.name)}${c.uid === healer.uid ? ' <span class="muted">(самому себе)</span>' : ''}</strong><small>${esc(c.label)}</small></span>
      </label>`).join('')}
    </div>`;
  const footer = `<div class="modal-foot-note">Стоимость: <b style="color:var(--gold-hi)">1 ОД</b> · останется ${Math.max(0, healer.ap.current - 1)}<br>Бросок Первой помощи: ${healer.skills.firstAid}%</div><div class="modal-foot-actions"><button class="btn btn-outline" type="button" data-modal-close>${icon('x')} Отмена</button><button class="btn btn-gold" type="button" id="aidConfirmBtn" data-autofocus>${icon('bandage')} Оказать помощь</button></div>`;
  modalOpen(shellHtml({ eyebrow: 'Боевое действие', title: 'Первая помощь', subtitle: `${healer.name} · выбирает, кому помочь`, iconName: 'bandage', body, footer }), { size: 'md', kind: 'firstAid', closable: true });
  const root = els.modalRoot;
  $$('input[name="aid-target"]', root).forEach((inp) => inp.addEventListener('change', () => {
    selected = inp.value;
    $$('[data-aid-uid]', root).forEach((row) => row.classList.toggle('is-selected', row.dataset.aidUid === selected));
    playSfx('tick');
  }));
  $$('[data-aid-uid]', root).forEach((row) => row.addEventListener('click', (e) => {
    if (e.target.closest('input')) return;
    const inp = $('input', row); if (inp) { inp.checked = true; selected = inp.value; row.dispatchEvent(new Event('change', { bubbles: true })); }
  }));
  $('#aidConfirmBtn', root).addEventListener('click', () => {
    try {
      pushUndo();
      const res = battle.firstAidActive(selected);
      closeModal({ force: true, silent: true });
      renderAll();
      saveNow();
      playSfx(res.success ? 'heal' : 'miss');
      toast(res.success ? (res.text || 'Помощь оказана.') : 'Первая помощь не удалась — можно повторить в следующий ход.', res.success ? 'gold' : 'danger', 'bandage', 4200);
    } catch (err) { toast(err.message, 'danger'); }
  });
}

function openSurrenderConfirm(actor) {
  const body = `<div class="no-ap-note" style="border-color:var(--line-strong);background:rgba(255,255,255,.025);color:var(--paper-dim)">${icon('hand')}<div><strong style="color:var(--paper)">${esc(actor.name)} сложит оружие?</strong>Боец выйдет из схватки и больше не сможет действовать или защищаться. Если это последний боец стороны, бой завершится. Действие можно отменить кнопкой «Отменить» до конца текущего хода.</div></div>`;
  const footer = `<div class="modal-foot-actions" style="margin-left:auto"><button class="btn btn-outline" type="button" data-modal-close data-autofocus>${icon('x')} Остаться в бою</button><button class="btn btn-danger" type="button" id="surrenderConfirmBtn">${icon('hand')} Сдаться</button></div>`;
  modalOpen(shellHtml({ eyebrow: 'Боевое действие', title: 'Сложить оружие', subtitle: `${actor.name} · управляет ${actor.controllerName || controllerById(actor.controller).name}`, iconName: 'hand', body, footer }), { size: 'sm', kind: 'surrender', closable: true });
  $('#surrenderConfirmBtn', els.modalRoot).addEventListener('click', () => {
    try {
      pushUndo();
      battle.surrenderActive();
      closeModal({ force: true, silent: true });
      renderAll();
      saveNow();
      playSfx('miss');
      toast(`${actor.name} сдаётся.`, 'gold', 'hand', 2800);
      if (battle.state.finished) window.setTimeout(openVictoryModal, 350);
    } catch (err) { toast(err.message, 'danger'); }
  });
}

// ─────────────────────────── Победа ───────────────────────────
function openVictoryModal() {
  if (!battle) return;
  const s = battle.state;
  const title = s.winner === 'draw' ? 'Ничья' : s.winner === 'blue' ? 'Триумф Знамени Зари' : 'Триумф Багрового Рока';
  const stats = [
    ['Раундов', s.round], ['Атак', s.stats.attacks], ['Попаданий', s.stats.hits], ['Урона', s.stats.damageDealt],
    ['Спецэффектов', s.stats.effects], ['Тяжёлых ран', s.stats.heavyWounds], ['Погибших', s.stats.kills], ['Сдавшихся', s.stats.surrenders],
  ];
  const survivors = s.actors.map((a) => {
    const out = isOut(a);
    let status = 'В строю';
    if (a.conditions.dead) status = 'Погиб';
    else if (a.conditions.surrendered) status = 'Сдался';
    else if (a.conditions.incapacitated) status = 'Тяжёлое ранение';
    else if (a.conditions.unconscious) status = 'Без сознания';
    else if (a.conditions.fled) status = 'Бежал';
    return `<div class="survivor-row${out ? ' is-out' : ''}" style="--sidec:var(--${a.side})"><img src="${a.art}" alt=""><div><strong>${esc(a.name)}</strong><small>${esc(status)}${a.damageDealt > 0 ? ` · нанёс ${a.damageDealt}` : ''}</small></div></div>`;
  }).join('');
  const custom = s.mode === 'custom' || !s.scenarioId;
  const inner = `
    <div class="victory-hero">
      <button class="modal-close victory-close" type="button" data-modal-close aria-label="Закрыть итоги">${icon('x')}</button>
      <div class="victory-crest">${icon(s.winner === 'draw' ? 'shield' : 'trophy')}</div>
      <div class="victory-kicker">Бой завершён · раунд ${s.round}</div>
      <h2 class="victory-title">${title}</h2>
      <p class="victory-sub">${esc(s.goal || '')}</p>
    </div>
    <div class="victory-body">
      <div class="victory-stats">${stats.map(([label, val]) => `<div class="victory-stat"><strong>${val}</strong><span>${label}</span></div>`).join('')}</div>
      <div class="survivor-list">${survivors}</div>
    </div>
    <footer class="modal-foot">
      <div class="modal-foot-note">${s.mode === 'custom' ? 'Собственный бой' : 'Сценарий'} · ${esc(s.title)}</div>
      <div class="modal-foot-actions">
        <button class="btn btn-outline" type="button" data-victory="menu">${icon('flag')} В главное меню</button>
        <button class="btn btn-gold" type="button" data-victory="${custom ? 'builder' : 'rematch'}" data-autofocus>${icon(custom ? 'grid' : 'sword')} ${custom ? 'Собрать новый бой' : 'Реванш'}</button>
      </div>
    </footer>`;
  modalOpen(inner, { size: 'lg', className: 'victory-panel', closable: true, kind: 'victory', onClose: () => renderAll() });
  playSfx(s.winner === 'draw' ? 'defeat' : s.winner === s.objectiveSide ? 'victory' : 'defeat');
  $$('[data-victory]', els.modalRoot).forEach((btn) => btn.addEventListener('click', () => {
    const action = btn.dataset.victory;
    if (action === 'menu') { showLanding(); return; }
    if (action === 'rematch') {
      const sid = s.scenarioId;
      closeModal({ force: true, silent: true });
      if (sid) startScenario(sid);
      return;
    }
    if (action === 'builder') {
      const prefill = builderFromBattle();
      closeModal({ force: true, silent: true });
      openBuilder({ prefill });
    }
  }));
}

// ─────────────────────────── Справка, журнал, меню ───────────────────────────
function openHowto() {
  const steps = QUICK_LESSONS.map((l, i) => `<div class="howto-step"><span class="howto-step-num">${i + 1}</span><div><strong>${esc(l.title.replace(/^\d+\s*·\s*/, ''))}</strong><p>${esc(l.text)}</p></div></div>`).join('');
  const body = `
    <div class="howto-hero">
      <div><blockquote>«Победа не в том, чтобы чаще бить. Победа в том, чтобы бить в нужный момент».</blockquote><p>Клинки Мифраса — настольный симулятор для игры за одним устройством. Здесь нет ИИ-автопилота: каждым персонажем и существом управляет назначенный игрок или Мастер.</p></div>
      <div class="howto-principles">
        <div class="howto-principle">${icon('check')}<span>Хот-сит: передавайте устройство тому, чей боец ходит или защищается.</span></div>
        <div class="howto-principle">${icon('check')}<span>Все спорные решения — за Ведущим. Симулятор считает броски и подсказывает порядок правил.</span></div>
        <div class="howto-principle">${icon('check')}<span>Ошиблись? Кнопка «Отменить» вернёт состояние до последнего действия.</span></div>
      </div>
    </div>
    <div class="howto-steps">${steps}</div>
    <div class="howto-hotseat">
      <div class="howto-hotseat-card">${icon('user')}<div><strong>Один боец — один управляющий</strong><p>В ростере и на панели хода видно, кто отвечает за бойца. В «Своём бою» управляющего можно назначить каждому.</p></div></div>
      <div class="howto-hotseat-card">${icon('clover')}<div><strong>Удача и отчаянное усилие</strong><p>При нуле ОД защитник может потратить Очко удачи и получить +1 ОД. Ещё одно Очко удачи смягчает свежее тяжёлое ранение до серьёзного.</p></div></div>
    </div>`;
  const footer = `<div class="modal-foot-note">Полные таблицы — в «Справочнике» и «Памятке» на игровом экране.</div><div class="modal-foot-actions"><button class="btn btn-outline" type="button" id="howtoToRef">${icon('shield')} Справочник</button><button class="btn btn-gold" type="button" data-autofocus data-modal-close>${icon('check')} Понятно</button></div>`;
  modalOpen(shellHtml({ eyebrow: 'Правила за минуту', title: 'Как играть', subtitle: 'Пошаговый бой по базовым правилам Mythras', iconName: 'book', body, footer }), { size: 'lg', kind: 'howto', closable: true });
  $('#howtoToRef', els.modalRoot).addEventListener('click', () => { closeModal({ force: true, silent: true }); openReference('cycle'); });
}

const EFFECTS_REF_ROWS = [
  ['Максимальный урон', 'Атака', 'Крит. успех', 'Кость урона оружия = максимум; складывается. Модификатор урона не меняется.'],
  ['Обход парирования', 'Атака', 'Крит. успех', 'Успешное парирование не снижает урон.'],
  ['Обход брони', 'Атака', 'Крит. успех', 'Броня локации не вычитается из урона.'],
  ['Выбор локации', 'Атака', 'Обычно / крит для стрельбы', 'Цель попадания выбирает атакующий (для лука — крит на близкой дистанции).'],
  ['Пронзание', 'Атака', 'Колющее оружие', 'Урон дважды, берётся лучший. При ранении оружие вонзается и требует извлечения.'],
  ['Кровотечение', 'Атака', 'Режущее оружие', 'При ранении — встречная Выносливость; при провале +1 усталость в начале раунда.'],
  ['Оглушение локации', 'Атака', 'Дробящее / щит', 'При ранении — встречная Выносливость; локация не работает число ходов, равное урону.'],
  ['Раскалывание', 'Атака', 'Топоры / двуручное', 'Урон сначала уменьшает AP брони; остаток при AP 0 идёт в ОЗ.'],
  ['Повреждение оружия', 'Атака/защита', 'По парирующему оружию', 'Урон идёт в Очки здоровья оружия или щита, а не владельца.'],
  ['Обезоружить', 'Атака/защита', 'Встречный Боевой стиль', 'Оружие выбито; размер оружия меняет сложность сопротивления.'],
  ['Толчок', 'Атака', 'Щит или дробящее', 'Отбрасывает на 1 м за 2 (щит) или 3 (дробящее) урона. Упирание в препятствие — Трудная Атлетика или падение.'],
  ['Натиск', 'Атака', 'Успешная атака', 'Цель не может атаковать в свой следующий ход.'],
  ['Принудить к сдаче', 'Атака/защита', 'Цель в невыгодном положении', 'Встречная Сила воли; при провале цель сдаётся, урон не наносится.'],
  ['Принудить к провалу', 'Любая', 'Противник крит. провалился', 'Складывается с другим эффектом: встречный бросок сопротивления автоматически провален.'],
  ['Случайная травма', 'Защита', 'Атакующий крит. провалился', 'Атакующий наносит урон себе своим же оружием по случайной локации.'],
  ['Вскочить', 'Защита', 'Защитник лежит', 'Защитник мгновенно встаёт на ноги.'],
  ['Ослепить противника', 'Защита', 'Крит. успех парирования', 'Атакующий проходит встречный бросок; при провале ослеплён на 1d3 хода.'],
  ['Усиленное парирование', 'Защита', 'Крит. успех парирования', 'Удар отражается полностью независимо от размеров оружия.'],
  ['Захват оружия', 'Защита', 'Крит. успех защиты', 'Оружие атакующего зажато; пока не вырвать действием «Вырваться», им нельзя действовать.'],
  ['Выманить на перерастяжку', 'Защита', 'Успешная защита', 'Атакующий не может атаковать в свой следующий ход.'],
  ['Близкая дистанция', 'Атака / защита', 'Успех; разница досягаемости ≥ 2', 'Более короткое оружие автоматически сокращает дистанцию до тесной.'],
  ['Открыть дистанцию', 'Защита', 'Успешная защита; вы длиннее', 'Длинное оружие автоматически отходит на выгодную ему дистанцию.'],
  ['Устоять', 'Защита', 'Успешная защита', 'Полностью избегает Отбрасывания от этого удара.'],
  ['Отход', 'Защита', 'Успешная защита', 'Защитник автоматически выходит из соприкосновения с атакующим.'],
  ['Захват', 'Атака', 'Без оружия / хватающая конечность', 'Удерживает цель: она не может менять дистанцию и выходить из боя. Освобождение — встречный бросок Грубой силы или Без оружия.'],
  ['Опутывание', 'Атака', 'Опутывающее оружие', 'Обездвиживает локацию: рука не действует, нога не даёт двигаться, корпус/голова дают −1 ступень к проверкам.'],
  ['Шквал', 'Атака', 'Без оружия; есть 1 ОД', 'Немедленная дополнительная безоружная атака за 1 ОД.'],
  ['Отобрать оружие', 'Атака / защита', 'Без оружия, вплотную; STR цели ≤ 2× STR', 'Встречный бросок против Боевого стиля. При успехе оружие переходит в руки персонажа.'],
  ['Выскользнуть', 'Защита', 'Крит. успех защиты', 'Автоматически освобождает от Захвата, Опутывания или Захвата оружия.'],
  ['Опрокинуть противника', 'Атака / защита', 'Успех', 'Цель проходит встречный бросок Грубой силы, Уклонения или Акробатики; при провале падает ничком.'],
  ['Ремиз', 'Атака', 'Оружие размера Маленький', 'Добивающая атака в следующий ход цели; та может лишь защититься реакцией или принять удар.'],
  ['Захват оружия (атака)', 'Атака', 'Крит. успех атаки', 'Оружие или щит цели зажимается; владелец освобождает его действием «Вырваться».'],
  ['Прижать к земле', 'Атака', 'Дистанционная атака, успех', 'Встречный бросок Силы воли; при провале цель не может стрелять в свой следующий ход.'],
  ['Сквозное пробитие', 'Атака', 'Крит. успех дистанционной атаки; вторая цель на линии', 'Снаряд поражает второго противника позади: половина прошедшего урона с учётом его брони.'],
  ['Быстрая перезарядка', 'Атака', 'Дистанционное оружие; складывается', 'Следующая перезарядка этого оружия требует на 1 действие меньше (минимум 1).'],
  ['Меткий выстрел', 'Атака', 'Успешная дистанционная атака', 'Смещает локацию попадания на соседнюю более уязвимую область.'],
  ['Оставить шрам', 'Атака / защита', 'Успех', 'Памятный шрам на поражённой локации (или на атакующем при защитном варианте).'],
  ['Отказ оружия', 'Защита', 'Крит. провал атакующего (дистанц.)', 'Оружие выходит из строя до ремонта вне боя.'],
  ['Убить бесшумно', 'Атака', 'Маленькое оружие, черта «Убийство», первая атака по застигнутой врасплох цели', 'Цель не поднимает тревогу до конца раунда; при серьёзном/тяжёлом ранении Выносливость проваливается автоматически.'],
  ['Нырнуть в укрытие', 'Атака', 'Дистанционная атака; стрелок вплотную к укрытию', 'Сразу после выстрела стрелок снова скрывается за укрытием.'],
  ['Обход укрытия', 'Атака', 'Огнестрельное или осадное оружие; цель в укрытии', 'Укрытие не поглощает урон этого выстрела.'],
  ['Свалить врага', 'Атака', 'Осадное/огнестрельное оружие; нанесена хотя бы лёгкая рана', 'Встречная Выносливость против броска атаки; при провале цель в шоке и недееспособна, пока её не вылечат.'],
  ['Подменить цель', 'Защита', 'Крит. провал атакующего', 'Удар перенаправляется в постороннего в досягаемости атакующего (или на линии огня) — автоматически и без спецэффектов.'],
  ['Подготовить контрприём', 'Защита', 'Успешная защита', 'Заранее выбираются эффект противника и контрманёвр (выбить оружие / опрокинуть). Когда эффект применён, он срывается, а контрманёвр срабатывает автоматически.'],
];

function referenceBody(activeTab = 'cycle') {
  const tabs = [
    ['cycle', 'Боевой цикл'], ['effects', 'Спецэффекты'], ['wounds', 'Раны и усталость'], ['ranged', 'Дистанция'], ['reach', 'Досягаемость'],
  ];
  const cycle = `
    <div class="ref-keynums">
      <div class="ref-keynum"><strong>d10 + бонус</strong><span>инициатива: среднее DEX и INT/INS минус броня</span></div>
      <div class="ref-keynum"><strong>1 ОД</strong><span>одно действие или реакция; защита тратит ОД</span></div>
      <div class="ref-keynum"><strong>d100</strong><span>≤ навыка — успех; крит ≤ 1/10 навыка</span></div>
      <div class="ref-keynum"><strong>d20</strong><span>локация попадания; урон вычитает ОЗ локации</span></div>
    </div>
    <div class="ref-grid">
      <div class="ref-card"><h4>Раунд, циклы и ходы</h4><p>Раунд — 5 секунд. Он состоит из циклов. В каждом цикле каждый способный боец с ОД получает один ход в порядке инициативы. Когда все походили, начинается новый цикл; когда ОД закончились у всех — новый раунд.</p></div>
      <div class="ref-card"><h4>Проактивные действия (в свой ход)</h4><ul><li><strong>Атака</strong> — рукопашная или дистанционная, 1 ОД.</li><li><strong>Изменить дистанцию</strong> — сблизиться, открыть дистанцию или выйти из соприкосновения, 1 ОД.</li><li><strong>Движение</strong> — до скорости ходьбы по свободному полю, 1 ОД; в соприкосновении недоступно.</li><li><strong>Приготовить оружие</strong> — перезарядить, подобрать или извлечь вонзённое оружие (только в ближнем бою с жертвой), 1 ОД за шаг.</li><li><strong>Упереться</strong> — SIZ +50% против Отбрасывания и ×2 против Толчка.</li><li><strong>Перехитрить</strong> — при двух и более противниках в соприкосновении: групповой встречный бросок Уклонения; не превзошедшие его не могут атаковать вас до конца раунда.</li><li><strong>Прицелиться</strong>, <strong>встать</strong>, <strong>вырваться</strong>, <strong>сжать захват</strong>, <strong>рывок опутыванием</strong>, <strong>первая помощь</strong>, <strong>задержка</strong>, <strong>замешкаться</strong>.</li><li>Свободно: стойка щита, отпустить захват, завершить Шквал.</li></ul></div>
      <div class="ref-card"><h4>Реакции (в любой момент)</h4><ul><li><strong>Парирование</strong> — Боевой стиль подходящим оружием или щитом, 1 ОД.</li><li><strong>Уклонение</strong> — навык Уклонения, 1 ОД; после уклонения боец лежит.</li><li><strong>Не защищаться</strong> — автоматический провал, 0 ОД.</li><li>На каждую угрозу — одна реакция; за цикл реакций может быть сколько угодно, пока есть ОД.</li></ul></div>
      <div class="ref-card"><h4>Проверка d100</h4><ul><li>Результат ≤ навыка — успех. <strong>01–05</strong> — всегда успех, <strong>96–00</strong> — всегда провал для навыков до 100%.</li><li><strong>Критический успех</strong> — бросок ≤ 1/10 навыка (с округлением вверх).</li><li><strong>Критический провал</strong> — 99–00; для навыков выше 100% — только 00.</li><li>Навык выше 100% в состязании: оба участника уменьшают навыки на разницу «максимум − 100».</li></ul></div>
      <div class="ref-card"><h4>Дифференциальный бросок</h4><p>Сравните уровни успеха: критический (3), успех (2), провал (1), крит. провал (0). Разница даёт столько спецэффектов победителю, какова разница уровней. Исключения: если победитель лишь провалился — эффектов нет; равные уровни — эффектов нет.</p></div>
      <div class="ref-card"><h4>Снижение урона парированием</h4><table class="ref-table"><tr><td>Оружие ≥ оружия атаки</td><td>Урон 0</td></tr><tr><td>На один размер меньше</td><td>Половина урона (округление вверх)</td></tr><tr><td>На два размера меньше</td><td>Урон не снижается</td></tr></table><p style="margin-top:6px">Затем из остатка вычитается броня локации (AP). «Обход парирования» и «Усиленное парирование» меняют это правило.</p></div>
      <div class="ref-card"><h4>Уклонение</h4><p>Встречный бросок Уклонения против атаки. Если атакующий выигрывает — урон как обычно; если выигрывает защищающийся — урон полностью избегается. Уклонение всегда оставляет защищающегося лежащим (если он уже лежал — остаётся лежать). Связанный Захватом или Опутыванием уклониться не может.</p></div>
    </div>`;
  const effects = `<p class="ref-lead">Победитель дифференциального броска выбирает эффекты <b>до броска урона</b>. Спецэффекты не зависят от того, прошёл ли урон. Ниже — 42 боевых эффекта, автоматизированных в симуляторе (некоторые указаны отдельно для атаки и защиты, поэтому строк ${EFFECTS_REF_ROWS.length}).</p>
    <p class="ref-scroll-hint">Таблица прокручивается вбок →</p>
    <table class="ref-table"><thead><tr><th>Эффект</th><th>Сторона</th><th>Условие</th><th>Действие</th></tr></thead><tbody>${EFFECTS_REF_ROWS.map(([n, s, c, t]) => `<tr><td>${esc(n)}</td><td>${esc(s)}</td><td>${esc(c)}</td><td>${esc(t)}</td></tr>`).join('')}</tbody></table>
    <div class="ref-card" style="margin-top:9px"><h4>Что остаётся Ведущему</h4><p>Автоматизированы все эффекты из таблицы выше: захваты, борьба, опутывание, Шквал, Ремиз, Отход, Отбрасывание, Сквозное пробитие, Захват оружия и другие. Внезапность настраивается в меню боя в начале первого раунда (её обнаружение — проверка Восприятия против Скрытности — за Ведущим). Вне движка остаются: «Убить бесшумно», секретный «Подготовить контрприём», «Подменить цель», «Свалить врага» для осадного/огнестрельного оружия, укрытия и стрельба в толпу, верховая и разгонная атаки, а также магия. Их разрешает Ведущий.</p></div>`;
  const wounds = `
    <div class="ref-grid">
      <div class="ref-card"><h4>Лёгкое ранение</h4><p>ОЗ локации остаются положительными. Боец действует без штрафов.</p></div>
      <div class="ref-card"><h4>Серьёзное ранение</h4><p>ОЗ локации ≤ 0 (но выше минус максимума). Боец не может атаковать 1d3 следующих ходов, но может защищаться. Конечность: встречная Выносливость против броска атаки; при провале рука не действует (роняет оружие), нога подкашивает (боец лежит). Торс/голова: при провале — без сознания.</p></div>
      <div class="ref-card"><h4>Тяжёлое ранение</h4><p>ОЗ локации ≤ −максимум локации. Боец сразу недееспособен и падает. Голова/грудь/живот: Выносливость; провал — смерть, успех — без сознания и смерть через 2×скорость заживления раундов без помощи. Конечность: без сознания при провале; смерть через 5×скорость заживления минут без обработки.</p></div>
      <div class="ref-card"><h4>Первая помощь</h4><p>Действие на 1 ОД; цель — себе или в пределах 1 м. Проверка навыка Первой помощи останавливает кровотечение и стабилизирует тяжёлую рану (снимает таймер смерти). Боец с тяжёлой раной остаётся недееспособным.</p></div>
      <div class="ref-card"><h4>Кровотечение</h4><p>При ранении — встречная Выносливость против исходного броска атаки. При провале в начале каждого раунда +1 усталость, пока Первая помощь не остановит кровь.</p></div>
      <div class="ref-card"><h4>Усталость</h4><table class="ref-table"><tr><td>Запыхавшийся</td><td>Проверки «Трудно»</td></tr><tr><td>Утомлённый</td><td>«Трудно», скорость −1 м</td></tr><tr><td>Изнурённый</td><td>«Очень трудно», скорость −2 м, инициатива −2</td></tr><tr><td>Вымотанный</td><td>«Очень трудно», скорость ×½, инициатива −4, ОД −1</td></tr><tr><td>Истощённый</td><td>«Геркулесово», скорость ×½, инициатива −6, ОД −2</td></tr><tr><td>Недееспособный</td><td>Не может действовать; инициатива −8, ОД −3</td></tr></table></div>
      <div class="ref-card"><h4>Очки удачи</h4><p>В симуляторе поддерживаются два применения: <strong>«Отчаянное усилие»</strong> (при 0 ОД — +1 ОД для реакции) и <strong>смягчение тяжёлого ранения</strong> (урон снижается ровно до одного Очка ниже порога тяжёлого ранения). Переброс кубиков остаётся за Ведущим.</p></div>
      <div class="ref-card"><h4>Скорость заживления</h4><p>CON 6 и меньше — 1, 7–12 — 2, 13–18 — 3, далее +1 за каждые 6 очков. От неё зависят таймеры смерти и период восстановления.</p></div>
    </div>`;
  const ranged = `
    <div class="ref-grid">
      <div class="ref-card"><h4>Три дистанции оружия</h4><p><strong>Близкая</strong> — до первого числа в строке «Дальность». Здесь возможен «Выбор локации» при крите. <strong>Эффективная</strong> — без особых модификаторов. <strong>Дальняя</strong> — урон уменьшается вдвое, а Мощь снижается на ступень.</p></div>
      <div class="ref-card"><h4>Штрафы за расстояние и размер цели</h4><p>Стрельба по человеку на 50 м сложнее, чем по великану вблизи. Таблица учитывает и дистанцию, и SIZ цели. На 21–40 м по SIZ 11–20 — «Трудно»; на 41–60 м — «Трудно»; на 121–140 м — «Очень трудно». Крупные цели (SIZ 41–80) получают на 1–2 ступени легче.</p></div>
      <div class="ref-card"><h4>Стрельба в толпу и движение</h4><p>Стрельба по цели в ближней схватке — минимум «Трудно»; сквозь толпу — «Очень трудно». При провале с учётом штрафа, но успехе без него, снаряд поражает случайного соседа на линии огня.</p></div>
      <div class="ref-card"><h4>Прицеливание</h4><p>Целый раунд на изготовку даёт следующему выстрелу на одну ступень легче (не выше «Очень легко»). В симуляторе — действие «Прицелиться» за 1 ОД; перемещение и выстрел сбрасывают прицел.</p></div>
      <div class="ref-card"><h4>Перезарядка</h4><p>Луки и арбалеты требуют указанного числа действий «Приготовить оружие». Длинный лук — 2 хода, короткий лук — 2, тяжёлый арбалет — 4, лёгкий арбалет — 3. Метательное оружие — 1 ход. В симуляторе прогресс виден на карточке оружия.</p></div>
      <div class="ref-card"><h4>Парирование снарядов</h4><p>Дистанционную атаку нельзя парировать обычным оружием. Только щиты со свойством «Парирует снаряды» или пассивный блок щита. Остальным доступно лишь Уклонение.</p></div>
      <div class="ref-card"><h4>Что считает симулятор</h4><p>Дальность, штрафы за расстояние и SIZ цели, прицеливание, разрядка и перезарядка, парирование щитами. Укрытие, стрельба в толпу и стрельба на скаку в прототипе не автоматизированы — их разрешает Ведущий.</p></div>
    </div>`;
  const reach = `
    <div class="ref-keynums">
      <div class="ref-keynum"><strong>Касание</strong><span>0,8 м · 0</span></div>
      <div class="ref-keynum"><strong>Короткое</strong><span>1,2 м · 1</span></div>
      <div class="ref-keynum"><strong>Среднее</strong><span>1,8 м · 2</span></div>
      <div class="ref-keynum"><strong>Длинное</strong><span>2,8 м · 3</span></div>
      <div class="ref-keynum"><strong>Очень длинное</strong><span>3,8 м · 4</span></div>
    </div>
    <div class="ref-grid">
      <div class="ref-card"><h4>Свободное поле в метрах</h4><p>Никаких клеток: бойцы стоят в любой точке поля, а расстояние измеряется по прямой. Золотой круг показывает дальность перемещения, пунктирное кольцо — максимальную рукопашную досягаемость выбранного бойца. Категория досягаемости оружия задаёт её радиус; при разнице менее двух ступеней штрафов нет.</p></div>
      <div class="ref-card"><h4>Владелец длинного оружия</h4><p>Если разница досягаемости не меньше двух ступеней и бой идёт на длине длинного оружия, короткое оружие не достаёт до тела. Можно атаковать само длинное оружие (если оно не природное), применить «Близкую дистанцию» или действием «Изменить дистанцию» попытаться сблизиться.</p></div>
      <div class="ref-card"><h4>Стеснённое длинное оружие</h4><p>Если короткое оружие вошло вплотную, длинное не может им парировать. Атаковать можно древком или рукоятью: урон 1d3+1, Размер уменьшается на разницу досягаемостей, особые эффекты оружия недоступны. Лучше открыть дистанцию, сменить оружие или уклониться.</p></div>
      <div class="ref-card"><h4>Сближение</h4><p><strong>Близкая дистанция</strong> (спецэффект) сокращает расстояние автоматически. <strong>Изменить дистанцию</strong> (1 ОД) предлагает противнику выбор: сопротивляться встречным броском Уклонения (1 ОД) или атаковать сближающегося (без ОД). При контратаке сравниваются Боевой стиль против Уклонения; если атакующий выигрывает — он попадает, но сближающийся всё равно подходит вплотную.</p></div>
      <div class="ref-card"><h4>Открытие дистанции и разрыв</h4><p>Действие «Изменить дистанцию» в тесном бою позволяет владельцу длинного оружия отойти на выгодную дистанцию; в обычном соприкосновении — выйти из досягаемости (встречный бросок Уклонения). Перемещение по полю в соприкосновении запрещено: сначала нужно разорвать контакт.</p></div>
      <div class="ref-card"><h4>Выход из боя</h4><p>Спецэффект «Отход» и действие «Изменить дистанцию» позволяют выйти из соприкосновения с конкретным противником. По правилам после этого в следующий ход можно перебросить инициативу, бежать, искать нового противника или действовать иначе; симулятор оставляет вас в том же бою.</p></div>
      <div class="ref-card"><h4>Отбрасывание и Упор</h4><p>Если выброшенный урон (до парирования и брони) больше SIZ цели, её отбрасывает на 1 м за каждые 5 очков (или долю) сверх SIZ. Цель проходит лёгкую Акробатику или обычную Атлетику, иначе падает. Действие «Упереться» (1 ОД) считает SIZ на 50% больше против Отбрасывания и вдвое больше против Толчка; упор теряется при любом смещении.</p></div>
    </div>`;
  const panes = { cycle, effects, wounds, ranged, reach };
  return `<div class="ref-tabs" role="tablist">${tabs.map(([id, label]) => `<button class="ref-tab${id === activeTab ? ' is-active' : ''}" type="button" role="tab" data-ref-tab="${id}" aria-selected="${id === activeTab}">${label}</button>`).join('')}</div>
    ${tabs.map(([id]) => `<div class="ref-pane${id === activeTab ? ' is-active' : ''}" data-ref-pane="${id}">${panes[id]}</div>`).join('')}`;
}

function openReference(initialTab = 'cycle') {
  const body = referenceBody(initialTab);
  const footer = `<div class="modal-foot-note">Краткая памятка по базовым правилам Mythras. Спорные ситуации решает Ведущий.</div><div class="modal-foot-actions"><button class="btn btn-gold" type="button" data-modal-close data-autofocus>${icon('check')} Закрыть</button></div>`;
  modalOpen(shellHtml({ eyebrow: 'Памятка за столом', title: 'Справочник', subtitle: 'Боевой цикл, спецэффекты, раны и дистанция', iconName: 'shield', body, footer }), { size: 'xl', kind: 'reference', closable: true });
  const root = els.modalRoot;
  $('.ref-tabs', root)?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-ref-tab]');
    if (!tab) return;
    const id = tab.dataset.refTab;
    $$('[data-ref-tab]', root).forEach((b) => {
      const on = b.dataset.refTab === id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
    });
    $$('[data-ref-pane]', root).forEach((p) => p.classList.toggle('is-active', p.dataset.refPane === id));
    playSfx('tick');
  });
}

function openJournal() {
  if (!battle) return;
  const log = [...battle.state.log].reverse();
  const rows = log.length ? log.map((e) => `<div class="journal-item tone-${e.tone || 'neutral'}">
      <div class="journal-head"><div class="journal-title">${esc(e.title || 'Событие')}</div><div class="journal-round">Р${e.round} · Ц${e.cycle}</div></div>
      ${e.text ? `<div class="journal-text">${esc(e.text)}</div>` : ''}
      ${e.rolls?.length ? `<div class="journal-rolls">${rollChipsAll(e.rolls)}</div>` : ''}
    </div>`).join('') : '<div class="journal-empty">Хроника пока пуста.</div>';
  const body = `<div class="journal-list">${rows}</div>`;
  const footer = `<div class="modal-foot-note">Записей: ${log.length}. Новые события — сверху.</div><div class="modal-foot-actions"><button class="btn btn-gold" type="button" data-modal-close data-autofocus>${icon('check')} Закрыть</button></div>`;
  modalOpen(shellHtml({ eyebrow: `Раунд ${battle.state.round} · Цикл ${battle.state.cycle}`, title: 'Хроника боя', subtitle: battle.state.title, iconName: 'book', body, footer }), { size: 'lg', kind: 'journal', closable: true });
}

function rollChipsAll(rolls) {
  return rolls.map((r) => {
    if (r.total !== undefined && r.total !== null) {
      return `<span class="mini-roll"><b>${esc(r.who)}</b> · ${esc(r.label || 'бросок')}: <b>${r.roll}</b>${r.bonus !== undefined ? `${r.bonus >= 0 ? '+' : '−'}${Math.abs(r.bonus)} = <b>${r.total}</b>` : ''}</span>`;
    }
    const tier = r.tier === 'crit' ? ' is-crit' : r.tier === 'fumble' ? ' is-fumble' : '';
    return `<span class="mini-roll${tier}">${esc(r.who || '')}${r.label ? ` · ${esc(r.label)}` : ''}: <b>${esc(r.roll)}</b>${r.target && r.target !== '—' ? ` / ${esc(r.target)}%` : ''}${r.tierLabel ? ` · ${esc(r.tierLabel)}` : ''}</span>`;
  }).join('');
}

function openGameMenu() {
  const soundLabel = isSoundEnabled() ? 'Звук: включён' : 'Звук: выключен';
  const currentScenario = battle?.state.scenarioId;
  const isCustom = battle?.state.mode === 'custom' || !currentScenario;
  const body = `<div class="game-menu-list">
    <button class="game-menu-btn" type="button" data-menu-action="howto"><span>${icon('book')}</span><span><strong>Как играть</strong><small>Правила за минуту и хот-сит за столом</small></span></button>
    <button class="game-menu-btn" type="button" data-menu-action="reference"><span>${icon('shield')}</span><span><strong>Справочник</strong><small>Боевой цикл, спецэффекты, раны, дистанция</small></span></button>
    <button class="game-menu-btn" type="button" data-menu-action="journal"><span>${icon('book')}</span><span><strong>Хроника боя</strong><small>Все броски и события схватки</small></span></button>
    <button class="game-menu-btn" type="button" data-menu-action="editor"><span>${icon('settings')}</span><span><strong>Редактор бойцов</strong><small>Создать собственного героя или существо</small></span></button>
    <button class="game-menu-btn" type="button" data-menu-action="surprise"><span>${icon('eye')}</span><span><strong>Внезапность</strong><small>Отметить застигнутых врасплох в начале первого раунда</small></span></button>
    <button class="game-menu-btn" type="button" data-menu-action="sound"><span>${icon(isSoundEnabled() ? 'sound' : 'mute')}</span><span><strong>${soundLabel}</strong><small>Нажмите, чтобы переключить звуковые эффекты</small></span></button>
    <div class="more-sep"></div>
    <button class="game-menu-btn" type="button" data-menu-action="builder"><span>${icon('grid')}</span><span><strong>Собрать новый бой</strong><small>${isCustom ? 'Конструктор с текущим составом' : 'Конструктор: изменить состав или карту'}</small></span></button>
    <button class="game-menu-btn" type="button" data-menu-action="restart"><span>${icon('reload')}</span><span><strong>${isCustom ? 'Пересобрать бой' : 'Начать сценарий заново'}</strong><small>${isCustom ? 'Открыть конструктор с текущим составом' : 'Сбросить ход боя и бросить инициативу заново'}</small></span></button>
    <div class="more-sep"></div>
    <button class="game-menu-btn game-menu-btn--danger" type="button" data-menu-action="landing"><span>${icon('flag')}</span><span><strong>Сохранить и выйти в меню</strong><small>Бой сохранится — его можно будет продолжить</small></span></button>
  </div>`;
  modalOpen(shellHtml({ eyebrow: 'Пауза', title: 'Меню боя', subtitle: battle?.state.title || '', iconName: 'menu', body, footer: '' }), { size: 'sm', kind: 'gameMenu', closable: true });
  $$('[data-menu-action]', els.modalRoot).forEach((btn) => btn.addEventListener('click', () => {
    const action = btn.dataset.menuAction;
    if (action === 'sound') {
      setSoundEnabled(!isSoundEnabled());
      playSfx('select');
      closeModal({ force: true, silent: true });
      openGameMenu();
      return;
    }
    if (action === 'howto') { closeModal({ force: true, silent: true }); openHowto(); return; }
    if (action === 'reference') { closeModal({ force: true, silent: true }); openReference('cycle'); return; }
    if (action === 'journal') { closeModal({ force: true, silent: true }); openJournal(); return; }
    if (action === 'editor') {
      saveNow();
      openEditorFromUi(null, 'game');
      return;
    }
    if (action === 'surprise') { closeModal({ force: true, silent: true }); openSurpriseModal(); return; }
    if (action === 'landing') { showLanding(); return; }
    if (action === 'restart') {
      if (isCustom) {
        const prefill = builderFromBattle();
        closeModal({ force: true, silent: true });
        openBuilder({ prefill });
      } else {
        closeModal({ force: true, silent: true });
        startScenario(currentScenario);
      }
      return;
    }
    if (action === 'builder') {
      const prefill = builderFromBattle();
      closeModal({ force: true, silent: true });
      openBuilder({ prefill });
    }
  }));
}

function openSurpriseModal() {
  if (!battle) return;
  const info = battle.surpriseInfo();
  const rows = info.actors.map((a) => {
    const actor = battle.actor(a.uid);
    const stateText = a.marked ? (a.stillSurprised ? 'застигнут врасплох — не может защищаться до своей инициативы' : 'застигнут врасплох (его ход уже начинается)') : 'в строю';
    return `<label class="choice-row" style="cursor:${info.canAdjust ? 'pointer' : 'default'}">
      <input type="checkbox" data-surprise-uid="${esc(a.uid)}" ${a.marked ? 'checked' : ''} ${info.canAdjust ? '' : 'disabled'}>
      <img src="${actor.art}" alt="" style="--sidec:var(--${actor.side})">
      <span class="choice-text"><strong>${esc(a.name)} <span class="muted">· ${esc(controllerById(actor.controller).name)}</span></strong><small>Инициатива ${a.initiative} · ${esc(stateText)}</small></span>
    </label>`;
  }).join('');
  const body = `
    <div class="info-callout" style="margin-top:0">${icon('eye')}<span><b>Внезапность</b> применяется до первых действий первого раунда. Отмеченные бойцы получают <b>−10 к инициативе</b>, до наступления своей инициативы считаются застигнутыми врасплох (не могут защищаться), первая успешная атака по ним даёт <b>+1 спецэффект</b>, а до конца раунда они не могут совершать наступательные действия.</span></div>
    ${info.canAdjust ? '' : `<div class="no-ap-note" style="margin-top:10px">${icon('lock')}<div><strong>Настройка сейчас недоступна</strong>Внезапность можно менять только в самом начале первого раунда — пока никто не потратил ОД и не завершил действие. Нажмите «Отменить», чтобы вернуться к началу боя.</div></div>`}
    <div class="choice-list" id="surpriseList" style="margin-top:11px">${rows}</div>`;
  const footer = `
    <div class="modal-foot-note">Проверка Восприятия против Скрытности и засады остаётся за Ведущим: отметьте здесь тех, кто не заметил нападения.</div>
    <div class="modal-foot-actions"><button class="btn btn-outline" type="button" data-modal-close>${icon('x')} Отмена</button><button class="btn btn-gold" type="button" id="surpriseApplyBtn" ${info.canAdjust ? '' : 'disabled'}>${icon('check')} Применить внезапность</button></div>`;
  modalOpen(shellHtml({ eyebrow: 'Особые условия боя', title: 'Внезапность', subtitle: `${battle.state.title} · раунд ${battle.state.round}`, iconName: 'eye', body, footer }), { size: 'md', kind: 'surprise', closable: true });
  $('#surpriseApplyBtn', els.modalRoot)?.addEventListener('click', () => {
    const desired = {};
    $$('[data-surprise-uid]', els.modalRoot).forEach((inp) => { desired[inp.dataset.surpriseUid] = inp.checked; });
    try {
      pushUndo();
      battle.setSurpriseState(desired);
      closeModal({ force: true, silent: true });
      renderAll();
      saveNow();
      playSfx('select');
      const marked = battle.surpriseInfo().actors.filter((a) => a.marked).map((a) => a.name);
      toast(marked.length ? `Внезапность: ${marked.join(', ')}. Порядок инициативы пересчитан.` : 'Отметки внезапности сняты.', marked.length ? 'gold' : 'info', 'eye', 3600);
    } catch (err) {
      console.error(err);
      toast(err.message || 'Не удалось настроить внезапность.', 'danger');
    }
  });
}

// ─────────────────────────── Магия в бою ───────────────────────────

function magicDist(a, b) {
  return Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
}

function magicWeaponEligible(actor, spellId) {
  return actor.weapons.filter((w) => {
    if (w.natural || w.kind === 'natural' || w.broken || w.dropped || w.embeddedIn || w.grabbedBy) return false;
    if (spellId === 'folkFirearrow') return w.kind === 'ranged' || (w.properties || []).includes('thrown');
    if (spellId === 'folkSharp') return isEdgedMeleeWeapon(w) && /d\d+/.test(w.damage || '');
    if (spellId === 'folkFireblade') return w.kind !== 'ranged' && /d\d+/.test(w.damage || '');
    return false;
  });
}

function openMagicModal(actorId) {
  if (!battle) return;
  const actor = battle.actor(actorId);
  const info = battle.magicInfo(actorId);
  if (!actor || !info) return;
  const isActive = battle.state.activeActor === actor.uid && !battle.state.finished;
  const schoolOrder = [
    ['folk', 'Народная магия', 'sparkle'],
    ['animism', 'Анимизм и духи', 'eye'],
    ['mysticism', 'Мистицизм', 'star'],
    ['sorcery', 'Колдовство', 'book'],
    ['theism', 'Теизм', 'flag'],
  ];
  const card = (kind, s) => {
    const disabled = !isActive || !s.available;
    const reason = !isActive ? 'Сейчас не ваш ход' : s.reason;
    return `<div class="magic-card${s.available && isActive ? '' : ' is-disabled'}">
      <div class="magic-card-head"><strong>${esc(s.name)}</strong><span class="chip chip--sm chip--gold">${esc(s.costLabel)}</span></div>
      ${s.typeName ? `<div class="magic-sub">${esc(s.typeName)} · POW ${s.pow} · Интенсивность ${s.intensity}${s.hostile ? ' · враждебный' : ' · дружественный'}</div>` : ''}
      <p>${esc(s.desc)}</p>
      ${reason ? `<div class="magic-reason">${esc(reason)}</div>` : ''}
      <button class="btn btn-sm ${disabled ? 'btn-outline' : 'btn-gold'}" type="button" data-cast-kind="${kind}" data-cast-id="${esc(s.id)}" ${disabled ? 'disabled' : ''}>${icon('sparkle')} Сотворить</button>
    </div>`;
  };
  const blocks = schoolOrder.map(([school, title, iconName]) => {
    let cards = '';
    if (school === 'animism') {
      cards = info.spirits.map((s) => card('spirit', s)).join('');
    } else {
      cards = info.lists[school].filter((s) => s.known).map((s) => card(school, s)).join('');
    }
    if (!cards) return '';
    return `<section class="magic-section"><h3>${icon(iconName)} ${esc(title)}</h3><div class="magic-grid">${cards}</div></section>`;
  }).join('');
  const effects = info.effects.length
    ? info.effects.map((e) => {
      const src = battle.actor(e.sourceId);
      const tgt = battle.actor(e.targetId) ?? actor;
      const own = e.sourceId === actor.uid && isActive;
      const expiry = e.expiresRound ? ` · до раунда ${e.expiresRound}` : '';
      const canDispel = !own && isActive && battle._bestMagicSkill(actor) > 0;
      const action = own
        ? `<button class="btn btn-sm btn-outline" type="button" data-release-effect="${esc(e.id)}">${icon('x')} Снять</button>`
        : canDispel
          ? `<button class="btn btn-sm btn-outline" type="button" data-dispel-effect="${esc(e.id)}">${icon('sparkle')} Рассеять · 1 ОД</button>`
          : '';
      return `<div class="magic-effect-row"><span>${icon('sparkle')}<b>${esc(e.name)}</b> · ${esc(tgt?.name ?? '—')}${e.sourceId === actor.uid ? '' : ` · источник: ${esc(src?.name ?? '—')}`}${esc(expiry)}</span>${action}</div>`;
    }).join('')
    : '<div class="muted">Активных магических эффектов нет.</div>';
  const casting = actor.conditions.casting;
  const castingBanner = casting ? `<div class="info-callout magic-casting-banner">${icon('hourglass')}<span><b>Идёт сотворение:</b> ${esc(ALL_SPELLS[casting.spellId]?.name ?? casting.spellId)} · осталось ходов: ${casting.turnsLeft}. Каждый ход подготовки стоит 1 ОД; ранение или движение прервут каст.</span>
      <div class="modal-foot-actions" style="margin-top:8px"><button class="btn btn-sm btn-gold" type="button" id="magicContinueCastBtn" ${!isActive || actor.ap.current < 1 ? 'disabled' : ''}>${icon('sparkle')} Продолжить каст · 1 ОД</button><button class="btn btn-sm btn-outline" type="button" id="magicAbortCastBtn" ${!isActive ? 'disabled' : ''}>${icon('x')} Прервать (свободно)</button></div></div>` : '';
  const body = `
    <div class="magic-statbar">
      <div class="magic-stat"><small>Очки магии</small><b>${info.mp.current} / ${info.mp.max}</b></div>
      <div class="magic-stat"><small>Резерв преданности</small><b>${info.reserve.current} / ${info.reserve.max}</b></div>
      <div class="magic-stat"><small>Ранг в культе</small><b>${esc(info.rankName)}</b></div>
      <div class="magic-stat magic-stat--int"><small>Пределы</small><span>Теизм Инт. ${info.limits.theismIntensity} · Колдовство Инт. ${info.limits.sorceryIntensity} / пул форм. ${info.limits.shapingPool} · Духи до POW ${info.limits.bindingLimit} · Мистицизм ${info.limits.mysticSum}/${info.limits.mysticCapacity} (талантов ${info.limits.mysticActive}/${info.limits.mysticMaxActive})</span></div>
    </div>
    ${castingBanner}
    <div class="magic-effects"><h3>${icon('sparkle')} Активные эффекты</h3>${effects}<div class="magic-hint">Снятие собственной магии — свободное действие: не тратит ОД и не завершает ход. Таланты мистицизма и благословения духов держатся, пока их не снимут.</div></div>
    ${blocks || '<div class="info-callout">У этого бойца нет изученных заклинаний или связанных духов. Добавьте их в редакторе бойца, раздел «Магия».</div>'}`;
  const footer = `<div class="modal-foot-note">Сотворение заклинания — <b style="color:var(--gold-hi)">1 ОД</b> и завершает ход бойца.<br>Магия · ${esc(actor.name)}</div>
    <div class="modal-foot-actions"><button class="btn btn-outline" type="button" data-modal-close>${icon('x')} Закрыть</button></div>`;
  modalOpen(shellHtml({ eyebrow: 'Боевое действие', title: 'Магия', subtitle: `${actor.name} · MP ${info.mp.current}/${info.mp.max}`, iconName: 'sparkle', body, footer }), { size: 'xl', kind: 'magic', closable: true });
  const root = els.modalRoot;
  $$('[data-release-effect]', root).forEach((btn) => btn.addEventListener('click', () => {
    const snapshot = battle.exportState();
    try {
      const res = battle.releaseMagicEffect(btn.dataset.releaseEffect);
      pushUndoSnapshot(snapshot);
      playSfx('select');
      toast(`Снято: «${res.freed}». Свободное действие.`, 'gold', 'sparkle', 3200);
      openMagicModal(actorId);
      renderAll();
      saveNow();
    } catch (err) {
      try { battle.restore(snapshot); } catch { /* noop */ }
      toast(err.message || 'Не удалось снять эффект.', 'danger');
    }
  }));
  $$('[data-cast-kind]', root).forEach((btn) => btn.addEventListener('click', () => {
    openCastDialog(actorId, btn.dataset.castKind, btn.dataset.castId);
  }));
  $$('[data-dispel-effect]', root).forEach((btn) => btn.addEventListener('click', () => {
    const snapshot = battle.exportState();
    try {
      const res = battle.dispelMagic(btn.dataset.dispelEffect);
      pushUndoSnapshot(snapshot);
      playSfx(res.success ? 'select' : 'miss');
      closeModal({ force: true, silent: true });
      renderAll();
      saveNow();
      toast(res.text, res.success ? 'gold' : 'info', 'sparkle', 4200);
    } catch (err) {
      try { battle.restore(snapshot); } catch { /* noop */ }
      toast(err.message || 'Не удалось рассеять эффект.', 'danger');
    }
  }));
  $('#magicContinueCastBtn', root)?.addEventListener('click', () => {
    const snapshot = battle.exportState();
    try {
      const res = battle.continueCastingActive();
      pushUndoSnapshot(snapshot);
      playSfx('dice');
      closeModal({ force: true, silent: true });
      renderAll();
      saveNow();
      toast(res.text || (res.continued ? 'Сотворение продолжается.' : res.success ? 'Заклинание сотворено.' : 'Заклинание не сработало.'), res.continued ? 'info' : res.success ? 'gold' : 'danger', 'sparkle', 4800);
      if (battle.state.finished) openVictoryModal();
    } catch (err) {
      try { battle.restore(snapshot); } catch { /* noop */ }
      toast(err.message || 'Не удалось продолжить сотворение.', 'danger');
    }
  });
  $('#magicAbortCastBtn', root)?.addEventListener('click', () => {
    const snapshot = battle.exportState();
    try {
      battle.abortCastingActive();
      pushUndoSnapshot(snapshot);
      playSfx('tick');
      renderAll();
      saveNow();
      openMagicModal(actorId);
      toast('Сотворение прервано; MP не потрачены.', 'info', 'sparkle', 2800);
    } catch (err) {
      try { battle.restore(snapshot); } catch { /* noop */ }
      toast(err.message || 'Не удалось прервать сотворение.', 'danger');
    }
  });
}

function openCastDialog(actorId, kind, id) {
  if (!battle) return;
  const actor = battle.actor(actorId);
  const info = battle.magicInfo(actorId);
  if (!actor || !info) return;
  const spell = kind === 'spirit' ? getSpirit(id) : getSpell(kind, id);
  if (!spell) { toast('Заклинание не найдено.', 'danger'); return; }
  const others = battle.state.actors.filter((a) => a.side === actor.side && a.uid !== actor.uid && !isOut(a));
  const enemies = battle.state.actors.filter((a) => a.side !== actor.side && !isOut(a));
  const selectField = (label, idAttr, options, selected) => `<label class="field"><span class="field-label">${esc(label)}</span><select class="select" id="${idAttr}">${options.map(([val, text]) => `<option value="${esc(val)}" ${val === selected ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
  let fields = '';
  let setup = null;
  if (kind === 'folk' && ['folkSharp', 'folkFireblade', 'folkFirearrow'].includes(id)) {
    const weapons = magicWeaponEligible(actor, id);
    if (weapons.length) {
      fields = `<div class="cast-fields">${selectField('Оружие в руках', 'castWeapon', weapons.map((w) => [w.uid, `${w.name} · урон ${w.damage}`]), weapons[0].uid)}</div><div class="info-callout">${icon('info')}<span>${esc(spell.desc)}</span></div>`;
    } else {
      fields = `<div class="info-callout">${icon('alert')}<span>Нет подходящего оружия в руках. ${id === 'folkFirearrow' ? 'Нужно стрелковое или метательное оружие.' : 'Нужно оружие ближнего боя с костью урона.'}</span></div>`;
    }
  } else if (id === 'folkHeal' || id === 'miracleHealWound') {
    const targets = [actor, ...others].filter((a) => magicDist(actor, a) <= 1.05 + 0.05 && a.locations.some((l) => a.hp[l.key] < a.maxHp[l.key]));
    if (targets.length) {
      fields = `<div class="cast-fields">${selectField('Кому помочь (касание ≤ 1 м)', 'castTarget', targets.map((a) => [a.uid, `${a.name}${a.uid === actor.uid ? ' (себе)' : ''}`]), targets.some((a) => a.uid === actor.uid) ? actor.uid : targets[0].uid)}${selectField('Локация', 'castLoc', [], '')}</div><div class="info-callout">${icon('info')}<span>${esc(spell.desc)}</span></div>`;
      setup = () => {
        const tSel = $('#castTarget', els.modalRoot);
        const lSel = $('#castLoc', els.modalRoot);
        const btn = $('#castConfirmBtn', els.modalRoot);
        const refresh = () => {
          const t = battle.actor(tSel.value);
          const wounded = t ? t.locations.filter((l) => t.hp[l.key] < t.maxHp[l.key]) : [];
          lSel.innerHTML = wounded.map((l) => `<option value="${esc(l.key)}">${esc(l.name)} — ${t.hp[l.key]}/${t.maxHp[l.key]} ОЗ</option>`).join('');
          if (!lSel.options.length) lSel.innerHTML = '<option value="">Нет раненых локаций</option>';
          btn.disabled = !lSel.value;
        };
        tSel.addEventListener('change', refresh);
        lSel.addEventListener('change', () => { btn.disabled = !lSel.value; });
        refresh();
      };
    } else {
      fields = `<div class="info-callout">${icon('alert')}<span>Рядом нет раненых союзников (нужно касание, ≤ 1 м).</span></div>`;
    }
  } else if (kind === 'theism' && id === 'miracleLightning') {
    const range = 10 * (info.limits.theismIntensity || 1);
    const targets = enemies.filter((a) => magicDist(actor, a) <= range + 0.05);
    if (targets.length) {
      fields = `<div class="cast-fields">${selectField(`Цель (дальность ${range} м)`, 'castTarget', targets.map((a) => [a.uid, `${a.name} · ${magicDist(actor, a).toFixed(1)} м`]), targets[0].uid)}</div><div class="info-callout">${icon('info')}<span>${esc(spell.desc)} Интенсивность чуда: ${info.limits.theismIntensity} → ${Math.max(1, Math.floor(info.limits.theismIntensity / 2))}d6.</span></div>`;
    } else {
      fields = `<div class="info-callout">${icon('alert')}<span>В радиусе ${range} м нет противников.</span></div>`;
    }
  } else if (kind === 'theism' && id === 'miracleTrueshot') {
    const range = 10 * (info.limits.theismIntensity || 1);
    const targets = [actor, ...others].filter((a) => magicDist(actor, a) <= range + 0.05);
    if (targets.length) fields = `<div class="cast-fields">${selectField(`Получатель (дальность ${range} м)`, 'castTarget', targets.map((a) => [a.uid, `${a.name}${a.uid === actor.uid ? ' (себе)' : ''}`]), actor.uid)}</div><div class="info-callout">${icon('info')}<span>${esc(spell.desc)}</span></div>`;
    else fields = `<div class="info-callout">${icon('alert')}<span>В радиусе ${range} м нет подходящих получателей.</span></div>`;
  } else if (kind === 'sorcery') {
    const targetOptions = id === 'sorcerySlow' ? enemies : [actor, ...others, ...enemies];
    fields = `<div class="cast-fields">${selectField(id === 'sorcerySlow' ? 'Цель (только противник)' : 'Цель', 'castTarget', targetOptions.map((a) => [a.uid, `${a.name}${a.uid === actor.uid ? ' (себе)' : ` · ${a.side === actor.side ? 'союзник' : 'противник'}`}`]), actor.uid)}
      <div class="cast-shaping">
        <label class="field"><span class="field-label">Дальность (очки)</span><input class="inp" id="castRange" type="number" min="0" max="${info.limits.shapingPool}" value="0"></label>
        <label class="field"><span class="field-label">Длительность (очки)</span><input class="inp" id="castDuration" type="number" min="0" max="${info.limits.shapingPool}" value="0"></label>
        <label class="field"><span class="field-label">Магнитуда (очки)</span><input class="inp" id="castMagnitude" type="number" min="0" max="${info.limits.shapingPool}" value="0"></label>
      </div>
      <div class="magic-hint" id="castShapeInfo"></div></div>
      <div class="info-callout">${icon('info')}<span>${esc(spell.desc)}</span></div>
      <div class="magic-hint">Дальность: 0 — касание, 1 — 1×POW, 2 — 5×POW, 3 — 10×POW, 4 — 50×POW, 5 — 100×POW метров. Длительность: POW × (1 + очки) минут (по истечении эффект снимается в начале раунда). Магнитуда: 1 + очки. Любое изменённое очко формирования добавляет ход подготовки: 1 ход + сумма очков; ранение или движение прервут каст.</div>`;
    setup = () => {
      const inputs = ['#castRange', '#castDuration', '#castMagnitude'].map((s) => $(s, els.modalRoot));
      const note = $('#castShapeInfo', els.modalRoot);
      const btn = $('#castConfirmBtn', els.modalRoot);
      const update = () => {
        const pts = inputs.reduce((s, el) => s + Math.max(0, Math.floor(Number(el.value) || 0)), 0);
        const cost = 1 + pts;
        note.innerHTML = `Очки формирования: <b>${pts} / ${info.limits.shapingPool}</b> · стоимость <b>${cost} MP</b> · Интенсивность ${info.limits.sorceryIntensity}`;
        btn.disabled = pts > info.limits.shapingPool || actor.mp.current < cost;
      };
      inputs.forEach((el) => el.addEventListener('input', update));
      update();
    };
  } else if (kind === 'spirit') {
    const hostiles = enemies.filter((a) => magicDist(actor, a) <= spell.pow + 0.05);
    const allies = [actor, ...others].filter((a) => magicDist(actor, a) <= spell.pow + 0.05);
    const pool = spell.hostile ? hostiles : allies;
    if (pool.length) {
      fields = `<div class="cast-fields">${selectField(`${spell.hostile ? 'Вражеская цель' : 'Получатель'} (радиус ${spell.pow} м)`, 'castTarget', pool.map((a) => [a.uid, `${a.name} · ${magicDist(actor, a).toFixed(1)} м${battle._wardSpiritsValue(a) >= spell.intensity ? ' · под Духовным блоком' : ''}`]), pool[0].uid)}</div><div class="info-callout">${icon('info')}<span>${esc(spell.desc)}</span></div><div class="magic-hint">Интенсивность духа: ${spell.intensity} · POW ${spell.pow} / предел связывания ${info.limits.bindingLimit} · воззвание стоит 1 MP (крит — 0), крит. провал рвёт связь.</div>`;
    } else {
      fields = `<div class="info-callout">${icon('alert')}<span>В радиусе ${spell.pow} м нет подходящих целей.</span></div>`;
    }
  } else {
    fields = `<div class="info-callout">${icon('info')}<span>${esc(spell.desc)}</span></div>`;
  }
  const footer = `<div class="modal-foot-note">Стоимость действия: <b style="color:var(--gold-hi)">1 ОД</b> · MP ${actor.mp.current}/${actor.mp.max}<br>После сотворения ход бойца завершится</div>
    <div class="modal-foot-actions"><button class="btn btn-outline" type="button" id="castCancelBtn">${icon('x')} Назад</button><button class="btn btn-gold" type="button" id="castConfirmBtn" data-autofocus ${fields.includes('Нет подходящего') || fields.includes('Рядом нет') || fields.includes('В радиусе') ? 'disabled' : ''}>${icon('sparkle')} ${kind === 'sorcery' ? 'Сотворить / начать каст' : 'Сотворить'}</button></div>`;
  modalOpen(shellHtml({ eyebrow: 'Магия · выбор параметров', title: spell.name, subtitle: `${actor.name} · ${kind === 'spirit' ? 'воззвание к духу' : 'заклинание'}`, iconName: 'sparkle', body: `<div class="cast-body">${fields}</div>`, footer }), { size: 'md', kind: 'cast', closable: true, onClose: () => { /* возврат в список магии */ } });
  const root = els.modalRoot;
  if (setup) setup();
  const cancel = $('#castCancelBtn', root);
  if (cancel) cancel.addEventListener('click', () => openMagicModal(actorId));
  const btn = $('#castConfirmBtn', root);
  btn.addEventListener('click', () => {
    const snapshot = battle.exportState();
    let result = null;
    try {
      const targetId = $('#castTarget', root)?.value;
      if (kind === 'folk') result = battle.castFolkSpell(id, { actorId, weaponUid: $('#castWeapon', root)?.value, targetId: targetId ?? actorId, locKey: $('#castLoc', root)?.value });
      else if (kind === 'theism') result = battle.castMiracle(id, { actorId, targetId: targetId ?? actorId, locKey: $('#castLoc', root)?.value });
      else if (kind === 'mysticism') result = battle.castMysticTalent(id, { actorId });
      else if (kind === 'sorcery') result = battle.castSorcery(id, { actorId, targetId: targetId ?? actorId, shaping: { range: Number($('#castRange', root)?.value) || 0, duration: Number($('#castDuration', root)?.value) || 0, magnitude: Number($('#castMagnitude', root)?.value) || 0 } });
      else result = battle.castSpirit(id, { actorId, targetId: targetId ?? actorId });
    } catch (err) {
      try { battle.restore(snapshot); } catch { /* noop */ }
      toast(err.message || 'Заклинание не удалось.', 'danger', 'alert', 4200);
      return;
    }
    pushUndoSnapshot(snapshot);
    closeModal({ force: true, silent: true });
    renderAll();
    saveNow();
    const good = result.success !== false && !result.resisted && !result.evaded;
    playSfx(result.success ? 'dice' : 'tick');
    toast(result.text || (result.success ? 'Заклинание сотворено.' : 'Заклинание не сработало.'), good ? 'gold' : result.success === false ? 'danger' : 'info', 'sparkle', 5600);
    if (battle.state.finished) openVictoryModal();
  });
}

// ─────────────────────────── Конструктор боя ───────────────────────────
function builderFromBattle() {
  if (!battle) return null;
  const entries = battle.state.actors.map((a, i) => ({
    key: i + 1, templateId: a.templateId, side: a.side, controller: a.controller,
  }));
  return {
    mapId: battle.state.mapId,
    title: battle.state.title && battle.state.title !== 'Свой бой' ? battle.state.title : 'Свой бой',
    entries,
    nextKey: entries.length + 1,
  };
}

function openBuilder({ prefill = null } = {}) {
  const mapIds = new Set(getMapList().map((m) => m.id));
  if (prefill) {
    ui.builder = {
      mapId: mapIds.has(prefill.mapId) ? prefill.mapId : 'stones',
      title: prefill.title || 'Свой бой',
      entries: prefill.entries.map((e, i) => ({ ...e, key: i + 1 })),
      nextKey: prefill.entries.length + 1,
    };
  } else {
    ui.builder = {
      mapId: 'stones',
      title: 'Свой бой',
      entries: [
        { key: 1, templateId: 'anathaim', side: 'blue', controller: 'p1' },
        { key: 2, templateId: 'wolf', side: 'red', controller: 'gm' },
      ],
      nextKey: 3,
    };
  }
  renderBuilderModal();
}

function renderBuilderModal() {
  const b = ui.builder;
  if (!b) return;
  const blue = b.entries.filter((e) => e.side === 'blue').length;
  const red = b.entries.filter((e) => e.side === 'red').length;
  const mapList = getMapList();
  const map = mapList.find((m) => m.id === b.mapId) || mapList[0];
  if (map.id !== b.mapId) b.mapId = map.id;
  const ready = b.entries.length >= 2 && blue > 0 && red > 0 && b.entries.length <= 12;
  const mapsHtml = mapList.map((m) => `<button class="map-choice${m.id === b.mapId ? ' is-active' : ''}${m.custom ? ' map-choice--custom' : ''}" type="button" data-builder-map="${m.id}" title="${esc(m.name)} — ${esc(m.subtitle)}${m.custom ? ' · своя карта' : ''}"><img src="${m.image}" alt=""><span>${esc(m.name)}${m.custom ? ' <small>· своя</small>' : ''}</span></button>`).join('');
  const lineupHtml = b.entries.length ? b.entries.map((e) => {
    const tpl = getRoster(e.templateId);
    const side = sideById(e.side);
    if (!tpl) {
      return `<div class="lineup-row is-${e.side}" data-lineup-key="${e.key}">
        <span class="lineup-name" style="color:var(--blood)">Шаблон удалён (${esc(e.templateId)})</span>
        <span></span><span></span>
        <button class="lineup-remove" type="button" data-builder-remove="${e.key}" title="Убрать бойца" aria-label="Убрать отсутствующий шаблон">${icon('x')}</button>
      </div>`;
    }
    return `<div class="lineup-row is-${e.side}" data-lineup-key="${e.key}">
      <img src="${tpl.art}" alt="" title="${esc(tpl.fullName)}">
      <span class="lineup-name" title="${esc(tpl.fullName)}">${esc(tpl.name)}</span>
      <select class="select" data-builder-side="${e.key}" aria-label="Сторона ${esc(tpl.name)}">
        <option value="blue" ${e.side === 'blue' ? 'selected' : ''}>${esc(sidesName('blue'))}</option>
        <option value="red" ${e.side === 'red' ? 'selected' : ''}>${esc(sidesName('red'))}</option>
      </select>
      <select class="select" data-builder-controller="${e.key}" aria-label="Управляющий ${esc(tpl.name)}">
        ${CONTROLLERS.map((c) => `<option value="${c.id}" ${e.controller === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      </select>
      <button class="lineup-remove" type="button" data-builder-remove="${e.key}" title="Убрать бойца" aria-label="Убрать ${esc(tpl.name)}">${icon('x')}</button>
    </div>`;
  }).join('') : `<div class="lineup-empty">Состав пуст. Добавьте бойцов из библиотеки справа — героев и существ можно смешивать в любом порядке и брать в нескольких экземплярах.</div>`;
  const libraryHtml = getRosterList().map((tpl) => `<div class="library-card${tpl.custom ? ' library-card--custom' : ''}" style="--libc:${tpl.camp === 'hero' ? 'var(--blue)' : 'var(--red)'}" title="${esc(tpl.fullName || tpl.name)}">
    <img src="${tpl.art}" alt="" title="${esc(tpl.fullName)}">
    <div class="library-text"><strong>${esc(tpl.name)}${tpl.custom ? ' <span class="custom-mark">свой</span>' : ''}</strong><small>${esc(tpl.role || (tpl.kind === 'creature' ? 'существо' : 'боец'))} · ${tpl.camp === 'hero' ? 'герой' : tpl.camp === 'rival' ? 'соперник' : tpl.camp === 'beast' ? 'зверь' : 'противник'}</small></div>
    ${tpl.custom ? `<button class="library-add library-edit" type="button" data-builder-edit="${esc(tpl.id)}" title="Редактировать: ${esc(tpl.fullName)}" aria-label="Редактировать ${esc(tpl.fullName)}">${icon('settings')}</button>` : ''}
    <button class="library-add" type="button" data-builder-add="${tpl.id}" title="Добавить: ${esc(tpl.fullName)}" aria-label="Добавить ${esc(tpl.fullName)}">${icon('plus')}</button>
  </div>`).join('');
  const hint = !ready
    ? (b.entries.length < 2 ? 'Нужны хотя бы два бойца.' : blue === 0 || red === 0 ? 'Нужны бойцы по обе стороны: хотя бы один на синем и один на красном.' : 'Слишком много бойцов.')
    : `На карте «${esc(map.name)}»: ${blue} на стороне Знамени Зари, ${red} на стороне Багрового Рока. Все бойцы управляются вручную.`;
  const body = `
    <div class="builder" data-builder>
      <div class="builder-top">
        <label class="field"><span class="field-label">Название боя</span><input class="input" id="builderTitleInput" type="text" maxlength="48" value="${esc(b.title)}" placeholder="Например: Засада у мельницы"></label>
        <label class="field"><span class="field-label">Карта</span><select class="select" id="builderMapSelect">${mapList.map((m) => `<option value="${m.id}" ${m.id === b.mapId ? 'selected' : ''}>${esc(m.name)}${m.custom ? ' · своя' : ''} (${m.cols}×${m.rows} м)</option>`).join('')}</select></label>
        <button class="btn btn-outline builder-map-editor" type="button" id="builderMapEditorBtn">${icon('settings')} Редактор карт</button>
      </div>
      <div class="builder-maps" style="margin-bottom:14px">${mapsHtml}</div>
      <div class="builder-grid">
        <div>
          <div class="builder-col-title">Состав боя <span>${b.entries.length} / 12 · 🛡 ${blue} : ⚔ ${red}</span></div>
          <div class="lineup" id="builderLineup">${lineupHtml}</div>
          <p class="builder-hint${ready ? '' : ' is-warn'}" id="builderHint">${hint}</p>
        </div>
        <div>
          <div class="builder-col-title">Библиотека бойцов <span>${getRosterList().length} шаблонов · нажмите +, чтобы добавить</span></div>
          <button class="btn btn-outline btn-sm builder-new-char" type="button" id="builderNewCharBtn">${icon('plus')} Создать своего бойца или существо</button>
          <div class="library-grid">${libraryHtml}</div>
        </div>
      </div>
    </div>`;
  const footer = `
    <div class="modal-foot-note">Каждому бойцу — свой управляющий: игрок или Мастер.</div>
    <div class="modal-foot-actions">
      <button class="btn btn-outline" type="button" id="builderClearBtn">${icon('x')} Очистить</button>
      <button class="btn btn-gold" type="button" id="builderStartBtn" data-autofocus ${ready ? '' : 'disabled'}>${icon('sword')} Начать бой${b.entries.length ? ` (${b.entries.length})` : ''}</button>
    </div>`;
  modalOpen(shellHtml({ eyebrow: 'Конструктор боя', title: 'Свой бой', subtitle: 'Любая карта, любые бойцы и управляющие', iconName: 'grid', body, footer }), { size: 'xl', kind: 'builder', closable: true });
  wireBuilderModal();
}

function sidesName(id) {
  return SIDES[id]?.name || id;
}

function wireBuilderModal() {
  const root = els.modalRoot;
  const b = ui.builder;
  if (!b) return;
  const titleInput = $('#builderTitleInput', root);
  titleInput?.addEventListener('input', () => { b.title = titleInput.value; });
  const mapSelect = $('#builderMapSelect', root);
  mapSelect?.addEventListener('change', () => { b.mapId = mapSelect.value; renderBuilderModal(); playSfx('tick'); });
  $('#builderMapEditorBtn', root)?.addEventListener('click', () => {
    playSfx('select');
    mapEditor.openMapEditor(null, {
      onClose: (savedId) => {
        if (!ui.builder) return;
        if (savedId) ui.builder.mapId = savedId;
        renderBuilderModal();
        if (savedId) toast('Карта сохранена и выбрана для боя.', 'gold', 'grid', 3200);
      },
    });
  });
  $$('[data-builder-map]', root).forEach((btn) => btn.addEventListener('click', () => {
    b.mapId = btn.dataset.builderMap; playSfx('tick'); renderBuilderModal();
  }));
  $$('[data-builder-add]', root).forEach((btn) => btn.addEventListener('click', () => {
    if (b.entries.length >= 12) { toast('В отряде уже 12 бойцов — это максимум для одной карты.', 'info'); return; }
    const id = btn.dataset.builderAdd;
    const tpl = getRoster(id);
    if (!tpl) { toast('Шаблон не найден. Библиотека обновлена.', 'danger'); reloadCustomTemplates(); renderBuilderModal(); return; }
    const defaultSide = tpl.defaultSide ?? (tpl.camp === 'hero' ? 'blue' : 'red');
    const defaultController = tpl.defaultController ?? (defaultSide === 'blue' ? 'p1' : 'gm');
    b.entries.push({ key: b.nextKey++, templateId: id, side: defaultSide, controller: defaultController });
    playSfx('select');
    renderBuilderModal();
    const lineup = $('#builderLineup', els.modalRoot);
    if (lineup) lineup.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }));
  $$('[data-builder-remove]', root).forEach((btn) => btn.addEventListener('click', () => {
    const key = Number(btn.dataset.builderRemove);
    b.entries = b.entries.filter((e) => e.key !== key);
    playSfx('tick');
    renderBuilderModal();
  }));
  $$('[data-builder-side]', root).forEach((sel) => sel.addEventListener('change', () => {
    const key = Number(sel.dataset.builderSide);
    const e = b.entries.find((x) => x.key === key);
    if (e) e.side = sel.value;
    playSfx('tick');
    renderBuilderModal();
  }));
  $$('[data-builder-controller]', root).forEach((sel) => sel.addEventListener('change', () => {
    const key = Number(sel.dataset.builderController);
    const e = b.entries.find((x) => x.key === key);
    if (e) e.controller = sel.value;
    playSfx('tick');
  }));
  $('#builderClearBtn', root)?.addEventListener('click', () => { b.entries = []; playSfx('tick'); renderBuilderModal(); });
  $('#builderStartBtn', root)?.addEventListener('click', () => startCustomFromBuilder());
  $('#builderNewCharBtn', root)?.addEventListener('click', () => {
    openEditorFromUi(null, 'builder');
  });
  $$('[data-builder-edit]', root).forEach((btn) => btn.addEventListener('click', () => {
    openEditorFromUi(btn.dataset.builderEdit, 'builder');
  }));
}

function startCustomFromBuilder() {
  const b = ui.builder;
  if (!b) return;
  const blue = b.entries.filter((e) => e.side === 'blue').length;
  const red = b.entries.filter((e) => e.side === 'red').length;
  if (b.entries.length < 2 || !blue || !red) { toast('Для боя нужны хотя бы один боец на каждой стороне.', 'danger'); return; }
  try {
    const newBattle = createCustomBattle({
      mapId: b.mapId,
      title: (b.title || '').trim() || 'Свой бой',
      roster: b.entries.map((e) => ({ templateId: e.templateId, side: e.side, controller: e.controller })),
    }, { rng });
    closeModal({ force: true, silent: true });
    battle = newBattle;
    afterBattleStart({ greet: true });
  } catch (err) {
    console.error(err);
    toast(err.message || 'Не удалось собрать бой.', 'danger');
  }
}

// ─────────────────────────── Инспектор: удача ───────────────────────────
function handleInspectorAction(action) {
  if (!battle) return;
  if (action === 'luckAp') {
    try {
      pushUndo();
      battle.useLuckForAP(ui.selectedId);
      playSfx('luck');
      toast('Отчаянное усилие: +1 ОД за Очко удачи.', 'gold', 'clover', 2800);
      renderAll();
      saveNow();
    } catch (err) { toast(err.message, 'danger'); }
  } else if (action === 'soften') {
    try {
      pushUndo();
      battle.softenWound(ui.selectedId);
      playSfx('luck');
      toast('Удача обращает тяжёлое ранение в серьёзное.', 'gold', 'clover', 3200);
      renderAll();
      saveNow();
    } catch (err) { toast(err.message, 'danger'); }
  }
}

// ─────────────────────────── События ───────────────────────────
function bindEvents() {
  els.scenarioCards.innerHTML = scenarioCardsHtml();

  // Лендинг: сценарии и кнопки
  els.landing.addEventListener('click', (e) => {
    const scenario = e.target.closest('[data-scenario]');
    if (scenario) { playSfx('select'); startScenario(scenario.dataset.scenario); return; }
  });

  // Общие data-action (лендинг, топбар)
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    handleDataAction(el.dataset.action, e);
  });

  els.continueBtn.addEventListener('click', () => { playSfx('select'); continueSaved(); });

  // Ростер
  els.rosterList.addEventListener('click', (e) => {
    const card = e.target.closest('[data-actor-uid]');
    if (!card || !battle) return;
    clearBoardMode();
    closeMore();
    ui.selectedId = card.dataset.actorUid;
    renderAll();
    playSfx('tick');
  });

  // Панель хода и её меню
  els.turnbar.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-turn-action]');
    if (!btn || btn.disabled) return;
    e.stopPropagation();
    handleTurnAction(btn.dataset.turnAction);
  });

  // Поле: токены, клетки перемещения, отмена режима
  els.tokenLayer.addEventListener('click', (e) => {
    const token = e.target.closest('[data-token-uid]');
    if (!token) return;
    onTokenClick(token.dataset.tokenUid);
  });
  els.board.addEventListener('pointermove', (e) => {
    if (ui.mode === 'move') updateMoveGhost(e);
  });
  els.board.addEventListener('pointerleave', () => {
    if (ui.mode === 'move' && ui.moveGhost) { ui.moveGhost = null; renderFieldOverlay(); }
  });
  els.boardCancel.addEventListener('click', () => {
    clearBoardMode();
    closeMore();
    renderAll();
  });
  // Клик по пустому месту поля в режиме выбора цели не должен случайно выбирать токенов — просто снимаем выделение? Оставляем режим, подсказка остаётся.
  els.board.addEventListener('click', (e) => {
    if (e.target.closest('.token') || e.target.closest('.board-cancel')) return;
    if (ui.mode === 'move') {
      const p = boardPointFromEvent(e);
      if (p) onBoardMoveClick(p.x, p.y);
      return;
    }
    if (ui.moreOpen) { closeMore(); renderTurnbar(); }
  });

  // Инспектор
  els.inspector.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-insp-action]');
    if (!btn) return;
    handleInspectorAction(btn.dataset.inspAction);
  });

  // Верхняя кнопка отмены
  els.undoBtn.addEventListener('click', undo);

  // Модальные окна: клик по фону, крестику и т.п.
  els.modalRoot.addEventListener('click', (e) => {
    if (e.target.closest('[data-modal-close]')) {
      e.preventDefault();
      closeModal();
      return;
    }
    if (e.target.matches('[data-modal-backdrop]')) closeModal();
  });

  // Глобальный клик: закрыть меню «Ещё», если кликнули мимо
  document.addEventListener('click', (e) => {
    if (!ui.moreOpen || ui.screen !== 'game') return;
    if (e.target.closest('.more-wrap')) return;
    closeMore();
    renderTurnbar();
  });

  // Клавиатура
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (ui.modal) {
      if (ui.modal.closable) closeModal();
      return;
    }
    if (ui.moreOpen) { closeMore(); renderTurnbar(); return; }
    if (ui.mode !== 'idle') { clearBoardMode(); renderAll(); }
  });

  window.addEventListener('resize', fitBoard);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => fitBoard()).observe(els.boardWrap);
  }
}

function handleDataAction(action, e) {
  if (!action) return;
  if (action === 'go-landing') {
    e?.preventDefault?.();
    if (ui.screen === 'game') showLanding();
    return;
  }
  if (action === 'open-howto') { if (ui.modal) closeModal({ force: true, silent: true }); openHowto(); return; }
  if (action === 'open-reference') { if (ui.modal) closeModal({ force: true, silent: true }); openReference('cycle'); return; }
  if (action === 'open-builder') { if (ui.modal) closeModal({ force: true, silent: true }); openBuilder(); return; }
  if (action === 'open-editor') {
    const fromGame = ui.screen === 'game' && Boolean(battle);
    const returnTo = fromGame ? 'game' : 'landing';
    if (fromGame) saveNow();
    openEditorFromUi(null, returnTo);
    return;
  }
  if (action === 'open-game-menu') { if (ui.screen === 'game' && battle) { closeMore(); clearBoardMode(); renderAll(); openGameMenu(); } return; }
  if (action === 'open-journal') { if (ui.screen === 'game' && battle) openJournal(); return; }
}

function init() {
  ({ openEditor, closeEditor } = createEditor({
    modalOpen,
    closeModal,
    shellHtml,
    notify: (message, tone = 'info', iconName = null, ms = 3600) => toast(message, tone, iconName, ms),
  }));
  mapEditor = createMapEditor({
    els,
    modalOpen,
    closeModal,
    shellHtml,
    notify: (message, tone = 'info', iconName = null, ms = 3600) => toast(message, tone, iconName, ms),
    onCancel: () => { if (ui.builder) renderBuilderModal(); },
  });
  bindEvents();
  refreshContinue();
  // Стартовый экран — лендинг; игра скрыта.
  ui.screen = 'landing';
}

// Небольшой публичный отладочный интерфейс (удобно для e2e-тестов и консоли браузера).
window.__mythras = {
  get battle() { return battle; },
  get ui() { return ui; },
  startScenario,
  continueSaved,
  openBuilder,
  openJournal,
  handleTurnAction,
  onTokenClick,
  renderAll,
};

init();
