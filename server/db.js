import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { demoRooms } from './seed.js';
import { hashPassword } from './auth.js';

export const STATUSES = ['AVAILABLE', 'OCCUPIED'];

export class ValidationError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function openDb(dataDir) {
  let path = ':memory:';
  if (dataDir !== ':memory:') { mkdirSync(dataDir, { recursive: true }); path = join(dataDir, 'studyzone.db'); }
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, type TEXT NOT NULL, seat_prefix TEXT NOT NULL,
      name_en TEXT NOT NULL, name_ar TEXT NOT NULL, desc_en TEXT NOT NULL, desc_ar TEXT NOT NULL,
      layout TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS seats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id TEXT NOT NULL REFERENCES rooms(id),
      seat_number TEXT NOT NULL,
      position_x REAL NOT NULL, position_y REAL NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('AVAILABLE','OCCUPIED')),
      updated_at TEXT NOT NULL,
      UNIQUE (room_id, seat_number));
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'admin');
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return db;
}

const now = () => new Date().toISOString();
const SEAT_NUM = /^[A-Za-z0-9-]{1,12}$/;

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

function touch(db, ts) {
  db.prepare("INSERT INTO meta(key,value) VALUES('last_change_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(ts);
  db.prepare("INSERT INTO meta(key,value) VALUES('revision','1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1").run();
}

export function seedIfEmpty(db) {
  const count = db.prepare('SELECT COUNT(*) c FROM rooms').get().c;
  if (count > 0) return false;
  const ts = now();
  tx(db, () => {
    const insRoom = db.prepare('INSERT INTO rooms(id,type,seat_prefix,name_en,name_ar,desc_en,desc_ar,layout,sort) VALUES(?,?,?,?,?,?,?,?,?)');
    const insSeat = db.prepare('INSERT INTO seats(room_id,seat_number,position_x,position_y,status,updated_at) VALUES(?,?,?,?,?,?)');
    demoRooms().forEach((r, i) => {
      insRoom.run(r.id, r.type, r.seat_prefix, r.name_en, r.name_ar, r.desc_en, r.desc_ar, JSON.stringify(r.layout), i);
      r.seats.forEach((s, j) => {
        // Deterministic illustrative occupancy (~45%), clearly demo data.
        const occupied = ((j * 7 + i * 3) % 11) < 5;
        insSeat.run(r.id, s.number, s.x, s.y, occupied ? 'OCCUPIED' : 'AVAILABLE', ts);
      });
    });
    touch(db, ts);
  });
  return true;
}

export function ensureAdmin(db, username, password) {
  const row = db.prepare('SELECT id FROM admins WHERE username=?').get(username);
  const h = hashPassword(password);
  if (row) db.prepare('UPDATE admins SET password_hash=? WHERE id=?').run(h, row.id);
  else db.prepare("INSERT INTO admins(username,password_hash,role) VALUES(?,?, 'admin')").run(username, h);
}

export function getAdmin(db, username) {
  return db.prepare('SELECT id, username, password_hash, role FROM admins WHERE username=?').get(String(username));
}
export function getAdminById(db, id) {
  return db.prepare('SELECT id, username, role FROM admins WHERE id=?').get(id);
}

export function getState(db) {
  const rooms = db.prepare('SELECT * FROM rooms ORDER BY sort').all();
  const seats = db.prepare('SELECT * FROM seats ORDER BY room_id, seat_number').all();
  const meta = Object.fromEntries(db.prepare('SELECT key,value FROM meta').all().map((m) => [m.key, m.value]));
  return {
    revision: Number(meta.revision || 0),
    lastUpdatedAt: meta.last_change_at || null,
    rooms: rooms.map((r) => ({
      id: r.id, type: r.type, seatPrefix: r.seat_prefix,
      name: { en: r.name_en, ar: r.name_ar }, description: { en: r.desc_en, ar: r.desc_ar },
      layout: JSON.parse(r.layout),
      seats: seats.filter((s) => s.room_id === r.id).map((s) => ({
        id: s.id, number: s.seat_number, x: s.position_x, y: s.position_y, status: s.status, updatedAt: s.updated_at
      }))
    }))
  };
}

function getRoom(db, id) {
  const r = db.prepare('SELECT * FROM rooms WHERE id=?').get(String(id));
  if (!r) throw new ValidationError('Unknown room', 404);
  return { ...r, layout: JSON.parse(r.layout) };
}

function checkPos(layout, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ValidationError('Invalid position');
  if (x < 12 || y < 12 || x > layout.w - 12 || y > layout.h - 12) throw new ValidationError('Position outside the room');
}

export function setSeatStatus(db, ids, status) {
  if (!STATUSES.includes(status)) throw new ValidationError('Invalid status');
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 || !ids.every(Number.isInteger)) throw new ValidationError('Invalid seat ids');
  const unique = [...new Set(ids)];
  return tx(db, () => {
    const ts = now();
    const sel = db.prepare('SELECT id FROM seats WHERE id=?');
    for (const id of unique) if (!sel.get(id)) throw new ValidationError(`Unknown seat ${id}`, 404);
    const upd = db.prepare('UPDATE seats SET status=?, updated_at=? WHERE id=? AND status<>?');
    let changed = 0;
    for (const id of unique) changed += Number(upd.run(status, ts, id, status).changes);
    if (changed) touch(db, ts);
    return { changed };
  });
}

