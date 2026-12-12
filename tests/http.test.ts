import { env } from 'cloudflare:workers';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { it, expect } from 'vitest';
import worker from '../worker/index';
async function call(path: string, init: RequestInit = {}) {
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request('https://golf.test/api/' + path, init), env, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}
it('refuses cross-origin mutations and unsupported HTTP methods', async () => {
  expect(
    (await call('rooms', { method: 'POST', headers: { Origin: 'https://attacker.test' } })).status,
  ).toBe(403);
  expect((await call('rooms', { method: 'DELETE' })).status).toBe(405);
});
it('requires JSON and validates input before any external request', async () => {
  expect((await call('rooms', { method: 'POST', body: 'oops' })).status).toBe(415);
  expect(
    (
      await call('rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{broken',
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call('rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: { mode: 'unknown' } }),
      })
    ).status,
  ).toBe(400);
});
it('does not expose public state without a participant token', async () => {
  const stub = env.ROOMS.getByName('ZZZZZZ');
  await stub.create(
    'ZZZZZZ',
    { mode: 'friends', ranking: 'strokes', timeLimit: 0, maxPlayers: 8, cpuLevel: 'normal' },
    { title: '始点', pageid: 1 },
    { title: '終点', pageid: 2 },
    '秘密',
  );
  expect((await call('rooms/ZZZZZZ/state')).status).toBe(401);
  expect((await call('rooms/not-a-code/state')).status).toBe(404);
});
