import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, extname, normalize, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { openDb, seedIfEmpty, ensureItemIds, addItem, updateItem, deleteItem, ensureAdmin, getAdmin, getAdminById, getState, setSeatStatus, addSeat, updateSeat, deleteSeat, ValidationError } from './db.js';
import { verifyPassword, signToken, verifyToken } from './auth.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const BUILD = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const PUBLIC = join(ROOT, 'public');
const COOKIE = 'sz_session';
const SESSION_MS = 8 * 3600 * 1000;
export const DEMO_DEFAULT_PASSWORD = 'demo-admin-2026'; // DEMO ONLY. Override with ADMIN_PASSWORD.

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon' };

const SEC_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY'
};

function loadSecret(dataDir) {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (dataDir === ':memory:') return randomBytes(32).toString('hex');
  const f = join(dataDir, 'session-secret');
  if (existsSync(f)) return readFileSync(f, 'utf8');
  mkdirSync(dataDir, { recursive: true });
  const s = randomBytes(32).toString('hex');
  writeFileSync(f, s, { mode: 0o600 });
  return s;
}

export function createApp(opts = {}) {
  const dataDir = opts.dataDir ?? process.env.DATA_DIR ?? join(ROOT, 'data');
  const username = opts.adminUsername ?? process.env.ADMIN_USERNAME ?? 'demo-admin';
  const envPassword = opts.adminPassword ?? process.env.ADMIN_PASSWORD;
  const demoData = (opts.demoData ?? process.env.DEMO_DATA) !== '0' && (opts.demoData ?? process.env.DEMO_DATA) !== 0;
  const secureCookie = (opts.cookieSecure ?? process.env.COOKIE_SECURE) === '1';

  const db = openDb(dataDir);
  seedIfEmpty(db);
  ensureItemIds(db);
  const usingDefaultPassword = !envPassword;
  if (envPassword) ensureAdmin(db, username, envPassword);
  else if (!getAdmin(db, username)) ensureAdmin(db, username, DEMO_DEFAULT_PASSWORD);
  const secret = loadSecret(dataDir);

  const sseClients = new Set();
  const broadcast = () => {
    const { revision } = getState(db);
    for (const res of sseClients) res.write(`event: revision\ndata: ${revision}\n\n`);
  };

  const fails = new Map(); // ip -> {n, until}
  const limited = (ip) => { const f = fails.get(ip); return f && f.until > Date.now() && f.n >= 5; };
  const recordFail = (ip) => { const f = fails.get(ip); if (!f || f.until <= Date.now()) fails.set(ip, { n: 1, until: Date.now() + 60_000 }); else f.n++; };

  const json = (res, code, body, extra = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC_HEADERS, ...extra });
    res.end(JSON.stringify(body));
  };

  async function readBody(req) {
    const ct = req.headers['content-type'] || '';
    if (!ct.startsWith('application/json')) throw new ValidationError('Content-Type must be application/json', 415);
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 65536) throw new ValidationError('Body too large', 413); chunks.push(c); }
    try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { throw new ValidationError('Invalid JSON'); }
  }

  const cookieOf = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((p) => p.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, v.join('=')]));
  const adminOf = (req) => {
    const p = verifyToken(cookieOf(req)[COOKIE], secret);
    return p ? getAdminById(db, p.sub) ?? null : null;
  };
  const cookieHeader = (val, maxAge) => `${COOKIE}=${val}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;

  async function api(req, res, url) {
    const path = url.pathname;
    const method = req.method;

    if (method === 'GET' && path === '/api/state') return json(res, 200, { ...getState(db), build: BUILD, demo: demoData, serverTime: new Date().toISOString() });

    if (method === 'GET' && path === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', ...SEC_HEADERS });
      res.write(`retry: 3000\nevent: revision\ndata: ${getState(db).revision}\n\n`);
      sseClients.add(res);
      const hb = setInterval(() => res.write(': hb\n\n'), 20_000);
      req.on('close', () => { clearInterval(hb); sseClients.delete(res); });
      return;
    }

    // ---- everything below changes state or is admin-only: same-origin check
    if (method !== 'GET') {
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return json(res, 403, { error: 'Cross-origin request blocked' });
    }

    if (method === 'POST' && path === '/api/admin/login') {
      const ip = req.socket.remoteAddress || '?';
      if (limited(ip)) return json(res, 429, { error: 'Too many attempts. Try again in a minute.' });
      const b = await readBody(req);
      const row = getAdmin(db, b.username);
      const ok = verifyPassword(String(b.password ?? ''), row?.password_hash) && !!row;
      if (!ok) { recordFail(ip); return json(res, 401, { error: 'Invalid username or password' }); }
      fails.delete(ip);
      const token = signToken({ sub: row.id, exp: Date.now() + SESSION_MS }, secret);
      return json(res, 200, { admin: { username: row.username, role: row.role } }, { 'Set-Cookie': cookieHeader(token, SESSION_MS / 1000) });
    }
    if (method === 'POST' && path === '/api/admin/logout') return json(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader('', 0) });

    if (path.startsWith('/api/admin/')) {
      const admin = adminOf(req);
      if (!admin) return json(res, 401, { error: 'Authentication required' });
      if (method === 'GET' && path === '/api/admin/me') return json(res, 200, { admin });

      if (method === 'PATCH' && path === '/api/admin/seats/status') {
        const b = await readBody(req);
        const r = setSeatStatus(db, b.ids, b.status);
        if (r.changed) broadcast();
        return json(res, 200, { ...r, ...getState(db) });
      }
      if (method === 'POST' && path === '/api/admin/seats') {
        const b = await readBody(req);
        const r = addSeat(db, { roomId: b.roomId, seatNumber: b.seatNumber, x: b.x, y: b.y });
        broadcast();
        return json(res, 201, { ...r, ...getState(db) });
      }
      const im = path.match(/^\/api\/admin\/rooms\/([a-z0-9_-]+)\/items(?:\/(\d+))?$/i);
      if (im) {
        const [, rid, iid] = im;
        let r;
        if (!iid && method === 'POST') r = addItem(db, rid, await readBody(req));
        else if (iid && method === 'PATCH') r = updateItem(db, rid, Number(iid), await readBody(req));
        else if (iid && method === 'DELETE') r = deleteItem(db, rid, Number(iid));
        if (r) { broadcast(); return json(res, method === 'POST' ? 201 : 200, { ...r, ...getState(db) }); }
      }
      const m = path.match(/^\/api\/admin\/seats\/(\d+)$/);
      if (m && method === 'PATCH') {
        const b = await readBody(req);
        const r = updateSeat(db, Number(m[1]), { x: b.x, y: b.y, roomId: b.roomId });
        broadcast();
        return json(res, 200, { ...r, ...getState(db) });
      }
      if (m && method === 'DELETE') {
        const r = deleteSeat(db, Number(m[1]));
        broadcast();
        return json(res, 200, { ...r, ...getState(db) });
      }
    }
    return json(res, 404, { error: `Unknown API route: ${method} ${path} (server build ${BUILD})` });
  }

  async function serveStatic(req, res, url) {
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    if (p === '/admin') p = '/admin.html';
    const file = normalize(join(PUBLIC, p));
    if (!file.startsWith(PUBLIC + sep)) { res.writeHead(403, SEC_HEADERS); return res.end('Forbidden'); }
    try {
      const st = await stat(file);
      if (!st.isFile()) throw new Error('not file');
      const ext = extname(file);
      const cache = ext === '.ttf' || ext === '.png' ? 'public, max-age=86400' : 'no-cache';
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache, ...SEC_HEADERS });
      res.end(await readFile(file));
    } catch { res.writeHead(404, { 'Content-Type': 'text/plain', ...SEC_HEADERS }); res.end('Not found'); }
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, SEC_HEADERS); return res.end(); }
      return await serveStatic(req, res, url);
    } catch (e) {
      if (e instanceof ValidationError) return json(res, e.status, { error: e.message });
      console.error(e);
      if (!res.headersSent) json(res, 500, { error: 'Internal error' });
    }
  });
  server.on('close', () => { for (const r of sseClients) r.end(); db.close(); });
  return { server, db, usingDefaultPassword, username, sseClients };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_PASSWORD) {
    console.error('Refusing to start: NODE_ENV=production requires ADMIN_PASSWORD (the demo password is public).');
    process.exit(1);
  }
  const app = createApp();
  app.server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\nStudy Zone could not start: port ${port} is already in use.\n` +
        `Most likely an earlier copy of Study Zone is still running. Stop it (Ctrl+C in its window, or see "Windows" in the README),\n` +
        `or run this one on another port:\n  PowerShell:  $env:PORT=3001; npm start\n  macOS/Linux: PORT=3001 npm start\n`);
      process.exit(1);
    }
    throw err;
  });
  app.server.listen(port, host, () => {
    console.log(`Study Zone v${BUILD} listening on http://${host}:${port}  (public)  /admin  (admin)  [pid ${process.pid}]`);
    if (app.usingDefaultPassword) console.warn(`WARNING: using the DEMO-ONLY admin password. Set ADMIN_PASSWORD for anything beyond a local demo. Username: ${app.username}`);
  });
}
