import test from 'node:test';
import assert from 'node:assert/strict';
import { atMost, Budget, visitor } from '../server/protect.js';
import { newestTimetable } from '../server/cities.js';

test('a visitor has a budget that refills, and does not use up that of others', () => {
  const b = new Budget({ most: 3, perSecond: 1 });
  assert.deepEqual([1, 2, 3, 4].map(() => b.allows('a', 100)), [true, true, true, false]);
  assert.equal(b.allows('b', 100), true);
  assert.equal(b.allows('a', 101.5), true);
  assert.equal(b.allows('a', 101.5), false);
  b.sent('b', 1_000_000); // large answers cost more
  assert.equal(b.allows('b', 101), false);
  assert.equal(b.allows('b', 120), true);
});

test('the list of visitors does not grow without end', () => {
  const b = new Budget({ most: 2, perSecond: 1, visitors: 10 });
  for (let i = 0; i < 1000; i++) assert.equal(b.allows(`v${i}`, 100), true);
  assert.ok(b.known.size <= 10);
});

test('visitors are told apart by the address Cloudflare gives, and an IPv6 home is one visitor', () => {
  const of = (ip) => visitor({ headers: ip ? { 'cf-connecting-ip': ip } : {} });
  assert.equal(of(undefined), null);
  assert.equal(of('203.0.113.7'), '203.0.113.7');
  assert.equal(of('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2');
  assert.equal(of('2001:0DB8:1:2::9'), of('2001:db8:1:2:ffff::1'));
  assert.equal(of('2001:db8::1'), '2001:db8:0:0');
  assert.notEqual(of('2001:db8:1:3::1'), of('2001:db8:1:2::1'));
});

test('a download that is too large fails instead of filling the disk', async () => {
  assert.equal(await atMost(new Response('12345'), 5).text(), '12345');
  await assert.rejects(atMost(new Response('123456'), 5).text(), /larger than/);
});

test('a Porto timetable is only taken from a secure address', () => {
  const r = (url, created) => ({ url, created, format: 'ZIP' });
  assert.equal(newestTimetable({ result: { resources: [r('https://a/1.zip', '2026-01-01'), r('http://a/2.zip', '2026-02-01')] } }), 'https://a/1.zip');
});
