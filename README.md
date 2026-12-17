# Study Zone — Seat Availability (Hope Center, Aleppo)

A working prototype of a **seat-availability display** (not a booking system) for Hope Center's Aleppo branch: three rooms (Social, Quiet, Silent), a top-down 2D floor map with one circle per seat, a public Member view and a protected Admin area. Arabic/English with real RTL/LTR.

> **All seat layouts and occupancy in the seed are DEMO data** (clearly labelled in the UI). Real capacities and positions are unknown and are configurable from the admin layout editor.

**Explicitly not built:** reservations, booking forms, calendars, time slots, seat ownership, waiting lists, payments.

## Run it

Requires Node.js **≥ 22.13** (uses built-in `node:sqlite`). No `npm install` — zero dependencies.

```bash
cd clients/hope-center/projects/study-zone
npm start                       # http://127.0.0.1:3000   (public)   /admin  (admin)
npm test                        # API + business-logic tests (node:test)
```

A one-time `ExperimentalWarning: SQLite` in the console is expected on Node 22.

### Windows (PowerShell) — port busy / "Not Found" when saving
The page shows its build (`v0.2.0`) in the footer, and the server prints it on start (`Study Zone v0.2.0 … [pid 1234]`).

**Typical cause of `EADDRINUSE` or "Not Found" on save:** an earlier copy of Study Zone is still running on port 3000. If you unzipped the new version over the old folder, that old process keeps serving the *new* page files but still runs the *old* server code, so new features (e.g. tables/walls) get "Not found". The page now warns "The server is running an older build…" in that case.

1. Easiest: go to the PowerShell window of the old server and press **Ctrl+C**.
2. Otherwise find and stop it:
```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | Select-Object LocalPort, OwningProcess
Stop-Process -Id <OwningProcess number> -Force
# or, older style:
netstat -ano | findstr :3000
taskkill /PID <PID> /F
```
3. Start again from the new folder: `npm start`. Check the footer shows `v0.2.0`.
4. Or run on another port instead (applies to the current PowerShell window only):
```powershell
$env:PORT = 3001
npm start          # then open http://127.0.0.1:3001
Remove-Item Env:PORT   # when done
```
Tip: unzip each new version into a **new, empty folder** and stop the old server first. Data is stored in `data/` inside the folder, so a new folder starts with fresh demo data (copy the old `data/` folder across to keep it).

### Demo admin (DEMO ONLY)
| | |
|---|---|
| URL | `/admin` |
| Username | `demo-admin` |
| Password | `demo-admin-2026` |

These are demo-only defaults used when `ADMIN_PASSWORD` is not set; the server prints a warning in that case. The password is **never stored in plain text**: it is hashed (scrypt) into the local SQLite file. For anything beyond a local demo set your own:

```bash
ADMIN_USERNAME=me ADMIN_PASSWORD='something-long' npm start
```

Config (env): `PORT`, `HOST`, `DATA_DIR`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `SESSION_SECRET` (else generated into `DATA_DIR`), `COOKIE_SECURE=1` (behind HTTPS), `DEMO_DATA=0` (hides the demo banner once real data is entered). See `.env.example`. `data/` (database + generated secret) is git-ignored. To reset demo data, stop the server and delete `data/`.

## Architecture (smallest thing that is real)

```
server/  index.js (HTTP, routes, SSE, security headers) · db.js (SQLite, validation, transactions)
         auth.js (scrypt, signed tokens) · seed.js (DEMO layouts)
public/  index.html (member) · admin.html · css/app.css · fonts/ · assets/logo.png
  js/    stats.js (all numbers computed here, from seat data) · i18n.js · api.js · sync.js (SSE + polling)
         map.js (SVG floor plan + seat component) · ui.js (tabs, tiles, legend) · member.js · admin.js
tests/   api.test.js (node:test) · e2e.mjs (Playwright browser QA)
```

- **Data model:** `rooms` (id, type, names/descriptions AR+EN, `layout` JSON = `{w, h, nextId, furniture:[{id, kind: table|wall|window|door|shelf, …}]}` — table: `x,y,w,h,rot`; wall: `x1,y1,x2,y2`), `seats` (id, room_id, seat_number, position_x/y, status AVAILABLE|OCCUPIED, updated_at; `UNIQUE(room_id, seat_number)`), `admins` (username, scrypt hash, role), `meta` (revision, last_change_at).
- **Statistics** (total/available/occupied/percentage, per room and facility) are computed in `public/js/stats.js` from seat rows; nothing is hard-coded. "Last updated" is the persisted `last_change_at` timestamp (set in the same transaction as the change).
- **Real-time:** Server-Sent Events announce a new revision, the client refetches state. A poll every 15 s is both the fallback and a liveness check. The UI says **Live** only when the stream is open *and* a recent fetch succeeded; after 45 s without a successful fetch it says "Not synchronized — data may be outdated" and keeps showing the last data. **Limit:** single server process; SSE needs a proxy that doesn't buffer streams (otherwise polling still keeps it correct, ≤15 s lag).
- **Security:** admin routes require a signed HttpOnly `SameSite=Strict` cookie (8 h); all writes validated server-side (status enum, integer ids, room/seat existence, bounds, unique seat numbers, atomic bulk updates); same-origin check on writes; JSON-only; login rate limit (5 failures/min/IP); CSP + `nosniff` + no-store on API. Failed updates show an error and the UI is *not* changed (no optimistic success).
- **Known limits:** logout clears the cookie but the stateless token isn't revoked server-side until expiry; rate limit is in-memory (per process); no audit log; no per-admin roles beyond `admin`.

