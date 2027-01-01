// The signs of stops and stations: one shape for each kind of transport, in the colours of who runs it.
// The drawings are our own, with no operator's logo. Where the looks come from: docs/stop-signs.md.
import { bare, timetabled } from './metro.js';

const SCALE = 3; // drawn larger than shown, for sharp screens
const WIDTH = 52, HEIGHT = 42; // of a sign on a pole, in points
const BADGE = 30; // of a station's sign, which has no pole

// The shape says what stops there, also without colour: a flag on a pole for buses, a round sign on a pole for trams,
// M for the metro, diamond for trains, hull for boats.
const SIGNS = {
  lisboa: {
    bus: { shape: 'flag', fill: '#ffd02e', ink: '#1d2329', strip: '#1f3a7a', pole: '#ffd02e', icon: 'bus' },
    tram: { shape: 'disc', fill: '#ffd02e', ink: '#1d2329', pole: '#ffd02e', icon: 'tram' },
    both: { shape: 'double', fill: '#ffd02e', ink: '#1d2329', strip: '#1f3a7a', pole: '#ffd02e' },
    suburb: { shape: 'flag', fill: '#1d1d1b', ink: '#ffdd00', strip: '#ffdd00', pole: '#8b8d8e', icon: 'bus' },
    metro: { shape: 'square', fill: '#e2231a', ink: '#fff', icon: 'M' },
    train: { shape: 'diamond', fill: '#00703c', ink: '#fff', icon: 'train' },
    fertagus: { shape: 'diamond', fill: '#1d4f9c', ink: '#fff', icon: 'train' },
    ferry: { shape: 'hull', fill: '#007a93', ink: '#fff', icon: 'boat' },
  },
  porto: {
    bus: { shape: 'flag', fill: '#0072c6', ink: '#fff', strip: '#fff', pole: '#0072c6', icon: 'bus' },
    tram: { shape: 'disc', fill: '#7a4a21', ink: '#fff', pole: '#7a4a21', icon: 'tram' },
    metro: { shape: 'circle', fill: '#00305f', ink: '#fff', icon: 'M' },
    train: { shape: 'diamond', fill: '#00703c', ink: '#fff', icon: 'train' },
  },
};
const ON_POLE = new Set(['flag', 'disc', 'double']);

/** Which sign a stop has: 'bus', 'tram' or 'both' on the street, else the kind of its network. */
export function signOf(stop, isTram) {
  const kind = timetabled(stop.id);
  if (kind) return kind;
  if (stop.id !== bare(stop.id)) return 'suburb';
  if (!stop.lines.some(isTram)) return 'bus';
  return stop.lines.every(isTram) ? 'tram' : 'both';
}

// Pictures in a box of 16 by 16. `ink` draws, `fill` cuts windows and lamps out again.
const box = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
const dots = (c, y, ...xs) => { for (const x of xs) { c.beginPath(); c.arc(x, y, 1.1, 0, 7); c.fill(); } };
const ICONS = {
  bus(c, ink, fill) {
    c.fillStyle = ink;
    box(c, 2, 1.5, 12, 11.5, 2); box(c, 3.2, 12, 2.6, 3, 0.8); box(c, 10.2, 12, 2.6, 3, 0.8);
    box(c, 0.3, 4.5, 1.2, 3.6, 0.6); box(c, 14.5, 4.5, 1.2, 3.6, 0.6); // mirrors
    c.fillStyle = fill; box(c, 3.5, 3.6, 9, 5, 0.8); dots(c, 10.8, 4.7, 11.3);
  },
  tram(c, ink, fill) {
    c.strokeStyle = ink; c.lineWidth = 1.2; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(5.2, 0.6); c.lineTo(10.8, 0.6); c.moveTo(8, 0.6); c.lineTo(8, 3); c.stroke(); // to the wire
    c.fillStyle = ink;
    box(c, 3.2, 2.8, 9.6, 10.2, 2.4); box(c, 4.6, 12.6, 6.8, 1.6, 0.5);
    c.fillStyle = fill; box(c, 4.6, 5, 2.9, 3.6, 0.5); box(c, 8.5, 5, 2.9, 3.6, 0.5); dots(c, 10.8, 8);
  },
  train(c, ink, fill) {
    c.fillStyle = ink; box(c, 3, 1, 10, 11.4, 3);
    c.strokeStyle = ink; c.lineWidth = 1.4; c.lineCap = 'round';
    c.beginPath(); c.moveTo(5.6, 12.4); c.lineTo(3.6, 15); c.moveTo(10.4, 12.4); c.lineTo(12.4, 15); c.stroke(); // the track
    c.fillStyle = fill; box(c, 4.7, 3.4, 6.6, 3.8, 0.9); dots(c, 9.8, 5.7, 10.3);
  },
  boat(c, ink) {
    c.fillStyle = ink; box(c, 4.6, 3.4, 6.8, 3.6, 0.8); box(c, 7, 1, 2, 3, 0.4);
    c.beginPath(); c.moveTo(1.2, 7.8); c.lineTo(14.8, 7.8); c.lineTo(12.4, 12); c.lineTo(3.6, 12); c.fill();
  },
  M(c, ink) {
    c.strokeStyle = ink; c.lineWidth = 2.9; c.lineJoin = 'miter'; c.lineCap = 'butt';
    c.beginPath(); c.moveTo(2.6, 14); c.lineTo(2.6, 3); c.lineTo(8, 10); c.lineTo(13.4, 3); c.lineTo(13.4, 14); c.stroke();
  },
};

