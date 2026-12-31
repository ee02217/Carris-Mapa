// The weather in words: the small button on the map and its card. What the map draws comes from core/weather.js.
import { rainForecast, sceneOf } from '../core/weather.js';

const EVERY = 5 * 60_000; // milliseconds between questions to our server

// IPMA's own words for its numbers, slightly tidied.
const TYPES = {
  pt: { 1: 'céu limpo', 2: 'céu pouco nublado', 3: 'céu parcialmente nublado', 4: 'céu muito nublado ou encoberto', 5: 'nuvens altas', 6: 'aguaceiros ou chuva', 7: 'aguaceiros ou chuva fracos', 8: 'aguaceiros ou chuva fortes', 9: 'chuva ou aguaceiros', 10: 'chuva fraca ou chuvisco', 11: 'chuva ou aguaceiros fortes', 12: 'períodos de chuva', 13: 'períodos de chuva fraca', 14: 'períodos de chuva forte', 15: 'chuvisco', 16: 'neblina', 17: 'nevoeiro ou nuvens baixas', 18: 'neve', 19: 'trovoada', 20: 'aguaceiros e possibilidade de trovoada', 21: 'granizo', 22: 'geada', 23: 'chuva e possibilidade de trovoada', 24: 'nuvens de desenvolvimento vertical', 25: 'céu com períodos de muito nublado', 26: 'nevoeiro', 27: 'céu nublado', 28: 'aguaceiros de neve', 29: 'chuva e neve', 30: 'chuva e neve' },
  en: { 1: 'clear sky', 2: 'a few clouds', 3: 'partly cloudy', 4: 'very cloudy or overcast', 5: 'high clouds', 6: 'showers or rain', 7: 'light showers or rain', 8: 'heavy showers or rain', 9: 'rain or showers', 10: 'light rain or drizzle', 11: 'heavy rain or showers', 12: 'spells of rain', 13: 'spells of light rain', 14: 'spells of heavy rain', 15: 'drizzle', 16: 'mist', 17: 'fog or low clouds', 18: 'snow', 19: 'thunderstorms', 20: 'showers, perhaps thunderstorms', 21: 'hail', 22: 'frost', 23: 'rain, perhaps thunderstorms', 24: 'towering clouds', 25: 'cloudy spells', 26: 'fog', 27: 'cloudy', 28: 'snow showers', 29: 'rain and snow', 30: 'rain and snow' },
};
const KINDS = { 'Agitação Marítima': 'rough sea', Nevoeiro: 'fog', 'Tempo Quente': 'hot weather', 'Tempo Frio': 'cold weather', Precipitação: 'rain', Neve: 'snow', Trovoada: 'thunderstorms', Vento: 'wind' };
const TEXT = {
  pt: {
    title: 'Tempo', switch: 'Nuvens e chuva', measured: (at) => `Medido às ${at}`, noRain: 'Sem chuva na hora anterior.', rain: (mm) => `Choveu ${mm} mm na hora anterior.`,
    forecast: (what) => `Previsão para esta hora: ${what}.`, dry: 'Os pluviómetros da cidade não mediram chuva, por isso o mapa só mostra nuvens.',
    honest: 'As nuvens no mapa são uma ilustração: o IPMA diz que tipo de céu esperar, não onde está cada nuvem. A chuva só cai no mapa se as estações da cidade a mediram há pouco, por isso começa e acaba com atraso.',
    unknown: 'O IPMA não está a responder, por isso não sabemos o tempo que faz.', noMeasure: 'Sem medições recentes.', source: 'Fonte:',
    levels: { yellow: 'Aviso amarelo', orange: 'Aviso laranja', red: 'Aviso vermelho' }, kind: (k) => k.toLowerCase(), period: (a, b) => `das ${a} às ${b}`, warned: 'há avisos do IPMA', original: 'Texto do IPMA',
    example: 'Exemplo de tempo, não o real.', still: 'O seu dispositivo pede menos movimento, por isso as nuvens estão paradas e a chuva não cai.',
  },
  en: {
    title: 'Weather', switch: 'Clouds and rain', measured: (at) => `Measured at ${at}`, noRain: 'No rain in the hour before.', rain: (mm) => `${mm} mm of rain in the hour before.`,
    forecast: (what) => `Forecast for this hour: ${what}.`, dry: 'The city\'s rain gauges measured no rain, so the map shows clouds only.',
    honest: 'The clouds on the map are an illustration: IPMA says what kind of sky to expect, not where each cloud is. Rain falls on the map only when the city\'s stations measured some recently, so it starts and stops late.',
    unknown: 'IPMA is not answering, so we do not know the weather.', noMeasure: 'No recent measurements.', source: 'Source:',
    levels: { yellow: 'Yellow warning', orange: 'Orange warning', red: 'Red warning' }, kind: (k) => KINDS[k] ?? k.toLowerCase(), period: (a, b) => `from ${a} to ${b}`, warned: 'IPMA warnings in force', original: 'IPMA\'s text, in Portuguese',
    example: 'Example weather, not the real one.', still: 'Your device asks for less motion, so the clouds stand still and no rain falls.',
  },
};
export const weatherWords = (lang) => TEXT[lang];