### Admin API (all require the session cookie)
`PATCH /api/admin/seats/status` · `POST /api/admin/seats` · `PATCH|DELETE /api/admin/seats/:id` · `POST /api/admin/rooms/:room/items` · `PATCH|DELETE /api/admin/rooms/:room/items/:id` (body for tables: `x,y,w,h,rot,moveSeats`; for walls: `x1,y1,x2,y2`). Each write is one transaction, bumps the revision and notifies live clients.

## UX decisions worth knowing
- The floor plan is a physical drawing, so it is **not mirrored** in RTL; navigation, text and panels are. Language switching re-renders in place and keeps the selected room (also kept in the URL hash).
- Occupied seats have an inner mark in addition to colour (not colour-only).
- Latin digits are used in Arabic too, so numbers stay in Space Grotesk.
- "Almost full" threshold (≤ 20 % available) is a UI assumption, not a client requirement.
- Admin: click a seat → contextual panel (Available / Occupied). "Select multiple" + "Select all in room" for bulk updates. Layout editing is off by default so it never gets in the way of status updates.
- **Full floor-plan control ("Edit layout")**, all persisted and shown live on the public map:
  - *Seats:* add (click map), drag to move, move to another room (next free number there), remove with confirmation.
  - *Tables:* **Add table** (click map), drag to move, panel with width/height ± (10 units), rotate ±15°, and **"Move seats with the table"** (on by default: seats next to the table move/rotate with it; only seats for which that table is the nearest one, within 40 units), remove. A table may not overlap another table or leave the room.
  - *Walls:* **Add wall** (click start, click end; Esc cancels), drag the wall or its two round handles, remove. Walls must stay inside the room and be ≥ 20 units long.
  - Existing doors, windows and the shelf can be selected and removed (not moved).
  - Seats are always drawn above furniture; furniture is flat and secondary.

## Brand assets
- **Fonts** (from the supplied package, SIL OFL licences kept in `public/fonts/licenses/`): Alexandria (Arabic UI), Lalezar (Arabic display headings only), Space Grotesk (English UI + all numerals). Lexend, Firjar and Bungee were in the package but are **not used** and were not copied.
- **Logo:** `public/assets/logo.png` is cropped to the circle from a **screenshot with a blurred background** (the source of truth). It works at nav size but **a cleaner original or a vector (SVG) is needed** for final delivery.
- **Colours:** the brief's values (`#06485A` teal, `#F2A01B` amber) are used as design tokens in `public/css/app.css`. Sampled from the logo image, the amber is close (≈ `#F0A040`), but the logo's dark colour is a **navy ≈ `#1C3C56`**, noticeably bluer than `#06485A`. Not changed without approval; to align with the logo change `--teal` (one line).

## Temporary public trial on GitHub Codespaces
1. Repo > Settings > Secrets and variables > Codespaces: add secret `ADMIN_PASSWORD` (your own choice; never commit it).
2. Code > Codespaces > Create codespace on main. The server starts automatically (production mode refuses to start without `ADMIN_PASSWORD`).
3. Ports tab > port 3000 > Port Visibility > Public, then share the forwarded URL. It works only while the Codespace is running (stops when idle).

## Static demo on GitHub Pages (permanent public link, demo only)
`node static-demo/build.mjs` builds `_site/`, a browser-only copy of the UI: the API is mocked in `localStorage` with the seeded demo data. Admin login and the layout editor work, but **state is per browser, nothing is shared, and there is no live update between devices**. It is not the real server. The workflow `.github/workflows/pages.yml` publishes it once Pages is enabled (Settings > Pages > Source: GitHub Actions).

## Free hosting on Render (prototype)
Use the `render.yaml` Blueprint (New > Blueprint > pick this repo), enter `ADMIN_PASSWORD` when prompted. Limits of Render's Free plan: the service sleeps after 15 minutes without traffic (about a minute to wake), and there is no persistent disk, so all changes made in the admin reset to the demo data after a sleep, restart or redeploy. Real shared data needs a paid disk or another host.
