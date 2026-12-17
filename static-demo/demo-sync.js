// STATIC DEMO ONLY. Replaces public/js/sync.js. No server stream: refreshes on changes made in other tabs of the same browser, plus a light poll.
import { api } from './api.js';

export function startSync({ onState, onStatus }) {
  let last = -1, stopped = false;
  async function fetchState(force = false) {
    if (stopped) return;
    const s = await api.state();
    if (force || s.revision !== last) { last = s.revision; onState(s); }
    onStatus('polling', Date.now());
  }
  const onStorage = () => fetchState();
  addEventListener('storage', onStorage);
  fetchState(true);
  const timer = setInterval(() => fetchState(), 3000);
  return { refresh: () => fetchState(true), stop() { stopped = true; clearInterval(timer); removeEventListener('storage', onStorage); } };
}
