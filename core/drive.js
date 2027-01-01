// How the bus of the game moves: a simple bus that steers with its front wheels, on the streets of core/streets.js.
import { turnTo } from './streets.js';

const AXLES = 6.4; // metres between them, as in our model of a bus
const REAR = 3.1; // from the middle of the bus back to the rear axle
const TOP = 50 / 3.6; // metres a second: the speed limit in a town
const OFF_STREET = 15 / 3.6;
const BACK = 8 / 3.6;
const MOST_STEER = 0.78; // radians, so that it can turn into a narrow street
const ROUND = [-4.7, 0, 4.7]; // the bus meets walls as three circles, so that it slides along them
const RADIUS = 1.2;
const PUSH = 0.35; // of the wheel, which with help asks for the next street on that side
const CORNER = 4.6; // metres a second round a corner
const rad = (degrees) => (degrees * Math.PI) / 180;
const towards = (value, goal, step) => (value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step));

export class Drive {
  constructor({ x, y, heading }) {
    Object.assign(this, { x, y, heading, speed: 0, wheel: 0, held: 0, driven: 0, hits: 0, plan: null, spent: 0 }); // heading in degrees, speed in m/s, wheel in radians to the right
  }

  /**
   * @param dt seconds since the last call
   * @param input { gas, brake: 0 to 1, steer: -1 (left) to 1, help: whether to follow the street when nobody steers, and to
   *   take the next one on a side when the wheel is pushed there, prefer: see Streets.turning }
   */
  step(dt, input, streets) {
    for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 0.02) this.move(Math.min(left, 0.02), input, streets);
  }

  move(dt, { gas = 0, brake = 0, steer = 0, help = true, prefer }, streets) {
    steer = this.choose(steer, help, prefer, streets);
    // Speed. The brake also drives back, once the bus has stood for a moment.
    const part = streets.onStreet(this.x, this.y);
    let limit = part != null && part < 1.6 ? TOP : OFF_STREET;
    if (this.plan?.round) limit = Math.max(limit, CORNER * 1.5);
    else if (this.plan) limit = Math.min(Math.max(limit, CORNER), Math.sqrt(CORNER ** 2 + 2 * 5 * Math.max(0, this.plan.left - 8))); // it brakes for the corner by itself
    else if (help && Math.abs(steer) > 0.6) limit = Math.min(limit, CORNER + 1); // and where the wheel is held, as at speed a bus hardly turns
    this.held = brake && !gas && this.speed < 0.05 ? this.held + dt : 0;
    if (this.speed < -0.01 && !this.held) this.speed = towards(this.speed, 0, (gas || brake ? 5 : 1.5) * dt);
    else if (this.held > 0.35) this.speed = towards(this.speed, -BACK * brake, 1.2 * dt);
    else if (brake) this.speed = towards(this.speed, 0, 6 * brake * dt);
    else if (gas && this.speed < limit) this.speed = Math.min(limit, this.speed + gas * 3 * (1 - (this.speed / TOP) ** 2 * 0.7) * dt);
    else if (this.speed > limit) this.speed = towards(this.speed, limit, (this.plan ? 8 : 5) * dt);
    else this.speed = towards(this.speed, 0, gas ? 0 : 0.7 * dt);

    // Steering. Slower wheels and smaller angles at speed, so that the bus stays upright.
    const most = Math.min(this.plan ? 0.95 : MOST_STEER, Math.atan((AXLES * 3.6) / Math.max(1, this.speed ** 2)));
    const goal = this.plan ? Math.max(-most, Math.min(most, this.round())) : Math.abs(steer) > 0.04 ? steer * most : help && this.speed > 0.3 ? Math.max(-most, Math.min(most, this.follow(streets))) : 0;
    this.wheel = towards(this.wheel, goal, (this.plan ? 2.6 : 1.7) * dt);

    const was = { x: this.x, y: this.y, heading: this.heading };
    const h = rad(this.heading);
    const [rx, ry] = [this.x - Math.sin(h) * REAR, this.y - Math.cos(h) * REAR];
    const go = this.speed * dt;
    const turned = h + (go / AXLES) * Math.tan(this.wheel);
    this.heading = ((turned * 180) / Math.PI + 360) % 360;
    this.x = rx + Math.sin((h + turned) / 2) * go + Math.sin(turned) * REAR;
    this.y = ry + Math.cos((h + turned) / 2) * go + Math.cos(turned) * REAR;
    if (!this.plan) this.meetWalls(streets); // a planned turn keeps to the streets, and in a narrow corner a real driver has more tricks than we do
    if (this.wet(streets) && !this.wet(streets, was)) { Object.assign(this, was); this.speed = 0; }
    this.driven += Math.hypot(this.x - was.x, this.y - was.y);
  }

  /** With help, a push of the wheel chooses the next street on that side. @returns {number} what is left to steer by hand */
  choose(steer, help, prefer, streets) {
    const side = Math.abs(steer) >= PUSH ? Math.sign(steer) : 0;
    if (this.spent && side !== this.spent) this.spent = 0; // let go since the last turn
    if (!help || this.speed < -0.01) { this.plan = null; return steer; }
    if (this.plan) {
      if (side === -this.plan.side && !this.plan.round) { this.plan = null; this.spent = side; return 0; } // pushed the other way: not this one
      if (this.plan.round && side && !this.spent) this.plan = null; // already round: the next one
      else {
        this.progress();
        return 0;
      }
    }
    if (!side) return Math.abs(steer) < 0.15 ? 0 : steer;
    if (this.spent) return 0;
    const found = streets.turning(this.x, this.y, this.heading, side, 75, prefer);
    if (!found) return steer;
    this.plan = { ...found, side, at: 0, left: 0 };
    this.spent = side; // held or not, one push is one turn
    this.progress();
    return 0;
  }

  /** Where the rear axle is on the planned way, and whether the turn is done. */
  progress() {
    const { plan } = this;
    const h = rad(this.heading);
    const [rx, ry] = [this.x - Math.sin(h) * REAR, this.y - Math.cos(h) * REAR];
    const far = (i) => Math.hypot(plan.way[i].x - rx, plan.way[i].y - ry);
    while (plan.at < plan.way.length - 1 && far(plan.at + 1) <= far(plan.at)) plan.at++;
    plan.left = plan.at < plan.corner ? Math.hypot(plan.way[plan.corner].x - this.x, plan.way[plan.corner].y - this.y) : 0;
    // Once round, it stays on the way for a little, so that it is straight before the walls count again.
    plan.round ||= plan.at > plan.corner + 1 && far(plan.at) < 2 && Math.abs(turnTo(this.heading, plan.way[plan.at].heading)) < 12;
    if ((plan.round && plan.at > plan.corner + 7) || plan.at >= plan.way.length - 2 || far(plan.at) > 12) this.plan = null;
  }

  /** The angle of the wheels that follows the planned way round the corner. */
  round() {
    const { plan } = this;
    const h = rad(this.heading);
    const [rx, ry] = [this.x - Math.sin(h) * REAR, this.y - Math.cos(h) * REAR];
    const reach = plan.left > 12 ? 8 + this.speed * 0.8 : 7;
    let i = plan.at;
    while (i < plan.way.length - 1 && Math.hypot(plan.way[i].x - rx, plan.way[i].y - ry) < reach) i++;
    const aim = plan.way[i];
    const far = Math.max(2, Math.hypot(aim.x - rx, aim.y - ry));
    return Math.atan((2 * AXLES * Math.sin(rad(turnTo(this.heading, (Math.atan2(aim.x - rx, aim.y - ry) * 180) / Math.PI)))) / far);
  }

  /** The angle of the wheels that keeps to the street: aims at a place on it, further ahead at speed. */
  follow(streets) {
    const h = rad(this.heading);
    const [rx, ry] = [this.x - Math.sin(h) * REAR, this.y - Math.cos(h) * REAR];
    const ahead = 8 + this.speed * 0.8;
    const aim = streets.along(rx + Math.sin(h) * ahead, ry + Math.cos(h) * ahead, this.heading, 9, 60);
    if (!aim) return 0;
    const far = Math.hypot(aim.x - rx, aim.y - ry);
    if (far < 2) return 0;
    const angle = rad(turnTo(this.heading, (Math.atan2(aim.x - rx, aim.y - ry) * 180) / Math.PI));
    return Math.atan((2 * AXLES * Math.sin(angle)) / far);
  }

  meetWalls(streets) {
    const h = rad(this.heading);
    const [fx, fy] = [Math.sin(h), Math.cos(h)];
    let [px, py, twist] = [0, 0, 0];
    for (const at of ROUND) {
      const [cx, cy] = [this.x + fx * at, this.y + fy * at];
      // Where the map draws a street narrower than a bus, or through an arch, the bus still fits.
      if (streets.inMiddle(cx, cy, 2)) continue;
      let deepest = null;
      streets.near('walls', cx, cy, RADIUS, (p) => { if (p.d > 1e-6 && (!deepest || p.d < deepest.d)) deepest = p; });
      if (!deepest) continue;
      const push = (RADIUS - deepest.d) / deepest.d;
      const [dx, dy] = [(cx - deepest.x) * push, (cy - deepest.y) * push];
      px += dx; py += dy;
      twist += (at * (dx * fy - dy * fx)) / (4.7 * 4.7 * 2);
    }
    const size = Math.hypot(px, py);
    if (!size) return;
    this.x += px; this.y += py;
    this.heading = (this.heading + (twist * 180) / Math.PI + 360) % 360;
    const against = (-(px * fx + py * fy) / size) * Math.sign(this.speed);
    if (against > 0.6) { if (Math.abs(this.speed) > 2) this.hits++; this.speed = 0; }
    else if (against > 0) this.speed *= 1 - against * 0.1;
  }

  /** Whether the front, middle or back hangs over water, away from any street: bridges are streets. */
  wet(streets, { x, y, heading } = this) {
    const h = rad(heading);
    return ROUND.some((at) => {
      const [cx, cy] = [x + Math.sin(h) * at, y + Math.cos(h) * at];
      return streets.inWater(cx, cy) && !((streets.onStreet(cx, cy) ?? 9) < 1.5);
    });
  }

  /** Puts the bus back in the middle of the nearest street. @returns {boolean} whether there is one */
  toStreet(streets) {
    for (const reach of [15, 60, 250]) {
      const found = streets.along(this.x, this.y, this.heading, reach);
      if (!found) continue;
      Object.assign(this, { x: found.x, y: found.y, heading: found.heading, speed: 0, wheel: 0, held: 0, plan: null });
      return true;
    }
    return false;
  }
}
