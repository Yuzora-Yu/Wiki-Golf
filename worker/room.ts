import { DurableObject } from 'cloudflare:workers';
import {
  GameError,
  CPU_INTERVAL,
  applyMove,
  assertTurn,
  cleanName,
  cleanTitle,
  expire,
  finishIfDone,
  view,
  type Room,
  type PageRef,
  type Settings,
  type Snapshot,
} from '../shared/game';
import { article } from './wiki';
import { chooseCpuLink } from './cpu';
type Reply =
  { ok: true; state: Snapshot; token?: string } | { ok: false; error: string; status: number };
const TTL = 24 * 60 * 60 * 1000;
function sameToken(a: string, b: string) {
  if (a.length !== 36 || b.length !== 36) return false;
  let v = 0;
  for (let i = 0; i < 36; i++) v |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return v === 0;
}
export class GolfRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL)',
    );
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  private read(): Room {
    if (
      !this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE name='room'").toArray()
        .length
    )
      throw new GameError('このルームの有効期限が切れました。', 410);
    const row = this.ctx.storage.sql
      .exec<{ value: string }>('SELECT value FROM room WHERE id=1')
      .toArray()[0];
    if (!row) throw new GameError('ルームが見つかりません。コードを確認してください。', 404);
    const room = JSON.parse(row.value) as Room;
    room.version ??= 0;
    if (room.expiresAt < Date.now()) throw new GameError('このルームの有効期限が切れました。', 410);
    expire(room, Date.now());
    return room;
  }
  private save(room: Room) {
    room.version += 1;
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO room(id,value) VALUES(1,?)',
      JSON.stringify(room),
    );
  }
  private auth(room: Room, token: string) {
    const p = room.players.find((p) => sameToken(p.token, token));
    if (!p) throw new GameError('参加情報が見つかりません。ルームへ入り直してください。', 401);
    return p;
  }
  private broadcast(room: Room) {
    for (const ws of this.ctx.getWebSockets()) {
      const id = (ws.deserializeAttachment() as { id: string }).id;
      try {
        ws.send(JSON.stringify({ type: 'state', state: view(room, id) }));
      } catch {
        ws.close(1011, 'reconnect');
      }
    }
  }
  private async schedule(room: Room) {
    const now = Date.now();
    const times = [room.expiresAt];
    if (room.phase === 'playing') {
      if (room.endsAt !== null) times.push(room.endsAt);
      if (room.cpuNextAt !== null) times.push(room.cpuNextAt);
    }
    await this.ctx.storage.setAlarm(Math.max(now + 100, Math.min(...times)));
  }
  async create(
    code: string,
    settings: Settings,
    start: PageRef,
    goal: PageRef,
    name: string,
  ): Promise<Reply> {
    try {
      if (this.ctx.storage.sql.exec('SELECT id FROM room').toArray().length)
        throw new GameError('ルーム番号が重複しました。もう一度作成してください。', 409);
      const now = Date.now(),
        id = crypto.randomUUID(),
        token = crypto.randomUUID();
      const room: Room = {
        version: 0,
        code,
        round: crypto.randomUUID(),
        hostId: id,
        settings,
        start,
        goal,
        players: [
          {
            id,
            token,
            name: cleanName(name),
            bot: false,
            ready: true,
            status: 'playing',
            history: [start],
            finishedAt: null,
            lastMoveAt: 0,
          },
        ],
        phase: 'lobby',
        startedAt: null,
        endsAt: null,
        cpuNextAt: null,
        createdAt: now,
        expiresAt: now + TTL,
      };
      if (settings.mode === 'cpu')
        room.players.push({
          id: 'cpu',
          token: crypto.randomUUID(),
          name: 'CPU',
          bot: true,
          ready: true,
          status: 'playing',
          history: [start],
          finishedAt: null,
          lastMoveAt: 0,
        });
      if (settings.mode !== 'friends') {
        room.phase = 'playing';
        room.startedAt = now + 3000;
        room.endsAt = settings.timeLimit ? room.startedAt + settings.timeLimit * 1000 : null;
        room.cpuNextAt =
          settings.mode === 'cpu' ? room.startedAt + CPU_INTERVAL[settings.cpuLevel] : null;
      }
      this.save(room);
      await this.schedule(room);
      return { ok: true, state: view(room, id), token };
    } catch (e) {
      return this.failure(e);
    }
  }
  private failure(error: unknown): Reply {
    if (error instanceof GameError)
      return { ok: false, error: error.message, status: error.status };
    console.error(
      JSON.stringify({
        event: 'room_error',
        message: error instanceof Error ? error.message : 'unknown',
      }),
    );
    return { ok: false, error: '接続に失敗しました。少し待ってからお試しください。', status: 503 };
  }
  async join(name: string): Promise<Reply> {
    try {
      const room = this.read();
      if (room.phase !== 'lobby' || room.settings.mode !== 'friends')
        throw new GameError('このルームは参加を締め切りました。', 409);
      if (room.players.length >= room.settings.maxPlayers)
        throw new GameError('ルームが満員です。', 409);
      name = cleanName(name);
      if (room.players.some((p) => p.name === name))
        throw new GameError('同じ名前の参加者がいます。別の名前にしてください。');
      const id = crypto.randomUUID(),
        token = crypto.randomUUID();
      room.players.push({
        id,
        token,
        name,
        bot: false,
        ready: false,
        status: 'playing',
        history: [room.start],
        finishedAt: null,
        lastMoveAt: 0,
      });
      this.save(room);
      this.broadcast(room);
      return { ok: true, state: view(room, id), token };
    } catch (e) {
      return this.failure(e);
    }
  }
  async command(action: string, token: string, body: Record<string, unknown> = {}): Promise<Reply> {
    try {
      let room = this.read();
      let player = this.auth(room, token);
      const now = Date.now();
      if (action === 'move') {
        const round = String(body.round),
          from = Number(body.from),
          target = cleanTitle(body.target);
        assertTurn(room, player, round, from, now);
        if (player.history.length >= 151)
          throw new GameError('150打に達しました。ギブアップでこのラウンドを終了できます。');
        if (now - player.lastMoveAt < 350) throw new GameError('記事の表示をお待ちください。', 429);
        const source = await article(player.history.at(-1)!.title);
        if (!source.links.includes(target))
          throw new GameError('現在の記事内のリンクから選んでください。', 403);
        const destination = await article(target);
        // Re-read after network I/O: simultaneous clicks cannot spend the same stroke twice.
        room = this.read();
        player = this.auth(room, token);
        assertTurn(room, player, round, from, Date.now());
        applyMove(room, player, destination, Date.now());
      } else if (action === 'ready') {
        if (room.phase !== 'lobby') throw new GameError('ラウンドが始まっています。', 409);
        player.ready = body.ready === true;
      } else if (action === 'start') {
        if (player.id !== room.hostId) throw new GameError('ホストだけが開始できます。', 403);
        if (room.phase !== 'lobby') throw new GameError('ラウンドは開始済みです。', 409);
        if (
          room.settings.mode === 'friends' &&
          (room.players.length < 2 || room.players.some((p) => !p.ready))
        )
          throw new GameError('2人以上の参加と、全員の準備完了をお待ちください。', 409);
        room.phase = 'playing';
        room.startedAt = now + 3000;
        room.endsAt = room.settings.timeLimit
          ? room.startedAt + room.settings.timeLimit * 1000
          : null;
        room.cpuNextAt =
          room.settings.mode === 'cpu'
            ? room.startedAt + CPU_INTERVAL[room.settings.cpuLevel]
            : null;
      } else if (action === 'give-up') {
        assertTurn(room, player, String(body.round), Number(body.from), now);
        player.status = 'gave-up';
        finishIfDone(room);
      } else if (action === 'leave') {
        if (room.phase === 'lobby') {
          room.players = room.players.filter((p) => p.id !== player.id);
          if (room.hostId === player.id) room.hostId = room.players.find((p) => !p.bot)?.id ?? '';
        } else {
          player.status = player.status === 'playing' ? 'gave-up' : player.status;
          finishIfDone(room);
        }
      } else if (action !== 'state') throw new GameError('操作が見つかりません。', 404);
      this.save(room);
      this.broadcast(room);
      await this.schedule(room);
      return { ok: true, state: view(room, player.id) };
    } catch (e) {
      return this.failure(e);
    }
  }
  async fetch(request: Request): Promise<Response> {
    try {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        return new Response('WebSocket required', { status: 426 });
      const protocols =
        request.headers
          .get('Sec-WebSocket-Protocol')
          ?.split(',')
          .map((s) => s.trim()) ?? [];
      const token = protocols.find((s) => s.startsWith('token.'))?.slice(6) ?? '';
      const room = this.read(),
        player = this.auth(room, token);
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({ id: player.id });
      pair[1].send(JSON.stringify({ type: 'state', state: view(room, player.id) }));
      return new Response(null, {
        status: 101,
        webSocket: pair[0],
        headers: { 'Sec-WebSocket-Protocol': 'wiki-golf' },
      });
    } catch (e) {
      const r = this.failure(e);
      return Response.json(r, { status: r.ok ? 200 : r.status });
    }
  }
  async webSocketMessage(ws: WebSocket) {
    ws.close(1008, 'Use the game controls');
  }
  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    // A browser may disconnect without a close frame (1006 cannot be sent on the wire).
    ws.close(code === 1005 || code === 1006 || code === 1015 ? 1000 : code, reason);
  }
  async alarm() {
    let room: Room;
    try {
      room = this.read();
    } catch {
      await this.ctx.storage.deleteAll();
      for (const ws of this.ctx.getWebSockets()) ws.close(1000, 'Room expired');
      return;
    }
    if (room.phase === 'playing' && room.cpuNextAt !== null && room.cpuNextAt <= Date.now()) {
      const cpu = room.players.find((p) => p.bot)!;
      const from = cpu.history.at(-1)!;
      const round = room.round;
      if (cpu.status === 'playing' && cpu.history.length < 151) {
        try {
          const source = await article(from.title);
          const target = await chooseCpuLink(
            source,
            room.goal.title,
            cpu.history.map((p) => p.title),
            room.settings.cpuLevel,
          );
          const next = target ? await article(target) : null;
          room = this.read();
          const liveCpu = room.players.find((p) => p.bot)!;
          if (
            room.phase === 'playing' &&
            room.round === round &&
            liveCpu.status === 'playing' &&
            liveCpu.history.at(-1)!.pageid === from.pageid
          ) {
            if (next) applyMove(room, liveCpu, next, Date.now());
            else {
              liveCpu.status = 'gave-up';
              finishIfDone(room);
            }
          }
        } catch (e) {
          console.warn(
            JSON.stringify({
              event: 'cpu_retry',
              message: e instanceof Error ? e.message : 'unknown',
            }),
          );
          room = this.read();
        }
      } else if (cpu.status === 'playing') {
        cpu.status = 'gave-up';
        finishIfDone(room);
      }
      const activeCpu = room.players.find((p) => p.bot)?.status === 'playing';
      room.cpuNextAt =
        activeCpu && room.phase === 'playing'
          ? Date.now() + CPU_INTERVAL[room.settings.cpuLevel]
          : null;
    }
    this.save(room);
    this.broadcast(room);
    await this.schedule(room);
  }
}
