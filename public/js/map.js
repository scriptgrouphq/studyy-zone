import { t, localized } from './i18n.js';
import { formatTime, reduceMotion, el } from './common.js';

const NS = 'http://www.w3.org/2000/svg';
const S = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const SEAT_R = 17;
const snap = (v) => Math.round(v / 5) * 5;

// Flat, top-down floor plan. Furniture is secondary; seats are the strongest shapes.
// The plan is a physical drawing, so it is deliberately NOT mirrored in RTL.
export function createMap(container, { mode = 'member', onSeatClick, onBackgroundClick, onSeatDrag, onItemClick, onItemDrag } = {}) {
  container.classList.add('map-wrap');
  let svg, seatLayer, handleLayer, ghost, current = null, sig = '', selected = new Set(), selectedItem = null, wallStart = null, placing = false;
  let pinned = null, drag = null, suppress = false, layoutEdit = false;
  const tip = el('div', { class: 'map-tip', role: 'status', hidden: true });
  container.append(tip);

  const layoutSig = (room) => room.id + '|' + room.layout.w + 'x' + room.layout.h + '|' + JSON.stringify(room.layout.furniture) + '|' + room.seats.map((s) => `${s.id}@${s.x},${s.y}`).join(';');
  const itemOf = (id) => current.layout.furniture.find((f) => f.id === id);
  const seatOf = (node) => current.seats.find((s) => s.id === Number(node.dataset.id));
  const toSvg = (e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };

  function itemNode(f, room) {
    const { w, h } = room.layout;
    const g = S('g', { class: `item item-${f.kind}`, 'data-item': f.id });
    if (f.kind === 'table') g.append(S('rect', { class: 'table', x: f.x, y: f.y, width: f.w, height: f.h, rx: 6, transform: f.rot ? `rotate(${f.rot} ${f.x + f.w / 2} ${f.y + f.h / 2})` : '' }));
    else if (f.kind === 'shelf') g.append(S('rect', { class: 'shelf', x: f.x, y: f.y, width: f.w, height: f.h, rx: 2 }));
    else if (f.kind === 'wall') {
      g.append(S('line', { class: 'wall-hit', x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2 }), S('line', { class: 'wall', x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2 }));
    } else if (f.kind === 'window' || f.kind === 'door') {
      const horiz = f.side === 'top' || f.side === 'bottom';
      const edge = f.side === 'top' ? 0 : f.side === 'bottom' ? h : f.side === 'left' ? 0 : w;
      const x = horiz ? f.pos : edge, y = horiz ? edge : f.pos, lw = horiz ? f.len : 0, lh = horiz ? 0 : f.len;
      g.append(S('line', { class: 'wall-hit', x1: x, y1: y, x2: x + lw, y2: y + lh }));
      if (f.kind === 'window') g.append(S('line', { class: 'window', x1: x, y1: y, x2: x + lw, y2: y + lh }));
      else {
        g.append(S('line', { class: 'door-gap', x1: x, y1: y, x2: x + lw, y2: y + lh }));
        const inward = f.side === 'top' ? [0, 1] : f.side === 'bottom' ? [0, -1] : f.side === 'left' ? [1, 0] : [-1, 0];
        const ex = horiz ? x + f.len : x + inward[0] * f.len, ey = horiz ? y + inward[1] * f.len : y + f.len;
        g.append(S('path', { class: 'door-swing', d: `M${x},${y} L${x + (horiz ? 0 : inward[0] * f.len)},${y + (horiz ? inward[1] * f.len : 0)} A${f.len},${f.len} 0 0 ${horiz ? (inward[1] > 0 ? 1 : 0) : (inward[0] > 0 ? 0 : 1)} ${ex},${ey}` }));
        const label = S('text', { class: 'door-label', x: horiz ? x + f.len / 2 : x + inward[0] * 22, y: horiz ? y + inward[1] * -8 + (inward[1] > 0 ? 24 : -4) : y + f.len / 2, 'text-anchor': 'middle' });
        label.dataset.door = '1'; label.textContent = t('entrance'); g.append(label);
      }
    }
    return g;
  }

  function drawStructure(room) {
    const { w, h, furniture } = room.layout;
    const g = S('g', { class: 'structure' });
    g.append(S('rect', { class: 'floor', x: 0, y: 0, width: w, height: h, rx: 6 }));
    const order = { table: 0, shelf: 0, wall: 2, window: 3, door: 3 };
    const sorted = [...furniture].sort((a, b) => order[a.kind] - order[b.kind]);
    for (const f of sorted.filter((f) => order[f.kind] < 2)) g.append(itemNode(f, room));
    g.append(S('rect', { class: 'walls', x: 0, y: 0, width: w, height: h, rx: 6 }));
    for (const f of sorted.filter((f) => order[f.kind] >= 2)) g.append(itemNode(f, room));
    return g;
  }

  function seatNode(seat) {
    const g = S('g', { class: 'seat', 'data-id': seat.id, transform: `translate(${seat.x},${seat.y})`, tabindex: 0, role: 'button' });
    g.append(S('circle', { class: 'hit', r: SEAT_R + 9 }), S('circle', { class: 'ring', r: SEAT_R + 5 }), S('circle', { class: 'body', r: SEAT_R }), S('circle', { class: 'mark', r: 4.5 }));
    return g;
  }

  function paintSeat(g, seat) {
    const occ = seat.status === 'OCCUPIED';
    g.classList.toggle('is-occupied', occ); g.classList.toggle('is-available', !occ);
    g.classList.toggle('is-selected', selected.has(seat.id));
    g.setAttribute('aria-label', `${t('seat')} ${seat.number}, ${occ ? t('occupied') : t('available')}`);
    if (mode === 'admin') g.setAttribute('aria-pressed', String(selected.has(seat.id))); else g.removeAttribute('aria-pressed');
  }

  function paintItems() {
    svg.querySelectorAll('.item').forEach((n) => n.classList.toggle('is-selected', Number(n.dataset.item) === selectedItem));
    handleLayer.replaceChildren();
    const it = selectedItem != null && layoutEdit ? itemOf(selectedItem) : null;
    if (it?.kind === 'wall') for (const [n, x, y] of [[1, it.x1, it.y1], [2, it.x2, it.y2]]) {
      const hd = S('circle', { class: 'handle', cx: x, cy: y, r: 9, 'data-end': n, 'data-item': it.id });
      handleLayer.append(hd);
    }
  }

  function build(room, animate) {
    container.querySelector('svg')?.remove();
    const { w, h } = room.layout;
    svg = S('svg', { class: 'floorplan' + (animate && !reduceMotion() ? ' enter' : ''), viewBox: `-14 -14 ${w + 28} ${h + 28}`, role: 'group', 'aria-label': `${t('roomMap')}: ${localized(room.name)}` });
    svg.append(drawStructure(room));
    ghost = S('line', { class: 'wall-ghost', visibility: 'hidden' });
    svg.append(ghost);
    seatLayer = S('g', { class: 'seats' });
    for (const s of room.seats) { const n = seatNode(s); paintSeat(n, s); seatLayer.append(n); }
    handleLayer = S('g', { class: 'handles' });
    svg.append(seatLayer, handleLayer);
    container.prepend(svg);
    wire(); paintItems(); paintGhost();
  }

  function paintGhost(pt) {
    if (!ghost) return;
    if (!wallStart || !layoutEdit) { ghost.setAttribute('visibility', 'hidden'); return; }
    const e = pt || wallStart;
    ghost.setAttribute('x1', wallStart.x); ghost.setAttribute('y1', wallStart.y); ghost.setAttribute('x2', e.x); ghost.setAttribute('y2', e.y);
    ghost.setAttribute('visibility', 'visible');
  }

  function showTip(node, pin) {
    const s = seatOf(node); if (!s) return;
    tip.replaceChildren(el('strong', { class: 'num' }, s.number), ' · ', el('span', {}, s.status === 'OCCUPIED' ? t('occupied') : t('available')),
      el('small', {}, `${t('updatedAt')}: ${formatTime(s.updatedAt)}`));
    tip.hidden = false;
    const a = node.querySelector('.body').getBoundingClientRect(), c = container.getBoundingClientRect();
    tip.style.left = `${a.left - c.left + a.width / 2}px`; tip.style.top = `${a.top - c.top}px`;
    if (pin) pinned = node;
  }
  const hideTip = () => { if (!pinned) tip.hidden = true; };
  const unpin = () => { pinned = null; tip.hidden = true; };

  function wire() {
    svg.addEventListener('click', (e) => {
      if (suppress) return;
      const seatEl = e.target.closest('.seat');
      const itemEl = e.target.closest('.item');
      if (seatEl && !(placing && layoutEdit)) {
        const s = seatOf(seatEl);
        if (mode === 'admin') onSeatClick?.(s, e);
        else if (pinned === seatEl) unpin(); else { unpin(); showTip(seatEl, true); }
      } else if (itemEl && mode === 'admin' && layoutEdit && !placing) {
        onItemClick?.(itemOf(Number(itemEl.dataset.item)), e);
      } else if (!e.target.closest('.handle')) {
        unpin();
        const q = toSvg(e);
        onBackgroundClick?.({ x: snap(q.x), y: snap(q.y) }, e);
      }
    });
    svg.addEventListener('keydown', (e) => {
      const seatEl = e.target.closest?.('.seat');
      if (seatEl && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); seatEl.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
      if (e.key === 'Escape') unpin();
    });
    if (mode === 'member') {
      svg.addEventListener('pointerover', (e) => { const s = e.target.closest('.seat'); if (s && e.pointerType === 'mouse' && !pinned) showTip(s, false); });
      svg.addEventListener('pointerout', (e) => { if (e.target.closest('.seat') && e.pointerType === 'mouse') hideTip(); });
      svg.addEventListener('focusin', (e) => { const s = e.target.closest('.seat'); if (s && !pinned) showTip(s, false); });
      svg.addEventListener('focusout', hideTip);
      return;
    }
    svg.addEventListener('pointerover', (e) => { const s = e.target.closest('.seat'); if (s && e.pointerType === 'mouse' && !drag) showTip(s, false); });
    svg.addEventListener('pointerout', () => hideTip());
    svg.addEventListener('pointerdown', (e) => {
      if (!layoutEdit || e.button || placing) return;
      const hd = e.target.closest('.handle'), seatEl = e.target.closest('.seat'), itemEl = e.target.closest('.item');
      if (hd) drag = { kind: 'handle', node: hd, item: itemOf(Number(hd.dataset.item)), end: Number(hd.dataset.end) };
      else if (seatEl) drag = { kind: 'seat', node: seatEl };
      else if (itemEl && ['table', 'wall'].includes(itemOf(Number(itemEl.dataset.item))?.kind) && Number(itemEl.dataset.item) === selectedItem) drag = { kind: 'item', node: itemEl, item: itemOf(Number(itemEl.dataset.item)) };
      if (!drag) return;
      Object.assign(drag, { startX: e.clientX, startY: e.clientY, start: toSvg(e), moved: false, dx: 0, dy: 0 });
      drag.pointerId = e.pointerId;
    });
    svg.addEventListener('pointermove', (e) => {
      if (wallStart && layoutEdit) { const q = toSvg(e); paintGhost({ x: snap(q.x), y: snap(q.y) }); }
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
      if (!drag.moved) { svg.setPointerCapture(drag.pointerId); } // capture only once a real drag starts, so plain clicks keep their target
      drag.moved = true; tip.hidden = true;
      const q = toSvg(e), { w, h } = current.layout;
      if (drag.kind === 'seat') {
        drag.x = Math.min(w - 12, Math.max(12, snap(q.x))); drag.y = Math.min(h - 12, Math.max(12, snap(q.y)));
        drag.node.setAttribute('transform', `translate(${drag.x},${drag.y})`);
      } else if (drag.kind === 'item') {
        drag.dx = snap(q.x - drag.start.x); drag.dy = snap(q.y - drag.start.y);
        drag.node.setAttribute('transform', `translate(${drag.dx},${drag.dy})`);
      } else if (drag.kind === 'handle') {
        drag.x = Math.min(w, Math.max(0, snap(q.x))); drag.y = Math.min(h, Math.max(0, snap(q.y)));
        drag.node.setAttribute('cx', drag.x); drag.node.setAttribute('cy', drag.y);
        const line = svg.querySelectorAll(`[data-item="${drag.item.id}"] line`);
        line.forEach((l) => { l.setAttribute(`x${drag.end}`, drag.x); l.setAttribute(`y${drag.end}`, drag.y); });
      }
    });
    const finish = (cancel) => {
      const d = drag; drag = null;
      if (!d?.moved) return;
      suppress = true; setTimeout(() => { suppress = false; }, 0);
      if (cancel) { sig = ''; return; }
      if (d.kind === 'seat') onSeatDrag?.(seatOf(d.node), d.x, d.y, () => { sig = ''; });
      else if (d.kind === 'item') {
        const f = d.item;
        const patch = f.kind === 'table' ? { x: f.x + d.dx, y: f.y + d.dy } : { x1: f.x1 + d.dx, y1: f.y1 + d.dy, x2: f.x2 + d.dx, y2: f.y2 + d.dy };
        onItemDrag?.(f, patch, () => { sig = ''; }, true);
      } else if (d.kind === 'handle') onItemDrag?.(d.item, { [`x${d.end}`]: d.x, [`y${d.end}`]: d.y }, () => { sig = ''; }, false);
    };
    svg.addEventListener('pointerup', () => finish(false));
    svg.addEventListener('pointercancel', () => finish(true));
  }

  return {
    // Different room => rebuild with transition; changed seats/furniture => rebuild; otherwise patch seats in place (status transitions).
    update(room, { selectedIds = new Set(), edit = false, selectedItemId = null, wall = null, placingMode = false } = {}) {
      layoutEdit = edit; selected = selectedIds; selectedItem = selectedItemId; wallStart = wall; placing = placingMode;
      const newSig = layoutSig(room);
      const switched = !current || current.id !== room.id;
      const prev = current; current = room;
      container.classList.toggle('is-editing', edit);
      container.classList.toggle('is-placing', edit && placingMode);
      if (switched || newSig !== sig || !svg.isConnected) { sig = newSig; unpin(); build(room, switched); return; }
      for (const s of room.seats) {
        const node = seatLayer.querySelector(`[data-id="${s.id}"]`);
        const before = prev?.seats.find((p) => p.id === s.id);
        if (before && before.status !== s.status && !reduceMotion()) { node.classList.remove('pulse'); void node.getBoundingClientRect(); node.classList.add('pulse'); }
        paintSeat(node, s);
      }
      paintItems(); paintGhost();
      if (pinned) showTip(pinned, true);
    },
    relabel() { if (current) { svg.setAttribute('aria-label', `${t('roomMap')}: ${localized(current.name)}`); svg.querySelectorAll('[data-door]').forEach((n) => { n.textContent = t('entrance'); }); current.seats.forEach((s) => paintSeat(seatLayer.querySelector(`[data-id="${s.id}"]`), s)); } },
    seatRect(id) { return seatLayer?.querySelector(`[data-id="${id}"] .body`)?.getBoundingClientRect(); },
    itemRect(id) { return svg?.querySelector(`[data-item="${id}"]`)?.getBoundingClientRect(); },
    hideTip: unpin
  };
}
