import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.js';
import { roomStats, facilityStats, availabilityLevel } from '../public/js/stats.js';

let app, base, cookie;
const PW = 'test-only-password-123';

before(async () => {
  app = createApp({ dataDir: ':memory:', adminUsername: 'tester', adminPassword: PW });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => app.server.close());

const j = (path, { method = 'GET', body, headers = {} } = {}) => fetch(base + path, {
  method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
  body: body ? JSON.stringify(body) : undefined
});
const state = async () => (await j('/api/state')).json();

test('public state is readable without auth and has 3 rooms with seats', async () => {
  const s = await state();
  assert.equal(s.rooms.length, 3);
  assert.ok(s.rooms.every((r) => r.seats.length > 0));
  assert.ok(s.lastUpdatedAt);
  assert.equal(JSON.stringify(s).includes('password'), false);
});

test('unauthorized writes are blocked (no cookie, bad cookie)', async () => {
  const s = await state(); const id = s.rooms[0].seats[0].id;
  for (const headers of [{}, { cookie: 'sz_session=garbage.token' }]) {
    const r = await fetch(base + '/api/admin/seats/status', { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ ids: [id], status: 'OCCUPIED' }) });
    assert.equal(r.status, 401);
  }
  assert.deepEqual((await state()).rooms[0].seats[0].status, s.rooms[0].seats[0].status);
  for (const [m, p] of [['POST', '/api/admin/seats'], ['DELETE', `/api/admin/seats/${id}`], ['PATCH', `/api/admin/seats/${id}`]]) {
    const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 401, `${m} ${p}`);
  }
});

test('login rejects wrong password and accepts the right one; cookie is HttpOnly + SameSite', async () => {
  let r = await j('/api/admin/login', { method: 'POST', body: { username: 'tester', password: 'nope' } });
  assert.equal(r.status, 401);
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'tester', password: PW } });
  assert.equal(r.status, 200);
  const sc = r.headers.get('set-cookie');
  assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Strict/);
  cookie = sc.split(';')[0];
  assert.equal((await (await j('/api/admin/me')).json()).admin.username, 'tester');
});

test('password is stored hashed, not in plaintext', () => {
  const row = app.db.prepare('SELECT password_hash FROM admins').get();
  assert.match(row.password_hash, /^scrypt\$/); assert.ok(!row.password_hash.includes(PW));
});

test('status change persists, updates stats and last-updated; no-op does not bump', async () => {
  const before_ = await state();
  const seat = before_.rooms[0].seats.find((s) => s.status === 'AVAILABLE');
  let r = await j('/api/admin/seats/status', { method: 'PATCH', body: { ids: [seat.id], status: 'OCCUPIED' } });
  assert.equal(r.status, 200);
  const after_ = await state();
  const a = roomStats(before_.rooms[0]), b = roomStats(after_.rooms[0]);
  assert.equal(b.available, a.available - 1); assert.equal(b.occupied, a.occupied + 1); assert.equal(b.total, a.total);
  assert.ok(after_.lastUpdatedAt >= before_.lastUpdatedAt); assert.ok(after_.revision > before_.revision);
  r = await (await j('/api/admin/seats/status', { method: 'PATCH', body: { ids: [seat.id], status: 'OCCUPIED' } })).json();
  assert.equal(r.changed, 0); assert.equal((await state()).revision, after_.revision);
});

test('bulk update is atomic: one unknown id rolls everything back', async () => {
  const s = await state(); const ids = s.rooms[1].seats.slice(0, 3).map((x) => x.id);
  const snapshot = JSON.stringify((await state()).rooms[1].seats.map((x) => x.status));
  const r = await j('/api/admin/seats/status', { method: 'PATCH', body: { ids: [...ids, 999999], status: 'OCCUPIED' } });
  assert.equal(r.status, 404);
  assert.equal(JSON.stringify((await state()).rooms[1].seats.map((x) => x.status)), snapshot);
});

