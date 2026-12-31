import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { MetroState, noArrivals, troubled } from '../server/metro-state.js';

// As the service answered on 30 December 2026, when all was normal.
const normal = { resposta: { amarela: ' Ok', azul: ' Ok', verde: ' Ok', vermelha: ' Ok', tipo_msg_am: '0', tipo_msg_az: '0', tipo_msg_vd: '0', tipo_msg_vm: '0', azul_curta: 'normal', amarela_curta: 'normal', verde_curta: 'normal', vermelha_curta: 'normal' }, codigo: '200' };
const row = (id, ...times) => ({ stop_id: id, cais: 'x', hora: '20261230135816', comboio: '25C', tempoChegada1: times[0], comboio2: '26C', tempoChegada2: times[1], comboio3: '27C', tempoChegada3: times[2], destino: '54', sairServico: 0, UT: 2 });
const none = ['--', '--', '--'];
// These words are made up: how the service puts a stopped line has not been seen yet.
const stopped = { resposta: { ...normal.resposta, verde: ' Circulação interrompida.  Pedimos desculpa ', verde_curta: 'x' } };

const stops = new Map([['RM', ['Vd']], ['IN', ['Vd']], ['AM', ['Vd', 'Vm']], ['OL', ['Vm']]].map(([id, lines]) => [id, { lines: new Map(lines.map((l) => [l, new Set()])) }]));
/** A timetable with a green train under way at any moment. */
function timetable() {
  const pattern = { line: 'Vd', dest: 'x', shape: 's', stops: ['RM', 'IN'], at: [0, 1] };
  const trips = new Map(Array.from({ length: 24 }, (_, h) => [`${h}`, { id: `${h}`, pattern, first: 2 * h, service: 'all' }]));
  const times = Int32Array.from({ length: 48 }, (_, i) => (i >> 1) * 3600 + (i % 2) * 3599);
  return { stops, trips, times, leaves: times, services: new Map([['all', { days: Array(7).fill(true), from: '20200101', to: '20991231', exceptions: new Map() }]]) };
}

test('a normal answer means no trouble, and an odd one is an error, not a stopped line', () => {
  assert.equal(troubled(normal).size, 0);
  assert.deepEqual([...troubled(stopped)], [['Vd', 'Circulação interrompida. Pedimos desculpa']]);
  assert.deepEqual([...troubled({ resposta: { ...normal.resposta, azul_curta: 'perturbada' } })], [['Az', 'perturbada']]);
  for (const odd of [{}, { resposta: 'erro' }, { resposta: {} }]) assert.throws(() => troubled(odd));
});

test('a line has no arrivals only when each platform of its own says so', () => {
  const at = (...rows) => noArrivals({ resposta: rows }, 'Vd', stops);
  assert.equal(at(row('RM', ...none), row('IN', ...none), row('AM', 30, 200, 400), row('OL', 10, 20, 30)), true); // Alameda may be the other line
  assert.equal(at(row('RM', ...none), row('IN', 57, '--', '--')), false);
  assert.equal(at(row('RM', undefined, undefined, undefined)), false);
  assert.equal(at(row('OL', ...none)), false); // nothing about this line
  assert.equal(noArrivals({ resposta: 'erro' }, 'Vd', stops), false);
});

test('trains go only after two looks without arrivals, and all is forgotten when the service fails', async () => {
  let state = normal;
  let waits = [row('RM', 269, 551, 902), row('IN', ...none)];
  let logins = 0;
  let down = false;
  const server = createServer((req, res) => {
    const say = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (down) return say(503, {});
    if (req.url === '/token') { logins++; return say(req.headers.authorization === `Basic ${btoa('key:secret')}` ? 200 : 401, { access_token: `t${logins}`, expires_in: 3600 }); }
    if (req.headers.authorization !== `Bearer t${logins}` || logins === 1) return say(401, {}); // the first token has ended early
    return say(200, req.url.includes('estadoLinha') ? state : { resposta: waits });
  });
  await new Promise((r) => server.listen(0, r));
  try {
    const logged = [];
    const metro = new MetroState({ key: ' key\n', secret: 'secret', base: `http://localhost:${server.address().port}`, log: { info() {}, error: (m) => logged.push(m) } });
    const tt = timetable();
    const now = () => Date.now() / 1000;
    assert.equal(metro.known(), false);
    await metro.look(tt);
    assert.deepEqual([metro.known(), metro.notices(tt), logins], [true, [], 2]);
    state = stopped;
    await metro.look(tt);
    assert.equal(metro.notices(tt)[0].warn, true); // trains are still expected: only what the metro says
    waits = [row('RM', ...none), row('IN', ...none)];
    await metro.look(tt);
    assert.equal(metro.notices(tt)[0].warn, true);
    await metro.look(tt);
    const [n, ...more] = metro.notices(tt);
    assert.deepEqual([n.kind, n.lines, n.warn, n.text, more.length], ['metro', ['Vd'], false, 'Circulação interrompida. Pedimos desculpa', 0]);
    assert.ok(n.until >= now() + 3600);
    // In a strike the metro may call the line normal and still announce no train. One planned train proves nothing, several do.
    state = normal;
    await metro.look(tt);
    assert.deepEqual(metro.notices(tt), []);
    const busy = { ...tt, trips: new Map([...tt.trips].flatMap(([id, trip]) => [0, 1, 2].map((k) => [`${id} ${k}`, { ...trip, id: `${id} ${k}` }]))) };
    const [quiet] = metro.notices(busy);
    assert.deepEqual([quiet.lines, quiet.reason, quiet.warn], [['Vd'], 'quiet', false]);
    state = stopped;
    await metro.look(tt);
    down = true;
    metro.watch(tt);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(logged.length, 1);
    assert.doesNotMatch(logged.join(), /key|secret|Basic|Bearer/);
    assert.equal(metro.notices(tt).length, 1); // one failure changes nothing
    // After five minutes of failures the page has to warn that nobody knows whether trains run.
    const later = now() + 302;
    assert.equal(metro.known(later * 1000), false);
    const [silent, ...others] = metro.notices(tt, later);
    assert.deepEqual([silent.kind, silent.lines, silent.reason, silent.warn, others.length], ['metro', null, 'silent', true, 0]);
    down = false;
    state = normal;
    await metro.look(tt);
    assert.deepEqual([metro.silent(Date.now() + 400_000), metro.notices(tt)], [false, []]);
    // An answer in other words than we know is a failure, and the log shows how it began.
    state = { resposta: 'Serviço encerrado', codigo: '500' };
    await assert.rejects(metro.look(tt), /Serviço encerrado/);
  } finally { server.close(); }
});

test('without a key nothing is asked', () => {
  const metro = new MetroState({ key: '', secret: undefined });
  metro.watch(timetable());
  assert.deepEqual([metro.ready, metro.asked, metro.known()], [false, -Infinity, false]);
});
