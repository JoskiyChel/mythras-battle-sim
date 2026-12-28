// Создаёт аккуратные скриншоты для README в docs/showcase (без всплывающих уведомлений).
// Запуск: node scripts/capture-showcase.mjs   (сервер должен работать на http://127.0.0.1:4173)
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const edge = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const out = 'docs/showcase';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: edge, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const wait = (ms) => page.waitForTimeout(ms);
const shot = async (name, ms = 180) => {
  await wait(ms);
  await page.screenshot({ path: `${out}/${name}.png` });
};
const hideToasts = () => page.addStyleTag({ content: '#toastRoot{display:none!important}' });
const toLanding = async () => {
  await page.locator('.topbar-right [data-action="open-game-menu"]').click();
  await wait(180);
  await page.locator('[data-menu-action="landing"]').click();
  await wait(420);
};

await page.goto(base, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await wait(500);
await hideToasts();
await shot('01-landing', 300);

// ── Дуэль: Анатайм против Ксеноса ──
await page.locator('[data-scenario="duel"]').click();
await wait(480);
await page.evaluate(() => {
  const b = window.__mythras.battle;
  b.state.activeActor = 'anathaim';
  b.actor('anathaim').ap.current = b.actor('anathaim').ap.max;
});
await page.locator('.roster-card[data-actor-uid="anathaim"]').click();
await wait(220);
await shot('02-duel');
await page.locator('[data-turn-action="attack"]').click();
await wait(220);
await shot('03-target-selection');
await page.locator('[data-token-uid="ksenos"]').click();
await wait(280);
await shot('04-attack-declaration');
await page.locator('#attackConfirmBtn').click();
await wait(300);
await shot('05-defense-reaction');
await page.evaluate(() => {
  const vals = [0.045, 0.945, 0.99];
  let i = 0;
  window.__mythras.battle.rng = () => vals[Math.min(i++, vals.length - 1)];
});
// Защитник выбирает парирование, но проваливает бросок; крит атакующего даёт 2 эффекта.
await page.locator('#defenseConfirmBtn').click();
await wait(500);
await page.locator('[data-effect-card="maxDamage"]').click();
await page.locator('[data-effect-card="chooseLocation"]').click();
await wait(180);
await page.locator('[data-location-for="chooseLocation"]').selectOption('head');
await wait(220);
await shot('06-special-effects');
await page.locator('#exchangeApplyBtn').click();
await wait(450);
await shot('07-result-of-hit');
await page.locator('#resultContinueBtn').click();
await wait(600);
await shot('08-victory');
await page.locator('.victory-close').click();
await wait(220);
await toLanding();

// ── Конструктор ──
await page.locator('.scenario-card--custom').click();
await wait(280);
await page.locator('#builderTitleInput').fill('Ночь длинных теней');
await page.locator('[data-builder-map="bridge"]').click();
await wait(220);
for (const id of ['varron', 'bear']) { await page.locator(`[data-builder-add="${id}"]`).click(); await wait(170); }
await page.locator('.lineup-row[data-lineup-key="3"] [data-builder-controller]').selectOption('p2');
await wait(220);
await shot('09-builder', 280);
await page.locator('.modal-close').click();
await wait(200);

// ── Редактор ──
await page.locator('[data-action="open-editor"]').click();
await wait(280);
await page.locator('[data-edit-path="name"]').fill('Морра');
await page.locator('[data-edit-path="fullName"]').fill('Морра из Топей');
await page.locator('[data-edit-path="epithet"]').fill('Хищница чащи');
await page.locator('[data-edit-path="role"]').fill('Существо');
await page.selectOption('[data-edit-path="kind"]', 'creature');
await page.selectOption('[data-edit-path="camp"]', 'beast');
await page.selectOption('[data-edit-path="anatomyPreset"]', 'custom');
await wait(160);
await page.locator('[data-editor-art="assets/tokens/bear.svg"]').click();
await wait(160);
await page.locator('[data-editor-action="add-weapon"]').click();
await wait(160);
await page.locator('[data-edit-path="weapons.0.baseDef.name"]').fill('Костяные когти');
await page.locator('[data-edit-path="weapons.0.baseDef.damage"]').fill('1d10');
await page.locator('[data-edit-path="weapons.0.baseDef.damage"]').press('Tab');
await wait(180);
await shot('13-editor', 260);
await page.locator('.modal-close').click();
await wait(220);

// ── Брод: Эйра целится из лука ──
await page.locator('[data-scenario="bridge"]').click();
await wait(500);
await page.evaluate(() => {
  const b = window.__mythras.battle;
  b.state.activeActor = 'eira';
  b.actor('eira').ap.current = b.actor('eira').ap.max;
});
await page.locator('.roster-card[data-actor-uid="eira"]').click();
await wait(250);
await page.locator('[data-turn-action="attack"]').click();
await wait(300);
await shot('10-bridge-archer', 240);
await page.locator('#boardCancel').click();
await wait(220);

// ── Свободное поле: призрак перемещения и кольцо досягаемости ──
await page.locator('[data-turn-action="move"]').click();
await wait(260);
const dest = await page.evaluate(() => {
  const b = window.__mythras.battle;
  const a = b.getActive();
  const speed = b.moveInfo(a.uid).speed;
  for (let r = Math.min(2.2, speed); r <= Math.min(speed, 4.5); r += 0.25) {
    for (let k = 0; k < 24; k++) {
      const ang = (k * Math.PI * 2) / 24;
      const x = a.pos.x + Math.cos(ang) * r;
      const y = a.pos.y + Math.sin(ang) * r;
      const chk = b.canMoveTo(a, x, y);
      if (chk.ok) return { x, y, mapCols: b.map.cols, mapRows: b.map.rows };
    }
  }
  return null;
});
if (!dest) throw new Error('Не найдена точка для скриншота свободного перемещения');
const rect = await page.locator('#board').boundingBox();
await page.mouse.move(rect.x + (dest.x / dest.mapCols) * rect.width, rect.y + (dest.y / dest.mapRows) * rect.height);
await wait(240);
await shot('14-free-field', 240);
await page.locator('#boardCancel').click();
await wait(200);
await toLanding();

// ── Изменение дистанции: Ксенос с кинжалом против копья Анатайма ──
await page.locator('[data-scenario="duel"]').click();
await wait(480);
await page.evaluate(() => {
  const b = window.__mythras.battle;
  const k = b.actor('ksenos');
  const a = b.actor('anathaim');
  const fallbackK = k.weapons.find((w) => w.fallbackUnarmed);
  k.weapons = [
    { ...structuredClone(k.weapons.find((w) => w.uid === 'buckler')), uid: 'dagger', name: 'Кинжал', kind: 'melee', damage: '1d4+1', size: 0, reach: 1, effects: ['bleed', 'impale'], properties: [], natural: false, canParry: true, ranged: null },
    fallbackK,
  ];
  const fallbackA = a.weapons.find((w) => w.fallbackUnarmed);
  a.weapons = [structuredClone(a.weapons.find((w) => w.uid === 'spear')), fallbackA];
  a.pos = { x: 5.5, y: 5.5 };
  k.pos = { x: 7.5, y: 5.5 };
  b.state.activeActor = 'ksenos';
  b.state.order = ['ksenos', 'anathaim'];
  for (const x of [a, k]) { x.ap.current = x.ap.max; x.actedThisCycle = false; }
  b.state.actedThisCycle = {};
});
await page.locator('.roster-card[data-actor-uid="ksenos"]').click();
await wait(220);
await page.locator('[data-turn-action="disengage"]').click();
await wait(260);
await shot('11-change-distance', 200);
await page.locator('.modal-close').click();
await wait(200);

// ── Ремиз: Анатайм подготовил добивающую атаку кинжалом ──
await page.evaluate(() => {
  const b = window.__mythras.battle;
  const k = b.actor('ksenos');
  const a = b.actor('anathaim');
  a.pos = { x: 5.5, y: 5.5 };
  k.pos = { x: 6.2, y: 5.5 };
  const dagger = a.weapons.find((w) => w.uid === 'spear');
  dagger.name = 'Кинжал';
  dagger.damage = '1d4+1';
  dagger.size = 0;
  dagger.reach = 1;
  a.ap.current = a.ap.max;
  k.ap.current = k.ap.max;
  b.state.activeActor = 'ksenos';
  b.state.pendingRiposte = { id: 9, attackerId: 'anathaim', targetId: 'ksenos', weaponUid: 'spear', round: 1, cycle: 1, weaponName: 'Кинжал' };
});
await page.locator('.roster-card[data-actor-uid="ksenos"]').click();
await wait(450);
await shot('12-riposte', 220);

await browser.close();
console.log(`showcase screenshots saved to ${out}`);
