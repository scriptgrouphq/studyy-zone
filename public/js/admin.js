import { initLang, setLang, getLang, t, localized, applyStatic } from './i18n.js';
import { el, formatTime, langSwitcher } from './common.js';
import { roomStats, facilityStats } from './stats.js';
import { createMap } from './map.js';
import { createTabs, createTiles, legend, syncLabel, showBuild } from './ui.js';
import { api } from './api.js';
import { startSync } from './sync.js';

initLang();
const $ = (id) => document.getElementById(id);
let state = null, roomId = null, admin = null, sync = null;
let selected = new Set(), multi = false, editLayout = false, addMode = null, busy = false, confirmRemove = false, syncStatus = 'loading';
let selectedItemId = null, wallStart = null, moveSeatsWithTable = true;
let panel = null, toastTimer = null;

const tiles = createTiles($('summary'), { labels: { total: 'totalSeats', available: 'availableSeats', occupied: 'occupiedSeats' } });
const tabs = createTabs($('tabs'), (id) => { roomId = id; history.replaceState(null, '', `#${id}`); clearSelection(); render(); });
const map = createMap($('map'), { mode: 'admin', onSeatClick, onBackgroundClick, onSeatDrag, onItemClick, onItemDrag });
$('room-foot').append(legend());

// ---------- shell ----------
function renderActions() {
  const children = [langSwitcher(() => { setLang(getLang() === 'ar' ? 'en' : 'ar'); render(); }), el('a', { class: 'btn btn-ghost', href: '/' }, t('backToPublic'))];
  if (admin) children.push(el('button', { class: 'btn btn-ghost', type: 'button', onclick: logout }, t('logout')));
  $('actions').replaceChildren(...children);
}
function toast(msg, kind = 'ok') {
  const n = $('toast'); n.textContent = msg; n.dataset.kind = kind; n.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { n.hidden = true; }, kind === 'error' ? 6000 : 2200);
}
function showLogin(msg) {
  stopSync(); admin = null; state = null; clearSelection();
  $('boot').replaceChildren(); $('content').hidden = true; $('tabs').hidden = true; $('login').hidden = false;
  const err = $('login-error'); err.hidden = !msg; err.textContent = msg || '';
  renderActions(); applyStatic();
}
function stopSync() { sync?.stop(); sync = null; }
function handleFail(e) {
  if (e.status === 401) { showLogin(t('sessionExpired')); return; }
  if (e.status === 404 && /Unknown API route|^Not found$/i.test(e.message)) { toast(t('staleServerSave'), 'error'); return; }
  const known = /overlaps/i.test(e.message) ? 'errOverlap' : /inside the room|outside the room/i.test(e.message) ? 'errOutside' : /too short/i.test(e.message) ? 'errShort' : /seat next to/i.test(e.message) ? 'errSeatOut' : null;
  toast(e.status === 0 ? t('saveFailed') : known ? `${t('saveFailed')} ${t(known)}` : `${t('saveFailed')} (${e.message})`, 'error');
}

// ---------- auth ----------
$('login-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target), btn = ev.target.querySelector('button');
  btn.disabled = true; btn.textContent = t('signingIn');
  try { const r = await api.login(f.get('username'), f.get('password')); admin = r.admin; ev.target.reset(); enterDashboard(); }
  catch (e) { const err = $('login-error'); err.hidden = false; err.textContent = e.status === 0 ? t('loadError') : e.message; }
  finally { btn.disabled = false; btn.textContent = t('signIn'); }
});
async function logout() { try { await api.logout(); } catch {} showLogin(); }

function enterDashboard() {
  $('login').hidden = true; $('tabs').hidden = false; $('boot').replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), el('span', {}, t('loading')));
  renderActions();
  sync = startSync({
    onState(s) { state = s; render(); },
    onStatus(st) { syncStatus = st; renderSync(); }
  });
}

