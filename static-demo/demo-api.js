// STATIC DEMO ONLY. Replaces public/js/api.js in the GitHub Pages build.
// There is no server: state lives in this browser's localStorage, so it is NOT shared between people or devices.
import { demoRooms } from './seed.js';

export class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }

const KEY = 'studyzone-static-demo-v1', SESSION = 'studyzone-static-demo-admin';
const DEMO_USER = 'demo-admin', DEMO_PASS = 'demo-admin-2026'; // public demo-only credentials, protect nothing
const BUILD = '0.2.0';
const bad = (m, s = 400) => new ApiError(m, s);
const now = () => new Date().toISOString();

function seed() {
  const ts = now();
  let id = 1;
  const rooms = demoRooms().map((r, i) => {
    const layout = r.layout; let next = 1;
    for (const f of layout.furniture) f.id = next++;
    layout.nextId = next;
    return {
      id: r.id, type: r.type, seatPrefix: r.seat_prefix, name: { en: r.name_en, ar: r.name_ar }, description: { en: r.desc_en, ar: r.desc_ar }, layout,
      seats: r.seats.map((s, j) => ({ id: id++, number: s.number, x: s.x, y: s.y, status: ((j * 7 + i * 3) % 11) < 5 ? 'OCCUPIED' : 'AVAILABLE', updatedAt: ts }))
    };
  });
  return { revision: 1, lastUpdatedAt: ts, nextSeatId: id, rooms };
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.rooms) return s; } catch { /* fall through */ }
  const s = seed(); localStorage.setItem(KEY, JSON.stringify(s)); return s;
}
const save = (s, ts = now()) => { s.revision++; s.lastUpdatedAt = ts; localStorage.setItem(KEY, JSON.stringify(s)); };
const view = (s) => ({ revision: s.revision, lastUpdatedAt: s.lastUpdatedAt, rooms: s.rooms, build: BUILD, demo: true, serverTime: now() });
const room = (s, id) => s.rooms.find((r) => r.id === id) ?? (() => { throw bad('Unknown room', 404); })();
const admin = () => { if (sessionStorage.getItem(SESSION) !== '1') throw bad('Authentication required', 401); };
const clone = (o) => JSON.parse(JSON.stringify(o));

function checkPos(layout, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw bad('Invalid position');
  if (x < 12 || y < 12 || x > layout.w - 12 || y > layout.h - 12) throw bad('Position outside the room');
}
function nextNumber(r) {
  const nums = r.seats.map((s) => s.number); let n = 1;
  while (nums.includes(`${r.seatPrefix}-${String(n).padStart(2, '0')}`)) n++;
  return `${r.seatPrefix}-${String(n).padStart(2, '0')}`;
}
const num = (v, name) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(`Invalid ${name}`); return Math.round(v * 10) / 10; };
function rectCorners(t) {
  const cx = t.x + t.w / 2, cy = t.y + t.h / 2, a = ((t.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-t.w / 2, -t.h / 2], [t.w / 2, -t.h / 2], [t.w / 2, t.h / 2], [-t.w / 2, t.h / 2]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}
function overlap(a, b) {
  const pa = rectCorners(a), pb = rectCorners(b);
  for (const poly of [pa, pb]) for (let i = 0; i < 4; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % 4], ax = y1 - y2, ay = x2 - x1;
    const proj = (p) => p.map(([x, y]) => x * ax + y * ay), A = proj(pa), B = proj(pb);
    if (Math.max(...A) <= Math.min(...B) + 0.01 || Math.max(...B) <= Math.min(...A) + 0.01) return false;
  }
  return true;
}
function distToTable(t, px, py) {
  const cx = t.x + t.w / 2, cy = t.y + t.h / 2, a = ((t.rot || 0) * Math.PI) / 180, dx = px - cx, dy = py - cy;
  const lx = dx * Math.cos(-a) - dy * Math.sin(-a), ly = dx * Math.sin(-a) + dy * Math.cos(-a);
  return Math.hypot(Math.max(Math.abs(lx) - t.w / 2, 0), Math.max(Math.abs(ly) - t.h / 2, 0));
}
function cleanTable(layout, raw, others) {
  const t = { kind: 'table', id: raw.id, x: num(raw.x, 'x'), y: num(raw.y, 'y'), w: num(raw.w, 'width'), h: num(raw.h, 'height'), rot: ((num(raw.rot ?? 0, 'rotation') % 360) + 360) % 360 };
  if (t.w < 20 || t.h < 20 || t.w > 400 || t.h > 400) throw bad('Table size must be between 20 and 400');
  const xs = rectCorners(t).map((p) => p[0]), ys = rectCorners(t).map((p) => p[1]);
  if (Math.min(...xs) < 0 || Math.min(...ys) < 0 || Math.max(...xs) > layout.w || Math.max(...ys) > layout.h) throw bad('Table must stay inside the room');
  if (others.some((o) => o.kind === 'table' && o.id !== t.id && overlap(t, o))) throw bad('Table overlaps another table', 409);
  return t;
}
function cleanWall(layout, raw) {
  const w = { kind: 'wall', id: raw.id, x1: num(raw.x1, 'x1'), y1: num(raw.y1, 'y1'), x2: num(raw.x2, 'x2'), y2: num(raw.y2, 'y2') };
  for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) if (x < 0 || y < 0 || x > layout.w || y > layout.h) throw bad('Wall must stay inside the room');
  if (Math.hypot(w.x2 - w.x1, w.y2 - w.y1) < 20) throw bad('Wall is too short');
  return w;
}
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