test('validation: bad status / ids / content-type / cross-origin', async () => {
  assert.equal((await j('/api/admin/seats/status', { method: 'PATCH', body: { ids: [1], status: 'BOOKED' } })).status, 400);
  assert.equal((await j('/api/admin/seats/status', { method: 'PATCH', body: { ids: ['1'], status: 'OCCUPIED' } })).status, 400);
  assert.equal((await j('/api/admin/seats/status', { method: 'PATCH', body: { ids: [], status: 'OCCUPIED' } })).status, 400);
  const r = await fetch(base + '/api/admin/seats/status', { method: 'PATCH', headers: { cookie, 'Content-Type': 'text/plain' }, body: '{}' });
  assert.equal(r.status, 415);
  const x = await j('/api/admin/seats/status', { method: 'PATCH', body: { ids: [1], status: 'OCCUPIED' }, headers: { Origin: 'https://evil.example' } });
  assert.equal(x.status, 403);
});

test('layout: add / move / reassign / delete; duplicates and out-of-bounds rejected', async () => {
  let s = await state(); const room = s.rooms[2];
  let r = await j('/api/admin/seats', { method: 'POST', body: { roomId: room.id, x: 50, y: 50 } });
  assert.equal(r.status, 201); const added = await r.json();
  assert.match(added.number, /^SI-\d\d$/);
  assert.equal((await j('/api/admin/seats', { method: 'POST', body: { roomId: room.id, seatNumber: added.number, x: 80, y: 80 } })).status, 409);
  assert.equal((await j('/api/admin/seats', { method: 'POST', body: { roomId: room.id, x: 5000, y: 50 } })).status, 400);
  assert.equal((await j('/api/admin/seats', { method: 'POST', body: { roomId: 'nope', x: 50, y: 50 } })).status, 404);
  assert.equal((await j(`/api/admin/seats/${added.id}`, { method: 'PATCH', body: { x: 100, y: 60 } })).status, 200);
  assert.equal((await j(`/api/admin/seats/${added.id}`, { method: 'PATCH', body: { x: -3, y: 60 } })).status, 400);
  r = await (await j(`/api/admin/seats/${added.id}`, { method: 'PATCH', body: { roomId: 'quiet' } })).json();
  assert.equal(r.roomId, 'quiet'); assert.match(r.number, /^QU-/);
  s = await state();
  assert.ok(s.rooms.find((x) => x.id === 'quiet').seats.some((x) => x.id === added.id));
  // seat numbers unique within every room
  for (const rm of s.rooms) assert.equal(new Set(rm.seats.map((x) => x.number)).size, rm.seats.length);
  assert.equal((await j(`/api/admin/seats/${added.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await j(`/api/admin/seats/${added.id}`, { method: 'DELETE' })).status, 404);
});

test('floor plan: tables and walls can be added, resized, rotated, moved, removed (validated, persisted)', async () => {
  // log back in (earlier tests may have cleared/limited nothing yet; rate-limit test runs last)
  const lr = await j('/api/admin/login', { method: 'POST', body: { username: 'tester', password: PW } });
  cookie = lr.headers.get('set-cookie').split(';')[0];
  let s = await state(); const room = s.rooms[1];
  assert.ok(room.layout.furniture.every((f) => Number.isInteger(f.id)), 'every item has an id');
  const url = (id) => `/api/admin/rooms/${room.id}/items${id ? '/' + id : ''}`;
  const free = { kind: 'table', x: 20, y: 360, w: 100, h: 40, rot: 0 };
  let r = await j(url(), { method: 'POST', body: free }); assert.equal(r.status, 201);
  const tid = (await r.json()).id;
  assert.ok((await state()).rooms[1].layout.furniture.some((f) => f.id === tid && f.kind === 'table'));
  const rev = (await state()).revision;
  // overlap with an existing demo table
  const demo = room.layout.furniture.find((f) => f.kind === 'table');
  assert.equal((await j(url(), { method: 'POST', body: { kind: 'table', x: demo.x + 5, y: demo.y + 5, w: 60, h: 30 } })).status, 409);
  // outside the room, bad size, bad kind, bad types
  assert.equal((await j(url(), { method: 'POST', body: { kind: 'table', x: 600, y: 10, w: 100, h: 40 } })).status, 400);
  assert.equal((await j(url(), { method: 'POST', body: { kind: 'table', x: 10, y: 10, w: 5, h: 40 } })).status, 400);
  assert.equal((await j(url(), { method: 'POST', body: { kind: 'sofa', x: 10, y: 10, w: 50, h: 40 } })).status, 400);
  assert.equal((await j(url(), { method: 'POST', body: { kind: 'table', x: '10', y: 10, w: 50, h: 40 } })).status, 400);
  assert.equal((await state()).revision, rev, 'rejected writes change nothing');
  // resize + rotate + move
  assert.equal((await j(url(tid), { method: 'PATCH', body: { y: 290, w: 140, h: 50, rot: 90 } })).status, 200);
  let tb = (await state()).rooms[1].layout.furniture.find((f) => f.id === tid);
  assert.deepEqual([tb.w, tb.h, tb.rot], [140, 50, 90]);
  assert.equal((await j(url(tid), { method: 'PATCH', body: { x: 600 } })).status, 400); // rotated bbox leaves room
  // walls
  r = await j(url(), { method: 'POST', body: { kind: 'wall', x1: 100, y1: 100, x2: 300, y2: 100 } }); assert.equal(r.status, 201);
  const wid = (await r.json()).id;
  assert.equal((await j(url(), { method: 'POST', body: { kind: 'wall', x1: 100, y1: 100, x2: 105, y2: 100 } })).status, 400);
  assert.equal((await j(url(), { method: 'POST', body: { kind: 'wall', x1: -5, y1: 100, x2: 105, y2: 100 } })).status, 400);
  assert.equal((await j(url(wid), { method: 'PATCH', body: { x1: 120, y1: 120, x2: 320, y2: 120 } })).status, 200);
  assert.equal((await state()).rooms[1].layout.furniture.find((f) => f.id === wid).x1, 120);
  // item of another room / unknown room / unauthenticated
  assert.equal((await j(`/api/admin/rooms/social/items/${wid}`, { method: 'DELETE' })).status, 404);
  assert.equal((await j('/api/admin/rooms/nope/items', { method: 'POST', body: free })).status, 404);
  const anon = await fetch(base + url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(free) });
  assert.equal(anon.status, 401);
  // delete (also non-editable kinds can be removed, but not patched)
  const win = room.layout.furniture.find((f) => f.kind === 'window');
  assert.equal((await j(url(win.id), { method: 'PATCH', body: { x: 1 } })).status, 400);
  assert.equal((await j(url(win.id), { method: 'DELETE' })).status, 200);
  assert.equal((await j(url(tid), { method: 'DELETE' })).status, 200);
  assert.equal((await j(url(wid), { method: 'DELETE' })).status, 200);
  assert.equal((await j(url(wid), { method: 'DELETE' })).status, 404);
  s = await state(); assert.ok(!s.rooms[1].layout.furniture.some((f) => [tid, wid, win.id].includes(f.id)));
});

test('moving a table with "moveSeats" carries its seats along (translation and rotation), atomically', async () => {
  const s = await state(); const room = s.rooms[0];
  const table = room.layout.furniture.find((f) => f.kind === 'table');
  const cx = table.x + table.w / 2, cy = table.y + table.h / 2;
  const near = (st) => Math.abs(st.x - cx) <= table.w / 2 + 40 && Math.abs(st.y - cy) <= table.h / 2 + 40;
  const attached = room.seats.filter(near);
  assert.equal(attached.length, 6);
  const others = room.seats.filter((x) => !near(x)).map((x) => [x.id, x.x, x.y]);
  const url = `/api/admin/rooms/${room.id}/items/${table.id}`;
  assert.equal((await j(url, { method: 'PATCH', body: { x: table.x + 10, y: table.y + 10, moveSeats: true } })).status, 200);
  let after_ = (await state()).rooms[0];
  for (const a of attached) { const n = after_.seats.find((x) => x.id === a.id); assert.deepEqual([n.x - a.x, n.y - a.y], [10, 10]); }
  for (const [id, x, y] of others) { const n = after_.seats.find((q) => q.id === id); assert.deepEqual([n.x, n.y], [x, y]); }
  // a table placed right next to another table's seats must NOT steal them when moved
  const nt = await (await j(`/api/admin/rooms/${room.id}/items`, { method: 'POST', body: { kind: 'table', x: 150, y: 365, w: 100, h: 30 } })).json();
  const farSeats = (await state()).rooms[0].seats.filter((x) => !attached.some((a) => a.id === x.id)).map((x) => [x.id, x.x, x.y]);
  assert.equal((await j(`/api/admin/rooms/${room.id}/items/${nt.id}`, { method: 'PATCH', body: { x: 160, moveSeats: true } })).status, 200);
  const nearSeats = (await state()).rooms[0].seats;
  for (const [id, x, y] of farSeats) { const n = nearSeats.find((q) => q.id === id); assert.deepEqual([n.x, n.y], [x, y], 'unrelated seats stay put'); }
  assert.equal((await j(`/api/admin/rooms/${room.id}/items/${nt.id}`, { method: 'DELETE' })).status, 200);
  // a move that would push a seat out of the room is rejected and changes nothing
  const snap = JSON.stringify((await state()).rooms[0]);
  assert.equal((await j(url, { method: 'PATCH', body: { y: 370, moveSeats: true } })).status, 400);
  assert.equal(JSON.stringify((await state()).rooms[0]), snap);
  // rotation by 180deg about the table centre mirrors every attached seat through the centre
  const t2 = (await state()).rooms[0].layout.furniture.find((f) => f.id === table.id);
  const c2 = { x: t2.x + t2.w / 2, y: t2.y + t2.h / 2 };
  const before180 = (await state()).rooms[0].seats.filter((st) => attached.some((a) => a.id === st.id));
  assert.equal((await j(url, { method: 'PATCH', body: { rot: 180, moveSeats: true } })).status, 200);
  after_ = (await state()).rooms[0];
  for (const b of before180) { const n = after_.seats.find((x) => x.id === b.id); assert.ok(Math.abs(n.x - (2 * c2.x - b.x)) < 0.2 && Math.abs(n.y - (2 * c2.y - b.y)) < 0.2); }
});

test('SSE stream announces new revisions after an admin change', async () => {
  const ac = new AbortController();
  const res = await fetch(base + '/api/events', { signal: ac.signal });
  const reader = res.body.getReader(); const dec = new TextDecoder();
  const first = dec.decode((await reader.read()).value);
  assert.match(first, /event: revision/);
  const seat = (await state()).rooms[0].seats[0];
  const target = seat.status === 'AVAILABLE' ? 'OCCUPIED' : 'AVAILABLE';
  await j('/api/admin/seats/status', { method: 'PATCH', body: { ids: [seat.id], status: target } });
  const next = dec.decode((await reader.read()).value);
  assert.match(next, /event: revision/);
  assert.equal(Number(next.match(/data: (\d+)/)[1]), (await state()).revision);
  ac.abort();
});

test('after logout the old cookie no longer matters (cleared) and static path traversal is refused', async () => {
  const r = await j('/api/admin/logout', { method: 'POST', body: {} });
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
  const t = await fetch(base + '/..%2fserver%2fdb.js');
  assert.ok([403, 404].includes(t.status)); assert.ok(!(await t.text()).includes('DatabaseSync'));
});

test('login is rate limited after repeated failures', async () => {
  cookie = undefined; let last;
  for (let i = 0; i < 7; i++) last = await j('/api/admin/login', { method: 'POST', body: { username: 'tester', password: 'bad' + i } });
  assert.equal(last.status, 429);
});

test('stats are computed from seat data', () => {
  const room = { seats: [{ status: 'AVAILABLE' }, { status: 'AVAILABLE' }, { status: 'OCCUPIED' }, { status: 'AVAILABLE' }] };
  assert.deepEqual(roomStats(room), { total: 4, available: 3, occupied: 1, percent: 75 });
  assert.equal(facilityStats([room, room]).total, 8);
  assert.equal(roomStats({ seats: [] }).percent, 0);
  assert.equal(availabilityLevel({ total: 4, available: 0, percent: 0 }), 'full');
});

import { readFileSync } from 'node:fs';
test('build string: package.json version == client BUILD == server /api/state build; unknown API route says so', async () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const cfg = readFileSync(new URL('../public/js/config.js', import.meta.url), 'utf8').match(/BUILD = '([^']+)'/)[1];
  assert.equal(cfg, pkg);
  assert.equal((await state()).build, pkg);
  const r = await j('/api/admin/does-not-exist', { method: 'POST', body: {} });
  assert.ok([401, 404].includes(r.status));
  const r2 = await j('/api/nope');
  assert.equal(r2.status, 404); assert.match((await r2.json()).error, /Unknown API route.*build/);
});
