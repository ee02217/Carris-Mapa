// The weather: reading IPMA's files, and what the map draws from them. Values cut from the real files of 31 December 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, rainForecast, sceneOf } from '../core/weather.js';
import { Weather, readForecast, readMeasured, readWarnings } from '../server/weather.js';

const at = (iso) => Date.parse(iso) / 1000;
const now = at('2026-12-31T11:20:00Z');
const station = (temperatura, precAcumulada) => ({ temperatura, precAcumulada, intensidadeVentoKM: 13.3, idDireccVento: 1 });
const hours = {
  '2026-12-31T09:00': { 1240903: station(9.4, 0.1), 1240546: station(9.1, 0.1), 1210649: null },
  '2026-12-31T10:00': { 1240903: station(9.7, 0.3), 1240546: station(9.4, 0.4), 1210649: null },
};
const porto = ['1240903', '1240546', '1210649'];
const hour = (dataPrev, idTipoTempo, more) => ({ idPeriodo: 1, dataPrev, idTipoTempo, ffVento: '12.6', ddVento: 'N', ...more });
const forecast = [
  { idPeriodo: 24, dataPrev: '2026-12-31T00:00:00', idTipoTempo: 3, ddVento: 'N' },
  hour('2026-12-31T10:00:00', 7), hour('2026-12-31T11:00:00', 7), hour('2026-12-31T12:00:00', 3),
];

test('the newest measured hour counts, as a mean of the stations that measured', () => {
  assert.deepEqual(readMeasured(hours, porto, now), { at: at('2026-12-31T10:00Z'), temperature: 9.6, rain: 0.4 });
  assert.equal(readMeasured({ ...hours, '2026-12-31T11:00': { 1240903: null } }, porto, now).at, at('2026-12-31T10:00Z'));
  // -99 is "not measured", never a temperature or an amount of rain.
  assert.deepEqual(readMeasured({ '2026-12-31T10:00': { 1240903: station(9.7, -99) } }, porto, now), { at: at('2026-12-31T10:00Z'), temperature: 9.7, rain: null });
  assert.equal(readMeasured({ '2026-12-31T10:00': { 1240903: station(-99, -99) } }, porto, now), null);
  assert.throws(() => readMeasured([], porto, now));
});

test('the forecast is the one of this hour, not of the day or of later', () => {
  assert.deepEqual(readForecast(forecast, now), { at: at('2026-12-31T11:00Z'), type: 7, wind: 12.6, from: 'N' });
  assert.equal(readForecast([hour('2026-12-31T11:00:00', -99), hour('x', 3), null], now), null);
  assert.throws(() => readForecast({}, now));
});

test('only warnings of the area that are not green are kept', () => {
  const w = (idAreaAviso, awarenessLevelID) => ({ idAreaAviso, awarenessLevelID, awarenessTypeName: 'Vento', text: ' x ', startTime: '2026-12-31T09:00:00', endTime: '2027-01-01T06:00:00' });
  assert.deepEqual(readWarnings([w('PTO', 'orange'), w('PTO', 'green'), w('LSB', 'red'), { ...w('PTO', 'red'), endTime: null }], 'PTO'),
    [{ kind: 'Vento', level: 'orange', text: 'x', from: at('2026-12-31T09:00Z'), until: at('2027-01-01T06:00Z') }]);
});

test('rain falls on the map only where it was measured', () => {
  const f = { type: 7, wind: 18, from: 'N' };
  assert.ok(sceneOf({ measured: { rain: 0.4 }, forecast: f }).rain > 0.2);
  const dry = sceneOf({ measured: { rain: 0 }, forecast: f });
  assert.deepEqual([dry.rain, dry.cover >= 0.6, rainForecast({ forecast: f })], [0, true, true]);
  assert.equal(sceneOf({ measured: null, forecast: f }).rain, 0);
  // It rains although a clear sky was forecast: then there are clouds.
  assert.ok(sceneOf({ measured: { rain: 2 }, forecast: { type: 1 } }).cover >= 0.6);
  assert.ok(sceneOf({ measured: { rain: 6 }, forecast: f }).rain > sceneOf({ measured: { rain: 0.4 }, forecast: f }).rain);
  assert.equal(sceneOf({ measured: { rain: 90 }, forecast: f }).rain, 1);
});

test('nothing is drawn when nothing is known, and the wind blows from where it comes', () => {
  assert.equal(sceneOf(null), null);
  assert.equal(sceneOf({ measured: null, forecast: null }), null);
  const [east, north] = sceneOf({ measured: null, forecast: { type: 3, wind: 36, from: 'N' } }).wind;
  assert.ok(Math.abs(east) < 1e-9 && Math.abs(north + 10) < 1e-9);
  for (const s of Object.values(EXAMPLES)) assert.ok([s.cover, s.rain, s.fog].every((x) => x >= 0 && x <= 1));
});

test('IPMA is asked once for everybody, one broken file spoils no other, and old data ends', async () => {
  let asked = 0;
  const time = new Date().toISOString().slice(0, 13);
  const source = (value) => async () => { asked++; if (value instanceof Error) throw value; return value; };
  const weather = new Weather({ measured: source({ [`${time}:00`]: hours['2026-12-31T10:00'] }), forecast: source([hour(`${time}:00:00`, 4)]), warnings: source(new Error('down')) },
    { place: { stations: porto, area: 'PTO' }, log: { error() {} } });
  await Promise.all([weather.watch(), weather.watch()]);
  await weather.watch();
  assert.equal(asked, 3);
  const { measured, forecast: sky, warnings } = weather.now();
  assert.deepEqual([measured.temperature, sky.type, warnings], [9.6, 4, null]);
  assert.match(weather.error, /warnings: down/);
  const later = weather.now(Date.now() / 1000 + 5 * 3600);
  assert.deepEqual([later.measured, later.forecast], [null, null]);
});
