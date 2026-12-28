// Сквозная проверка игры в установленном Microsoft Edge (headless).
// Запуск: node tests/e2e.mjs   (сервер должен быть запущен на http://127.0.0.1:4173)
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const edge = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const shots = 'tmp/e2e';
await mkdir(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: edge, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU' });
const page = await context.newPage();
const errors = [];
const failedRequests = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => failedRequests.push(`${r.url()} — ${r.failure()?.errorText}`));

const shot = async (name) => {
  await page.waitForTimeout(180);
  await page.screenshot({ path: `${shots}/${name}.png` });
};
const wait = (ms) => page.waitForTimeout(ms);
const gameState = () => page.evaluate(() => {
  const b = window.__mythras.battle;
  return b ? { ...b.exportState(), pending: null, log: undefined, actors: b.state.actors } : null;
});
const closeModal = async () => {
  await page.locator('.modal-panel [data-modal-close]').first().click();
  await wait(180);
};
const logStep = (name) => console.log(`\n▸ ${name}`);
const openMenuAction = async (action) => {
  await page.locator('.topbar-right [data-action="open-game-menu"]').click();
  await wait(180);
  await page.locator(`[data-menu-action="${action}"]`).click();
  await wait(380);
};

// ─────────────── Лендинг и справка ───────────────
logStep('Лендинг, справка и редактор');
await page.goto(base, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await wait(300);
assert.equal(await page.title(), 'Клинки Мифраса — симулятор боя Mythras');
assert.equal(await page.locator('.scenario-card').count(), 4);
assert.equal(await page.locator('#continueBtn').isHidden(), true, 'без сохранения кнопка «Продолжить» скрыта');
const landingOverflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
console.log('  landing overflow px:', landingOverflow);
assert.ok(landingOverflow <= 3, `лендинг должен помещаться в 1440×900 (overflow ${landingOverflow})`);
await shot('01-landing');

await page.locator('.landing-links [data-action="open-howto"]').click();
await wait(200);
assert.equal(await page.locator('.modal-title').innerText(), 'Как играть');
assert.equal(await page.locator('.howto-step').count(), 6);
await shot('02-how-to-play');
await page.locator('#howtoToRef').click();
await wait(200);
assert.equal(await page.locator('.modal-title').innerText(), 'Справочник');
assert.equal(await page.locator('.ref-tab').count(), 5);
await page.locator('[data-ref-tab="effects"]').click();
await wait(120);
const effectRows = await page.locator('[data-ref-pane="effects"] .ref-table tbody tr').count();
assert.ok(effectRows >= 36, `в справочнике должно быть не меньше 36 эффектов, сейчас ${effectRows}`);
await shot('03-reference-effects');
await page.locator('[data-ref-tab="reach"]').click();
await wait(120);
assert.ok((await page.locator('[data-ref-pane="reach"] .ref-card').count()) >= 6);
await shot('03b-reference-reach');
await closeModal();
assert.equal(await page.locator('#modalRoot .modal-panel').count(), 0);

// ─────────────── Редактор собственного существа ───────────────
await page.locator('.landing-links [data-action="open-editor"]').click();
await wait(260);
assert.equal(await page.locator('.modal-title').innerText(), 'Новый боец или существо');
assert.equal(await page.locator('#editorSaveBtn').isDisabled(), true, 'без имени сохранение недоступно');
await page.locator('[data-edit-path="name"]').fill('Морра');
assert.equal(await page.locator('#editorSaveBtn').isDisabled(), false);
await page.selectOption('[data-edit-path="kind"]', 'creature');
await page.selectOption('[data-edit-path="camp"]', 'beast');
await page.selectOption('[data-edit-path="anatomyPreset"]', 'custom');
await wait(150);
assert.match(await page.locator('#editorErrors').innerText(), /Всё готово/);
// Меняем ключ локации, чтобы проверить миграцию ОЗ и брони.
await page.locator('[data-edit-path="locations.0.name"]').fill('Хвост');
await page.locator('[data-edit-path="locations.0.key"]').fill('tail');
await page.locator('[data-edit-path="locations.0.key"]').press('Tab');
await wait(150);
assert.equal(await page.locator('[data-edit-path="hp.tail"]').count(), 1, 'ОЗ должны переехать на новый ключ локации');
assert.equal(await page.locator('[data-edit-path="armor.tail.ap"]').count(), 1);
// Добавляем своё оружие и проверяем валидацию формулы.
await page.locator('[data-editor-action="add-weapon"]').click();
await wait(150);
const firstWeaponName = page.locator('[data-edit-path="weapons.0.baseDef.name"]');
await firstWeaponName.fill('Хвост-хлыст');
await page.locator('[data-edit-path="weapons.0.baseDef.damage"]').fill('abc');
await wait(120);
assert.equal(await page.locator('#editorSaveBtn').isDisabled(), true, 'некорректная формула должна блокировать сохранение');
assert.match(await page.locator('#editorErrors').innerText(), /Некорректная формула/);
await page.locator('[data-edit-path="weapons.0.baseDef.damage"]').fill('1d8');
await page.locator('[data-edit-path="weapons.0.baseDef.damage"]').press('Tab');
await page.selectOption('[data-edit-path="weapons.0.baseDef.reach"]', '3');
await page.selectOption('[data-edit-path="weapons.0.styleId"]', 'style1');
await wait(150);
assert.match(await page.locator('#editorErrors').innerText(), /Всё готово/);
assert.equal(await page.locator('#editorSaveBtn').isDisabled(), false);
await shot('04-editor');
await page.locator('#editorSaveBtn').click();
await wait(320);
assert.equal(await page.locator('.modal-panel').count(), 0, 'после сохранения редактор закрывается');
assert.match(await page.locator('.scenario-card--custom').innerText(), /10 шаблонов/);
const savedTemplates = await page.evaluate(() => JSON.parse(localStorage.getItem('mythras-blades-custom-templates-v1')));
const customTemplate = Object.values(savedTemplates).find((t) => t.name === 'Морра');
assert.ok(customTemplate, 'шаблон сохранён в localStorage');
assert.equal(customTemplate.kind, 'creature');
assert.equal(customTemplate.anatomy, 'custom');
assert.ok(customTemplate.anatomyDef.locations.some((l) => l.key === 'tail' && l.name === 'Хвост'));
assert.ok(customTemplate.hp.tail > 0);
assert.equal(customTemplate.weapons[0].customBase.name, 'Хвост-хлыст');
assert.equal(customTemplate.weapons[0].customBase.reach, 3);

// ─────────────── Конструктор ───────────────
logStep('Конструктор боя и свободное перемещение');
await page.locator('.scenario-card--custom').click();
await wait(260);
assert.equal(await page.locator('.modal-title').innerText(), 'Свой бой');
assert.equal(await page.locator('.lineup-row').count(), 2);
assert.equal(await page.locator('#builderStartBtn').isDisabled(), false);
assert.equal(await page.locator('.library-card').count(), 10, 'в библиотеке 9 встроенных и 1 свой шаблон');
const customLib = page.locator('.library-card--custom');
assert.match(await customLib.innerText(), /Морра/);
// Редактирование своего шаблона из конструктора и возврат.
await customLib.locator('[data-builder-edit]').click();
await wait(240);
assert.equal(await page.locator('.modal-title').innerText(), 'Редактирование бойца');
assert.equal(await page.locator('[data-edit-path="name"]').inputValue(), 'Морра');
assert.equal(await page.locator('.editor-weapon').count(), 1);
await closeModal();
assert.equal(await page.locator('.modal-title').innerText(), 'Свой бой');

await page.locator('#builderTitleInput').fill('Засада у ольшаника');
await page.locator('#builderMapSelect').selectOption('forest');
await wait(220);
assert.equal(await page.inputValue('#builderTitleInput'), 'Засада у ольшаника', 'название сохраняется при перерисовке');
await page.locator('[data-builder-map="forest"]').click();
await wait(200);
await page.locator('[data-builder-add="bear"]').click();
await wait(200);
assert.equal(await page.locator('.lineup-row').count(), 3);
await page.locator('#builderClearBtn').click();
await wait(200);
assert.equal(await page.locator('.lineup-row').count(), 0);
assert.equal(await page.locator('#builderStartBtn').isDisabled(), true, 'без бойцов нельзя начать');
const customId = customTemplate.id;
for (const id of ['anathaim', 'varron', 'eira', customId, 'wolf']) {
  await page.locator(`[data-builder-add="${id}"]`).click();
  await wait(110);
}
assert.equal(await page.locator('.lineup-row').count(), 5);
assert.equal(await page.locator('#builderStartBtn').isDisabled(), false);
await shot('05-builder');
await page.locator('#builderStartBtn').click();
await wait(500);
assert.equal(await page.locator('#game').isVisible(), true);
assert.equal(await page.locator('#gameTitle').innerText(), 'Засада у ольшаника');
const customState = await gameState();
assert.equal(customState.mode, 'custom');
assert.equal(customState.mapId, 'forest');
assert.equal(customState.actors.length, 5);
assert.equal(customState.actors.filter((a) => a.side === 'blue').length, 3);
assert.equal(customState.actors.filter((a) => a.side === 'red').length, 2);
assert.ok(customState.actors.some((a) => a.uid.includes('wolf')));
const customActor = customState.actors.find((a) => a.custom);
assert.ok(customActor, 'своё существо участвует в бою');
assert.equal(customActor.name, 'Морра');
assert.equal(customActor.locations.length, 7);
assert.ok(customActor.locations.some((l) => l.key === 'tail' && l.name === 'Хвост'));
assert.ok(customActor.weapons.some((w) => w.name === 'Хвост-хлыст' && w.reach === 3 && w.size === 1));
assert.ok(customActor.weapons.some((w) => w.fallbackUnarmed), 'безоружный удар добавляется автоматически');
assert.equal(await page.locator('.token').count(), 5);
await shot('06-custom-battle');

// Свободное перемещение: выбираем точку, свободную от препятствий и других бойцов.
const beforeMove = await gameState();
const activeMove = beforeMove.activeActor;
const beforeActor = beforeMove.actors.find((a) => a.uid === activeMove);
assert.equal(await page.locator('[data-turn-action="move"]').isVisible(), true, 'вне соприкосновения доступно перемещение');
await page.locator('[data-turn-action="move"]').click();
await wait(220);
assert.equal(await page.locator('#board .field-move-range').count(), 1, 'показан радиус перемещения');
assert.equal(await page.locator('#board .field-reach').count(), 1, 'показано кольцо досягаемости');
assert.equal(await page.locator('#boardBanner').isVisible(), true);
const dest = await page.evaluate(() => {
  const b = window.__mythras.battle;
  const a = b.getActive();
  const speed = b.moveInfo(a.uid).speed;
  for (let r = Math.min(1.2, speed); r <= Math.min(speed, 4.5); r += 0.25) {
    for (let k = 0; k < 24; k++) {
      const ang = (k * Math.PI * 2) / 24;
      const x = a.pos.x + Math.cos(ang) * r;
      const y = a.pos.y + Math.sin(ang) * r;
      const chk = b.canMoveTo(a, x, y);
      if (chk.ok && Math.hypot(x - a.pos.x, y - a.pos.y) >= 1) return { x, y, distance: chk.distance, mapCols: b.map.cols, mapRows: b.map.rows };
    }
  }
  return null;
});
assert.ok(dest, 'должна найтись достижимая точка на свободном поле');
const boardRect = await page.locator('#board').boundingBox();
const px = boardRect.x + (dest.x / dest.mapCols) * boardRect.width;
const py = boardRect.y + (dest.y / dest.mapRows) * boardRect.height;
await page.mouse.move(px, py);
await wait(180);
assert.equal(await page.locator('#moveLayer .field-move-ghost.is-ok').count(), 1, 'призрак показывает допустимую точку');
await shot('07-movement-free-field');
await page.mouse.click(px, py);
await wait(380);
const afterMove = await gameState();
const movedActor = afterMove.actors.find((a) => a.uid === activeMove);
assert.ok(Math.hypot(movedActor.pos.x - dest.x, movedActor.pos.y - dest.y) < 0.02, 'боец переместился в выбранную точку');
assert.ok(Math.hypot(movedActor.pos.x - beforeActor.pos.x, movedActor.pos.y - beforeActor.pos.y) > 0.9);
assert.equal(movedActor.ap.current, beforeActor.ap.current - 1, 'перемещение тратит 1 ОД');
assert.equal(await page.locator('#undoBtn').isDisabled(), false);
assert.ok((await page.locator('.token[data-token-uid="' + activeMove + '"]').getAttribute('style')).includes('left:'), 'токен отрисован в процентах поля');
await page.locator('#undoBtn').click();
await wait(360);
const restoredMove = await gameState();
const restoredActor = restoredMove.actors.find((a) => a.uid === activeMove);
assert.deepEqual(restoredActor.pos, beforeActor.pos);
assert.equal(restoredActor.ap.current, beforeActor.ap.current);
assert.equal(await page.locator('#undoBtn').isDisabled(), true);

// Отмена окна выбора цели не тратит ОД, затем сохранение и продолжение.
await openMenuAction('landing');
assert.equal(await page.locator('#landing').isVisible(), true);
assert.equal(await page.locator('#continueBtn').isVisible(), true);
assert.match(await page.locator('#continueLabel').innerText(), /Засада у ольшаника/);
await shot('08-landing-with-save');
await page.locator('#continueBtn').click();
await wait(480);
assert.equal(await page.locator('#game').isVisible(), true);
const resumed = await gameState();
assert.equal(resumed.title, 'Засада у ольшаника');
assert.equal(resumed.actors.length, 5);
assert.ok(resumed.actors.some((a) => a.custom));
await openMenuAction('landing');

// ─────────────── Дуэль: дистанция, цель, критический удар, эффекты, победа, отмена ───────────────
logStep('Дуэль: атака, спецэффекты, победа и отмена');
await page.locator('[data-scenario="duel"]').click();
await wait(450);
const duel0 = await gameState();
const duelActive = duel0.activeActor;
const duelTarget = duel0.actors.find((a) => a.uid !== duelActive).uid;
assert.equal(await page.locator('.token').count(), 2);
assert.equal(await page.locator('.roster-card').count(), 2);
assert.ok(duel0.actors.every((a) => a.pos.x % 1 === 0.5 && a.pos.y % 1 === 0.5), 'позиции сценария заданы в метрах');
await shot('09-duel-start');
// В соприкосновении доступно изменение дистанции; отмена окна не тратит ОД.
assert.equal(await page.locator('[data-turn-action="disengage"]').isVisible(), true);
await page.locator('[data-turn-action="disengage"]').click();
await wait(200);
assert.equal(await page.locator('.modal-title').innerText(), 'Изменить дистанцию');
assert.ok((await page.locator('#disengageList .choice-row').count()) >= 1);
assert.ok((await page.locator('#distanceModes [data-mode-option]').count()) >= 1);
assert.ok((await page.locator('#distanceReactions [data-reaction-option]').count()) >= 2);
await shot('10-change-distance');
await page.locator('.modal-close').click();
await wait(180);
assert.equal((await gameState()).actors.find((a) => a.uid === duelActive).ap.current, 3);

// Режим выбора цели и отмена
await page.locator('[data-turn-action="attack"]').click();
await wait(200);
assert.equal(await page.locator('.token.is-targetable').count(), 1, 'подсвечена одна допустимая цель');
assert.equal(await page.locator('.token.is-targetable').getAttribute('data-token-uid'), duelTarget);
assert.equal(await page.locator('#boardBanner').isVisible(), true);
await shot('11-target-mode');
await page.locator('#boardCancel').click();
await wait(200);
assert.equal(await page.locator('.token.is-targetable').count(), 0);
assert.equal((await gameState()).actors.find((a) => a.uid === duelActive).ap.current, 3, 'отмена выбора цели не тратит ОД');

// Атака с заранее заданными бросками
await page.locator('[data-turn-action="attack"]').click();
await wait(160);
await page.locator(`[data-token-uid="${duelTarget}"]`).click();
await wait(280);
assert.equal(await page.locator('.modal-title').innerText(), 'Объявить атаку');
const weaponRows = await page.locator('.weapon-pick').count();
assert.ok(weaponRows >= 2);
assert.equal(await page.locator('#attackConfirmBtn').isDisabled(), false);
await shot('12-attack-declaration');
await page.locator('#attackConfirmBtn').click();
await wait(250);
assert.equal(await page.locator('.modal-title').innerText(), 'Защита от атаки');
assert.ok((await page.locator('.defense-option').count()) >= 3);
await shot('13-defense-reaction');
await page.evaluate(() => {
  const vals = [0.045, 0.945, 0.99]; // атака 5 — критический успех; d20=19 → голова; защита не проводится
  let i = 0;
  window.__mythras.battle.rng = () => vals[Math.min(i++, vals.length - 1)];
});
await page.locator('.defense-option[data-defense-option="none"]').click();
await page.locator('#defenseConfirmBtn').click();
await wait(450);
assert.equal(await page.locator('.modal-title').innerText(), 'Обмен ударами');
const enabledEffects = await page.locator('.effect-card:not(.is-disabled)').count();
assert.ok(enabledEffects >= 4, 'при критическом успехе доступны эффекты');
await shot('14-exchange-effects');
await page.locator('[data-effect-card="maxDamage"]').click();
await page.locator('[data-effect-card="bypassArmor"]').click();
await wait(160);
assert.match(await page.locator('#exchangeApplyBtn').innerText(), /Применить эффекты \(2\/2\)/);
assert.equal(await page.locator('.effect-card.is-selected').count(), 2);
await shot('15-effects-selected');
await page.locator('#exchangeApplyBtn').click();
await wait(380);
assert.equal(await page.locator('.modal-title').innerText(), 'Схватка окончена');
const afterHit = await gameState();
const hitTarget = afterHit.actors.find((a) => a.uid === duelTarget);
const expectedHead = duelActive === 'anathaim' ? -4 : -3; // копьё 1d8+1 → 9, рапира 1d8 → 8; броня обойдена
assert.equal(hitTarget.hp.head, expectedHead, 'крит с максимальным уроном и обходом брони');
assert.equal(hitTarget.conditions.unconscious, true);
assert.equal(afterHit.finished, true);
assert.equal(afterHit.winner, afterHit.actors.find((a) => a.uid === duelActive).side);
assert.equal(afterHit.stats.effects, 2);
await shot('16-result-of-hit');
await page.locator('#resultContinueBtn').click();
await wait(380);
assert.equal(await page.locator('.victory-panel').count(), 1);
assert.match(await page.locator('.victory-title').innerText(), /Триумф|Ничья/);
assert.equal(await page.locator('.victory-stat').count(), 8);
await shot('17-victory');
await page.locator('.victory-close').click();
await wait(240);
assert.equal(await page.locator('#turnbar .turnbar-finished').count(), 1);
assert.equal(await page.locator('#undoBtn').isDisabled(), false);
await page.locator('#undoBtn').click();
await wait(420);
const afterUndo = await gameState();
assert.equal(afterUndo.finished, false);
assert.equal(afterUndo.activeActor, duelActive);
assert.equal(afterUndo.actors.find((a) => a.uid === duelTarget).hp.head, 5);
assert.equal(afterUndo.actors.find((a) => a.uid === duelTarget).conditions.unconscious, false);
assert.equal(await page.locator('#undoBtn').isDisabled(), true);

// Щит, меню «Ещё», журнал
logStep('Стойка щита, меню действий и журнал');
const duelNow = await gameState();
const activeNow = duelNow.actors.find((a) => a.uid === duelNow.activeActor);
assert.equal(await page.locator('[data-turn-action="guard"]').isVisible(), true, 'у активного бойца есть пассивный блок щита');
await page.locator('[data-turn-action="guard"]').click();
await wait(220);
assert.equal(await page.locator('.modal-title').innerText(), activeNow.guard ? 'Сменить стойку' : 'Пассивный блок');
assert.ok((await page.locator('.guard-choice').count()) >= 1, 'в пассивном блоке доступны щит и обычное оружие');
await shot('18-guard-stance');
await page.locator('#guardConfirmBtn').click();
await wait(300);
assert.ok((await gameState()).actors.find((a) => a.uid === activeNow.uid).guard, 'стойка установлена');
assert.equal((await gameState()).actors.find((a) => a.uid === activeNow.uid).ap.current, activeNow.ap.current, 'стойка бесплатна');
await page.locator('#undoBtn').click();
await wait(300);
assert.equal((await gameState()).actors.find((a) => a.uid === activeNow.uid).guard, null);
await page.locator('[data-turn-action="more"]').click();
await wait(160);
assert.equal(await page.locator('.more-menu').isVisible(), true);
assert.ok((await page.locator('.more-item').count()) >= 4);
assert.ok((await page.locator('.more-item[data-turn-action="brace"]').count()) === 1, 'в меню есть «Упереться»');
await shot('19-more-actions');
await page.keyboard.press('Escape');
await wait(160);
assert.equal(await page.locator('.more-menu').count(), 0);
await page.locator('.dock-head [data-action="open-journal"]').click();
await wait(220);
assert.equal(await page.locator('.modal-title').innerText(), 'Хроника боя');
assert.ok((await page.locator('.journal-item').count()) >= 2);
await closeModal();

// ─────────────── Другие сценарии ───────────────
logStep('Сценарий «Кентавры у брода» и стрельба');
await openMenuAction('landing');
await page.locator('[data-scenario="bridge"]').click();
await wait(500);
const bridge = await gameState();
assert.equal(bridge.mapId, 'bridge');
assert.equal(bridge.actors.length, 6);
assert.equal(await page.locator('.token').count(), 6);
assert.ok(bridge.actors.some((a) => a.templateId === 'eira'));
await shot('20-bridge-scenario');

logStep('Выстрел из лука и перезарядка');
await page.evaluate(() => {
  const b = window.__mythras.battle;
  b.state.activeActor = 'eira';
  b.actor('eira').actedThisCycle = false;
  b.actor('eira').ap.current = b.actor('eira').ap.max;
});
await page.locator('.roster-card[data-actor-uid="eira"]').click();
await wait(180);
assert.equal(await page.locator('.turn-name').innerText(), 'Эйра');
await page.locator('[data-turn-action="attack"]').click();
await wait(160);
const bridgeTargetables = await page.locator('.token.is-targetable').count();
assert.ok(bridgeTargetables >= 2, 'лучница видит несколько целей на дистанции');
await shot('21-bridge-targeting');
await page.locator('[data-token-uid="centaurC"]').click();
await wait(260);
assert.equal(await page.locator('.modal-title').innerText(), 'Объявить атаку');
const bowRow = page.locator('.weapon-pick[data-weapon-row="bow:body"]');
assert.equal(await bowRow.locator('input').isChecked(), true);
assert.equal(await bowRow.locator('input').isDisabled(), false);
await shot('21b-ranged-attack-declaration');
await page.locator('#attackConfirmBtn').click();
await wait(220);
await page.locator('.defense-option[data-defense-option="none"]').click();
await page.evaluate(() => {
  const vals = [0.2, 0.0, 0.4, 0.5]; // атака 21 (успех), d20=1 (правая задняя нога), 1d8=4, DM 0
  let i = 0;
  window.__mythras.battle.rng = () => vals[Math.min(i++, vals.length - 1)];
});
await page.locator('#defenseConfirmBtn').click();
await wait(360);
assert.equal(await page.locator('.modal-title').innerText(), 'Обмен ударами');
// Необязательные спецэффекты можно не выбирать.
await page.locator('#exchangeApplyBtn').click();
await wait(320);
assert.equal(await page.locator('.modal-title').innerText(), 'Результат удара');
const shotState = await gameState();
assert.equal(shotState.finished, false);
const centaurC = shotState.actors.find((a) => a.uid === 'centaurC');
assert.equal(centaurC.hp.rLeg, 5, 'задняя нога кентавра: 8 − (1d8 − AP 1) = 5');
assert.equal(shotState.actors.find((a) => a.uid === 'eira').weapons.find((w) => w.uid === 'bow').loaded, false, 'выстрел разряжает лук');
await page.locator('#resultContinueBtn').click();
await wait(260);
// Возвращаем ход Эйре, чтобы проверить перезарядку через интерфейс.
await page.evaluate(() => {
  const b = window.__mythras.battle;
  b.state.activeActor = 'eira';
  b.actor('eira').ap.current = b.actor('eira').ap.max;
});
await page.locator('.roster-card[data-actor-uid="eira"]').click();
await wait(160);
assert.equal(await page.locator('[data-turn-action="prepare"]').isVisible(), true, 'кнопка «Готовить» появляется для разряженного лука');
await page.locator('[data-turn-action="prepare"]').click();
await wait(260);
let reloadState = await gameState();
let eiraNow = reloadState.actors.find((a) => a.uid === 'eira');
assert.equal(eiraNow.weapons.find((w) => w.uid === 'bow').loaded, false);
assert.equal(eiraNow.weapons.find((w) => w.uid === 'bow').reloadProgress, 1);
await page.evaluate(() => {
  const b = window.__mythras.battle;
  b.state.activeActor = 'eira';
  b.actor('eira').ap.current = b.actor('eira').ap.max;
});
await page.locator('.roster-card[data-actor-uid="eira"]').click();
await wait(160);
await page.locator('[data-turn-action="prepare"]').click();
await wait(260);
reloadState = await gameState();
eiraNow = reloadState.actors.find((a) => a.uid === 'eira');
assert.equal(eiraNow.weapons.find((w) => w.uid === 'bow').loaded, true, 'второе действие заряжает лук');
assert.equal(eiraNow.weapons.find((w) => w.uid === 'bow').reloadProgress, 0);
await shot('21c-bow-reloaded');

logStep('Сценарий «Хозяин чащи»');
await openMenuAction('landing');
await page.locator('[data-scenario="bear"]').click();
await wait(500);
const bear = await gameState();
assert.equal(bear.mapId, 'forest');
assert.equal(bear.actors.length, 5);
assert.ok(bear.actors.some((a) => a.templateId === 'bear'));
assert.equal(await page.locator('.token').count(), 5);
await shot('22-bear-scenario');

// ─────────────── Узкий десктоп ───────────────
logStep('Разрешение 1280×720');
const page2 = await context.newPage();
await page2.setViewportSize({ width: 1280, height: 720 });
const errors2 = [];
page2.on('console', (m) => { if (m.type() === 'error') errors2.push(m.text()); });
page2.on('pageerror', (e) => errors2.push(e.message));
await page2.goto(base, { waitUntil: 'networkidle' });
await wait(300);
const ov2 = await page2.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
console.log('  1280×720 landing overflow px:', ov2);
await page2.screenshot({ path: `${shots}/23-landing-1280.png` });
await page2.locator('[data-scenario="duel"]').click();
await wait(500);
const inView = await page2.evaluate(() => {
  const rect = document.querySelector('#board').getBoundingClientRect();
  const dock = document.querySelector('.event-dock').getBoundingClientRect();
  return { boardBottom: rect.bottom, dockBottom: dock.bottom, winH: window.innerHeight, scrollW: document.documentElement.scrollWidth, winW: window.innerWidth };
});
console.log('  1280×720 game metrics:', inView);
assert.ok(inView.dockBottom <= inView.winH + 2, 'игровой экран помещается по высоте');
assert.ok(inView.scrollW <= inView.winW + 1, 'нет горизонтальной прокрутки');
await page2.screenshot({ path: `${shots}/24-game-1280.png` });
await page2.close();

assert.deepEqual(errors, [], `ошибки консоли/страницы: ${errors.join(' | ')}`);
assert.deepEqual(errors2, [], `ошибки на 1280×720: ${errors2.join(' | ')}`);
assert.deepEqual(failedRequests, [], `неудачные запросы: ${failedRequests.join(' | ')}`);
await browser.close();
console.log('\n✓ E2E пройден без ошибок. Скриншоты:', shots);
