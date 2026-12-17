import { t, getLang } from './i18n.js';
import { BRANCH_TIMEZONE } from './config.js';

export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function formatTime(iso) {
  if (!iso) return '—';
  // Latin digits in both languages so Space Grotesk numerals stay consistent.
  const loc = getLang() === 'ar' ? 'ar-SY-u-nu-latn' : 'en-GB';
  return new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeStyle: 'short', timeZone: BRANCH_TIMEZONE }).format(new Date(iso));
}

export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) n.append(c);
  return n;
}

// Animated number: short tween, skipped when reduced motion is on.
const running = new WeakMap();
export function setNumber(node, value) {
  const prev = Number(node.dataset.value ?? NaN);
  node.dataset.value = value;
  if (Number.isNaN(prev) || prev === value || reduceMotion()) { node.textContent = value; return; }
  cancelAnimationFrame(running.get(node));
  const start = performance.now(), dur = 350;
  const step = (now) => {
    const k = Math.min(1, (now - start) / dur);
    node.textContent = Math.round(prev + (value - prev) * (1 - Math.pow(1 - k, 3)));
    if (k < 1) running.set(node, requestAnimationFrame(step)); else node.textContent = value;
  };
  running.set(node, requestAnimationFrame(step));
}

export function langSwitcher(onChange) {
  const b = el('button', { class: 'btn btn-ghost lang-btn', type: 'button', 'data-i18n': 'lang', 'data-i18n-attr': 'aria-label:langLabel', onclick: onChange });
  b.textContent = t('lang');
  return b;
}
