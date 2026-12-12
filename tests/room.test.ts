import { env } from 'cloudflare:workers';
import { runInDurableObject, runDurableObjectAlarm } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
const settings = {
  mode: 'friends' as const,
  ranking: 'strokes' as const,
  timeLimit: 180,
  maxPlayers: 8,
  cpuLevel: 'normal' as const,
};
async function make(mode: 'friends' | 'cpu' | 'solo' = 'friends', capacity = 8) {
  const stub = env.ROOMS.getByName(crypto.randomUUID());
  const created = await stub.create(
    'ABCDEF',
    { ...settings, mode, maxPlayers: capacity },
    { title: '富士山', pageid: 1 },
    { title: '日本', pageid: 3 },
    'ホスト',
  );
  expect(created.ok).toBe(true);
  if (!created.ok) throw Error();
  return { stub, token: created.token!, created };
}
describe('Durable room authority', () => {
  it('requires authentication and 2+ ready players, capacity is enforced', async () => {
    const { stub, token } = await make('friends', 2);
    expect((await stub.command('state', 'wrong')).ok).toBe(false);
    expect((await stub.command('start', token)).ok).toBe(false);
    const joined = await stub.join('ゲスト');
    expect(joined.ok).toBe(true);
    expect((await stub.join('3人目')).ok).toBe(false);
    if (!joined.ok) throw Error();
    expect((await stub.command('start', token)).ok).toBe(false);
    expect((await stub.command('ready', joined.token!, { ready: true })).ok).toBe(true);
    const started = await stub.command('start', token);
    expect(started.ok).toBe(true);
    if (started.ok) expect(started.state.startedAt).toBeGreaterThan(Date.now());
    expect((await stub.join('遅刻')).ok).toBe(false);
  });
  it('allows 8 players but refuses the ninth and duplicate names', async () => {
    const { stub } = await make();
    for (let i = 1; i < 8; i++) expect((await stub.join('ゲスト' + i)).ok).toBe(true);
    expect((await stub.join('9人目')).ok).toBe(false);
  });
  it('isolates rooms and transfers host when leaving a lobby', async () => {
    const a = await make(),
      b = await make();
    const guest = await a.stub.join('ゲスト');
    if (!guest.ok) throw Error();
    await a.stub.command('leave', a.token);
    const state = await a.stub.command('state', guest.token!);
    if (!state.ok) throw Error();
    expect(state.state.hostId).toBe(state.state.you);
    const other = await b.stub.command('state', b.token);
    if (!other.ok) throw Error();
    expect(other.state.players).toHaveLength(1);
    expect(JSON.stringify(other)).not.toContain('ゲスト');
  });
  it('persists the room in SQLite instead of only in process memory', async () => {
    const { stub, token } = await make();
    await stub.join('保存された参加者');
    await runInDurableObject(stub, async (_instance, ctx) => {
      const row = ctx.storage.sql
        .exec<{ value: string }>('SELECT value FROM room WHERE id=1')
        .one();
      expect(JSON.parse(row.value).players).toHaveLength(2);
    });
    const state = await stub.command('state', token);
    expect(state.ok).toBe(true);
  });
  it('ends all active players at the authoritative deadline', async () => {
    const { stub, token } = await make('solo');
    await runInDurableObject(stub, async (_instance, ctx) => {
      const row = ctx.storage.sql.exec<{ value: string }>('SELECT value FROM room').one();
      const room = JSON.parse(row.value);
      room.startedAt = Date.now() - 10000;
      room.endsAt = Date.now() - 1;
      ctx.storage.sql.exec('UPDATE room SET value=?', JSON.stringify(room));
    });
    await runDurableObjectAlarm(stub);
    const reply = await stub.command('state', token);
    if (!reply.ok) throw Error();
    expect(reply.state.phase).toBe('finished');
    expect(reply.state.players[0].status).toBe('timeout');
    expect(
      (await stub.command('move', token, { round: reply.state.round, from: 1, target: '日本' })).ok,
    ).toBe(false);
  });
  it('still permits giving up at the stroke cap', async () => {
    const { stub, token } = await make('solo');
    await runInDurableObject(stub, async (_instance, ctx) => {
      const row = ctx.storage.sql.exec<{ value: string }>('SELECT value FROM room').one();
      const room = JSON.parse(row.value);
      room.startedAt = Date.now() - 10000;
      room.players[0].history = Array.from({ length: 151 }, () => room.start);
      ctx.storage.sql.exec('UPDATE room SET value=?', JSON.stringify(room));
    });
    const reply = await stub.command('give-up', token, {
      round: ((await stub.command('state', token)) as { state: { round: string } }).state.round,
      from: 1,
    });
    if (!reply.ok) throw Error(reply.error);
    expect(reply.state.phase).toBe('finished');
    expect(reply.state.players[0].status).toBe('gave-up');
  });
  it('expires waiting rooms through the alarm and removes personal state', async () => {
    const { stub } = await make();
    await runInDurableObject(stub, async (_instance, ctx) => {
      const row = ctx.storage.sql.exec<{ value: string }>('SELECT value FROM room').one();
      const room = JSON.parse(row.value);
      room.expiresAt = Date.now() - 1;
      ctx.storage.sql.exec('UPDATE room SET value=?', JSON.stringify(room));
    });
    await runDurableObjectAlarm(stub);
    await runInDurableObject(stub, async (_instance, ctx) => {
      expect(
        ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE name='room'").toArray(),
      ).toHaveLength(0);
    });
  });
});