function nextNumber(db, room) {
  const nums = db.prepare('SELECT seat_number FROM seats WHERE room_id=?').all(room.id).map((s) => s.seat_number);
  let n = 1;
  while (nums.includes(`${room.seat_prefix}-${String(n).padStart(2, '0')}`)) n++;
  return `${room.seat_prefix}-${String(n).padStart(2, '0')}`;
}

export function addSeat(db, { roomId, seatNumber, x, y }) {
  return tx(db, () => {
    const room = getRoom(db, roomId);
    checkPos(room.layout, x, y);
    const number = seatNumber ? String(seatNumber) : nextNumber(db, room);
    if (!SEAT_NUM.test(number)) throw new ValidationError('Invalid seat number');
    if (db.prepare('SELECT 1 FROM seats WHERE room_id=? AND seat_number=?').get(room.id, number)) throw new ValidationError('Seat number already exists in this room', 409);
    const ts = now();
    const r = db.prepare("INSERT INTO seats(room_id,seat_number,position_x,position_y,status,updated_at) VALUES(?,?,?,?, 'AVAILABLE', ?)").run(room.id, number, x, y, ts);
    touch(db, ts);
    return { id: Number(r.lastInsertRowid), number };
  });
}

export function updateSeat(db, id, { x, y, roomId }) {
  return tx(db, () => {
    const seat = db.prepare('SELECT * FROM seats WHERE id=?').get(id);
    if (!seat) throw new ValidationError('Unknown seat', 404);
    const ts = now();
    if (roomId !== undefined && roomId !== seat.room_id) {
      const room = getRoom(db, roomId);
      const number = nextNumber(db, room);
      db.prepare('UPDATE seats SET room_id=?, seat_number=?, position_x=?, position_y=?, updated_at=? WHERE id=?')
        .run(room.id, number, Math.round(room.layout.w / 2), Math.round(room.layout.h / 2), ts, id);
      touch(db, ts);
      return { id, number, roomId: room.id };
    }
    const room = getRoom(db, seat.room_id);
    checkPos(room.layout, x, y);
    db.prepare('UPDATE seats SET position_x=?, position_y=?, updated_at=? WHERE id=?').run(x, y, ts, id);
    touch(db, ts);
    return { id, number: seat.seat_number, roomId: room.id };
  });
}

export function deleteSeat(db, id) {
  return tx(db, () => {
    const r = db.prepare('DELETE FROM seats WHERE id=?').run(id);
    if (!Number(r.changes)) throw new ValidationError('Unknown seat', 404);
    touch(db, now());
    return { deleted: id };
  });
}

