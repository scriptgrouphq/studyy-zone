import { api } from './api.js';
import { POLL_MS, STALE_AFTER_MS } from './config.js';

// Keeps `state` fresh. Primary: Server-Sent Events (server pushes revision numbers).
// Fallback and verification: polling every POLL_MS. Reports an honest sync status.
export function startSync({ onState, onStatus }) {
  let es, pollTimer, lastOk = 0, lastRevision = -1, streamOpen = false, loaded = false, stopped = false;

  const status = () => {
    if (!loaded) return 'loading';
    const age = Date.now() - lastOk;
    if (age > STALE_AFTER_MS) return streamOpen ? 'stale' : 'offline';
    return streamOpen ? 'live' : 'polling';
  };
  const report = () => onStatus(status(), lastOk);

  async function fetchState(force = false) {
    try {
      const s = await api.state();
      lastOk = Date.now(); loaded = true;
      if (force || s.revision !== lastRevision) { lastRevision = s.revision; onState(s); }
      report();
    } catch (e) { report(); if (!loaded) onStatus('error', 0); }
  }

  function openStream() {
    if (stopped || typeof EventSource === 'undefined') return;
    es = new EventSource('/api/events');
    es.onopen = () => { streamOpen = true; report(); };
    es.addEventListener('revision', (e) => { fetchState(); });
    es.onerror = () => { streamOpen = false; report(); }; // EventSource retries by itself
  }

  fetchState(true); openStream();
  // Always verify with a cheap poll: it is the fallback AND proves the server is reachable (a silent half-open stream must not look "live").
  pollTimer = setInterval(() => fetchState(), POLL_MS);
  const tick = setInterval(report, 5000);
  return {
    refresh: () => fetchState(true),
    stop() { stopped = true; es?.close(); clearInterval(pollTimer); clearInterval(tick); }
  };
}
