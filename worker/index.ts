import { GameError, cleanName, settingsFrom } from '../shared/game';
import { article, randomPair, resolve, search } from './wiki';
export { GolfRoom } from './room';
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
async function body(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('Content-Type')?.includes('application/json'))
    throw new GameError('JSON形式で送信してください。', 415);
  const reader = request.body?.getReader();
  if (!reader) throw new GameError('入力を確認してください。');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 4096) {
      await reader.cancel();
      throw new GameError('リクエストが大きすぎます。', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new GameError('入力を確認してください。');
  }
}
const handler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      const prefix = url.pathname.indexOf('/api/');
      if (prefix < 0) {
        if (url.pathname === '/games/wiki-golf')
          return Response.redirect(url.origin + '/games/wiki-golf/' + url.search, 308);
        if (url.pathname.startsWith('/games/wiki-golf/')) {
          url.pathname = url.pathname.slice('/games/wiki-golf'.length);
          return env.ASSETS.fetch(new Request(url, request));
        }
        return env.ASSETS.fetch(request);
      }
      const route = url.pathname.slice(prefix + 4);
      if (!['GET', 'POST'].includes(request.method))
        return json({ error: 'Method not allowed' }, 405);
      if (route === '/wiki/search' && request.method === 'GET')
        return json({ titles: await search(url.searchParams.get('q') ?? '') });
      if (route === '/wiki/random' && request.method === 'GET') return json(await randomPair());
      if (route === '/wiki/article' && request.method === 'GET')
        return json(await article(url.searchParams.get('title')));
      if (route === '/rooms' && request.method === 'POST') {
        const data = await body(request),
          settings = settingsFrom(data.settings),
          name = cleanName(data.name);
        const start = await resolve(data.start);
        const goal = await resolve(data.goal);
        if (start.pageid === goal.pageid)
          throw new GameError('スタートとゴールは違う記事を選んでください。');
        if (!(await article(start.title)).links.length)
          throw new GameError(
            'スタートの記事に移動できるリンクがありません。別の記事を選んでください。',
          );
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bytes = crypto.getRandomValues(new Uint8Array(6));
        const code = [...bytes].map((b) => chars[b % chars.length]).join('');
        const result = await env.ROOMS.getByName(code).create(code, settings, start, goal, name);
        return json(result, result.ok ? 201 : result.status);
      }
      const match = route.match(
        /^\/rooms\/([A-HJ-NP-Z2-9]{6})(?:\/(join|state|ready|start|move|give-up|leave|socket))?$/,
      );
      if (match) {
        const [, code, action = 'state'] = match;
        const stub = env.ROOMS.getByName(code);
        if (action === 'socket' && request.method === 'GET') return stub.fetch(request);
        if (action === 'join' && request.method === 'POST') {
          const data = await body(request);
          const r = await stub.join(cleanName(data.name));
          return json(r, r.ok ? 200 : r.status);
        }
        if (action === 'state' && request.method !== 'GET')
          throw new GameError('Method not allowed', 405);
        if (action !== 'state' && request.method !== 'POST')
          throw new GameError('Method not allowed', 405);
        const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
        const r = await stub.command(
          action,
          token,
          request.method === 'POST' ? await body(request) : {},
        );
        return json(r, r.ok ? 200 : r.status);
      }
      return json({ error: 'ページが見つかりません。' }, 404);
    } catch (e) {
      if (e instanceof GameError) return json({ error: e.message }, e.status);
      console.error(
        JSON.stringify({
          event: 'request_failed',
          message: e instanceof Error ? e.message : 'unknown',
        }),
      );
      return json({ error: '接続できませんでした。少し待ってからお試しください。' }, 503);
    }
  },
} satisfies ExportedHandler<Env>;

const PAGES_ORIGIN = 'https://yuzora-yu.github.io';
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.includes('/api/')) return handler.fetch(request, env);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin && origin !== PAGES_ORIGIN)
      return json({ error: 'このサイトから操作してください。' }, 403);
    let response: Response;
    if (request.method === 'OPTIONS') {
      const method = request.headers.get('Access-Control-Request-Method');
      const headers = (request.headers.get('Access-Control-Request-Headers') ?? '')
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean);
      if (
        !origin ||
        !['GET', 'POST'].includes(method ?? '') ||
        headers.some((h) => !['authorization', 'content-type'].includes(h))
      )
        return json({ error: '許可されていないリクエストです。' }, 403);
      response = new Response(null, { status: 204 });
    } else if (url.pathname.endsWith('/api/health') && request.method === 'GET') {
      response = json({ ok: true, service: 'WikiGolf' });
    } else {
      response = await handler.fetch(request, env);
    }
    // WebSocket handshakes use the Origin check above; their response must not be rebuilt.
    if (response.status === 101) return response;
    const result = new Response(response.body, response);
    if (origin === PAGES_ORIGIN) {
      result.headers.set('Access-Control-Allow-Origin', PAGES_ORIGIN);
      result.headers.append('Vary', 'Origin');
      result.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      result.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      result.headers.set('Access-Control-Max-Age', '600');
    }
    return result;
  },
} satisfies ExportedHandler<Env>;