// ---------------------------------------------------------------------------
// Room furniture editing: tables and interior walls (plus delete for any item).
// Items live in rooms.layout.furniture, each with a stable numeric `id`.
// ---------------------------------------------------------------------------
const MAX_ITEMS = 200;
const EDITABLE_KINDS = ['table', 'wall'];
const num = (v, name) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new ValidationError(`Invalid ${name}`); return Math.round(v * 10) / 10; };

export function ensureItemIds(db) {
  for (const r of db.prepare('SELECT id, layout FROM rooms').all()) {
    const layout = JSON.parse(r.layout);
    let next = layout.nextId ?? 1, changed = false;
    for (const f of layout.furniture) if (!Number.isInteger(f.id)) { f.id = next++; changed = true; }
    if (layout.nextId !== next) { layout.nextId = next; changed = true; }
    if (changed) db.prepare('UPDATE rooms SET layout=? WHERE id=?').run(JSON.stringify(layout), r.id);
  }
}

function rectCorners(t) {
  const cx = t.x + t.w / 2, cy = t.y + t.h / 2, a = ((t.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-t.w / 2, -t.h / 2], [t.w / 2, -t.h / 2], [t.w / 2, t.h / 2], [-t.w / 2, t.h / 2]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}
function overlap(a, b) { // separating-axis test for two rotated rectangles
  const pa = rectCorners(a), pb = rectCorners(b);
  for (const poly of [pa, pb]) {
    for (let i = 0; i < 4; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % 4], ax = y1 - y2, ay = x2 - x1;
      const proj = (p) => p.map(([x, y]) => x * ax + y * ay);
      const A = proj(pa), B = proj(pb);
      if (Math.max(...A) <= Math.min(...B) + 0.01 || Math.max(...B) <= Math.min(...A) + 0.01) return false;
    }
  }
  return true;
}

// distance from a point to a (rotated) table rectangle; 0 when inside
function distToTable(t, px, py) {
  const cx = t.x + t.w / 2, cy = t.y + t.h / 2, a = ((t.rot || 0) * Math.PI) / 180, dx = px - cx, dy = py - cy;
  const lx = dx * Math.cos(-a) - dy * Math.sin(-a), ly = dx * Math.sin(-a) + dy * Math.cos(-a);
  return Math.hypot(Math.max(Math.abs(lx) - t.w / 2, 0), Math.max(Math.abs(ly) - t.h / 2, 0));
}

function cleanTable(layout, raw, others) {
  const t = { kind: 'table', id: raw.id, x: num(raw.x, 'x'), y: num(raw.y, 'y'), w: num(raw.w, 'width'), h: num(raw.h, 'height'), rot: ((num(raw.rot ?? 0, 'rotation') % 360) + 360) % 360 };
  if (t.w < 20 || t.h < 20 || t.w > 400 || t.h > 400) throw new ValidationError('Table size must be between 20 and 400');
  const xs = rectCorners(t).map((p) => p[0]), ys = rectCorners(t).map((p) => p[1]);
  if (Math.min(...xs) < 0 || Math.min(...ys) < 0 || Math.max(...xs) > layout.w || Math.max(...ys) > layout.h) throw new ValidationError('Table must stay inside the room');
  if (others.some((o) => o.kind === 'table' && o.id !== t.id && overlap(t, o))) throw new ValidationError('Table overlaps another table', 409);
  return t;
}
function cleanWall(layout, raw) {
  const w = { kind: 'wall', id: raw.id, x1: num(raw.x1, 'x1'), y1: num(raw.y1, 'y1'), x2: num(raw.x2, 'x2'), y2: num(raw.y2, 'y2') };
  for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) if (x < 0 || y < 0 || x > layout.w || y > layout.h) throw new ValidationError('Wall must stay inside the room');
  if (Math.hypot(w.x2 - w.x1, w.y2 - w.y1) < 20) throw new ValidationError('Wall is too short');
  return w;
}

