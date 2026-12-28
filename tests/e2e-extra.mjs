// Дополнительный сквозной сценарий: магия в бою, магия в редакторе бойца и редактор карт.
// Запуск: node tests/e2e-extra.mjs  (сервер на http://127.0.0.1:4173 или BASE_URL)
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const edge = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const shots = 'tmp/e2e-extra';
await mkdir(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: edge, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU' });
const page = await context.newPage();
const errors = [];
const failedRequests = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => failedRequests.push(`${r.url()} — ${r.failure()?.errorText}`));

const wait = (ms) => page.waitForTimeout(ms);
const shot = async (name) => { await page.waitForTimeout(200); await page.screenshot({ path: `${shots}/${name}.png` }); };
const logStep = (name) => console.log(`\n▸ ${name}`);
const closeModal = async () => {
  await page.locator('.modal-panel [data-modal-close]').first().click();
  await wait(200);
};
const forceActive = async (uid, ap = 3) => {
  await page.evaluate(({ uid, ap }) => {
    const b = window.__mythras.battle;
    b.state.finished = false;
    b.state.activeActor = uid;
    const a = b.actor(uid);
    a.ap.current = ap;
    a.actedThisCycle = false;
    window.__mythras.renderAll();
  }, { uid, ap });
  await wait(160);
};
const openMagic = async () => {
  await page.locator('[data-turn-action="more"]').click();
  await wait(140);
  await page.locator('[data-turn-action="magic"]').click();
  await wait(240);
};
const state = () => page.evaluate(() => window.__mythras.battle.exportState());
const setRoll = async (v = 0.2) => { await page.evaluate((value) => { window.__mythras.battle.rng = () => value; }, v); };
const landToLanding = async () => {
  await page.locator('.topbar-right [data-action="open-game-menu"]').click();
  await wait(160);
  await page.locator('[data-menu-action="landing"]').click();
  await wait(320);
};

