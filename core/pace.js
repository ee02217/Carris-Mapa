// Tells whether a device keeps up with the map, from how long it takes to draw it. A page can't ask how powerful a
// device is: iPhones don't say. One slow moment is no slow device, so the middle one of many frames counts.
const FRAMES = 60;
const SLOW = 50; // milliseconds: fewer than 20 frames a second

export class Pace {
  constructor() { this.times = []; }

  /** @param ms from the start of a frame that drew the map to the start of the next @returns {boolean} whether it is too slow */
  add(ms) {
    if (!(ms > 0) || ms > 3000) return false; // the page was away
    this.times.push(ms);
    if (this.times.length < FRAMES) return false;
    const slow = this.times.toSorted((a, b) => a - b)[FRAMES / 2] > SLOW;
    this.times.splice(0, FRAMES / 2);
    return slow;
  }

  reset() { this.times = []; }
}

const AGAIN = 30 * 24 * 3600_000; // it may have been hot, or busy, so a month later it gets another chance

/**
 * What to do with the more realistic map when a page opens.
 * @param kept what was remembered: 'on' or 'off' chosen by hand, 'slow:' and when it was found too slow, or null
 * @param device { saveData, memory } as far as the browser tells
 * @returns {{ on: boolean, byHand: boolean }}
 */
export function startDetail(kept, { saveData, memory } = {}, now = Date.now()) {
  if (kept === 'on' || kept === 'off') return { on: kept === 'on', byHand: true };
  const found = Number(/^slow:(\d+)$/.exec(kept ?? '')?.[1] ?? NaN);
  return { on: !saveData && !(memory <= 2) && !(now - found < AGAIN), byHand: false };
}