function saveLayout(db, room, layout, extraTs) {
  db.prepare('UPDATE rooms SET layout=? WHERE id=?').run(JSON.stringify(layout), room.id);
  touch(db, extraTs);
}

export function addItem(db, roomId, body) {
  return tx(db, () => {
    const room = getRoom(db, roomId), layout = room.layout;
    if (!EDITABLE_KINDS.includes(body.kind)) throw new ValidationError('Unsupported item kind');
    if (layout.furniture.length >= MAX_ITEMS) throw new ValidationError('Too many items in this room', 409);
    const id = layout.nextId ?? 1;
    const item = body.kind === 'table' ? cleanTable(layout, { ...body, id }, layout.furniture) : cleanWall(layout, { ...body, id });
    layout.furniture.push(item); layout.nextId = id + 1;
    saveLayout(db, room, layout, now());
    return { id };
  });
}

export function updateItem(db, roomId, itemId, body) {
  return tx(db, () => {
    const room = getRoom(db, roomId), layout = room.layout;
    const idx = layout.furniture.findIndex((f) => f.id === itemId);
    if (idx < 0) throw new ValidationError('Unknown item', 404);
    const old = layout.furniture[idx], ts = now();
    if (old.kind === 'table') {
      const next = cleanTable(layout, { ...old, ...pick(body, ['x', 'y', 'w', 'h', 'rot']) }, layout.furniture);
      if (body.moveSeats === true && next.w === old.w && next.h === old.h) {
        const oc = { x: old.x + old.w / 2, y: old.y + old.h / 2 }, nc = { x: next.x + next.w / 2, y: next.y + next.h / 2 };
        const a0 = ((old.rot || 0) * Math.PI) / 180, a1 = (next.rot * Math.PI) / 180;
        const upd = db.prepare('UPDATE seats SET position_x=?, position_y=?, updated_at=? WHERE id=?');
        for (const s of db.prepare('SELECT id, position_x px, position_y py FROM seats WHERE room_id=?').all(room.id)) {
          const dx = s.px - oc.x, dy = s.py - oc.y;
          const lx = dx * Math.cos(-a0) - dy * Math.sin(-a0), ly = dx * Math.sin(-a0) + dy * Math.cos(-a0);
          // attached = within 40 units of this table AND this table is the nearest one (so neighbours' seats stay put)
          const mine = distToTable(old, s.px, s.py);
          if (mine > 40 || layout.furniture.some((o) => o.kind === 'table' && o.id !== old.id && distToTable(o, s.px, s.py) <= mine)) continue;
          const x = Math.round((nc.x + lx * Math.cos(a1) - ly * Math.sin(a1)) * 10) / 10, y = Math.round((nc.y + lx * Math.sin(a1) + ly * Math.cos(a1)) * 10) / 10;
          if (x < 12 || y < 12 || x > layout.w - 12 || y > layout.h - 12) throw new ValidationError('A seat next to this table would leave the room');
          upd.run(x, y, ts, s.id);
        }
      }
      layout.furniture[idx] = next;
    } else if (old.kind === 'wall') {
      layout.furniture[idx] = cleanWall(layout, { ...old, ...pick(body, ['x1', 'y1', 'x2', 'y2']) });
    } else throw new ValidationError('This item cannot be edited, only removed');
    saveLayout(db, room, layout, ts);
    return { id: itemId };
  });
}

export function deleteItem(db, roomId, itemId) {
  return tx(db, () => {
    const room = getRoom(db, roomId), layout = room.layout;
    const n = layout.furniture.length;
    layout.furniture = layout.furniture.filter((f) => f.id !== itemId);
    if (layout.furniture.length === n) throw new ValidationError('Unknown item', 404);
    saveLayout(db, room, layout, now());
    return { deleted: itemId };
  });
}

function pick(o, keys) { return Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])); }