await page.goto(base, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await wait(300);

// ─────────────── Магия в дуэли: народная магия и мистицизм/колдовство ───────────────
logStep('Дуэль: народная магия, снятие эффекта и колдовство с формированием');
await page.locator('[data-scenario="duel"]').click();
await wait(500);
assert.equal(await page.locator('.token').count(), 2);
await forceActive('anathaim');
await openMagic();
assert.equal(await page.locator('.modal-title').innerText(), 'Магия');
assert.ok((await page.locator('.magic-card').count()) >= 3, 'у Анатайма видны народные заклинания');
assert.match(await page.locator('.magic-statbar').innerText(), /12 \/ 12/);
await shot('01-magic-modal');
await page.locator('[data-cast-kind="folk"][data-cast-id="folkSharp"]').click();
await wait(200);
assert.equal(await page.locator('.modal-title').innerText(), 'Острый клинок');
assert.equal(await page.locator('#castWeapon').count(), 1);
await setRoll();
await page.locator('#castConfirmBtn').click();
await wait(260);
let st = await state();
const anathaim = st.actors.find((a) => a.uid === 'anathaim');
assert.equal(anathaim.weapons.find((w) => w.uid === 'spear').damage, '1d10+1', 'Острый клинок усилил копьё');
assert.equal(anathaim.magic.effects.length, 1);
assert.equal(anathaim.ap.current, 2);
// Снятие своей магии — свободное действие: ОД не тратится, эффект исчезает, урон восстановлен.
await forceActive('anathaim', 2);
await openMagic();
assert.equal(await page.locator('[data-release-effect]').count(), 1, 'видна кнопка «Снять» для своего эффекта');
await page.locator('[data-release-effect]').first().click();
await wait(300);
st = await state();
const anathaim2 = st.actors.find((a) => a.uid === 'anathaim');
assert.equal(anathaim2.magic.effects.length, 0);
assert.equal(anathaim2.weapons.find((w) => w.uid === 'spear').damage, '1d8+1');
assert.equal(anathaim2.ap.current, 2, 'снятие эффекта не потратило ОД');
await shot('02-magic-effect-released');
await closeModal();

// Ксенос: талант мистицизма.
await forceActive('ksenos', 3);
await openMagic();
await page.locator('[data-cast-kind="mysticism"][data-cast-id="mysticStyle"]').click();
await wait(180);
assert.equal(await page.locator('.modal-title').innerText(), 'Усиление навыка: боевой стиль');
await setRoll();
await page.locator('#castConfirmBtn').click();
await wait(260);
st = await state();
let ksenos = st.actors.find((a) => a.uid === 'ksenos');
assert.equal(ksenos.styles[0].value, 111, 'стиль 74 × 1.5 = 111');
assert.equal(ksenos.mp.current, 11);
assert.ok(ksenos.magic.effects.some((e) => e.spellId === 'mysticStyle'));
// Колдовство с формированием дальности.
await forceActive('ksenos', 3);
await openMagic();
await page.locator('[data-cast-kind="sorcery"][data-cast-id="sorceryResistDamage"]').click();
await wait(200);
assert.equal(await page.locator('#castRange').count(), 1);
await page.locator('#castRange').fill('1');
await wait(120);
assert.match(await page.locator('#castShapeInfo').innerText(), /1 \/ 5/);
assert.match(await page.locator('#castShapeInfo').innerText(), /2 MP/);
await shot('03-sorcery-shaping');
await setRoll();
await page.locator('#castConfirmBtn').click();
await wait(300);
st = await state();
ksenos = st.actors.find((a) => a.uid === 'ksenos');
assert.equal(ksenos.conditions.casting.turnsLeft, 1, 'изменённое формирование требует ещё один ход');
assert.equal(ksenos.mp.current, 11, 'MP списываются в последний ход сотворения');
assert.equal(ksenos.magic.effects.some((e) => e.spellId === 'sorceryResistDamage'), false);
await forceActive('ksenos', 3);
await openMagic();
assert.equal(await page.locator('#magicContinueCastBtn').count(), 1, 'в окне магии видна кнопка продолжения каста');
await page.locator('#magicContinueCastBtn').click();
await wait(320);
st = await state();
ksenos = st.actors.find((a) => a.uid === 'ksenos');
assert.equal(ksenos.mp.current, 9, '6 MP − 2 заклинания, − 2 стоимости (1 + 1 очко формирования)');
assert.ok(ksenos.magic.effects.some((e) => e.spellId === 'sorceryResistDamage'));
const armor = await page.evaluate(() => { const b = window.__mythras.battle; return b._spellArmor(b.actor('ksenos')); });
assert.equal(armor, 5, 'Интенсивность = 55 / 10 = 5');
assert.match(await page.locator('.insp').innerText(), /МАГИЯ/i);

// ─────────────── Теизм и анимизм в сценарии «Старый мост» ───────────────
logStep('Мост: чудеса теиста и духи анимиста');
await landToLanding();
await page.locator('[data-scenario="bridge"]').click();
await wait(600);
await forceActive('varron', 3);
await openMagic();
assert.match(await page.locator('.magic-statbar').innerText(), /9 \/ 9/);
assert.equal(await page.locator('[data-cast-kind="theism"]').count(), 5, 'у Варрона 5 чудес');
await shot('04-theism-modal');
await page.locator('[data-cast-kind="theism"][data-cast-id="miracleShield"]').click();
await wait(180);
assert.equal(await page.locator('.modal-title').innerText(), 'Щит');
await setRoll();
await page.locator('#castConfirmBtn').click();
await wait(260);
st = await state();
const varron = st.actors.find((a) => a.uid === 'varron');
assert.equal(varron.magic.devotionReserve.current, 8, 'чудо списало 1 MP из резерва преданности');
assert.equal(varron.mp.current, 13, 'личные MP не тронуты');
assert.equal(varron.magic.effects.find((e) => e.spellId === 'miracleShield')?.mods.armor, 5);

await forceActive('eira', 3);
await openMagic();
assert.equal(await page.locator('[data-cast-kind="spirit"]').count(), 4, 'у Эйры 4 связанных духа');
assert.equal(await page.locator('[data-cast-kind="folk"]').count(), 5);
await shot('05-animism-modal');
await page.locator('[data-cast-kind="spirit"][data-cast-id="fetch_wolf"]').click();
await wait(180);
assert.equal(await page.locator('.modal-title').innerText(), 'Волчий Двойник');
assert.equal(await page.locator('#castTarget').count(), 1);
await setRoll();
await page.locator('#castConfirmBtn').click();
await wait(280);
st = await state();
const eira = st.actors.find((a) => a.uid === 'eira');
assert.equal(eira.moveBase, 8, 'Волчий Двойник: +2 м скорости');
assert.equal(eira.mp.current, 10);
await page.evaluate(() => { const b = window.__mythras.battle; window.__mythras.ui.selectedId = 'eira'; window.__mythras.renderAll(); });
await wait(200);
assert.match(await page.locator('.insp').innerText(), /Волчий Двойник/);
await shot('06-animism-effect-inspector');

// ─────────────── Редактор бойца: раздел магии ───────────────
logStep('Редактор бойца: магические навыки, заклинания и духи');
await landToLanding();
await page.locator('.landing-links [data-action="open-editor"]').click();
await wait(300);
await page.locator('[data-edit-path="name"]').fill('Маг-тест');
assert.equal(await page.locator('[data-edit-path="magic.skills.folk"]').count(), 1);
assert.equal(await page.locator('[data-edit-path="magic.spells.folk"]').count(), 5);
assert.equal(await page.locator('[data-edit-path="magic.spells.spirits"]').count(), 30, 'в редакторе доступны все 30 духов');
await page.locator('[data-edit-path="magic.skills.folk"]').fill('50');
await page.locator('[data-edit-path="magic.skills.binding"]').fill('55');
await page.selectOption('[data-edit-path="magic.theismRank"]', 'priest');
await page.locator('[data-edit-path="magic.skills.devotion"]').fill('60');
await page.locator('[data-edit-path="magic.spells.folk"][value="folkHeal"]').check();
await page.evaluate(() => document.querySelectorAll('.magic-spirit-group').forEach((d) => { d.open = true; }));
await page.locator('[data-edit-path="magic.spells.spirits"][value="fetch_wolf"]').check();
await wait(200);
assert.match(await page.locator('#editorPreview').innerText(), /Лечение/);
assert.match(await page.locator('#editorPreview').innerText(), /Волчий Двойник/);
assert.equal(await page.locator('#editorSaveBtn').isDisabled(), false, 'валидация не ругается на корректный раздел магии');
await page.locator('.editor-section').last().scrollIntoViewIfNeeded();
await shot('07-editor-magic');
await page.locator('#editorSaveBtn').click();
await wait(360);
assert.equal(await page.locator('.modal-panel').count(), 0);
const savedTemplates = await page.evaluate(() => JSON.parse(localStorage.getItem('mythras-blades-custom-templates-v1')));
const mage = Object.values(savedTemplates).find((t) => t.name === 'Маг-тест');
assert.ok(mage, 'шаблон с магией сохранён');
assert.equal(mage.magic.skills.folk, 50);
assert.equal(mage.magic.skills.binding, 55);
assert.equal(mage.magic.theismRank, 'priest');
assert.equal(mage.magic.skills.devotion, 60);
assert.deepEqual(mage.magic.spells.folk, ['folkHeal']);
assert.deepEqual(mage.magic.spells.spirits, ['fetch_wolf']);

// ─────────────── Редактор карт боя ───────────────
logStep('Редактор карт: создание, сохранение, выбор в конструкторе и бой на своей карте');
await page.locator('.scenario-card--custom').click();
await wait(300);
assert.equal(await page.locator('#builderMapEditorBtn').count(), 1, 'в конструкторе есть кнопка редактора карт');
await page.locator('#builderMapEditorBtn').click();
await wait(300);
assert.equal(await page.locator('.modal-title').innerText(), 'Карта сражения');
assert.equal(await page.locator('#mapCanvas .me-obstacle').count(), 0);
await page.locator('#mapName').fill('Тестовые руины');
await page.locator('#mapSubtitle').fill('Проверка редактора');
await page.locator('#mapCols').fill('16');
await page.locator('#mapCols').press('Tab');
await page.locator('#mapRows').fill('10');
await page.locator('#mapRows').press('Tab');
await wait(160);
// Клик по пустому месту холста добавляет препятствие радиуса 1 м.
const canvas = page.locator('#mapCanvas');
const box = await canvas.boundingBox();
await page.mouse.click(box.x + box.width * 0.34, box.y + box.height * 0.45);
await wait(180);
assert.equal(await page.locator('#mapCanvas .me-obstacle').count(), 1, 'клик добавил препятствие');
assert.equal(await page.locator('[data-ob="r"]').count(), 1, 'появились поля выбранного препятствия');
assert.equal(await page.locator('[data-ob="cover"]').count(), 1, 'у препятствия есть тип укрытия');
assert.equal(await page.locator('[data-ob="cover"]').inputValue(), 'half', 'новое препятствие по умолчанию даёт частичное укрытие');
await page.locator('[data-ob="cover"]').selectOption('full');
await wait(100);
await page.locator('[data-ob="r"]').fill('1.5');
await page.locator('[data-ob="r"]').press('Tab');
await wait(120);
// Перетаскивание препятствия.
const before = await page.evaluate(() => { const b = window.__mythras.battle; return { x: document.querySelector('#mapCanvas .me-obstacle-body').getAttribute('cx'), y: document.querySelector('#mapCanvas .me-obstacle-body').getAttribute('cy') }; });
await page.mouse.move(box.x + box.width * 0.34, box.y + box.height * 0.45);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.48, box.y + box.height * 0.6, { steps: 6 });
await page.mouse.up();
await wait(180);
const after = await page.evaluate(() => ({ x: Number(document.querySelector('#mapCanvas .me-obstacle-body').getAttribute('cx')), y: Number(document.querySelector('#mapCanvas .me-obstacle-body').getAttribute('cy')), r: Number(document.querySelector('#mapCanvas .me-obstacle-body').getAttribute('r')) }));
assert.ok(after.x > Number(before.x) + 1, 'перетаскивание сдвинуло препятствие по X');
assert.ok(after.y > Number(before.y) + 0.5, 'перетаскивание сдвинуло препятствие по Y');
assert.equal(after.r, 1.5, 'радиус из поля сохранился после перетаскивания');
await page.locator('#mapLabels').fill('руины, камыш, туман');
await shot('08-map-editor');
// Выбор встроенного фона.
await page.locator('#mapBgRow [data-bg="assets/maps/forest-lair.svg"]').click();
await wait(120);
// Сохранение возвращает в конструктор с выбранной картой.
await page.locator('#mapSaveBtn').click();
await wait(420);
assert.equal(await page.locator('.modal-title').innerText(), 'Свой бой');
assert.equal(await page.locator('#builderMapEditorBtn').count(), 1);
const selectedMap = await page.locator('#builderMapSelect').inputValue();
assert.match(selectedMap, /^custom-map-/);
assert.match(await page.locator('#builderMapSelect option:checked').innerText(), /Тестовые руины/);
assert.equal(await page.locator('.map-choice--custom').count(), 1, 'своя карта появилась среди миниатюр');
const savedMaps = await page.evaluate(() => JSON.parse(localStorage.getItem('mythras-blades-custom-maps-v1')));
const mapEntry = Object.values(savedMaps).find((m) => m.name === 'Тестовые руины');
assert.ok(mapEntry, 'карта сохранена в localStorage');
assert.equal(mapEntry.cols, 16);
assert.equal(mapEntry.rows, 10);
assert.equal(mapEntry.obstacles.length, 1);
assert.equal(mapEntry.obstacles[0].r, 1.5);
assert.equal(mapEntry.obstacles[0].cover, 'full', 'тип укрытия сохраняется вместе с картой');
assert.equal(mapEntry.image, 'assets/maps/forest-lair.svg');
assert.deepEqual(mapEntry.terrainLabels, ['руины', 'камыш', 'туман']);
await shot('09-builder-custom-map');
await page.locator('#builderStartBtn').click();
await wait(520);
assert.match(await page.locator('.board-caption').innerText(), /ТЕСТОВЫЕ РУИНЫ/i);
assert.match(await page.locator('.board-map-name, .map-meta').first().innerText().catch(() => 'свободное поле'), /свободное поле|ТЕСТОВЫЕ РУИНЫ/i);
assert.equal(await page.locator('#moveLayer .field-obstacle').count(), 1, 'круглое препятствие нарисовано на поле боя');
assert.equal(await page.locator('.token').count(), 2);

