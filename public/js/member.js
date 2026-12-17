import { initLang, setLang, getLang, t, localized, applyStatic } from './i18n.js';
import { el, formatTime, langSwitcher, setNumber } from './common.js';
import { roomStats, facilityStats, availabilityLevel } from './stats.js';
import { createMap } from './map.js';
import { createTabs, createTiles, legend, syncLabel, showBuild } from './ui.js';

initLang();
const $ = (id) => document.getElementById(id);
let state = null, roomId = null, syncStatus = 'loading', lastOk = 0, loadFailed = false;

const map = createMap($('map'), { mode: 'member' });
const tabs = createTabs($('tabs'), selectRoom);
const tiles = createTiles($('summary'), { labels: { total: 'totalSeats', available: 'availableSeats', occupied: 'occupiedSeats' } });

$('actions').prepend(langSwitcher(() => { setLang(getLang() === 'ar' ? 'en' : 'ar'); render(); }));
$('room-foot').append(legend(), el('p', { class: 'small sub', 'data-i18n': 'mapHint' }));

function pickRoom() {
  const want = roomId ?? decodeURIComponent(location.hash.slice(1));
  roomId = state.rooms.find((r) => r.id === want)?.id ?? state.rooms[0]?.id;
}
function selectRoom(id) {
  if (id === roomId) return;
  roomId = id; history.replaceState(null, '', `#${id}`); render();
}
addEventListener('hashchange', () => { const id = decodeURIComponent(location.hash.slice(1)); if (state?.rooms.some((r) => r.id === id) && id !== roomId) { roomId = id; render(); } });

function renderSync() {
  const s = $('sync');
  const bad = syncStatus === 'stale' || syncStatus === 'offline';
  s.className = `sync sync-${syncStatus}`;
  s.textContent = syncStatus === 'loading' ? '' : syncLabel(syncStatus === 'error' ? 'offline' : syncStatus);
  if (bad) s.prepend(el('span', { class: 'sync-dot', 'aria-hidden': 'true' }));
  else if (syncStatus !== 'loading') s.prepend(el('span', { class: 'sync-dot', 'aria-hidden': 'true' }));
}

function render() {
  applyStatic();
  document.title = `Study Zone — ${t('branch')}`;
  $('boot').replaceChildren();
  if (!state) {
    $('content').hidden = true;
    if (loadFailed) $('boot').replaceChildren(el('span', {}, t('loadError')), el('button', { class: 'btn btn-primary', type: 'button', onclick: () => { loadFailed = false; render(); sync.refresh(); } }, t('retry')));
    else $('boot').replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), el('span', {}, t('loading')));
    return;
  }
  pickRoom();
  const room = state.rooms.find((r) => r.id === roomId);
  $('content').hidden = false;
  showBuild(state);
  $('demo').hidden = !state.demo; $('demo').textContent = t('demoBanner');

  const fac = facilityStats(state.rooms);
  const lvl = availabilityLevel(fac);
  $('level').textContent = t(`lvl_${lvl}`); $('level').dataset.level = lvl;
  $('updated').textContent = formatTime(state.lastUpdatedAt);
  tiles.update(fac);
  tabs.update(state.rooms, roomId);

  if (room) {
    const rs = roomStats(room);
    $('room-name').textContent = localized(room.name);
    $('room-desc').textContent = localized(room.description);
    $('room-stats').replaceChildren(...[['totalSeats', rs.total], ['availableSeats', rs.available], ['occupiedSeats', rs.occupied], ['availability', rs.percent + '%']]
      .map(([k, v]) => el('div', {}, el('dt', {}, t(k)), el('dd', { class: 'num' }, String(v)))));
    map.update(room);
    map.relabel();
  }
  renderSync();
}

import { startSync } from './sync.js';
const sync = startSync({
  onState(s) { state = s; loadFailed = false; render(); },
  onStatus(st, ok) { syncStatus = st; lastOk = ok; if (st === 'error' && !state) { loadFailed = true; render(); } else renderSync(); }
});
render();
