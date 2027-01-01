// The game: a bus taken from the live map and driven by hand. It starts where the real one is and is then a
// copy: the real bus goes on by itself, and nothing that is driven here leaves this page.
import maplibregl from './maplibre.js';
import { toLatLon } from '../core/shape.js';
import { Drive } from '../core/drive.js';
import { Shift } from '../core/shift.js';
import { Streets, TILE_ZOOM, tileAt, turnTo } from '../core/streets.js';

const TEXT = {
  pt: {
    tag: 'Jogo', note: 'Este autocarro é conduzido por si e não está em direto.', loading: 'A preparar as ruas…', failed: 'Não foi possível carregar as ruas. Tente outra vez.', noStreet: 'Não há ruas perto deste autocarro.',
    views: { behind: 'Atrás', driver: 'Condutor', above: 'De cima', around: 'À volta' }, view: 'Vista', exit: 'Sair do jogo', speed: 'km/h',
    gas: 'Acelerar', brake: 'Travar e, parado, fazer marcha-atrás', wheel: 'Volante: arraste para os lados', back: 'Voltar à rua', help: 'Ajuda na direção',
    keys: '← → virar na próxima rua · ↑ acelerar · ↓ travar e recuar · V vista · R voltar à rua · Esc sair', touch: 'Incline o volante antes da esquina: o autocarro abranda e vira na próxima rua desse lado.',
    drag: 'Arraste o mapa para olhar à volta.', task: 'Pare dentro da caixa verde para entrarem passageiros.', free: 'Não sabemos as próximas paragens deste autocarro, por isso a condução é livre.',
    last: 'Última paragem', metres: (n) => `${n} m`, late: 'atrasado', off: 'Fora do percurso', aboard: 'passageiros a bordo', points: 'pontos', time: 'tempo até à paragem',
    place: { 100: 'Paragem perfeita!', 70: 'Boa paragem', 40: 'Um pouco longe' }, got: (into, out) => [into && `${into} a entrar`, out && `${out} a sair`].filter(Boolean).join(', '), inTime: 'a horas',
    missed: (name) => `Passou a paragem ${name}`, bump: 'Cuidado com as paredes!', done: 'Fim do turno', result: (served, all, people) => `${served} de ${all} paragens, ${people} ${people === 1 ? 'passageiro' : 'passageiros'}.`,
    score: (n) => `${n} pontos`, best: (n) => `O seu melhor: ${n} pontos.`, record: 'É o seu novo recorde!', more: 'Continuar a conduzir',
  },
  en: {
    tag: 'Game', note: 'You are driving this bus. It is not live.', loading: 'Getting the streets ready…', failed: 'The streets could not be loaded. Please try again.', noStreet: 'There are no streets near this bus.',
    views: { behind: 'Behind', driver: 'Driver', above: 'Above', around: 'Around' }, view: 'View', exit: 'Leave the game', speed: 'km/h',
    gas: 'Accelerate', brake: 'Brake and, once stopped, reverse', wheel: 'Steering wheel: drag sideways', back: 'Back to the street', help: 'Steering help',
    keys: '← → take the next street · ↑ accelerate · ↓ brake and reverse · V view · R back to the street · Esc leave', touch: 'Nudge the wheel before a corner: the bus slows down and takes the next street on that side.',
    drag: 'Drag the map to look around.', task: 'Stop inside the green box to pick up passengers.', free: 'The next stops of this bus are not known, so drive wherever you like.',
    last: 'Last stop', metres: (n) => `${n} m`, late: 'late', off: 'Off the route', aboard: 'passengers on board', points: 'points', time: 'time to the stop',
    place: { 100: 'Perfect stop!', 70: 'Good stop', 40: 'A bit far' }, got: (into, out) => [into && `${into} getting on`, out && `${out} getting off`].filter(Boolean).join(', '), inTime: 'on time',
    missed: (name) => `You passed ${name}`, bump: 'Mind the walls!', done: 'End of your shift', result: (served, all, people) => `${served} of ${all} stops, ${people} ${people === 1 ? 'passenger' : 'passengers'}.`,
    score: (n) => `${n} points`, best: (n) => `Your best: ${n} points.`, record: 'Your new record!', more: 'Keep driving',
  },
};
const VIEWS = ['behind', 'driver', 'above', 'around'];
const KEYS = { ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
const HANDLERS = ['dragPan', 'scrollZoom', 'boxZoom', 'dragRotate', 'keyboard', 'doubleClickZoom', 'touchZoomRotate', 'touchPitch'];
// Close to the ground the map's own streets are far too thin, so while driving they have a width in metres.
const METRES = [
  [/^highway_minor$/, 6.4], [/^highway_major_casing$/, 11.4], [/^highway_major_inner$/, 10.2], [/motorway.*casing$/, 13.4], [/motorway.*inner$/, 12],
  [/^highway_path$/, 2.6], [/^railway(_service|_transit)?$/, 1.6], [/^railway.*dashline$/, 1.3], [/^paths$/, 1.4], [/^turn$/, 1.6], [/^street-glow$/, 22, 20], [/^street-light$/, 9, 8], [/^street-lamps$/, 0.8],
];
const ASPHALT = '#b4b7bc';
const COATS = [[0.75, 0.2, 0.2], [0.15, 0.4, 0.7], [0.9, 0.7, 0.2], [0.25, 0.55, 0.35], [0.55, 0.3, 0.65], [0.9, 0.9, 0.88]];
const BAY = { type: 'FeatureCollection', features: [] };
const SEEN = 500; // metres around the bus whose streets are loaded
const TAG = '#7a3cc2'; // of the badge: no operator and no other mark on the map has this colour

const icon = (path) => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const WHEEL = '<svg viewBox="-50 -50 100 100" aria-hidden="true"><circle r="41" fill="none" stroke="#14181c" stroke-width="13"/><circle r="41" fill="none" stroke="#4a545d" stroke-width="8"/><path d="M-38 2H38M0 4V38" stroke="#14181c" stroke-width="13"/><path d="M-38 2H38M0 4V38" stroke="#4a545d" stroke-width="8"/><circle r="12" cy="2" fill="#4a545d" stroke="#14181c" stroke-width="3"/><path d="M0 -47V-35" stroke="#f5b800" stroke-width="5"/></svg>';

export class Game {
  /**
   * @param app { map, el, lang, address: of the map's tiles, dark, still: whether the map is dark, and less movement is wanted, ended }
   * @param bus { id, line, label, model, shape, x, y, heading, colour, ink, route }, the route being
   *   { shape, s, stops } for a shift with passengers, or missing
   */
  constructor(app, bus) {
    Object.assign(this, { app, bus, map: app.map, streets: new Streets(), asked: new Set(), waiting: new Map(), keys: new Set(), touch: { gas: 0, brake: 0, steer: 0 }, view: 'behind', look: { yaw: 0, up: 0 }, zoom: 1, help: true, state: 'loading', saved: new Map() });
    this.drive = new Drive(bus);
    this.facing = bus.heading; // the camera's, which follows the bus softly
    this.last = null;
    this.kerb = 0;
    this.worker = new Worker(new URL('./drive-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => this.came(data);
    this.listeners = new AbortController();
  }

  /** The streets of a tile, or why there are none. */
  came({ id, found, error }) {
    if (this.over) return;
    if (found) this.streets.add(found);
    else { this.asked.delete(id); this.retry = performance.now() + 5000; console.warn(`Streets ${id}: ${error}`); }
    this.waiting.get(id)?.(!error);
    this.waiting.delete(id);
  }

  async fetchTile(id, { x, y }) {
    try {
      const res = await fetch(this.app.address.replace('{z}', TILE_ZOOM).replace('{x}', x).replace('{y}', y), { signal: this.listeners.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = await res.arrayBuffer();
      this.worker.postMessage({ id, bytes, x, y }, [bytes]);
    } catch (e) { this.came({ id, error: e.message }); }
  }

  get words() { return TEXT[this.app.lang()]; }

  /** Takes over the map, and begins once the streets around the bus are known. */
  async start() {
    const { map } = this;
    this.before = { maxPitch: map.getMaxPitch(), maxZoom: map.getMaxZoom(), fov: map.getVerticalFieldOfView(), clamped: map.getCenterClampedToGround(), on: HANDLERS.filter((name) => map[name].isEnabled()) };
    for (const name of this.before.on) map[name].disable();
    map.stop();
    map.setMaxPitch(87);
    map.setMaxZoom(24);
    map.setCenterClampedToGround(false);
    this.build();
    this.listen();
    this.widen();
    this.fit();
    const known = await Promise.all(this.load(40).map((id) => new Promise((resolve) => { this.waiting.set(id, resolve); })));
    if (this.over) return;
    if (known.includes(false)) this.state = 'failed';
    else if (this.drive.toStreet(this.streets)) { this.state = 'on'; this.facing = this.drive.heading; } else this.state = 'noStreet';
    if (this.state === 'on') {
      const shift = this.bus.route && new Shift(this.bus.route);
      if (shift?.stops.length) this.shift = shift; else this.tell(this.words.free);
    }
    this.say();
  }

  /** Asks for the tiles within so many metres that were not asked for yet. */
  load(reach) {
    const { x, y } = this.drive;
    const fresh = [];
    for (const [dx, dy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const tile = tileAt(...toLatLon(x + dx * reach, y + dy * reach));
      const id = `${tile.x}/${tile.y}`;
      if (this.asked.has(id)) continue;
      this.asked.add(id);
      fresh.push(id);
      this.fetchTile(id, tile);
    }
    return fresh;
  }

  /** Streets as wide as they are, until the game ends. Also called when the look of the map has changed. */
  widen() {
    const { map } = this;
    if (!map.getSource('bay')) {
      map.addSource('bay', { type: 'geojson', data: BAY });
      map.addLayer({ id: 'bay', type: 'fill', source: 'bay', paint: { 'fill-color': '#1fb866', 'fill-opacity': 0.55 } }, 'paths');
      map.addLayer({ id: 'bay-edge', type: 'line', source: 'bay', paint: { 'line-color': '#fff', 'line-width': 3 } }, 'paths');
      map.addSource('turn', { type: 'geojson', data: BAY });
      map.addLayer({ id: 'turn', type: 'line', source: 'turn', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffc400', 'line-opacity': 0.9 } }, 'paths');
      map.addLayer({ id: 'turn-tip', type: 'fill', source: 'turn', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#ffc400', 'fill-opacity': 0.9 } }, 'paths');
      this.turnOf = null;
    }
    const perMetre = 512 / (40_075_017 * Math.cos((toLatLon(this.drive.x, this.drive.y)[0] * Math.PI) / 180)); // pixels at zoom 0
    const scaled = (metres) => ['interpolate', ['exponential', 2], ['zoom'], 10, metres * perMetre * 2 ** 10, 24, metres * perMetre * 2 ** 24];
    for (const { id, type } of map.getStyle().layers) {
      if (!this.app.dark() && /^highway_(minor|major_inner|motorway.*inner)$/.test(id)) map.setPaintProperty(id, 'line-color', ASPHALT); // white streets have no edge from so near
      const found = type === 'line' && METRES.find(([name]) => name.test(id));
      if (!found) continue;
      for (const [property, metres] of [['line-width', found[1]], ['line-blur', found[2]]]) {
        if (!metres) continue;
        const key = `${id} ${property}`;
        if (!this.saved.has(key)) this.saved.set(key, map.getPaintProperty(id, property));
        map.setPaintProperty(id, property, scaled(metres));
      }
    }
  }

  build() {
    const { el } = this.app;
    const pedal = (name, path) => {
      const b = el('button', { type: 'button', class: `pedal ${name}`, innerHTML: icon(path) });
      const set = (on) => (e) => { e.preventDefault(); this.touch[name] = on; b.classList.toggle('down', on === 1); if (on) b.setPointerCapture(e.pointerId); };
      b.addEventListener('pointerdown', set(1));
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(type, set(0));
      return b;
    };
    const wheel = el('div', { class: 'wheel', innerHTML: WHEEL });
    let from = null;
    wheel.addEventListener('pointerdown', (e) => { e.preventDefault(); from = { id: e.pointerId, x: e.clientX }; wheel.setPointerCapture(e.pointerId); });
    wheel.addEventListener('pointermove', (e) => { if (from?.id === e.pointerId) this.touch.steer = Math.max(-1, Math.min(1, (e.clientX - from.x) / 65)); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) wheel.addEventListener(type, () => { from = null; this.touch.steer = 0; });
    this.parts = {
      tag: el('strong'), note: el('span', { class: 'note' }), speed: el('b', { textContent: '0' }), message: el('p', { class: 'message', role: 'status' }), hint: el('p', { class: 'hint' }),
      exit: el('button', { type: 'button', class: 'exit', textContent: '×', onclick: () => this.end() }),
      views: el('div', { class: 'views', role: 'group' }, ...VIEWS.map((view) => el('button', { type: 'button', value: view, onclick: () => this.setView(view) }))),
      back: el('button', { type: 'button', class: 'back', innerHTML: icon('M4 9h10a5 5 0 0 1 0 10H9M4 9l4-4M4 9l4 4'), onclick: () => this.toStreet() }),
      help: el('button', { type: 'button', class: 'help', onclick: () => { this.help = !this.help; this.say(); } }, el('span'), el('i', { class: 'switch' })),
      gas: pedal('gas', 'M12 19V5M6 11l6-6 6 6'), brake: pedal('brake', 'M12 5v14M6 13l6 6 6-6'), wheel,
    };
    Object.assign(this.parts, {
      arrow: el('span', { class: 'arrow', innerHTML: icon('M12 21V4M5 11l7-7 7 7') }), stop: el('strong'), far: el('span', { class: 'far' }),
      time: el('span'), aboard: el('span'), points: el('span'), toast: el('p', { class: 'toast', role: 'status', hidden: true }), result: el('div', { class: 'result', hidden: true }),
    });
    const p = this.parts;
    p.task = el('div', { class: 'task', hidden: true }, p.arrow, el('div', { class: 'to' }, p.stop, el('div', { class: 'facts' }, p.far, p.time, p.aboard, p.points)));
    const badge = el('span', { class: 'badge', textContent: this.bus.label, style: `background:${this.bus.colour};color:${this.bus.ink}` });
    this.unit = el('small');
    this.root = el('section', { id: 'game' },
      el('div', { class: 'dash' }),
      el('div', { class: 'head' }, el('div', { class: 'title' }, badge, el('div', {}, p.tag, p.note), p.exit), p.views, p.task, p.toast),
      p.message, p.hint, p.result,
      el('div', { class: 'controls' }, p.wheel, el('div', { class: 'middle' }, el('div', { class: 'speed' }, p.speed, this.unit), p.back), el('div', { class: 'pedals' }, p.brake, p.gas)),
      p.help);
    this.root.dataset.view = this.view;
    this.root.style.setProperty('--bus', this.bus.colour);
    document.body.append(this.root);
    document.body.classList.add('driving');
    this.say();
    setTimeout(() => { p.hint.hidden = true; }, 9000);
  }

  /** Puts all words in place, in the language of the page. */
  say() {
    const s = this.words;
    const p = this.parts;
    p.tag.textContent = s.tag;
    p.note.textContent = s.note;
    this.unit.textContent = s.speed;
    p.message.hidden = this.state === 'on';
    p.message.textContent = this.state === 'on' ? '' : s[this.state];
    const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
    p.hint.textContent = `${fine ? s.keys : s.touch} ${this.bus.route ? s.task : s.drag}`;
    this.shown = null;
    if (!p.result.hidden) this.finish();
    for (const b of p.views.children) { b.textContent = s.views[b.value]; b.setAttribute('aria-pressed', String(b.value === this.view)); }
    p.views.setAttribute('aria-label', s.view);
    p.help.querySelector('span').textContent = s.help;
    p.help.setAttribute('aria-pressed', String(this.help));
    for (const name of ['exit', 'back', 'gas', 'brake', 'wheel']) { p[name].title = s[name]; p[name].setAttribute('aria-label', s[name]); }
  }

  listen() {
    const { signal } = this.listeners;
    const on = (target, type, run, more) => target.addEventListener(type, run, { signal, ...more });
    on(document, 'keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Space' && e.target.closest?.('button')) return; // it presses that button
      if (KEYS[e.code]) { this.keys.add(e.code); e.preventDefault(); } else if (e.repeat) return;
      else if (e.code === 'KeyV' || e.code === 'KeyC') this.setView(VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length]);
      else if (e.code === 'KeyR') this.toStreet();
      else if (e.code === 'Escape') this.end();
    });
    on(document, 'keyup', (e) => this.keys.delete(e.code));
    const release = () => { this.keys.clear(); this.touch = { gas: 0, brake: 0, steer: 0 }; };
    on(window, 'blur', release);
    on(document, 'visibilitychange', release);
    on(window, 'resize', () => this.fit());
    // A finger or the mouse on the map looks around. When let go, only the view "around" stays that way.
    const canvas = this.map.getCanvas();
    let from = null;
    on(canvas, 'pointerdown', (e) => { from ??= { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    on(window, 'pointermove', (e) => {
      if (from?.id !== e.pointerId) return;
      this.look.yaw += (e.clientX - from.x) * (this.view === 'driver' ? -0.25 : 0.4);
      this.look.up = Math.max(-20, Math.min(50, this.look.up + (e.clientY - from.y) * 0.25));
      this.looking = true;
      Object.assign(from, { x: e.clientX, y: e.clientY });
    });
    for (const type of ['pointerup', 'pointercancel']) on(window, type, (e) => { if (from?.id === e.pointerId) { from = null; this.looking = false; } });
    on(canvas, 'wheel', (e) => { this.zoom = Math.max(0.6, Math.min(2.5, this.zoom * 2 ** (e.deltaY / 500))); e.preventDefault(); }, { passive: false });
  }

  setView(view) {
    this.view = view;
    this.look = { yaw: view === 'around' ? 140 : 0, up: 0 };
    this.zoom = 1;
    this.root.dataset.view = view;
    this.fit();
    this.say();
  }

  /** The angle of view: wider from the seat of the driver, and on an upright phone, which sees little to the sides. */
  fit() {
    const upright = innerHeight > innerWidth;
    this.map.setVerticalFieldOfView(this.view === 'driver' ? (upright ? 70 : 52) : this.view === 'above' ? this.before.fov : upright ? 55 : 42);
  }

  toStreet() {
    if (this.state !== 'on' || !this.drive.toStreet(this.streets)) return;
    this.facing = this.drive.heading;
  }

  input() {
    if (this.shift?.doors > 0) return { brake: 1 }; // nobody drives with the doors open
    const down = (name) => [...this.keys].some((code) => KEYS[code] === name);
    return {
      gas: Math.max(this.touch.gas, down('gas') ? 1 : 0), brake: Math.max(this.touch.brake, down('brake') ? 1 : 0),
      steer: this.touch.steer || (down('right') ? 1 : 0) - (down('left') ? 1 : 0), help: this.help,
      prefer: this.shift?.stop ? (x, y) => this.shift.near(x, y) : undefined,
    };
  }

  /** One frame: moves the bus, and then the camera. */
  tick(time) {
    const dt = this.last == null ? 0 : Math.min(0.25, (time - this.last) / 1000);
    this.last = time;
    const { drive, parts } = this;
    if (this.state === 'on') {
      if (this.shift?.doors > 0) drive.speed = 0; else drive.step(dt, this.input(), this.streets);
      if (this.shift) this.work(dt);
      this.showTurn();
      if (!(time < this.next) && !(time < this.retry)) { this.next = time + 500; this.load(SEEN); }
    }
    const ease = (rate) => (this.app.still() ? 1 : 1 - Math.exp(-dt * rate));
    this.facing += turnTo(this.facing, drive.heading) * ease(3.2);
    if (!this.looking && this.view !== 'around') { this.look.yaw -= turnTo(0, this.look.yaw) * ease(4); this.look.up -= this.look.up * ease(4); }
    this.kerb += ((this.shift?.doors > 0 ? 1 : 0) - this.kerb) * ease(3); // while the doors are open, the view from behind shows who gets on
    const speed = String(Math.round(Math.abs(drive.speed) * 3.6));
    if (parts.speed.textContent !== speed) parts.speed.textContent = speed;
    parts.wheel.firstChild.style.transform = `rotate(${Math.round(drive.wheel * 170)}deg)`;
    this.map.jumpTo(this.camera());
  }

  // --- The shift: stops, passengers and points, see core/shift.js ---

  /** Says something for a few seconds. */
  tell(words, kind = '') {
    const { toast } = this.parts;
    toast.textContent = words;
    toast.className = `toast ${kind}`;
    toast.hidden = false;
    clearTimeout(this.telling);
    this.telling = setTimeout(() => { toast.hidden = true; }, 3500);
  }

  work(dt) {
    const { shift, drive, words: s } = this;
    for (const e of shift.update(dt, drive)) {
      if (e.type === 'doors') this.tell([`${s.place[e.metres <= 1.5 ? 100 : e.metres <= 5 ? 70 : 40]} +${e.points}`, s.got(e.into, e.out), e.inTime && s.inTime].filter(Boolean).join(' · '), 'good');
      else if (e.type === 'missed') this.tell(s.missed(e.stop.name), 'bad');
      else if (e.type === 'bump') this.tell(`${s.bump} ${e.points}`, 'bad');
      else if (e.type === 'ended') { this.was = this.app.best(shift.points); this.finish(); }
    }
    this.showBay();
    this.showTask();
  }

  showBay() {
    const { stop } = this.shift;
    if (this.bayOf === stop) return;
    this.bayOf = stop;
    this.bay = stop && this.shift.bay();
    const corners = stop && [[-1.9, -6.6], [1.9, -6.6], [1.9, 6.6], [-1.9, 6.6], [-1.9, -6.6]].map(([right, ahead]) => {
      const h = (this.bay.heading * Math.PI) / 180;
      return toLatLon(this.bay.x + Math.cos(h) * right + Math.sin(h) * ahead, this.bay.y - Math.sin(h) * right + Math.cos(h) * ahead).reverse();
    });
    this.map.getSource('bay')?.setData(stop ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [corners] } } : BAY);
  }

  /** An arrow on the street for the turn that was chosen, until the bus is round the corner. */
  showTurn() {
    const plan = this.drive.plan?.round ? null : this.drive.plan;
    if (this.turnOf === plan) return;
    this.turnOf = plan;
    const features = [];
    if (plan) {
      const way = plan.way.slice(Math.max(0, plan.corner - 7), plan.corner + 5);
      const end = way.at(-1);
      const h = (end.heading * Math.PI) / 180;
      const at = (right, ahead) => toLatLon(end.x + Math.cos(h) * right + Math.sin(h) * ahead, end.y - Math.sin(h) * right + Math.cos(h) * ahead).reverse();
      const shape = (type, coordinates) => features.push({ type: 'Feature', properties: {}, geometry: { type, coordinates } });
      if (way.length > 1) shape('LineString', way.map((p) => toLatLon(p.x, p.y).reverse()));
      shape('Polygon', [[at(-2.4, 0), at(0, 4.5), at(2.4, 0), at(-2.4, 0)]]);
    }
    this.map.getSource('turn')?.setData({ type: 'FeatureCollection', features });
  }

  showTask() {
    const { shift, drive, parts: p, words: s } = this;
    const { stop } = shift;
    p.task.hidden = !stop;
    if (!stop) return;
    const aim = shift.aim(drive.speed);
    const turn = Math.round(turnTo(drive.heading, (Math.atan2(aim.x - drive.x, aim.y - drive.y) * 180) / Math.PI));
    p.arrow.style.transform = `rotate(${turn}deg)`;
    const metres = Math.abs(shift.left);
    const seconds = Math.ceil(Math.abs(shift.time));
    const facts = [stop.name + (shift.next === shift.stops.length - 1 ? ` (${s.last.toLowerCase()})` : ''), shift.off ? s.off : s.metres(metres < 30 ? Math.round(metres) : Math.round(metres / 10) * 10),
      `⏱ ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}${shift.time < 0 ? ` ${s.late}` : ''}`, `👤 ${shift.aboard}`, `★ ${shift.points}`];
    if (facts.join() === this.shown) return;
    this.shown = facts.join();
    [p.stop, p.far, p.time, p.aboard, p.points].forEach((e, i) => { e.textContent = facts[i]; });
    for (const name of ['time', 'aboard', 'points']) p[name].title = s[name];
    p.time.classList.toggle('late', shift.time < 0);
  }

  /** The result at the last stop. The driving may go on, without passengers. */
  finish() {
    const { el } = this.app;
    const { shift, words: s, parts: { result } } = this;
    const record = shift.points > this.was;
    result.replaceChildren(
      el('h1', { textContent: s.done }), el('p', { class: 'score', textContent: `★ ${s.score(shift.points)}` }), el('p', { textContent: s.result(shift.served, shift.stops.length, shift.carried) }),
      record ? el('p', { textContent: s.record }) : el('p', { textContent: s.best(this.was) }),
      el('div', { class: 'actions' }, el('button', { type: 'button', class: 'go', textContent: s.more, onclick: () => { result.hidden = true; } }), el('button', { type: 'button', textContent: s.exit, onclick: () => this.end() })),
    );
    result.hidden = false;
  }

  /** Those who wait at the next stop: in a row along the kerb, then at the door. */
  people() {
    const n = this.shift?.standing ?? 0;
    if (!(n > 0) || !this.bay || Math.hypot(this.bay.x - this.drive.x, this.bay.y - this.drive.y) > 250) return [];
    const { shift, drive } = this;
    const { kerb } = this.bay;
    const from = (at, heading, ahead, right) => { const h = (heading * Math.PI) / 180; return [at.x + Math.sin(h) * ahead + Math.cos(h) * right, at.y + Math.cos(h) * ahead - Math.sin(h) * right]; };
    const walked = shift.doors > 0 ? Math.min(1, (shift.opened - shift.doors) / 0.9) : 0; // once the doors open, they queue at the front one
    return Array.from({ length: n }, (_, i) => {
      const a = from(kerb, kerb.heading, -0.4 - i * 0.85, i % 2 ? 0.35 : 0);
      const b = from(drive, drive.heading, 4.6, 2 + i * 0.7);
      return { model: 'person', x: a[0] + (b[0] - a[0]) * walked, y: a[1] + (b[1] - a[1]) * walked, heading: kerb.heading - 90 + (i % 3) * 12, scale: 1, opacity: 1, front: true, tint: COATS[(i + shift.next) % COATS.length] };
    });
  }

  camera() {
    const { drive, map, look } = this;
    const upright = innerHeight > innerWidth;
    const lngLat = (x, y) => { const [lat, lng] = toLatLon(x, y); return new maplibregl.LngLat(lng, lat); };
    const way = (degrees) => [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
    if (this.view === 'above') {
      const [fx, fy] = way(this.facing);
      return { center: lngLat(drive.x + fx * 9, drive.y + fy * 9), elevation: 0, zoom: Math.min(20, 18.9 - Math.log2(this.zoom) - (upright ? 0.3 : 0)), pitch: 0, bearing: this.facing + look.yaw };
    }
    if (this.view === 'driver') {
      const [fx, fy] = way(drive.heading);
      const [lx, ly] = way(drive.heading + look.yaw + drive.wheel * 14);
      const eye = [drive.x + fx * 5.3 - fy * 0.45, drive.y + fy * 5.3 + fx * 0.45]; // the driver sits on the left
      return map.calculateCameraOptionsFromTo(lngLat(...eye), 2.5, lngLat(eye[0] + lx * 30, eye[1] + ly * 30), (upright ? 0.2 : 0.7) - look.up * 0.1);
    }
    const around = this.view === 'around';
    const kerb = around ? 0 : this.kerb;
    const [dx, dy] = way((around ? drive.heading : this.facing) + 180 + look.yaw - 28 * kerb);
    const [fx, fy] = way(drive.heading);
    const [x, y] = [drive.x + (fx * 3.5 + fy * 2.5) * kerb, drive.y + (fy * 3.5 - fx * 2.5) * kerb]; // towards the front door
    const full = (around ? (upright ? 28 : 19) : upright ? 19 : 17) * this.zoom * (1 + 0.25 * kerb);
    // Before a wall the camera comes nearer and goes up, so that it does not look from inside a building.
    const far = Math.max(7, Math.min(full, this.streets.clear(x, y, dx, dy, full + 1) - 1));
    const up = Math.max(1.2, full * (around ? 0.3 : 0.42) + (full - far) * 0.8 + look.up * 0.35);
    const ahead = around ? 0 : 3; // and a little under the bus, as the controls cover the bottom of the screen
    return map.calculateCameraOptionsFromTo(lngLat(x + dx * far, y + dy * far), up, lngLat(x - dx * ahead, y - dy * ahead), around ? -0.5 : -1.5);
  }

  /** What to draw: the bus, which is not seen from its own seat, and the badge that says it is a game. */
  drawn() {
    if (this.view === 'driver') return { models: this.people(), signs: [] };
    const { x, y, heading } = this.drive;
    return {
      models: [{ model: this.bus.model, x, y, heading, scale: 1, opacity: 1, front: true }, ...this.people()],
      signs: [{ x, y, z: 3.3, text: this.words.tag.toUpperCase(), style: TAG, width: 58, lift: 20, opacity: 1 }],
    };
  }

  /** Whether the real bus would stand in the driven one. */
  covers(id, x, y) { return id === this.bus.id && Math.hypot(x - this.drive.x, y - this.drive.y) < 14; }

  end() {
    if (this.over) return;
    this.over = true;
    const { map, before } = this;
    this.listeners.abort();
    this.worker.terminate();
    for (const done of this.waiting.values()) done(false); // it left while the streets were loading
    this.root.remove();
    clearTimeout(this.telling);
    for (const id of ['bay', 'bay-edge', 'turn', 'turn-tip']) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of ['bay', 'turn']) if (map.getSource(id)) map.removeSource(id);
    document.body.classList.remove('driving');
    for (const [key, value] of this.saved) { const [id, property] = key.split(' '); if (map.getLayer(id)) map.setPaintProperty(id, property, value); }
    const [lat, lng] = toLatLon(this.drive.x, this.drive.y);
    map.setVerticalFieldOfView(before.fov);
    map.jumpTo({ center: [lng, lat], elevation: 0, zoom: 17, pitch: 55, bearing: this.facing });
    map.setCenterClampedToGround(before.clamped);
    map.setMaxPitch(before.maxPitch);
    map.setMaxZoom(before.maxZoom);
    for (const name of before.on) map[name].enable();
    this.app.ended();
  }
}
