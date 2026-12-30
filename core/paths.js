// Which of several paths is this vehicle on? Used when its trip is not in the
// timetable and its line has variants. All are followed at once. Most variants
// share most of their streets, so more than one can fit for a long time.
import { Matcher } from './matcher.js';

const MARGIN = 2; // positions off a path, beyond the best one, that rule it out

export class PathChooser {
  /** @param {{pattern: object, geometry: object}[]} options usual one first */
  constructor(options) {
    this.options = options.map(({ pattern, geometry }) => ({ pattern, matcher: new Matcher(geometry), misses: 0, result: null }));
    this.current = null;
  }

  /** @returns {{pattern, result, fitting}} the choice, its position, and every pattern still possible */
  push(fix) {
    for (const o of this.options) {
      o.result = o.matcher.push(fix);
      if (o.result?.mode === 'raw') o.misses++;
    }
    const fewest = Math.min(...this.options.map((o) => o.misses));
    const fitting = this.options.filter((o) => o.misses < fewest + MARGIN);
    if (!fitting.includes(this.current)) this.current = fitting.find((o) => o.misses === fewest);
    return { pattern: this.current.pattern, result: this.current.result, fitting: fitting.map((o) => o.pattern) };
  }
}
