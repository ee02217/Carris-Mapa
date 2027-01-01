// Tells our server once a minute that this page is on screen, and when it no longer is, and learns how many others are.
// The number that stands for the page is made up at each load and never stored. The tab only
// remembers that it has been counted, so a reload or a change of city is not another visit.
// The same call says which lines and stops were opened, and a few features used, each once a visit.
// The server adds them to its totals, and does not keep which page sent them.
const EVERY = 60_000;
const COUNTED = 'visit counted';
const OPENED = 'opened'; // what this tab has already sent
const AT_ONCE = 50; // as in server/views.js

const sent = new Set();
try { for (const thing of JSON.parse(sessionStorage.getItem(OPENED)) ?? []) sent.add(thing); } catch { /* damaged, or private browsing */ }
const waiting = new Set();
/** @param thing 'line:28E', 'stop:cm:010101' or a feature of server/views.js; `at` is the city */
export function opened(at, thing) { if (!sent.has(`${at} ${thing}`)) waiting.add(`${at} ${thing}`); }
/** Takes what is waiting, as a part of the address. `back` puts it back when the call failed. */
function takeOpened(at) {
  const some = [...waiting].filter((thing) => thing.startsWith(`${at} `)).slice(0, AT_ONCE);
  const keep = () => { try { sessionStorage.setItem(OPENED, JSON.stringify([...sent])); } catch { /* private browsing */ } };
  for (const thing of some) { waiting.delete(thing); sent.add(thing); }
  if (some.length) keep();
  return {
    query: some.length ? `&at=${at}${some.map((thing) => `&opened=${encodeURIComponent(thing.slice(at.length + 1))}`).join('')}` : '',
    back() { for (const thing of some) { sent.delete(thing); waiting.add(thing); } keep(); },
  };
}

/** @param at the city; changed: called with { here, total, since }, or with null when they are not known */
export function countVisits(at, changed) {
  const page = [...crypto.getRandomValues(new Uint32Array(4))].map((n) => n.toString(36)).join('');
  let last = -Infinity;
  const counted = () => { try { return Boolean(sessionStorage.getItem(COUNTED)); } catch { return false; } };
  async function call() {
    if (document.hidden || performance.now() - last < EVERY / 2) return;
    last = performance.now();
    const { query, back } = takeOpened(at);
    try {
      const res = await fetch(`/api/here?page=${page}${counted() ? '' : '&first=1'}${query}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const counts = await res.json();
      try { sessionStorage.setItem(COUNTED, '1'); } catch { /* private browsing */ }
      changed(counts);
    } catch (e) {
      back();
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
    fetch(`/api/here?page=${page}&gone=1${takeOpened(at).query}`, { cache: 'no-store', keepalive: true }).catch(() => {});
  };
  document.addEventListener('visibilitychange', () => (document.hidden ? leave() : call()));
  addEventListener('pagehide', leave);
}
