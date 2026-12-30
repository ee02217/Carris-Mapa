// The operator's alerts. The first is cut from a real one of 30 December 2026; the others are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Alerts, alertsFor, readAlerts, shortTitle } from '../server/alerts.js';
import { alertsOf, marked, whenWords } from '../web/alerts.js';

const at = (iso) => Date.parse(iso) / 1000;
const evening = at('2026-12-30T18:00:00Z');
const pt = (text) => ({ translation: [{ language: 'pt', text }] });
const race = {
  active_period: [{ start: 1798725600, end: 1798761600 }], cause: 'DEMONSTRATION', effect: 'DETOUR',
  header_text: pt('Amadora | 1003 e 1008: Condicionamentos de trânsito Corrida São Silvestre'), description_text: pt('As linhas 1003 e 1008 não funcionarão.'),
  informed_entity: [{ agency_id: 'LA77N', route_id: '[LA77N]1003_0' }, { agency_id: 'LA77N', route_id: '[LA77N]1003_1' }],
};
const stop = (...lines) => ({ lines: new Map(lines.map((l) => [l, new Set()])) });
const tt = {
  routes: new Map([['[LA77N]1003_0', '1003'], ['[LA77N]1003_1', '1003'], ['[LA77N]1008_0', '1008'], ['[YA15B]3001_0', '3001'], ['[YA15B]3002_0', '3002']]),
  lines: new Map(['1003', '1008', '3001', '3002'].map((l) => [l, {}])), stops: new Map([['S1', stop('3001')]]),
};
const make = (more) => alertsFor(readAlerts([{ ...race, ...more }]), tt, evening);

test('an alert says its lines and hours, also lines that only its title names', () => {
  const [a] = make();
  assert.deepEqual([a.lines, a.from, a.until, a.effect, a.general], [['1003', '1008'], at('2026-12-31T14:00:00Z'), at('2027-01-01T00:00:00Z'), 'DETOUR', false]);
  assert.equal(a.short, 'Amadora: Condicionamentos de trânsito Corrida São Silvestre');
});

test('the line numbers leave the title, but a year stays', () => {
  for (const [long, short] of [
    ['1528 | Alteração de Horário', 'Alteração de Horário'],
    ['Loures | Linha 2729 : Condicionamento | Rua da Madalena', 'Loures: Condicionamento: Rua da Madalena'],
    ['Loures | 2713, 2731 | Condicionamento: Rua Vasco da Gama', 'Loures: Condicionamento: Rua Vasco da Gama'],
    ['Loures | 2539 - Condicionamento', 'Loures: Condicionamento'],
    ['Xira | Montagem - Natal 2026', 'Xira: Montagem - Natal 2026'],
    ['Linha 1003', 'Linha 1003'],
  ]) assert.equal(shortTitle(long), short);
});

test('ended and far away alerts are left out, and open ends count as open', () => {
  const when = (...periods) => make({ active_period: periods }).map((a) => [a.from, a.until]);
  const day = 86400;
  assert.deepEqual(when({ start: evening - day, end: evening - 1 }), []);
  assert.deepEqual(when({ start: evening + 8 * day }), []);
  assert.deepEqual(when({ start: evening - day }), [[evening - day, null]]);
  assert.deepEqual(when({ end: evening + day }), [[null, evening + day]]);
  assert.deepEqual(when(), [[null, null]]);
  // Of several periods, the one now or else the next.
  assert.deepEqual(when({ start: evening + 2 * day, end: evening + 3 * day }, { start: evening - 9, end: evening - 5 }, { start: evening + day, end: evening + day + 60 }), [[evening + day, evening + day + 60]]);
});

test('an alert may be about an area or a stop, and unknown names are dropped', () => {
  const about = (...informed_entity) => make({ header_text: pt('Aviso'), informed_entity }).map((a) => [a.lines, a.stops, a.general]);
  assert.deepEqual(about({ agency_id: 'YA15B' }), [[['3001', '3002'], [], true]]);
  assert.deepEqual(about({ stop_id: 'S1' }), [[['3001'], ['S1'], false]]);
  assert.deepEqual(about({ route_id: '[YA15B]3002_0', stop_id: 'gone' }), [[['3002'], [], false]]);
  assert.deepEqual(about({ route_id: 'gone' }), []);
  assert.deepEqual(about({}), []);
});

