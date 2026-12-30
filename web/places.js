// Finds places and streets by name. The list is downloaded once, when somebody first
// searches, so what they look for never leaves the page. See scripts/make-places.js.
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const words = (s) => fold(s).split(/[^\p{L}\d]+/u).filter(Boolean);
const SMALL = new Set(['a', 'o', 'e', 'as', 'os', 'ao', 'da', 'de', 'do', 'das', 'dos', 'the', 'of']);
const SHORT = { lg: 'largo', pc: 'praca', pca: 'praca', tv: 'travessa', st: 'santo', sta: 'santa', sto: 'santo' };
// When names fit equally well, what people more often look for comes first.
const ORDER = ['airport', 'area', 'sight', 'station', 'park', 'shop', 'hotel', 'hospital', 'food', 'street', 'school', 'police'];

export class Places {
  constructor(name) { this.address = new URL(`./places-${name}.json`, import.meta.url); this.list = []; this.busy = null; }

  /** @returns {Promise<boolean>} true the first time the list is there */
  async load() {
    if (this.list.length) return false;
    if (this.busy) { await this.busy; return false; }
    this.busy = this.#load();
    try { await this.busy; return true; } catch (e) { console.warn(`Places: ${e.message}`); return false; } finally { this.busy = null; }
  }
  async #load() {
    const res = await fetch(this.address);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    this.use(await res.json());
  }
  use({ kinds, places }) {
    this.list = places.map(([name, kind, lat, lon, en]) => ({
      name, kind: kinds[kind], lat: lat / 1e5, lon: lon / 1e5, names: [name, en].filter(Boolean).map((n) => { const w = words(n); return { words: w, text: w.join(' ') }; }),
    }));
    this.areas = this.list.filter((p) => p.kind === 'area');
  }

  find(query, limit) {
    let asked = words(query).map((w) => SHORT[w] ?? w);
    if (asked.length > 1) asked = asked.filter((w, i) => i === asked.length - 1 || !SMALL.has(w));
    let found = this.#match(asked);
    // The list has no house numbers, so "Rua Augusta 100" is answered with the street.
    if (!found.length && asked.length > 1) found = this.#match(asked.filter((w) => !/^\d/.test(w)));
    return found.slice(0, limit).map(({ p }) => ({ name: p.name, kind: p.kind, lat: p.lat, lon: p.lon, area: p.kind === 'area' ? null : this.#area(p) }));
  }
  #match(asked) {
    if (!asked.length) return [];
    const text = asked.join(' ');
    const found = [];
    for (const p of this.list) {
      let rank = Infinity;
      for (const n of p.names) {
        if (!asked.every((a) => n.words.some((w) => w.startsWith(a)))) continue;
        const own = n.words.filter((w) => !SMALL.has(w)).join(' ');
        rank = Math.min(rank, own === text || n.text === text ? 0 : n.text.startsWith(text) || own.startsWith(text) ? 1 : 2);
      }
      if (rank < 3) found.push({ p, rank: rank * 20 + ORDER.indexOf(p.kind) });
    }
    return found.sort((a, b) => a.rank - b.rank || a.p.name.length - b.p.name.length);
  }
  #area(p) {
    const d = (a) => Math.hypot((a.lat - p.lat) * 1.3, a.lon - p.lon);
    return this.areas.length ? this.areas.reduce((a, b) => (d(b) < d(a) ? b : a)).name.replace(/^Freguesia d\S+ /, '') : null;
  }
}
