// The game: a bus taken from the live map and driven by hand. It starts where the real one is and is then a
// copy: the real bus goes on by itself, and nothing that is driven here leaves this page.
import maplibregl from './maplibre.js';
import { toLatLon } from '../core/shape.js';
import { Drive } from '../core/drive.js';
import { Streets, TILE_ZOOM, tileAt, turnTo } from '../core/streets.js';

const TEXT = {
  pt: {
    tag: 'Jogo', note: 'Este autocarro é conduzido por si e não está em direto.', loading: 'A preparar as ruas…', failed: 'Não foi possível carregar as ruas. Tente outra vez.', noStreet: 'Não há ruas perto deste autocarro.',
    views: { behind: 'Atrás', driver: 'Condutor', above: 'De cima', around: 'À volta' }, view: 'Vista', exit: 'Sair do jogo', speed: 'km/h',
    gas: 'Acelerar', brake: 'Travar e, parado, fazer marcha-atrás', wheel: 'Volante: arraste para os lados', back: 'Voltar à rua', help: 'Ajuda na direção',
    keys: '← → virar · ↑ acelerar · ↓ travar e recuar · V vista · R voltar à rua · Esc sair', touch: 'Arraste o volante para virar. Sem virar, o autocarro segue a rua.',
    drag: 'Arraste o mapa para olhar à volta.',
  },
  en: {
    tag: 'Game', note: 'You are driving this bus. It is not live.', loading: 'Getting the streets ready…', failed: 'The streets could not be loaded. Please try again.', noStreet: 'There are no streets near this bus.',
    views: { behind: 'Behind', driver: 'Driver', above: 'Above', around: 'Around' }, view: 'View', exit: 'Leave the game', speed: 'km/h',
    gas: 'Accelerate', brake: 'Brake and, once stopped, reverse', wheel: 'Steering wheel: drag sideways', back: 'Back to the street', help: 'Steering help',
    keys: '← → steer · ↑ accelerate · ↓ brake and reverse · V view · R back to the street · Esc leave', touch: 'Drag the wheel to steer. Let go, and the bus follows the street.',
    drag: 'Drag the map to look around.',
  },
};
const VIEWS = ['behind', 'driver', 'above', 'around'];
const KEYS = { ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
const HANDLERS = ['dragPan', 'scrollZoom', 'boxZoom', 'dragRotate', 'keyboard', 'doubleClickZoom', 'touchZoomRotate', 'touchPitch'];
// Close to the ground the map's own streets are far too thin, so while driving they have a width in metres.
const METRES = [
  [/^highway_minor$/, 6.4], [/^highway_major_casing$/, 11.4], [/^highway_major_inner$/, 10.2], [/motorway.*casing$/, 13.4], [/motorway.*inner$/, 12],
  [/^highway_path$/, 2.6], [/^railway(_service|_transit)?$/, 1.6], [/^railway.*dashline$/, 1.3], [/^paths$/, 1.4], [/^street-glow$/, 22, 20], [/^street-light$/, 9, 8], [/^street-lamps$/, 0.8],
];
const ASPHALT = '#b4b7bc';
const SEEN = 500; // metres around the bus whose streets are loaded
const TAG = '#7a3cc2'; // of the badge: no operator and no other mark on the map has this colour

const icon = (path) => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const WHEEL = '<svg viewBox="-50 -50 100 100" aria-hidden="true"><circle r="41" fill="none" stroke="#14181c" stroke-width="13"/><circle r="41" fill="none" stroke="#4a545d" stroke-width="8"/><path d="M-38 2H38M0 4V38" stroke="#14181c" stroke-width="13"/><path d="M-38 2H38M0 4V38" stroke="#4a545d" stroke-width="8"/><circle r="12" cy="2" fill="#4a545d" stroke="#14181c" stroke-width="3"/><path d="M0 -47V-35" stroke="#f5b800" stroke-width="5"/></svg>';

export class Game {
  /**
   * @param app { map, el, lang, address: of the map's tiles, dark, still: whether the map is dark, and less movement is wanted, ended }
   * @param bus { id, line, label, model, shape, x, y, heading, colour, ink }
   */
  constructor(app, bus) {
    Object.assign(this, { app, bus, map: app.map, streets: new Streets(), asked: new Set(), waiting: new Map(), keys: new Set(), touch: { gas: 0, brake: 0, steer: 0 }, view: 'behind', look: { yaw: 0, up: 0 }, zoom: 1, help: true, state: 'loading', saved: new Map() });
    this.drive = new Drive(bus);
    this.facing = bus.heading; // the camera's, which follows the bus softly
    this.last = null;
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
    const p = this.parts;
    const badge = el('span', { class: 'badge', textContent: this.bus.label, style: `background:${this.bus.colour};color:${this.bus.ink}` });
    this.unit = el('small');
    this.root = el('section', { id: 'game' },
      el('div', { class: 'dash' }),
      el('div', { class: 'head' }, el('div', { class: 'title' }, badge, el('div', {}, p.tag, p.note), p.exit), p.views),
      p.message, p.hint,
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
    p.hint.textContent = `${fine ? s.keys : s.touch} ${s.drag}`;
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
    const down = (name) => [...this.keys].some((code) => KEYS[code] === name);
    return {
      gas: Math.max(this.touch.gas, down('gas') ? 1 : 0), brake: Math.max(this.touch.brake, down('brake') ? 1 : 0),
      steer: this.touch.steer || (down('right') ? 1 : 0) - (down('left') ? 1 : 0), help: this.help,
    };
  }

  /** One frame: moves the bus, and then the camera. */
  tick(time) {
    const dt = this.last == null ? 0 : Math.min(0.25, (time - this.last) / 1000);
    this.last = time;
    const { drive, parts } = this;
    if (this.state === 'on') {
      drive.step(dt, this.input(), this.streets);
      if (!(time < this.next) && !(time < this.retry)) { this.next = time + 500; this.load(SEEN); }
    }
    const ease = (rate) => (this.app.still() ? 1 : 1 - Math.exp(-dt * rate));
    this.facing += turnTo(this.facing, drive.heading) * ease(3.2);
    if (!this.looking && this.view !== 'around') { this.look.yaw -= turnTo(0, this.look.yaw) * ease(4); this.look.up -= this.look.up * ease(4); }
    const speed = String(Math.round(Math.abs(drive.speed) * 3.6));
    if (parts.speed.textContent !== speed) parts.speed.textContent = speed;
    parts.wheel.firstChild.style.transform = `rotate(${Math.round(drive.wheel * 170)}deg)`;
    this.map.jumpTo(this.camera());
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
    const [dx, dy] = way((around ? drive.heading : this.facing) + 180 + look.yaw);
    const full = (around ? (upright ? 28 : 19) : upright ? 19 : 17) * this.zoom;
    // Before a wall the camera comes nearer and goes up, so that it does not look from inside a building.
    const far = Math.max(7, Math.min(full, this.streets.clear(drive.x, drive.y, dx, dy, full + 1) - 1));
    const up = Math.max(1.2, full * (around ? 0.3 : 0.42) + (full - far) * 0.8 + look.up * 0.35);
    const ahead = around ? 0 : 3; // and a little under the bus, as the controls cover the bottom of the screen
    return map.calculateCameraOptionsFromTo(lngLat(drive.x + dx * far, drive.y + dy * far), up, lngLat(drive.x - dx * ahead, drive.y - dy * ahead), around ? -0.5 : -1.5);
  }

  /** What to draw: the bus, which is not seen from its own seat, and the badge that says it is a game. */
  drawn() {
    if (this.view === 'driver') return { models: [], signs: [] };
    const { x, y, heading } = this.drive;
    return {
      models: [{ model: this.bus.model, x, y, heading, scale: 1, opacity: 1, front: true }],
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
