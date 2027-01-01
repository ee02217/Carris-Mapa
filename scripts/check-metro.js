// Checks the key and secret of the Lisbon metro service, and shows what it says about each line.
// It never shows the key, the secret or the token. With --raw it prints the answers as they came.
import { MetroState, excerpt, troubled } from '../server/metro-state.js';

const state = new MetroState();
if (!state.ready) {
  console.error('METRO_LISBOA_KEY and METRO_LISBOA_SECRET are not both set. See docs/notices.md.');
  process.exit(1);
}
if (process.argv.includes('--raw')) {
  for (const what of ['estadoLinha/todos', 'tempoEspera/Estacao/todos', 'tempoEspera/Estacao/todos']) {
    console.info(`## ${what} ${new Date().toISOString()}`);
    try { console.info(JSON.stringify(await state.ask(what))); } catch (e) { console.info(`failed: ${e.cause?.message ?? e.message}`); }
    await new Promise((r) => setTimeout(r, 12_000)); // the waiting times are renewed about every 10 seconds
  }
  process.exit(0);
}
try {
  const answer = await state.ask('estadoLinha/todos');
  const trouble = troubled(answer);
  console.info('The key works.');
  for (const [line, name] of [['Az', 'azul'], ['Am', 'amarela'], ['Vd', 'verde'], ['Vm', 'vermelha']]) console.info(`  ${name}: ${trouble.get(line) ?? 'normal'}`);
  if (trouble.size) console.info(`As sent: ${JSON.stringify(answer.resposta)}`); // worth keeping: this is not documented
  const { resposta: waits } = await state.ask('tempoEspera/Estacao/todos');
  if (Array.isArray(waits)) console.info(`Platforms that expect a train: ${waits.filter((r) => [r.tempoChegada1, r.tempoChegada2, r.tempoChegada3].some((x) => x !== '--')).length} of ${waits.length}. Newest reading: ${waits.reduce((a, r) => (r.hora > a ? r.hora : a), '')}`);
  else console.info(`Waiting times: none. As sent: ${excerpt({ waits })}`);
} catch (e) {
  console.error(`It does not work: ${e.cause?.message ?? e.message}`);
  if (e.status === 401 || e.status === 400) console.error('The metro does not accept this key and secret.');
  if (e.status === 403) console.error('The key is right, but the account is not subscribed to EstadoServicoML.');
  try {
    const trouble = await state.lookBackup();
    console.error(`The backup, without waiting times, works. Lines with trouble: ${trouble.size ? [...trouble].map(([line, text]) => `${line} (${text})`).join(', ') : 'none'}`);
  } catch (again) { console.error(`The backup does not work either: ${again.cause?.message ?? again.message}`); }
  process.exit(1);
}
