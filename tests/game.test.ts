import { describe, it, expect } from 'vitest';
import {
  applyMove,
  assertTurn,
  cleanName,
  cleanTitle,
  expire,
  rankPlayers,
  settingsFrom,
  view,
  type Room,
} from '../shared/game';
export function fixture(): Room {
  return {
    version: 0,
    code: 'ABCDEF',
    round: 'round',
    hostId: 'p',
    settings: {
      mode: 'solo',
      ranking: 'strokes',
      timeLimit: 180,
      maxPlayers: 8,
      cpuLevel: 'normal',
    },
    start: { title: 'スタート', pageid: 1 },
    goal: { title: 'ゴール', pageid: 3 },
    players: [
      {
        id: 'p',
        token: 'secret',
        name: '自分',
        bot: false,
        ready: true,
        status: 'playing',
        history: [{ title: 'スタート', pageid: 1 }],
        finishedAt: null,
        lastMoveAt: 0,
      },
    ],
    phase: 'playing',
    startedAt: 1000,
    endsAt: 181000,
    cpuNextAt: null,
    createdAt: 0,
    expiresAt: 99999999,
  };
}
describe('Wikipedia link golf rules', () => {
  it('stores only page references when a full Wikipedia article is used as a destination', () => {
    const r = fixture(),
      p = r.players[0];
    const fullArticle = {
      title: '途中',
      pageid: 2,
      html: 'large article text',
      links: ['ゴール'],
      revision: 99,
      source: 'https://ja.wikipedia.org/',
    };
    applyMove(r, p, fullArticle, 2000);
    expect(p.history.at(-1)).toEqual({ title: '途中', pageid: 2 });
    expect(JSON.stringify(r)).not.toContain('large article text');
  });
  it('accepts normalized Japanese titles but refuses fragments, markup and empty input', () => {
    expect(cleanTitle(' 富士山_登山 ')).toBe('富士山 登山');
    for (const v of ['', '#section', '<script>', '[日本]', 'a'.repeat(181), null])
      expect(() => cleanTitle(v)).toThrow();
  });
  it('validates all room settings and 2–8 capacity', () => {
    const settings = fixture().settings;
    expect(settingsFrom(settings)).toEqual(settings);
    for (const maxPlayers of [0, 1, 9, 2.5])
      expect(() => settingsFrom({ ...settings, maxPlayers })).toThrow();
    expect(() => settingsFrom({ ...settings, timeLimit: -10 })).toThrow();
    expect(() => cleanName('<img>')).toThrow();
    expect(() => cleanName('a'.repeat(17))).toThrow();
  });
  it('counts only actual article changes and recognizes goal by page ID', () => {
    const r = fixture(),
      p = r.players[0];
    applyMove(r, p, { title: '途中', pageid: 2 }, 2000);
    expect(p.history).toHaveLength(2);
    expect(() => applyMove(r, p, { title: '別名', pageid: 2 }, 2500)).toThrow();
    applyMove(r, p, { title: 'ゴールの正規名', pageid: 3 }, 3000);
    expect(p.status).toBe('finished');
    expect(r.phase).toBe('finished');
    expect(p.finishedAt).toBe(3000);
  });
  it('rejects movement before countdown, stale page and stale round', () => {
    const r = fixture(),
      p = r.players[0];
    expect(() => assertTurn(r, p, 'round', 1, 999)).toThrow();
    expect(() => assertTurn(r, p, 'old', 1, 2000)).toThrow();
    expect(() => assertTurn(r, p, 'round', 2, 2000)).toThrow();
    expect(() => assertTurn(r, p, 'round', 1, 2000)).not.toThrow();
  });
  it('enforces timeout at the server timestamp and supports unlimited rounds', () => {
    const r = fixture();
    expire(r, 181000);
    expect(r.phase).toBe('finished');
    expect(r.players[0].status).toBe('timeout');
    const unlimited = fixture();
    unlimited.endsAt = null;
    expire(unlimited, 1e9);
    expect(unlimited.phase).toBe('playing');
  });
  it('does not disclose private tokens or opponents routes during play', () => {
    const r = fixture();
    r.players.push({
      ...r.players[0],
      id: 'other',
      token: 'another-secret',
      history: [{ title: '秘密の途中', pageid: 9 }],
    });
    const v = view(r, 'p', 2000);
    expect(JSON.stringify(v)).not.toContain('another-secret');
    expect(JSON.stringify(v)).not.toContain('秘密の途中');
    expect(v.players[1].history).toBeUndefined();
    r.phase = 'finished';
    expect(view(r, 'p').players[1].history?.[0].title).toBe('秘密の途中');
  });
  it('scores finishers before DNF, sorts by requested criterion, and preserves ties', () => {
    const rows = [
      {
        id: 'a',
        name: 'A',
        bot: false,
        ready: true,
        status: 'finished' as const,
        strokes: 2,
        elapsed: 20000,
      },
      {
        id: 'b',
        name: 'B',
        bot: false,
        ready: true,
        status: 'finished' as const,
        strokes: 3,
        elapsed: 10000,
      },
      {
        id: 'c',
        name: 'C',
        bot: false,
        ready: true,
        status: 'gave-up' as const,
        strokes: 0,
        elapsed: null,
      },
    ];
    expect(rankPlayers(rows, 'strokes').map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(rankPlayers(rows, 'time').map((p) => p.id)).toEqual(['b', 'a', 'c']);
  });
});