// ---------- selection & actions ----------
function clearSelection() { selected = new Set(); selectedItemId = null; confirmRemove = false; addMode = null; wallStart = null; }
function onSeatClick(seat) {
  confirmRemove = false; selectedItemId = null;
  if (multi) { selected.has(seat.id) ? selected.delete(seat.id) : selected.add(seat.id); }
  else selected = new Set([seat.id]);
  render();
}
async function onBackgroundClick(pos) {
  if (busy) return;
  if (addMode === 'seat') {
    busy = true;
    try { const r = await api.addSeat(roomId, pos.x, pos.y); addMode = null; applyServer(r); selected = new Set([r.id]); toast(t('saved')); }
    catch (e) { handleFail(e); } finally { busy = false; render(); }
  } else if (addMode === 'table') {
    busy = true;
    try { const r = await api.addItem(roomId, { kind: 'table', x: pos.x - 60, y: pos.y - 22, w: 120, h: 44, rot: 0 }); addMode = null; applyServer(r); selected = new Set(); selectedItemId = r.id; toast(t('saved')); }
    catch (e) { handleFail(e); } finally { busy = false; render(); }
  } else if (addMode === 'wall') {
    if (!wallStart) { wallStart = pos; render(); return; }
    busy = true;
    try { const r = await api.addItem(roomId, { kind: 'wall', x1: wallStart.x, y1: wallStart.y, x2: pos.x, y2: pos.y }); addMode = null; wallStart = null; applyServer(r); selectedItemId = r.id; toast(t('saved')); }
    catch (e) { wallStart = null; handleFail(e); } finally { busy = false; render(); }
  } else if (selected.size || selectedItemId != null) { clearSelection(); render(); }
}
function onItemClick(item) { selected = new Set(); selectedItemId = item.id; confirmRemove = false; render(); }
async function onItemDrag(item, patch, revert, isMove) {
  try { applyServer(await api.updateItem(roomId, item.id, { ...patch, ...(isMove && item.kind === 'table' ? { moveSeats: moveSeatsWithTable } : {}) })); toast(t('saved')); }
  catch (e) { revert(); handleFail(e); } finally { render(); }
}
async function patchItem(item, patch) {
  if (busy) return; busy = true; render();
  try { applyServer(await api.updateItem(roomId, item.id, patch)); } catch (e) { handleFail(e); } finally { busy = false; render(); }
}
async function removeItem(item) {
  if (busy) return; busy = true; render();
  try { applyServer(await api.deleteItem(roomId, item.id)); selectedItemId = null; confirmRemove = false; toast(t('saved')); } catch (e) { handleFail(e); } finally { busy = false; render(); }
}
async function onSeatDrag(seat, x, y, revert) {
  try { applyServer(await api.moveSeat(seat.id, x, y)); toast(t('saved')); } catch (e) { revert(); handleFail(e); } finally { render(); }
}
function applyServer(r) { if (r.rooms) state = { ...state, rooms: r.rooms, revision: r.revision, lastUpdatedAt: r.lastUpdatedAt }; }

async function setStatus(status) {
  if (busy || !selected.size) return;
  busy = true; render();
  try {
    const ids = [...selected];
    const r = await api.setStatus(ids, status);   // UI changes only after the server confirms
    applyServer(r);
    toast(ids.length > 1 ? t('nSeatsUpdated', ids.length) : t('saved'));
    if (ids.length > 1) selected = new Set();
  } catch (e) { handleFail(e); } finally { busy = false; render(); }
}
async function removeSeat() {
  const id = [...selected][0];
  if (busy || selected.size !== 1) return;
  busy = true; render();
  try { applyServer(await api.deleteSeat(id)); selected = new Set(); confirmRemove = false; toast(t('saved')); }
  catch (e) { handleFail(e); } finally { busy = false; render(); }
}
async function reassign(newRoom) {
  const id = [...selected][0];
  busy = true; render();
  try { applyServer(await api.reassignSeat(id, newRoom)); selected = new Set(); toast(t('saved')); }
  catch (e) { handleFail(e); } finally { busy = false; render(); }
}

