// Browser QA. Run: NODE_PATH=$(npm root -g) node tests/e2e.mjs   (needs Playwright + Chromium; not a project dependency)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 3177, BASE = `http://127.0.0.1:${PORT}`, PW = 'e2e-only-password';
const dataDir = mkdtempSync(join(tmpdir(), 'sz-e2e-'));
const shots = process.env.SHOTS_DIR;
let srv;
const startServer = async () => {
  srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: dataDir, ADMIN_USERNAME: 'e2e', ADMIN_PASSWORD: PW }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/api/state'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
};
const stopServer = () => new Promise((r) => { srv.once('exit', r); srv.kill(); });

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`); };
const api = async () => (await fetch(BASE + '/api/state')).json();
const counts = (s) => s.rooms.map((r) => r.seats.filter((x) => x.status === 'AVAILABLE').length);

await startServer();
const browser = await chromium.launch();
const errors = [];
const newPage = async (opts = {}, lang = 'en') => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  await ctx.addInitScript((l) => { if (!localStorage.getItem('sz-lang')) localStorage.setItem('sz-lang', l); }, lang);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
  return { ctx, page };
};

// ---------- MEMBER ----------
const m = await newPage();
const p = m.page;
await p.goto(BASE); await p.waitForSelector('.seat');
await p.evaluate(() => { window.__noReload = 1; });
let s = await api();
const tabCounts = await p.$$eval('.tab .tab-count b', (n) => n.map((x) => Number(x.textContent)));
check('member: public page loads without login, 3 room tabs', tabCounts.length === 3);
check('member: tab counts equal seat data', JSON.stringify(tabCounts) === JSON.stringify(counts(s)), JSON.stringify([tabCounts, counts(s)]));
const tiles = await p.$$eval('.tile-num', (n) => n.map((x) => Number(x.textContent)));
const tot = s.rooms.flatMap((r) => r.seats).length, av = counts(s).reduce((a, b) => a + b, 0);
check('member: summary tiles total/available/occupied computed', tiles[0] === tot && tiles[1] === av && tiles[2] === tot - av, JSON.stringify(tiles));
const seatsDom = await p.$$eval('.seat', (n) => n.length);
check('member: one circle per seat in current room', seatsDom === s.rooms[0].seats.length);
const cls = await p.$$eval('.seat', (n) => n.filter((x) => x.classList.contains('is-available')).length);
check('member: available circles match data', cls === counts(s)[0]);
check('member: demo banner visible', await p.isVisible('#demo'));
check('member: no booking UI words', !/book|reserve|reservation|حجز/i.test(await p.innerText('body')));
await p.click('[data-room=quiet]'); await p.waitForTimeout(400);
check('member: room switch without reload', await p.evaluate(() => window.__noReload === 1) && (await p.innerText('#room-name')) === 'Quiet' && (await p.$$eval('.seat', (n) => n.length)) === s.rooms[1].seats.length);
check('member: hash updated to room', (await p.evaluate(() => location.hash)) === '#quiet');
// tooltip on hover & click
await p.hover('.seat >> nth=0'); await p.waitForTimeout(100);
check('member: hover shows seat id + status tooltip', /QU-01/.test(await p.innerText('.map-tip')));
check('member: no admin controls exposed', (await p.$$('.seat-panel, #toolbar')).length === 0);
// language switch keeps room
await p.click('.lang-btn'); await p.waitForTimeout(300);
const dirAr = await p.evaluate(() => [document.documentElement.dir, document.documentElement.lang]);
check('member: switching to Arabic sets rtl/ar', dirAr[0] === 'rtl' && dirAr[1] === 'ar');
check('member: language switch preserved room + no reload', await p.evaluate(() => window.__noReload === 1) && (await p.innerText('#room-name')) === 'الهادئة', await p.innerText('#room-name'));
check('member: Arabic hero text', (await p.innerText('h1')).includes('اعثر على مكانك'));
const fonts = await p.evaluate(() => ({ body: getComputedStyle(document.body).fontFamily, h1: getComputedStyle(document.querySelector('h1')).fontFamily, num: getComputedStyle(document.querySelector('.tile-num')).fontFamily }));
check('member: AR fonts Alexandria/Lalezar/Space Grotesk applied', /Alexandria/.test(fonts.body) && /Lalezar/.test(fonts.h1) && /Space Grotesk/.test(fonts.num), JSON.stringify(fonts));
const loaded = await p.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')); });
check('member: supplied font files actually loaded', ['Alexandria', 'Lalezar', 'Space Grotesk'].every((f) => loaded.includes(f)), JSON.stringify(loaded));
const tabsRtl = await p.$$eval('.tab', (n) => n.map((x) => x.getBoundingClientRect().left));
check('member: tab order mirrored in RTL (first tab on the right)', tabsRtl[0] > tabsRtl[2]);
if (shots) await p.screenshot({ path: `${shots}/member-ar-desktop.png`, fullPage: true });
await p.reload(); await p.waitForSelector('.seat');
check('member: language + room persist across reload', (await p.innerText('#room-name')) === 'الهادئة');
await p.click('.lang-btn');

// mobile
const mob = await newPage({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true }, 'ar');
await mob.page.goto(BASE); await mob.page.waitForSelector('.seat');
const ov = await mob.page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
check('mobile 375px: no horizontal overflow', ov[0] <= ov[1], JSON.stringify(ov));
const box = await mob.page.$eval('.seat .body', (n) => n.getBoundingClientRect().width);
check('mobile: seat diameter >= 18px (measured ' + box.toFixed(1) + 'px)', box >= 18, String(box));
await mob.page.tap('.seat >> nth=1'); await mob.page.waitForTimeout(150);
check('mobile: tap shows seat tooltip', await mob.page.isVisible('.map-tip'));
if (shots) await mob.page.screenshot({ path: `${shots}/member-ar-mobile.png`, fullPage: true });
await mob.ctx.close();
const tab = await newPage({ viewport: { width: 768, height: 1024 } });
await tab.page.goto(BASE); await tab.page.waitForSelector('.seat');
const ovT = await tab.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
check('tablet 768px: no horizontal overflow', ovT);
await tab.ctx.close();

// reduced motion
const rm = await newPage({ reducedMotion: 'reduce' });
await rm.page.goto(BASE); await rm.page.waitForSelector('.seat');
const dur = await rm.page.$eval('.seat .body', (n) => getComputedStyle(n).transitionDuration);
check('reduced-motion: seat transitions disabled', /^0s/.test(dur), dur);
await rm.ctx.close();

// keyboard / a11y basics
const k = await newPage(); await k.page.goto(BASE); await k.page.waitForSelector('.seat');
const a11y = await k.page.evaluate(() => ({
  lang: document.documentElement.lang, h1: document.querySelectorAll('h1').length,
  seatLabels: [...document.querySelectorAll('.seat')].every((s) => s.getAttribute('aria-label')),
  tabsRole: document.querySelectorAll('[role=tab]').length, selected: document.querySelectorAll('[role=tab][aria-selected=true]').length,
  imgAlt: [...document.images].every((i) => i.alt) }));
check('a11y: html lang, one h1, seat aria-labels, tab roles, img alt', a11y.lang && a11y.h1 === 1 && a11y.seatLabels && a11y.tabsRole === 3 && a11y.selected === 1 && a11y.imgAlt, JSON.stringify(a11y));
await k.page.focus('.seat >> nth=0'); await k.page.waitForTimeout(100);
check('a11y: seat focusable, keyboard focus shows tooltip', await k.page.isVisible('.map-tip'));
await k.ctx.close();

// ---------- ADMIN ----------
const a = await newPage(); const ap = a.page;
await ap.goto(BASE + '/admin'); await ap.waitForSelector('#login:not([hidden])');
check('admin: unauthenticated visitor sees login only', !(await ap.isVisible('#content')) && !(await ap.isVisible('.seat')));
await ap.fill('[name=username]', 'e2e'); await ap.fill('[name=password]', 'wrong'); await ap.click('#login-form button');
await ap.waitForSelector('#login-error:not([hidden])');
check('admin: wrong password shows error', (await ap.innerText('#login-error')).length > 0);
await ap.fill('[name=password]', PW); await ap.click('#login-form button'); await ap.waitForSelector('.seat');
check('admin: login works and dashboard shows seats', true);

// public page in another context to observe live updates (no reload)
const pub = await newPage(); await pub.page.goto(BASE); await pub.page.waitForSelector('.seat');
await pub.page.evaluate(() => { window.__noReload = 1; });
s = await api(); const before = counts(s)[0];
const target = s.rooms[0].seats.find((x) => x.status === 'AVAILABLE');
await ap.click(`.seat[data-id="${target.id}"]`);
check('admin: clicking a seat opens contextual panel with id + status', (await ap.isVisible('.seat-panel')) && (await ap.innerText('.seat-panel')).includes(target.number));
await ap.click('.btn-occupied'); await ap.waitForSelector('.toast:not([hidden])');
s = await api();
check('admin: status change persisted in database', s.rooms[0].seats.find((x) => x.id === target.id).status === 'OCCUPIED' && counts(s)[0] === before - 1);
await pub.page.waitForFunction((n) => Number(document.querySelector('.tab .tab-count b').textContent) === n, before - 1, { timeout: 5000 }).then(() => check('public page updated live via SSE (no reload)', true)).catch(() => check('public page updated live via SSE (no reload)', false));
check('public page not reloaded', await pub.page.evaluate(() => window.__noReload === 1));
check('public tooltip/last-updated reflects persisted timestamp', (await pub.page.innerText('#updated')).length > 3);

// multi-select
await ap.click('.btn-chip >> nth=0'); await ap.click('.btn-ghost >> text=Select all in room'); 
check('admin: select-all selects every seat in room', (await ap.$$eval('.seat.is-selected', (n) => n.length)) === s.rooms[0].seats.length);
await ap.click('.btn-available'); await ap.waitForSelector('.toast:not([hidden])');
s = await api();
check('admin: bulk update persisted (all available)', s.rooms[0].seats.every((x) => x.status === 'AVAILABLE'));
if (shots) await ap.screenshot({ path: `${shots}/admin-en-desktop.png`, fullPage: true });

// layout editor: add, drag, delete
await ap.click('.btn-chip >> nth=0'); // multi off
await ap.click('.btn-chip >> text=/Edit layout/i'); await ap.click('.btn-chip >> text=Add seat');
const box2 = await ap.$eval('.floorplan', (n) => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
const n0 = s.rooms[0].seats.length;
await ap.click('.floorplan', { position: { x: box2.w * 0.88, y: box2.h * 0.82 } }); await ap.waitForTimeout(500);
s = await api();
check('admin: add seat persisted', s.rooms[0].seats.length === n0 + 1);
const added = s.rooms[0].seats.reduce((x, y) => (x.id > y.id ? x : y));
await ap.locator(`.seat[data-id="${added.id}"]`).scrollIntoViewIfNeeded();
const sb = await ap.$eval(`.seat[data-id="${added.id}"] .body`, (n) => { const r = n.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await ap.mouse.move(sb.x, sb.y); await ap.mouse.down(); await ap.mouse.move(sb.x - 80, sb.y - 60, { steps: 6 }); await ap.mouse.up(); await ap.waitForTimeout(500);
s = await api(); const moved = s.rooms[0].seats.find((x) => x.id === added.id);
check('admin: drag moves seat and persists', moved.x !== added.x || moved.y !== added.y, JSON.stringify([added, moved]));
await ap.click(`.seat[data-id="${added.id}"]`); await ap.click('text=Remove seat'); await ap.click('.btn-danger'); await ap.waitForTimeout(500);
s = await api(); check('admin: remove seat persisted', s.rooms[0].seats.length === n0);

// floor-plan editor: tables and walls
const mapBox = async () => ap.$eval('.floorplan', (n) => { const r = n.getBoundingClientRect(); return { w: r.width, h: r.height }; });
const at = async (x, y) => { const b = await mapBox(); return { position: { x: ((x + 14) / 668) * b.w, y: ((y + 14) / 448) * b.h } }; };
const furn = async (kind) => (await api()).rooms[0].layout.furniture.filter((f) => f.kind === kind);
const tables0 = (await furn('table')).length, walls0 = (await furn('wall')).length;
await ap.click('.btn-chip >> text=Add table'); await ap.click('.floorplan', await at(320, 380)); await ap.waitForSelector('.item-panel');
check('layout: add table persisted + table panel opens', (await furn('table')).length === tables0 + 1 && (await ap.innerText('.item-panel')).includes('Table'));
const tbl = (await furn('table')).at(-1);
await ap.click('[aria-label="Rotate: Rotate right"], [aria-label="Rotate right"]'); await ap.waitForTimeout(400);
await ap.click('[aria-label="Width: Increase"]'); await ap.waitForTimeout(400);
const tb2 = (await furn('table')).at(-1);
check('layout: rotate (+15deg) and resize (+10 width) persisted', tb2.rot === 15 && tb2.w === tbl.w + 10, JSON.stringify(tb2));
await ap.click('.floorplan', await at(10, 10)); // click empty space clears selection
const tbBox = await ap.$eval(`.item[data-item="${tb2.id}"] .table`, (n) => { const r = n.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await ap.click(`.item[data-item="${tb2.id}"] .table`, { force: true }); await ap.waitForSelector('.item-panel');
await ap.mouse.move(tbBox.x, tbBox.y); await ap.mouse.down(); await ap.mouse.move(tbBox.x + 40, tbBox.y, { steps: 6 }); await ap.mouse.up(); await ap.waitForTimeout(500);
const tb3 = (await furn('table')).find((f) => f.id === tb2.id);
check('layout: dragging a table moves it (persisted)', tb3.x > tb2.x, JSON.stringify([tb2.x, tb3.x]));
// overlapping table is refused and the UI says so, nothing added
const nBefore = (await furn('table')).length;
await ap.click('.btn-chip >> text=Add table'); await ap.click('.floorplan', await at(tb3.x + tb3.w / 2, tb3.y + tb3.h / 2)); await ap.waitForSelector('.toast[data-kind=error]');
check('layout: overlapping table refused with a clear error, nothing saved', (await furn('table')).length === nBefore && /overlap/i.test(await ap.innerText('.toast')), await ap.innerText('.toast'));
await ap.keyboard.press('Escape');
// public map reflects the new table live
await pub.page.click('[data-room=social]').catch(() => {});
await pub.page.waitForFunction((n) => document.querySelectorAll('.item-table').length === n, tables0 + 1, { timeout: 5000 }).then(() => check('layout: public map shows the new table live (no reload)', true)).catch(async () => check('layout: public map shows the new table live (no reload)', false, String(await pub.page.$$eval('.item-table', (n) => n.length))));
check('layout: member cannot select/edit furniture', await pub.page.evaluate(() => getComputedStyle(document.querySelector('.item-table')).pointerEvents) === 'none');
// wall: two clicks
await ap.click('.btn-chip >> text=Add wall'); await ap.click('.floorplan', await at(580, 100)); await ap.click('.floorplan', await at(580, 300)); await ap.waitForSelector('.item-panel');
check('layout: add wall (two clicks) persisted', (await furn('wall')).length === walls0 + 1);
const wl = (await furn('wall')).at(-1);
const hb = await ap.$eval('.handle[data-end="2"]', (n) => { const r = n.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await ap.mouse.move(hb.x, hb.y); await ap.mouse.down(); await ap.mouse.move(hb.x, hb.y - 40, { steps: 6 }); await ap.mouse.up(); await ap.waitForTimeout(500);
const wl2 = (await furn('wall')).find((f) => f.id === wl.id);
check('layout: dragging a wall handle changes its end point (persisted)', wl2.y2 < wl.y2 && wl2.x1 === wl.x1, JSON.stringify([wl, wl2]));
check('layout: public map shows the wall', await pub.page.$$eval('.item-wall', (n) => n.length) >= 1);
// delete both
await ap.click('text=Remove Wall'); await ap.click('.btn-danger'); await ap.waitForTimeout(400);
await ap.click(`.item[data-item="${tb2.id}"] .table`, { force: true }); await ap.click('text=Remove Table'); await ap.click('.btn-danger'); await ap.waitForTimeout(400);
check('layout: remove wall and table persisted', (await furn('wall')).length === walls0 && (await furn('table')).length === tables0);
// moving a table with its seats
const demoT = (await furn('table'))[0];
const attachedBefore = (await api()).rooms[0].seats.filter((st) => Math.abs(st.x - (demoT.x + demoT.w / 2)) <= demoT.w / 2 + 40 && Math.abs(st.y - (demoT.y + demoT.h / 2)) <= demoT.h / 2 + 40);
await ap.click(`.item[data-item="${demoT.id}"] .table`, { force: true }); await ap.waitForSelector('.item-panel');
await ap.click('[aria-label="Rotate: Rotate right"], [aria-label="Rotate right"]'); await ap.waitForTimeout(500);
const afterRot = (await api()).rooms[0].seats.filter((st) => attachedBefore.some((a) => a.id === st.id));
check('layout: rotating a table moves its seats with it ("move seats" on)', attachedBefore.length === 6 && afterRot.some((st) => { const o = attachedBefore.find((a) => a.id === st.id); return o.x !== st.x || o.y !== st.y; }));
if (shots) await ap.screenshot({ path: `${shots}/admin-layout-editor.png` });
await ap.keyboard.press('Escape');

// failure path: server returns error -> UI shows error and does NOT change
await ap.click('.btn-chip >> text=Done editing');
const t2 = s.rooms[0].seats[0];
await ap.route('**/api/admin/seats/status', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
const beforeCls = await ap.$eval(`.seat[data-id="${t2.id}"]`, (n) => n.getAttribute('class'));
await ap.click(`.seat[data-id="${t2.id}"]`); await ap.click(t2.status === 'AVAILABLE' ? '.btn-occupied' : '.btn-available'); await ap.waitForSelector('.toast[data-kind=error]');
check('admin: failed update shows error and no fake success', (await ap.$eval(`.seat[data-id="${t2.id}"]`, (n) => n.classList.contains('is-available'))) === (t2.status === 'AVAILABLE') && (await ap.innerText('.toast')).length > 0);
await ap.unroute('**/api/admin/seats/status');

// admin language/RTL keeps room
await ap.click('.tab[data-room=silent]'); await ap.click('.lang-btn'); await ap.waitForTimeout(300);
check('admin: Arabic RTL, room preserved', (await ap.evaluate(() => document.documentElement.dir)) === 'rtl' && (await ap.innerText('#room-name')).startsWith('الصامتة'));
if (shots) await ap.screenshot({ path: `${shots}/admin-ar-desktop.png`, fullPage: true });
await ap.click('.lang-btn');

// admin mobile
const am = await newPage({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });
await am.page.goto(BASE + '/admin'); await am.page.fill('[name=username]', 'e2e'); await am.page.fill('[name=password]', PW); await am.page.click('#login-form button'); await am.page.waitForSelector('.seat');
await am.page.tap('.seat >> nth=0'); await am.page.waitForSelector('.seat-panel'); await am.page.waitForTimeout(400);
const ovA = await am.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const pb = await am.page.$eval('.seat-panel', (n) => { const r = n.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth; });
check('admin mobile: no overflow, panel is a bottom sheet inside the viewport', ovA && pb);
if (shots) await am.page.screenshot({ path: `${shots}/admin-mobile.png` });
await am.ctx.close();

// session expiry -> back to login
const cs = await a.ctx.cookies(); await a.ctx.clearCookies();
await ap.click(`.seat >> nth=0`); await ap.click('.btn-occupied'); await ap.waitForSelector('#login:not([hidden])');
check('admin: expired/removed session returns to login (write rejected)', true);

// ---------- PERSISTENCE across restart ----------
const snap = JSON.stringify((await api()).rooms.map((r) => r.seats.map((x) => [x.id, x.status, x.x, x.y])));
await stopServer(); await startServer();
check('persistence: all seat data identical after server restart', JSON.stringify((await api()).rooms.map((r) => r.seats.map((x) => [x.id, x.status, x.x, x.y]))) === snap);

// ---------- STALE / OFFLINE ----------
const st = await newPage(); await st.page.clock.install();
await st.page.goto(BASE); await st.page.waitForSelector('.seat');
check('sync: shows Live when stream connected', /Live/.test(await st.page.innerText('#sync')), await st.page.innerText('#sync'));
await st.ctx.route('**/api/state', (r) => r.abort()); await st.ctx.route('**/api/events', (r) => r.abort());
await st.page.clock.fastForward(70000); await st.page.waitForTimeout(300);
const txt = await st.page.innerText('#sync');
check('stale: after failures the UI says data may be outdated (not "Live")', /outdated|Connection lost/.test(txt) && !/^Live$/.test(txt.trim()), txt);
check('stale: last good data is still shown', (await st.page.$$('.seat')).length > 0);
if (shots) await st.page.screenshot({ path: `${shots}/member-stale.png` });
await st.ctx.unroute('**/api/state'); await st.ctx.unroute('**/api/events');
await st.page.clock.fastForward(16000); await st.page.waitForTimeout(500);
check('recovery: status returns to live/auto-refresh once server is reachable', /Live|Auto-refresh/.test(await st.page.innerText('#sync')), await st.page.innerText('#sync'));
await st.ctx.close();

// initial load failure
const lf = await newPage(); await lf.ctx.route('**/api/state', (r) => r.abort());
await lf.page.goto(BASE); await lf.page.waitForSelector('#boot button');
check('error state: initial load failure shows message + retry', (await lf.page.innerText('#boot')).includes('Could not load'));
await lf.ctx.unroute('**/api/state'); await lf.page.click('#boot button'); await lf.page.waitForSelector('.seat');
check('error state: retry recovers', true);
await lf.ctx.close();

check('no uncaught page errors / console errors', errors.length === 0, errors.join(' | '));
await browser.close(); await stopServer();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