test('damaged entries are left out, and a feed that is no list is an error', () => {
  assert.equal(readAlerts([null, 5, {}, { header_text: { translation: 'x' } }, race]).length, 1);
  assert.equal(readAlerts([{ header_text: pt('T'), informed_entity: [null, 3], active_period: 'x' }]).length, 1);
  assert.throws(() => readAlerts({ error: 'x' }));
  assert.ok(readAlerts(Array(900).fill(race)).length <= 500);
});

test('the operator is asked once for everybody, and an earlier answer outlives a failure', async () => {
  let asked = 0;
  let broken = false;
  const alerts = new Alerts(async () => { asked++; if (broken) throw new Error('down'); return [race]; }, { log: { error() {} } });
  assert.equal(alerts.of(tt).known, false);
  await Promise.all([alerts.watch(), alerts.watch(), alerts.watch()]);
  await alerts.watch();
  assert.equal(asked, 1);
  assert.equal(alerts.of(tt).known, true);
  broken = true;
  alerts.next = 0;
  await alerts.watch(); // does not wait
  await alerts.busy;
  assert.deepEqual([asked, alerts.error, alerts.known(), alerts.list.length], [2, 'down', true, 1]);
  await alerts.watch(); // not again at once
  assert.equal(asked, 2);
  assert.equal(alerts.known(Date.now() + 2 * 3600_000), false);
});

test('a card shows what is in force first, and later ones only so far ahead', () => {
  const a = (id, more) => ({ id, from: evening - 100, until: null, lines: ['1'], stops: [], effect: 'DETOUR', general: false, ...more });
  const all = [a('later', { from: evening + 7200 }), a('general', { general: true }), a('times', { effect: 'MODIFIED_SERVICE' }), a('detour'), a('other', { lines: ['2'] }), a('stop', { effect: 'SIGNIFICANT_DELAYS', stops: ['S'] }), a('ended', { until: evening - 1 })];
  const ids = (...x) => alertsOf(all, ['1'], evening, ...x).map((y) => y.id);
  assert.deepEqual(ids(), ['detour', 'stop', 'times', 'general']);
  assert.deepEqual(ids(7200, 'S'), ['stop', 'detour', 'times', 'general', 'later']);
  // Of a ride two hours from now: what is in force then.
  assert.ok(ids(600, null, evening + 7000).includes('later'));
  assert.ok(!alertsOf([a('soon over', { until: evening + 60 })], ['1'], evening, 600, null, evening + 7000).length);
});

test('one that has not begun says so, with the hour while it is near', () => {
  const s = { alertOn: 'ON', alertToday: (h) => `TODAY ${h}`, alertStarts: (d, h) => `STARTS ${d} ${h}`, until: (h) => `until ${h}`, alertEnd: (d, h) => `until ${d} ${h}`, alertUntil: (d) => `until ${d}` };
  const [a] = make();
  const say = (alert, time) => whenWords(alert, at(time), s, 'en-GB');
  assert.equal(say(a, '2026-12-30T18:00:00Z'), 'STARTS 31 December 14:00, until 1 January 00:00');
  assert.equal(say(a, '2026-12-31T09:00:00Z'), 'TODAY 14:00, until 1 January 00:00');
  assert.equal(say(a, '2026-12-31T15:00:00Z'), 'ON until 1 January 00:00');
  assert.equal(say({ from: null, until: at('2027-01-03T23:59:59Z') }, '2026-12-30T18:00:00Z'), 'ON until 3 January');
  assert.equal(say({ from: null, until: at('2028-04-10T17:00:00Z') }, '2026-12-30T18:00:00Z'), 'ON until 10 April 2028');
  assert.equal(say({ from: null, until: null }, '2026-12-30T18:00:00Z'), 'ON');
});

test('the numbers of the open line are marked in a long text, and nothing is lost', () => {
  const text = 'As linhas 1003, 1008 e 10030.';
  assert.deepEqual(marked(text, ['1008']).filter((p) => p.own).map((p) => p.piece), ['1008']);
  assert.equal(marked(text, ['1008']).map((p) => p.piece).join(''), text);
});
