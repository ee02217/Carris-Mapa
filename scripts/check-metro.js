// Checks the key and secret of the Lisbon metro service, and shows what it says about each line.
// It never shows the key, the secret or the token.
import { MetroState, troubled } from '../server/metro-state.js';

const state = new MetroState();
if (!state.ready) {
  console.error('METRO_LISBOA_KEY and METRO_LISBOA_SECRET are not both set. See docs/notices.md.');
  process.exit(1);
}
try {
  const answer = await state.ask('estadoLinha/todos');
  const trouble = troubled(answer);
  console.info('The key works.');
  for (const [line, name] of [['Az', 'azul'], ['Am', 'amarela'], ['Vd', 'verde'], ['Vm', 'vermelha']]) console.info(`  ${name}: ${trouble.get(line) ?? 'normal'}`);
  if (trouble.size) console.info(`As sent: ${JSON.stringify(answer.resposta)}`); // worth keeping: this is not documented
} catch (e) {
  console.error(`It does not work: ${e.cause?.message ?? e.message}`);
  if (e.status === 401 || e.status === 400) console.error('The metro does not accept this key and secret.');
  if (e.status === 403) console.error('The key is right, but the account is not subscribed to EstadoServicoML.');
  process.exit(1);
}
