import { t, localized } from './i18n.js';
import { el, setNumber } from './common.js';
import { roomStats } from './stats.js';
import { BUILD } from './config.js';

// Room tabs with a sliding active indicator and a live availability count per room.
export function createTabs(nav, onSelect) {
  nav.setAttribute('role', 'tablist');
  const indicator = el('span', { class: 'tab-indicator', 'aria-hidden': 'true' });
  nav.append(indicator);
  let ids = '';
  const move = () => {
    const a = nav.querySelector('[aria-selected="true"]');
    if (!a) return;
    indicator.style.width = `${a.offsetWidth}px`;
    indicator.style.transform = `translateX(${a.offsetLeft}px)`;
  };
  addEventListener('resize', move);
  nav.addEventListener('keydown', (e) => {
    const tabs = [...nav.querySelectorAll('[role=tab]')]; const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const rtl = document.documentElement.dir === 'rtl';
    const dir = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    if (!dir) return;
    e.preventDefault(); const n = tabs[(i + dir + tabs.length) % tabs.length]; n.focus(); n.click();
  });
  return {
    update(rooms, activeId) {
      const key = rooms.map((r) => r.id).join();
      if (key !== ids) {
        ids = key;
        nav.querySelectorAll('[role=tab]').forEach((n) => n.remove());
        for (const r of rooms) {
          nav.append(el('button', { type: 'button', role: 'tab', class: 'tab', 'data-room': r.id, onclick: () => onSelect(r.id) },
            el('span', { class: 'tab-name' }), el('span', { class: 'tab-count' }, el('b', { class: 'num' }), el('span', { class: 'tab-count-label' }))));
        }
      }
      for (const r of rooms) {
        const tab = nav.querySelector(`[data-room="${r.id}"]`);
        tab.setAttribute('aria-selected', String(r.id === activeId));
        tab.tabIndex = r.id === activeId ? 0 : -1;
        tab.querySelector('.tab-name').textContent = localized(r.name);
        setNumber(tab.querySelector('.tab-count b'), roomStats(r).available);
        tab.querySelector('.tab-count-label').textContent = ' ' + t('available');
      }
      requestAnimationFrame(move);
    }
  };
}

// Three numeric tiles: total / available / occupied
export function createTiles(container, { labels }) {
  container.replaceChildren(...['total', 'available', 'occupied'].map((k) =>
    el('div', { class: `tile tile-${k}`, 'data-k': k }, el('span', { class: 'tile-label' }), el('span', { class: 'tile-num num' }))));
  return {
    update(stats, labelKeys = labels) {
      for (const k of ['total', 'available', 'occupied']) {
        const tile = container.querySelector(`[data-k="${k}"]`);
        tile.querySelector('.tile-label').textContent = t(labelKeys[k]);
        setNumber(tile.querySelector('.tile-num'), stats[k]);
      }
    }
  };
}

export function legend() {
  return el('ul', { class: 'legend', 'aria-label': t('legend') },
    el('li', {}, el('span', { class: 'swatch swatch-available', 'aria-hidden': 'true' }), el('span', { 'data-i18n': 'legendAvail' }, t('legendAvail'))),
    el('li', {}, el('span', { class: 'swatch swatch-occupied', 'aria-hidden': 'true' }), el('span', { 'data-i18n': 'legendOcc' }, t('legendOcc'))));
}

export function syncLabel(kind) { return t(`sync_${kind}`); }

// Shows the page build in the footer and warns when the running server is a different (older) build.
export function showBuild(state) {
  const foot = document.querySelector('.footer');
  if (foot && !foot.querySelector('.build')) foot.append(el('span', { class: 'build num-text' }, `v${BUILD}`));
  const banner = document.getElementById('stale-server');
  if (!banner) return;
  const mismatch = state && state.build !== BUILD;
  banner.hidden = !mismatch;
  if (mismatch) banner.textContent = t('staleServer', BUILD, state.build ?? '?');
}