// Every mutation works on a copy and only saves when it succeeds (like a DB transaction).
function mutate(fn) { const s = clone(load()); const r = fn(s); save(s); return { ...r, ...view(s) }; }
const run = (fn) => new Promise((res, rej) => setTimeout(() => { try { res(fn()); } catch (e) { rej(e); } }, 0));

export const api = {
  state: () => run(() => view(load())),
  me: () => run(() => { admin(); return { admin: { username: DEMO_USER, role: 'admin' } }; }),
  login: (username, password) => run(() => {
    if (username !== DEMO_USER || password !== DEMO_PASS) throw bad('Invalid username or password', 401);
    sessionStorage.setItem(SESSION, '1'); return { admin: { username: DEMO_USER, role: 'admin' } };
  }),
  logout: () => run(() => { sessionStorage.removeItem(SESSION); return { ok: true }; }),
  setStatus: (ids, status) => run(() => {
    admin();
    if (!['AVAILABLE', 'OCCUPIED'].includes(status)) throw bad('Invalid status');
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 || !ids.every(Number.isInteger)) throw bad('Invalid seat ids');
    const s = clone(load()), all = s.rooms.flatMap((r) => r.seats), ts = now(); let changed = 0;
    for (const id of new Set(ids)) { const seat = all.find((x) => x.id === id); if (!seat) throw bad(`Unknown seat ${id}`, 404); if (seat.status !== status) { seat.status = status; seat.updatedAt = ts; changed++; } }
    if (changed) save(s, ts);
    return { changed, ...view(s) };
  }),
  addSeat: (roomId, x, y) => run(() => { admin(); return mutate((s) => {
    const r = room(s, roomId); checkPos(r.layout, x, y);
    const seat = { id: s.nextSeatId++, number: nextNumber(r), x, y, status: 'AVAILABLE', updatedAt: now() };
    r.seats.push(seat); return { id: seat.id, number: seat.number };
  }); }),
  moveSeat: (id, x, y) => run(() => { admin(); return mutate((s) => {
    for (const r of s.rooms) { const seat = r.seats.find((q) => q.id === id); if (seat) { checkPos(r.layout, x, y); Object.assign(seat, { x, y, updatedAt: now() }); return { id, number: seat.number, roomId: r.id }; } }
    throw bad('Unknown seat', 404);
  }); }),
  reassignSeat: (id, roomId) => run(() => { admin(); return mutate((s) => {
    const to = room(s, roomId);
    for (const r of s.rooms) { const i = r.seats.findIndex((q) => q.id === id); if (i >= 0) {
      if (r === to) return { id, number: r.seats[i].number, roomId: r.id };
      const [seat] = r.seats.splice(i, 1);
      Object.assign(seat, { number: nextNumber(to), x: Math.round(to.layout.w / 2), y: Math.round(to.layout.h / 2), updatedAt: now() });
      to.seats.push(seat); return { id, number: seat.number, roomId: to.id };
    } }
    throw bad('Unknown seat', 404);
  }); }),
  deleteSeat: (id) => run(() => { admin(); return mutate((s) => {
    for (const r of s.rooms) { const i = r.seats.findIndex((q) => q.id === id); if (i >= 0) { r.seats.splice(i, 1); return { deleted: id }; } }
    throw bad('Unknown seat', 404);
  }); }),
  addItem: (roomId, body) => run(() => { admin(); return mutate((s) => {
    const r = room(s, roomId), layout = r.layout;
    if (!['table', 'wall'].includes(body.kind)) throw bad('Unsupported item kind');
    if (layout.furniture.length >= 200) throw bad('Too many items in this room', 409);
    const id = layout.nextId ?? 1;
    layout.furniture.push(body.kind === 'table' ? cleanTable(layout, { ...body, id }, layout.furniture) : cleanWall(layout, { ...body, id }));
    layout.nextId = id + 1; return { id };
  }); }),
  updateItem: (roomId, itemId, body) => run(() => { admin(); return mutate((s) => {
    const r = room(s, roomId), layout = r.layout, idx = layout.furniture.findIndex((f) => f.id === itemId);
    if (idx < 0) throw bad('Unknown item', 404);
    const old = layout.furniture[idx], ts = now();
    if (old.kind === 'table') {
      const next = cleanTable(layout, { ...old, ...pick(body, ['x', 'y', 'w', 'h', 'rot']) }, layout.furniture);
      if (body.moveSeats === true && next.w === old.w && next.h === old.h) {
        const oc = { x: old.x + old.w / 2, y: old.y + old.h / 2 }, nc = { x: next.x + next.w / 2, y: next.y + next.h / 2 };
        const a0 = ((old.rot || 0) * Math.PI) / 180, a1 = (next.rot * Math.PI) / 180;
        for (const seat of r.seats) {
          const dx = seat.x - oc.x, dy = seat.y - oc.y;
          const lx = dx * Math.cos(-a0) - dy * Math.sin(-a0), ly = dx * Math.sin(-a0) + dy * Math.cos(-a0);
          const mine = distToTable(old, seat.x, seat.y);
          if (mine > 40 || layout.furniture.some((o) => o.kind === 'table' && o.id !== old.id && distToTable(o, seat.x, seat.y) <= mine)) continue;
          const x = Math.round((nc.x + lx * Math.cos(a1) - ly * Math.sin(a1)) * 10) / 10, y = Math.round((nc.y + lx * Math.sin(a1) + ly * Math.cos(a1)) * 10) / 10;
          if (x < 12 || y < 12 || x > layout.w - 12 || y > layout.h - 12) throw bad('A seat next to this table would leave the room');
          Object.assign(seat, { x, y, updatedAt: ts });
        }
      }
      layout.furniture[idx] = next;
    } else if (old.kind === 'wall') layout.furniture[idx] = cleanWall(layout, { ...old, ...pick(body, ['x1', 'y1', 'x2', 'y2']) });
    else throw bad('This item cannot be edited, only removed');
    return { id: itemId };
  }); }),
  deleteItem: (roomId, itemId) => run(() => { admin(); return mutate((s) => {
    const layout = room(s, roomId).layout, n = layout.furniture.length;
    layout.furniture = layout.furniture.filter((f) => f.id !== itemId);
    if (layout.furniture.length === n) throw bad('Unknown item', 404);
    return { deleted: itemId };
  }); })
};
