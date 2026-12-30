// What keeps one visitor, or another website, from harming the app or its other visitors.
import { randomBytes } from 'node:crypto';

const TILES = 'https://tiles.openfreemap.org';

/**
 * Headers for pages and code. The policy lets the page run our own code only, and talk to
 * nobody but us and the base map. Data gets the short set in DATA_HEADERS, as it is sent so often.
 * Cloudflare's bot check adds a script of its own to the page. It reads the nonce from this
 * header and puts it on that script, so the policy does not have to allow inline scripts.
 */
export function pageHeaders() {
  return {
    ...DATA_HEADERS,
    'content-security-policy': [
      "default-src 'none'",
      `script-src 'self' 'nonce-${randomBytes(16).toString('base64')}'`,
      "worker-src 'self'",
      "style-src 'self'",
      "img-src 'self' data: blob:",
      `connect-src 'self' ${TILES}`,
      "manifest-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'geolocation=(self), camera=(), microphone=(), payment=(), usb=()',
    'cross-origin-opener-policy': 'same-origin',
    'strict-transport-security': 'max-age=31536000', // browsers ignore it on plain http, such as localhost
  };
}
export const DATA_HEADERS = { 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' };

/**
 * Who asks, as told by Cloudflare, or null without it. Behind a tunnel every connection comes
 * from the tunnel itself, so its own address says nothing. One home has a whole /64 of IPv6.
 */
export function visitor(req) {
  const address = req.headers['cf-connecting-ip'];
  if (!address || address.length > 45) return null; // no real address is longer
  if (!address.includes(':')) return address;
  const [head, tail] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

/**
 * A budget for each visitor that refills all the time. An answer costs 1, and 1 more for each
 * 100 KB sent. Many phones share one address, so it is wide: an open page needs about 0.3 a
 * second, and a first visit about 50 at once.
 */
export class Budget {
  constructor({ most = 600, perSecond = 30, visitors = 10_000 } = {}) {
    Object.assign(this, { most, perSecond, visitors });
    this.known = new Map(); // visitor -> { left, t }
  }

  /** @returns {boolean} false when nothing is left */
  allows(who, now = Date.now() / 1000) {
    let own = this.known.get(who);
    if (!own) {
      if (this.known.size >= this.visitors) this.#forget(now);
      this.known.set(who, (own = { left: this.most, t: now }));
    }
    own.left = Math.min(this.most, own.left + Math.max(0, now - own.t) * this.perSecond);
    own.t = now;
    if (own.left < 1) return false;
    own.left--;
    return true;
  }

  sent(who, bytes) {
    const own = this.known.get(who);
    if (own) own.left -= bytes / 100_000;
  }

  /** Drops those whose budget is full again, and if that is nobody, everybody: memory must not grow. */
  #forget(now) {
    for (const [who, { left, t }] of this.known) if (left + (now - t) * this.perSecond >= this.most) this.known.delete(who);
    if (this.known.size >= this.visitors) this.known.clear();
  }
}

/** The same answer, but it fails once more than `most` bytes have come. A source gone wrong must not fill the disk. */
export function atMost(res, most) {
  let bytes = 0;
  return new Response(res.body?.pipeThrough(new TransformStream({
    transform(chunk, out) {
      bytes += chunk.byteLength;
      if (bytes > most) throw new Error(`Answer is larger than ${Math.round(most / 1e6)} MB`);
      out.enqueue(chunk);
    },
  })), { status: res.status });
}
