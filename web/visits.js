// Tells our server once a minute that this page is on screen, and when it no longer is, and learns how many others are.
// The number that stands for the page is made up at each load and never stored. The tab only
// remembers that it has been counted, so a reload or a change of city is not another visit.
const EVERY = 60_000;
const COUNTED = 'visit counted';

/** @param changed called with { here, total, since }, or with null when they are not known */
export function countVisits(changed) {
  const page = [...crypto.getRandomValues(new Uint32Array(4))].map((n) => n.toString(36)).join('');
  let last = -Infinity;
  const counted = () => { try { return Boolean(sessionStorage.getItem(COUNTED)); } catch { return false; } };
  async function call() {
    if (document.hidden || performance.now() - last < EVERY / 2) return;
    last = performance.now();
    try {
      const res = await fetch(`/api/here?page=${page}${counted() ? '' : '&first=1'}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const counts = await res.json();
      try { sessionStorage.setItem(COUNTED, '1'); } catch { /* private browsing */ }
      changed(counts);
    } catch (e) {
      console.warn(`Visits: ${e.message}`);
      changed(null);
    }
  }
  setTimeout(call, 2000); // the map comes first
  setInterval(call, EVERY);
  // Off the screen, closed or reloaded: say so, or the old page would count for two minutes more.
  const leave = () => {
    if (last === -Infinity) return; // never said it was here, or already said goodbye
    last = -Infinity;
    fetch(`/api/here?page=${page}&gone=1`, { cache: 'no-store', keepalive: true }).catch(() => {});
  };
  document.addEventListener('visibilitychange', () => (document.hidden ? leave() : call()));
  addEventListener('pagehide', leave);
}
