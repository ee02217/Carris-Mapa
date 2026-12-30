// When the sun is up, from the date and a position alone. Good to about a minute.
const RAD = Math.PI / 180;
const DAY = 86_400_000;
const HORIZON = -0.833; // degrees: the upper edge of the sun, with the bending of its light by the air

/** Height of the sun's centre in degrees. The formula is the Astronomical Almanac's low-precision one. */
export function sunHeight(ms, [lon, lat]) {
  const days = ms / DAY - 10957.5; // since noon UTC on 1 January 2000
  const anomaly = (357.528 + 0.9856003 * days) * RAD;
  const along = (280.46 + 0.9856474 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = (23.439 - 0.0000004 * days) * RAD;
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(along), Math.cos(along));
  const declination = Math.asin(Math.sin(tilt) * Math.sin(along));
  const hour = (280.46061837 + 360.98564736629 * days + lon) * RAD - ascension;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(declination) + Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(hour)) / RAD;
}

export const isNight = (ms, place) => sunHeight(ms, place) < HORIZON;

/** The next sunrise or sunset after `ms`, whichever comes first. */
export function nextTurn(ms, place) {
  const night = isNight(ms, place);
  let from = ms;
  let to = ms;
  do { from = to; to += 600_000; } while (isNight(to, place) === night && to < ms + DAY);
  while (to - from > 1000) {
    const middle = (from + to) / 2;
    if (isNight(middle, place) === night) from = middle; else to = middle;
  }
  return Math.ceil(to);
}

/**
 * Whether the map is dark: as the sun has it, unless the person chose otherwise and
 * no sunrise or sunset has passed since. `choice` is { dark, until } or null. One that would
 * last over a day comes from a wrong clock, and is ignored.
 */
export const isDark = (ms, place, choice) => (choice && ms < choice.until && choice.until - ms < DAY ? choice.dark : isNight(ms, place));
