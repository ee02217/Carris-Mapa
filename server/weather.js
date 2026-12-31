// The weather of each city, from IPMA, the Portuguese weather institute. See docs/weather.md.
// What was measured (temperature, rain) and what is only forecast (the kind of sky) stay apart, so that the page can say which is which.
const EVERY = 10 * 60_000; // milliseconds between looks, and only while somebody asks. IPMA changes its files about once an hour
const RETRY = 2 * 60_000; // after a failure
const VALID = 3 * 3600; // seconds that a forecast hour is believed
const MEASURED = 2.25 * 3600; // and a measurement, which comes about 35 minutes late and then once an hour. Longer would keep old rain falling
const MOST = 20; // warnings
const LEVELS = ['yellow', 'orange', 'red'];

// IPMA gives its times without a zone. Read as UTC, which in winter is also the time in Portugal.
const time = (text) => { const t = Date.parse(`${text}Z`) / 1000; return Number.isFinite(t) ? t : null; };
// -99 stands for "not measured" or "not known".
const number = (x) => (x == null || x === '' || !Number.isFinite(+x) || +x <= -99 ? null : +x);
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const round = (x) => (x == null ? null : Math.round(x * 10) / 10);

/** The newest hour in which any of these stations measured, as the mean of those that did. Rain is in mm over the hour before. */
export function readMeasured(json, stations, now) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('the measurements are not a list of hours');
  for (const hour of Object.keys(json).sort().reverse()) {
    const at = time(hour);
    if (at == null || at > now + 600 || !json[hour]) continue;
    const own = stations.map((id) => json[hour][id]).filter(Boolean);
    const of = (field) => own.map((s) => number(s[field])).filter((x) => x != null);
    const temperatures = of('temperatura');
    const rain = of('precAcumulada');
    if (temperatures.length || rain.length) return { at, temperature: round(mean(temperatures)), rain: round(mean(rain)) };
  }
  return null;
}

/** The forecast for this hour: IPMA's number for the kind of weather, and the wind. */
export function readForecast(json, now) {
  if (!Array.isArray(json)) throw new Error('the forecast is not a list');
  let best = null;
  for (const f of json) {
    if (!f || +f.idPeriodo === 24) continue; // a whole day
    const at = time(f.dataPrev);
    if (at == null || at > now || (best && at <= best.at) || !(number(f.idTipoTempo) > 0)) continue;
    best = { at, type: number(f.idTipoTempo), wind: number(f.ffVento), from: typeof f.ddVento === 'string' ? f.ddVento.slice(0, 2) : null };
  }
  return best;
}

/** Warnings that are not green, for one area. */
export function readWarnings(json, area) {
  if (!Array.isArray(json)) throw new Error('the warnings are not a list');
  return json.filter((w) => w?.idAreaAviso === area && LEVELS.includes(w.awarenessLevelID)).slice(0, MOST)
    .map((w) => ({ kind: String(w.awarenessTypeName ?? '').slice(0, 60), level: w.awarenessLevelID, from: time(w.startTime), until: time(w.endTime), text: String(w.text ?? '').trim().slice(0, 1500) }))
    .filter((w) => w.from != null && w.until != null);
}

export class Weather {
  /** @param sources { measured, forecast, warnings }: each gets one file, as JSON; place: { stations, area } */
  constructor(sources, { place, log = console }) {
    Object.assign(this, { sources, place, log, got: {}, next: 0, busy: null, asked: false, error: null });
  }

  /** Looks again when it is time. Only the very first to ask waits for the answer. */
  async watch() {
    if (!this.busy && Date.now() >= this.next) this.busy = this.#look().finally(() => { this.busy = null; });
    if (!this.asked) await this.busy;
  }

  async #look() {
    const failed = [];
    await Promise.all(Object.entries(this.sources).map(async ([what, get]) => {
      try {
        const json = await get();
        const now = Date.now() / 1000;
        // The forecast is kept whole, because the hour moves on.
        this.got[what] = what === 'measured' ? readMeasured(json, this.place.stations, now) : what === 'warnings' ? { at: now, list: readWarnings(json, this.place.area) } : (readForecast(json, now), json);
      } catch (e) { failed.push(`${what}: ${e.cause?.message ?? e.message}`); }
    }));
    this.asked = true;
    this.next = Date.now() + (failed.length ? RETRY : EVERY);
    const error = failed.join(', ') || null;
    if (error && error !== this.error) this.log.error(`Weather, ${error}`);
    this.error = error;
  }

  /** Each part is null when it is not known, or too old to believe. */
  now(now = Date.now() / 1000) {
    const { measured, forecast, warnings } = this.got;
    const recent = (x, valid = VALID) => (x && now - x.at < valid ? x : null);
    return {
      measured: recent(measured, MEASURED), forecast: recent(forecast ? readForecast(forecast, now) : null),
      warnings: recent(warnings)?.list.filter((w) => w.until > now && w.from < now + 86400) ?? null,
    };
  }
}