const CLOUD = 'M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 11.1 3.5 3.5 0 0 0 7 18z';
const HIGH = 'M7 14h10a3.6 3.6 0 0 0 .5-7.16A5.5 5.5 0 0 0 6.9 7.8 3.1 3.1 0 0 0 7 14z';
const ICONS = {
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  cloud: CLOUD, rain: `${HIGH}M8 17.5l-1 3M12.5 17.5l-1 3M17 17.5l-1 3`, fog: `${HIGH}M5 17.5h14M7 21h10`,
};
const iconOf = (scene, night) => (scene.rain > 0 ? 'rain' : scene.fog > 0.5 ? 'fog' : scene.cover >= 0.35 ? 'cloud' : night ? 'moon' : 'sun');

export class Weather {
  /** @param about what it needs of the page: { el, muted, heading, lang, night, clock, now, on, set, still } */
  constructor(base, page, changed) { Object.assign(this, { base, page, changed, data: null, example: null }); }

  get scene() { return this.example ?? sceneOf(this.data); }

  async run() {
    for (;;) {
      try {
        const res = await fetch(`${this.base}/weather`, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this.data = await res.json();
        this.failures = 0;
      } catch (e) {
        console.warn(`Weather: ${e.message}`);
        if (++this.failures > 6) this.data = null; // half an hour without an answer
      }
      this.changed();
      await new Promise((r) => setTimeout(r, EVERY));
      if (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
    }
  }
  failures = 0;

  get #warnings() { const now = this.page.now(); return (this.data?.warnings ?? []).filter((w) => w.until > now); }
  get #active() { const now = this.page.now(); return this.#warnings.filter((w) => w.from <= now); }

  /** Fills the small button on the map: a picture, the temperature and a mark when a warning is in force. */
  button(button) {
    const s = TEXT[this.page.lang()];
    const { scene } = this;
    const degrees = this.data?.measured?.temperature;
    button.hidden = !scene && degrees == null;
    if (button.hidden) return;
    const worst = ['red', 'orange', 'yellow'].find((l) => this.#active.some((w) => w.level === l)) ?? '';
    button.querySelector('path').setAttribute('d', ICONS[iconOf(scene ?? { rain: 0, fog: 0, cover: 0 }, this.page.night())]);
    const says = degrees == null ? '' : `${Math.round(degrees)}°`;
    if (button.querySelector('span').textContent !== says) button.querySelector('span').textContent = says;
    button.querySelector('i').className = worst;
    const words = [s.title, says, worst && s.warned].filter(Boolean).join(', ');
    if (button.title !== words) { button.title = words; button.setAttribute('aria-label', words); }
  }

  panel() {
    const { el, muted, heading, lang, clock, on, set, still } = this.page;
    const s = TEXT[lang()];
    const { measured, forecast } = this.data ?? {};
    const sky = TYPES[lang()][forecast?.type];
    const mm = (x) => x.toLocaleString(lang() === 'pt' ? 'pt-PT' : 'en-GB');
    const degrees = measured?.temperature == null ? '' : ` ${Math.round(measured.temperature)}°`;
    return [
      heading(el('h1', { textContent: s.title + degrees })),
      this.example && el('p', { class: 'notice', textContent: s.example }),
      !measured && !forecast ? el('p', { textContent: s.unknown }) : el('p', { textContent: [
        measured ? `${s.measured(clock(measured.at))}. ${measured.rain == null ? '' : measured.rain > 0 ? s.rain(mm(measured.rain)) : s.noRain}` : s.noMeasure,
        sky && s.forecast(sky), rainForecast(this.data) && measured?.rain === 0 && s.dry].filter(Boolean).join(' ') }),
      el('button', { type: 'button', class: 'toggle', pressed: on(), onclick: () => set(!on()) }, el('span', { textContent: s.switch }), el('i', { class: 'switch' })),
      still() && on() && muted(s.still),
      ...this.#warnings.map((w) => el('div', { class: `warning ${w.level}` },
        el('strong', { textContent: `${s.levels[w.level]}: ${s.kind(w.kind)}` }), el('small', { textContent: s.period(clock(w.from), clock(w.until)) }), w.text && el('details', {}, el('summary', { textContent: s.original }), el('p', { class: 'muted', textContent: w.text })))),
      muted(s.honest),
      el('p', { class: 'muted' }, `${s.source} `, el('a', { textContent: 'IPMA', href: 'https://www.ipma.pt', target: '_blank', rel: 'noopener' })),
    ];
  }
}