const PLATES = {
  flag: (c) => c.roundRect(28, 3, 21, 23, 2.5), // to the side of its pole, like the real ones
  disc: (c) => c.arc(26, 13.5, 11, 0, 7),
  double: (c) => c.roundRect(28, 3, 18, 31, 2.5),
  square: (c) => c.roundRect(4, 4, 22, 22, 4),
  circle: (c) => c.arc(15, 15, 12, 0, 7),
  diamond: (c) => { c.moveTo(15, 1.5); c.lineTo(28.5, 15); c.lineTo(15, 28.5); c.lineTo(1.5, 15); c.closePath(); },
  hull: (c) => { c.moveTo(2, 6); c.lineTo(28, 6); c.quadraticCurveTo(27, 25, 15, 26); c.quadraticCurveTo(3, 25, 2, 6); c.closePath(); },
};

function draw({ shape, fill, ink, strip, pole: colour, icon }, dark) {
  const pole = ON_POLE.has(shape);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = (pole ? [WIDTH, HEIGHT] : [BADGE, BADGE]).map((n) => n * SCALE);
  const c = canvas.getContext('2d');
  c.scale(SCALE, SCALE);
  const edge = dark ? '#0f1720' : '#1d2329';
  const post = (w, style) => { c.fillStyle = style; box(c, 26 - w / 2, 2.5 - w / 2 + 1.5, w, 38 + w / 2, 1); };
  if (pole) { post(6.2, '#fff'); post(4.4, edge); }
  c.beginPath(); PLATES[shape](c);
  c.lineJoin = 'round'; c.strokeStyle = '#fff'; c.lineWidth = pole ? 3.4 : 2.6; c.stroke();
  if (pole) { c.strokeStyle = edge; c.lineWidth = 1.6; c.stroke(); } // yellow on a pale map needs a dark line around it
  if (pole) post(2.8, colour);
  c.beginPath(); PLATES[shape](c);
  c.fillStyle = fill; c.fill();
  if (strip) { c.save(); c.clip(); c.fillStyle = strip; c.fillRect(26, shape === 'double' ? 31 : 22.6, 26, 5); c.restore(); }
  const picture = (name, x, y, size) => { c.save(); c.translate(x, y); c.scale(size / 16, size / 16); ICONS[name](c, ink, fill); c.restore(); };
  if (shape === 'double') { picture('tram', 30.5, 4.2, 13); picture('bus', 30.5, 17.4, 13); }
  else if (shape === 'flag') picture(icon, 30.3, 4.6, 16.4);
  else if (shape === 'disc') picture(icon, 18.2, 5.2, 15.6);
  else if (shape === 'diamond') picture(icon, 8, 7.6, 14);
  else if (shape === 'hull') picture(icon, 7.5, 7.5, 15);
  else picture(icon, 7.5, 7, 15);
  return canvas;
}

/** Gives the map the signs of a city, as images named `sign-bus-false` and so on: the last part says whether it is dark. */
export function addSigns(map, name) {
  for (const [kind, sign] of Object.entries(SIGNS[name])) {
    for (const dark of [false, true]) {
      const canvas = draw(sign, dark);
      map.addImage(`sign-${kind}-${dark}`, canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: SCALE });
    }
  }
}
export const signImage = (dark) => ['concat', 'sign-', ['get', 'sign'], `-${dark}`];

const pictures = new Map();
/** The same sign as a picture for the lists and panels. */
export function signPicture(name, kind) {
  const key = `${name} ${kind}`;
  if (!pictures.has(key)) pictures.set(key, draw(SIGNS[name][kind], false).toDataURL());
  const img = document.createElement('img');
  Object.assign(img, { src: pictures.get(key), alt: '', className: 'sign' });
  return img;
}