// ---------- panel ----------
function renderItemPanel(room) {
  const item = room.layout.furniture.find((f) => f.id === selectedItemId);
  if (!item) { selectedItemId = null; return; }
  const stepper = (label, onMinus, onPlus, value) => el('div', { class: 'stepper' }, el('span', { class: 'stepper-label' }, label),
    el('button', { class: 'btn btn-chip step', type: 'button', disabled: busy, 'aria-label': `${label}: ${t('minus')}`, onclick: onMinus }, '−'),
    value != null ? el('b', { class: 'num step-val' }, String(Math.round(value))) : null,
    el('button', { class: 'btn btn-chip step', type: 'button', disabled: busy, 'aria-label': `${label}: ${t('plus')}`, onclick: onPlus }, '+'));
  panel = el('div', { class: 'seat-panel item-panel', role: 'dialog', 'aria-label': t(`item_${item.kind}`) },
    el('div', { class: 'panel-head' }, el('b', { class: 'panel-id' }, t(`item_${item.kind}`)), el('button', { class: 'icon-btn', type: 'button', 'aria-label': t('close'), onclick: () => { clearSelection(); render(); } }, '×')));
  if (item.kind === 'table') {
    const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
    const resize = (dw, dh) => patchItem(item, { w: item.w + dw, h: item.h + dh, x: cx - (item.w + dw) / 2, y: cy - (item.h + dh) / 2 });
    panel.append(el('div', { class: 'panel-actions' },
      stepper(t('width'), () => resize(-10, 0), () => resize(10, 0), item.w),
      stepper(t('height'), () => resize(0, -10), () => resize(0, 10), item.h),
      el('div', { class: 'stepper' }, el('span', { class: 'stepper-label' }, t('rotate')),
        el('button', { class: 'btn btn-chip step', type: 'button', disabled: busy, 'aria-label': t('rotLeft'), onclick: () => patchItem(item, { rot: (item.rot || 0) - 15, moveSeats: moveSeatsWithTable }) }, '↺'),
        el('b', { class: 'num step-val' }, `${Math.round(item.rot || 0)}°`),
        el('button', { class: 'btn btn-chip step', type: 'button', disabled: busy, 'aria-label': t('rotRight'), onclick: () => patchItem(item, { rot: (item.rot || 0) + 15, moveSeats: moveSeatsWithTable }) }, '↻')),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: moveSeatsWithTable, onchange: (e) => { moveSeatsWithTable = e.target.checked; } }), t('moveWithSeats'))));
  } else if (item.kind === 'wall') panel.append(el('p', { class: 'small sub' }, t('wallPanelHint')));
  panel.append(el('div', { class: 'panel-layout' }, confirmRemove
    ? el('span', { class: 'confirm' }, t('confirmRemoveItem'), el('button', { class: 'btn btn-danger', type: 'button', disabled: busy, onclick: () => removeItem(item) }, t('yes')), el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { confirmRemove = false; render(); } }, t('cancel')))
    : el('button', { class: 'btn btn-ghost btn-danger-text', type: 'button', onclick: () => { confirmRemove = true; render(); } }, `${t('removeItem')} ${t(`item_${item.kind}`)}`)));
  $('room').append(panel);
  const r = map.itemRect(item.id); if (!r) return;
  const host = $('room').getBoundingClientRect(), w = panel.offsetWidth || 270;
  panel.style.left = `${Math.max(8, Math.min(host.width - w - 8, r.left - host.left + r.width / 2 - w / 2))}px`;
  panel.style.top = `${r.bottom - host.top + 12}px`;
}

function renderPanel(room) {
  panel?.remove(); panel = null;
  if (selectedItemId != null && editLayout) return renderItemPanel(room);
  if (!selected.size) return;
  const seats = room.seats.filter((s) => selected.has(s.id));
  if (!seats.length) { selected = new Set(); return; }
  const one = seats.length === 1 ? seats[0] : null;
  const allAvail = seats.every((s) => s.status === 'AVAILABLE'), allOcc = seats.every((s) => s.status === 'OCCUPIED');
  panel = el('div', { class: 'seat-panel', role: 'dialog', 'aria-label': one ? `${t('seat')} ${one.number}` : t('selectedN', seats.length) },
    el('div', { class: 'panel-head' },
      one ? el('div', {}, el('b', { class: 'num panel-id' }, one.number), ' ', el('span', { class: 'chip', 'data-level': one.status === 'AVAILABLE' ? 'ok' : 'full' }, one.status === 'AVAILABLE' ? t('available') : t('occupied')))
          : el('b', { class: 'panel-id' }, t('selectedN', seats.length)),
      el('button', { class: 'icon-btn', type: 'button', 'aria-label': t('close'), onclick: () => { clearSelection(); render(); } }, '×')),
    el('div', { class: 'panel-actions' },
      el('button', { class: 'btn btn-status btn-available', type: 'button', disabled: busy, 'aria-pressed': String(allAvail), onclick: () => setStatus('AVAILABLE') }, el('span', { class: 'swatch swatch-available', 'aria-hidden': 'true' }), t('markAvailable')),
      el('button', { class: 'btn btn-status btn-occupied', type: 'button', disabled: busy, 'aria-pressed': String(allOcc), onclick: () => setStatus('OCCUPIED') }, el('span', { class: 'swatch swatch-occupied', 'aria-hidden': 'true' }), t('markOccupied'))));
  if (editLayout && one) {
    const sel = el('select', { 'aria-label': t('moveToRoom'), disabled: busy, onchange: (e) => e.target.value && reassign(e.target.value) },
      el('option', { value: '' }, t('moveToRoom') + '…'), ...state.rooms.filter((r) => r.id !== room.id).map((r) => el('option', { value: r.id }, localized(r.name))));
    panel.append(el('div', { class: 'panel-layout' }, sel,
      confirmRemove
        ? el('span', { class: 'confirm' }, t('confirmRemove'), el('button', { class: 'btn btn-danger', type: 'button', disabled: busy, onclick: removeSeat }, t('yes')), el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { confirmRemove = false; render(); } }, t('cancel')))
        : el('button', { class: 'btn btn-ghost btn-danger-text', type: 'button', onclick: () => { confirmRemove = true; render(); } }, t('removeSeat'))));
  }
  $('room').append(panel);
  positionPanel(seats);
}
function positionPanel(seats) {
  if (!panel) return;
  const r = map.seatRect(seats[seats.length - 1].id); if (!r) return;
  const host = $('room').getBoundingClientRect();
  const w = panel.offsetWidth || 260;
  let left = r.left - host.left + r.width / 2 - w / 2;
  left = Math.max(8, Math.min(host.width - w - 8, left));
  panel.style.left = `${left}px`;
  panel.style.top = `${r.bottom - host.top + 12}px`;
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && (selected.size || selectedItemId != null || addMode)) { clearSelection(); render(); } });
addEventListener('resize', () => { if (panel && state && selected.size) positionPanel(state.rooms.find((r) => r.id === roomId).seats.filter((s) => selected.has(s.id))); });