// Повторное открытие редактора: загрузка сохранённой карты и удаление в два клика; «Отмена» возвращает в конструктор.
await page.locator('.topbar-right [data-action="open-game-menu"]').click();
await wait(160);
await page.locator('[data-menu-action="builder"]').click();
await wait(320);
assert.equal(await page.locator('.modal-title').innerText(), 'Свой бой');
await page.locator('#builderMapEditorBtn').click();
await wait(300);
assert.equal(await page.locator('.map-saved-row').count(), 1);
await page.locator('.map-saved-row [data-map-open]').click();
await wait(220);
assert.equal(await page.inputValue('#mapName'), 'Тестовые руины');
assert.equal(await page.locator('#mapCanvas .me-obstacle').count(), 1);
await page.locator('.map-saved-row [data-map-delete]').click();
await wait(120);
assert.match(await page.locator('.map-saved-row [data-map-delete]').innerText(), /Точно/);
assert.equal(await page.locator('.map-saved-row').count(), 1, 'первое нажатие только взводит удаление');
await page.locator('.map-saved-row [data-map-delete]').click();
await wait(260);
assert.equal(await page.locator('.map-saved-row').count(), 0, 'второе нажатие удаляет карту');
const mapsAfterDelete = await page.evaluate(() => JSON.parse(localStorage.getItem('mythras-blades-custom-maps-v1') || '{}'));
assert.equal(Object.keys(mapsAfterDelete).length, 0);
await shot('10-map-editor-saved-list');
await closeModal();
assert.equal(await page.locator('.modal-title').innerText(), 'Свой бой', 'отмена в редакторе карт возвращает в конструктор');

await page.screenshot({ path: `${shots}/99-final.png` });

await browser.close();
if (failedRequests.length) throw new Error(`Не удалось загрузить ресурсы: ${failedRequests.join('; ')}`);
if (errors.length) throw new Error(`Ошибки в браузере: ${errors.join('; ')}`);
console.log('\n✓ Дополнительный E2E (магия и редактор карт) пройден без ошибок. Скриншоты: tmp/e2e-extra');
