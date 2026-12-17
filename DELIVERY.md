# Study Zone — Delivery & QA summary

**Status:** working prototype, **not deployed**, demo data only. Date: 2026-12-16.

## What was run
| Suite | Command | Result |
|---|---|---|
| API + logic (15 tests) | `npm test` | 15 passed, 0 failed |
| Browser QA (61 checks, headless Chromium via Playwright) | `NODE_PATH=$(npm root -g) node tests/e2e.mjs` | 61 passed, 0 failed (earlier runs found and fixed: a layout-editor toggle label, a mobile admin header overlap, pointer-capture swallowing seat clicks in edit mode, and table moves wrongly carrying a neighbour's seats) |

Playwright is used by the script only; it is not a project dependency.

## Verified (checks that actually ran)
- **Member:** public access without login; 3 room tabs with counts equal to seat data; summary tiles equal computed totals; one circle per seat with correct available/occupied classes; room switch without reload; hover/tap/keyboard-focus tooltip; no admin controls and no booking wording in the page.
- **Admin:** wrong password rejected; login; seat panel; single status change persisted in DB and reflected on a second (public) browser **live without reload via SSE**; multi-select + select-all bulk update; add seat, drag to move, remove — all persisted; removed/expired session sends the user back to login and the write is rejected.
- **Security (API tests):** unauthenticated and forged-cookie writes → 401 on every write route; bad status/ids → 400; non-JSON → 415; cross-origin write → 403; atomic bulk rollback on unknown id; duplicate seat number → 409; out-of-bounds → 400; password stored as scrypt hash; cookie HttpOnly+SameSite=Strict; login rate-limited (429); static path traversal refused.
- **Floor-plan editor (added 2026-12-16):** API tests — add/resize/rotate/move/delete tables and walls; overlap → 409; outside room, bad size/kind/types, too-short wall → 400 with no change to the revision; other-room item → 404; unauthenticated → 401; windows/doors removable but not editable; moving/rotating a table carries its own seats (and only its own), and is rejected atomically if a seat would leave the room. Browser — add table, rotate, resize, drag, overlap refused with a clear message, add wall with two clicks, drag a wall handle, remove both, rotate a demo table with its seats, and the public map shows tables/walls live and cannot select them.
- **Persistence:** seat statuses and positions identical after a server restart.
- **Localisation:** Arabic sets `lang=ar dir=rtl`, tabs mirrored, room preserved across language switch and across reload; supplied fonts actually loaded (Alexandria, Lalezar, Space Grotesk).
- **Responsive:** no horizontal overflow at 375 px and 768 px; admin panel becomes a bottom sheet inside the viewport on mobile; measured seat diameter on 375 px ≈ 19 px (tap/hit area ≈ 27 px).
- **Motion:** `prefers-reduced-motion` disables seat transitions.
- **Error/stale states:** initial load failure shows message + Retry (recovers); after simulated outage the UI switches from "Live" to "Not synchronized — data may be outdated" while keeping last data; recovers when the server returns; a failed admin update (simulated 500) shows an error and leaves the seat unchanged.
- **Accessibility (basic, scripted):** one `h1`, `lang` set, seat `aria-label`s, tab roles/`aria-selected`, image alt, seat keyboard focus. Contrast computed by hand: teal on background 9.6:1, teal on amber 4.7:1, muted text 4.8–5.1:1.

## NOT tested / open items
- Floor-plan editing on touch devices (drag of tables/wall handles) was not tested on real touch hardware; only desktop pointer input and a mobile-viewport panel check. No undo for layout edits. Layout drags don't live-preview the seats that will move with a table (they jump on save). Overlaps between seats and tables/walls are not validated (admin's choice).
- Browsers other than Chromium (no Safari/Firefox, no real iOS/Android devices or real touch hardware); no screen-reader testing; no formal axe/Lighthouse audit.
- Seat tap targets on phones are ~27 px (below the 44 px guideline) because 50 seats share one plan; a zoom/pinch mode is not built.
- HTTPS / `Secure` cookie path, reverse-proxy buffering of SSE, concurrent multi-admin edits and load were not tested.
- Logout does not revoke the stateless token server-side (cleared in the browser only, expires in 8 h). No audit log.
- Node ≥ 22.13 required; `node:sqlite` is experimental in Node 22.
- **Logo** is a cropped screenshot (blurred-background source) — needs a cleaner original/vector. **Colours:** the logo's dark colour is a navy (≈ `#1C3C56`), different from the brief's `#06485A`; the brief's value is kept pending a decision.
- Room capacities, seat positions, room descriptions and Arabic copy beyond the brief's examples are placeholders; real layout not provided. Arabic copy has not been reviewed by a native editor.
- Nothing was deployed or published.

## Update 0.2.0 (port-busy / stale-server diagnosis)
- Reproduced the reported symptom: an old-build server (first delivered commit) running with the new `public/` files copied over it → the page loads the new editor, but "Add table" fails because the old server has no such route. With this build's page the red banner "older build (?)" appears and the save error reads "the running server is an older build…" (verified in headless Chromium against a real old server). The API's raw message in that situation was `Not found`.
- Port busy now exits with a friendly message naming the `PORT` option (verified by starting a second copy on the same port). Build version is in `package.json`, `/api/state`, the footer and the startup log; a test asserts all three agree.
- Not verified: the exact Windows steps in the README were not run on Windows (written from standard PowerShell cmdlets).