// ---------- toolbar ----------
function renderToolbar(room) {
  const toggle = (label, on, fn) => el('button', { class: 'btn btn-chip', type: 'button', 'aria-pressed': String(on), onclick: fn }, label);
  const setMode = (m) => () => { addMode = addMode === m ? null : m; wallStart = null; if (addMode) { selected = new Set(); selectedItemId = null; } render(); };
  const items = [
    toggle(t('multiSelect'), multi, () => { multi = !multi; if (!multi && selected.size > 1) selected = new Set([[...selected][0]]); render(); }),
    toggle(editLayout ? t('doneLayout') : t('editLayout'), editLayout, () => { editLayout = !editLayout; addMode = null; wallStart = null; selectedItemId = null; confirmRemove = false; render(); })
  ];
  if (multi) items.push(el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { selected = new Set(room.seats.map((s) => s.id)); render(); } }, t('selectAll')));
  if (editLayout) items.push(toggle(t('addSeat'), addMode === 'seat', setMode('seat')), toggle(t('addTable'), addMode === 'table', setMode('table')), toggle(t('addWall'), addMode === 'wall', setMode('wall')));
  const hint = addMode === 'seat' ? t('addSeatHint') : addMode === 'table' ? t('tableHint') : addMode === 'wall' ? (wallStart ? t('wallHintEnd') : t('wallHintStart')) : editLayout ? `${t('dragHint')} ${t('editHint')}` : '';
  $('toolbar').replaceChildren(...items, el('span', { class: 'small sub toolbar-hint', role: 'status' }, hint));
}

function renderSync() {
  const s = $('sync'); if (!s) return;
  s.className = `sync sync-${syncStatus}`;
  s.textContent = syncStatus === 'loading' ? '' : syncLabel(syncStatus === 'error' ? 'offline' : syncStatus);
  if (syncStatus !== 'loading') s.prepend(el('span', { class: 'sync-dot', 'aria-hidden': 'true' }));
}

// ---------- render ----------
function render() {
  applyStatic(); renderActions();
  if (!admin || !state) return;
  $('boot').replaceChildren();
  if (!roomId || !state.rooms.some((r) => r.id === roomId)) { const h = decodeURIComponent(location.hash.slice(1)); roomId = state.rooms.find((r) => r.id === h)?.id ?? state.rooms[0]?.id; }
  const room = state.rooms.find((r) => r.id === roomId);
  $('content').hidden = false;
  showBuild(state);
  $('demo').hidden = !state.demo; $('demo').textContent = t('demoBanner');
  $('updated').textContent = formatTime(state.lastUpdatedAt);
  tiles.update(facilityStats(state.rooms));
  tabs.update(state.rooms, roomId);
  if (!room) return;
  const rs = roomStats(room);
  $('room-name').textContent = `${localized(room.name)} · ${rs.available}/${rs.total}`;
  $('room-desc').textContent = localized(room.description);
  document.title = `Study Zone — ${t('admin')}`;
  renderToolbar(room);
  map.update(room, { selectedIds: selected, edit: editLayout, selectedItemId, wall: wallStart, placingMode: !!addMode });
  map.relabel();
  renderPanel(room);
  renderSync();
}

// ---------- boot ----------
(async () => {
  try { admin = (await api.me()).admin; enterDashboard(); }
  catch (e) { e.status === 401 ? showLogin() : ($('boot').textContent = t('loadError')); }
})();
