export type Mode = 'solo' | 'cpu' | 'friends';
export type Ranking = 'strokes' | 'time';
export type CpuLevel = 'easy' | 'normal' | 'hard';
export interface PageRef {
  title: string;
  pageid: number;
}
export interface Article extends PageRef {
  revision: number;
  html: string;
  links: string[];
  source: string;
}
export interface Settings {
  mode: Mode;
  ranking: Ranking;
  timeLimit: number;
  maxPlayers: number;
  cpuLevel: CpuLevel;
}
export interface Player {
  id: string;
  token: string;
  name: string;
  bot: boolean;
  ready: boolean;
  status: 'playing' | 'finished' | 'gave-up' | 'timeout';
  history: PageRef[];
  finishedAt: number | null;
  lastMoveAt: number;
}
export interface Room {
  version: number;
  code: string;
  round: string;
  hostId: string;
  settings: Settings;
  start: PageRef;
  goal: PageRef;
  players: Player[];
  phase: 'lobby' | 'playing' | 'finished';
  startedAt: number | null;
  endsAt: number | null;
  cpuNextAt: number | null;
  createdAt: number;
  expiresAt: number;
}
export interface PublicPlayer {
  id: string;
  name: string;
  bot: boolean;
  ready: boolean;
  status: Player['status'];
  strokes: number;
  elapsed: number | null;
  history?: PageRef[];
  current?: PageRef;
}
export interface Snapshot extends Omit<Room, 'players' | 'cpuNextAt'> {
  players: PublicPlayer[];
  you: string;
  now: number;
}
export class GameError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = 'GameError';
  }
}
export const CPU_INTERVAL: Record<CpuLevel, number> = { easy: 18000, normal: 11000, hard: 6500 };
export function cleanTitle(value: unknown): string {
  if (typeof value !== 'string') throw new GameError('記事名を入力してください。');
  const title = value.replaceAll('_', ' ').trim().normalize('NFC');
  if (!title || title.length > 180 || /[\u0000-\u001f<>\[\]{}|#]/u.test(title))
    throw new GameError('記事名を確認してください。');
  return title;
}
export function cleanName(value: unknown): string {
  if (typeof value !== 'string') throw new GameError('プレイヤー名を入力してください。');
  const name = value.trim().normalize('NFC');
  if (!name || [...name].length > 16 || /[<>\u0000-\u001f]/u.test(name))
    throw new GameError('名前は1～16文字で入力してください。');
  return name;
}
export function settingsFrom(value: unknown): Settings {
  const v = value as Partial<Settings> | null;
  if (!v || !['solo', 'cpu', 'friends'].includes(v.mode ?? ''))
    throw new GameError('遊び方を選んでください。');
  if (
    !['strokes', 'time'].includes(v.ranking ?? '') ||
    ![0, 180, 300, 600, 900].includes(v.timeLimit ?? -1) ||
    !Number.isInteger(v.maxPlayers) ||
    v.maxPlayers! < 2 ||
    v.maxPlayers! > 8 ||
    !['easy', 'normal', 'hard'].includes(v.cpuLevel ?? '')
  )
    throw new GameError('対戦設定を確認してください。');
  return {
    mode: v.mode!,
    ranking: v.ranking!,
    timeLimit: v.timeLimit!,
    maxPlayers: v.maxPlayers!,
    cpuLevel: v.cpuLevel!,
  };
}
export function view(room: Room, you: string, now = Date.now()): Snapshot {
  const { players, cpuNextAt: _, ...publicRoom } = room;
  return {
    ...publicRoom,
    you,
    now,
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      bot: p.bot,
      ready: p.ready,
      status: p.status,
      strokes: Math.max(0, p.history.length - 1),
      elapsed:
        p.finishedAt !== null && room.startedAt !== null ? p.finishedAt - room.startedAt : null,
      ...(p.id === you || room.phase === 'finished'
        ? { history: p.history, current: p.history.at(-1) }
        : {}),
    })),
  };
}
export function rankPlayers(players: PublicPlayer[], ranking: Ranking): PublicPlayer[] {
  return [...players].sort(
    (a, b) =>
      Number(b.status === 'finished') - Number(a.status === 'finished') ||
      (ranking === 'strokes'
        ? a.strokes - b.strokes || (a.elapsed ?? Infinity) - (b.elapsed ?? Infinity)
        : (a.elapsed ?? Infinity) - (b.elapsed ?? Infinity) || a.strokes - b.strokes) ||
      a.name.localeCompare(b.name, 'ja'),
  );
}
export function expire(room: Room, now: number): void {
  if (room.phase === 'playing' && room.endsAt !== null && now >= room.endsAt) {
    for (const p of room.players) if (p.status === 'playing') p.status = 'timeout';
    room.phase = 'finished';
    room.cpuNextAt = null;
  }
}
export function finishIfDone(room: Room): void {
  if (room.phase === 'playing' && room.players.every((p) => p.status !== 'playing')) {
    room.phase = 'finished';
    room.cpuNextAt = null;
  }
}
export function assertTurn(room: Room, p: Player, round: string, from: number, now: number): void {
  if (room.phase !== 'playing' || room.startedAt === null || now < room.startedAt)
    throw new GameError('スタートをお待ちください。', 409);
  if (p.status !== 'playing') throw new GameError('このラウンドは終了しています。', 409);
  if (round !== room.round || p.history.at(-1)?.pageid !== from)
    throw new GameError('進行が更新されました。現在の記事から選び直してください。', 409);
}
export function applyMove(room: Room, p: Player, target: PageRef, now: number): void {
  if (target.pageid === p.history.at(-1)?.pageid)
    throw new GameError('同じ記事へのリンクです。打数は増えません。');
  // Article responses also contain HTML and thousands of links. Persist the reference only.
  p.history.push({ title: target.title, pageid: target.pageid });
  p.lastMoveAt = now;
  if (target.pageid === room.goal.pageid) {
    p.status = 'finished';
    p.finishedAt = now;
  }
  finishIfDone(room);
}
