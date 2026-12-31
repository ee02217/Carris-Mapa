// From what IPMA says to what the map draws: how much of the sky is covered, how hard it rains, how thick the fog is.
// Where each cloud is, nobody publishes. So the clouds on the map are an illustration of the kind of sky, not a picture of it.

/** Share of the sky with clouds, by IPMA's number for the kind of weather. The shares are ours: IPMA only gives words. */
const COVER = { 1: 0, 2: 0.22, 3: 0.4, 25: 0.5, 24: 0.45, 5: 0.5, 27: 0.65, 4: 0.85, 16: 0.35, 17: 0.5, 26: 0.4, 22: 0 };
const FOG = { 16: 0.45, 17: 1, 26: 1 };
const RAIN = new Set([6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 19, 20, 21, 23, 28, 29, 30]);
/** Mean mm in an hour that counts as rain. One gauge of several with its smallest step, 0.1, may be only dew. */
const WET = 0.05;

export const rainForecast = (weather) => RAIN.has(weather?.forecast?.type);

/**
 * @param weather { measured, forecast }, each may be null
 * @returns {{ cover, rain, fog, wind: [east, north] in m/s }|null} null when nothing is known. Rain is from 0 to 1.
 */
export function sceneOf(weather) {
  const { measured, forecast } = weather ?? {};
  if (!forecast && measured?.rain == null) return null;
  const fell = measured?.rain;
  const wet = fell != null && fell >= WET;
  // Rain falls on the map only where gauges measured it. A forecast of showers on a dry day only brings the clouds.
  const rain = wet ? Math.min(1, 0.25 + 0.75 * Math.sqrt(Math.min(fell, 8) / 8)) : 0;
  const due = rainForecast(weather);
  const cover = Math.max(COVER[forecast?.type] ?? (due ? 0.7 : 0.3), wet ? 0.7 : 0);
  const speed = (forecast?.wind ?? 10) / 3.6;
  const angle = (Math.max(0, ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].indexOf(forecast?.from ?? 'NW')) * Math.PI) / 4;
  return { cover, rain, fog: FOG[forecast?.type] ?? 0, wind: [-Math.sin(angle) * speed, -Math.cos(angle) * speed] };
}

/** Kinds of weather to look at on any day, with ?weather=rain and so on. */
const wind = [4, -3];
export const EXAMPLES = {
  clear: { cover: 0, rain: 0, fog: 0, wind }, few: { cover: 0.22, rain: 0, fog: 0, wind }, clouds: { cover: 0.45, rain: 0, fog: 0, wind },
  overcast: { cover: 0.85, rain: 0, fog: 0, wind }, rain: { cover: 0.75, rain: 0.5, fog: 0, wind }, heavy: { cover: 0.9, rain: 1, fog: 0, wind: [9, -5] }, fog: { cover: 0.4, rain: 0, fog: 1, wind: [1, -1] },
};
