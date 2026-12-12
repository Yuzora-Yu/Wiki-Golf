import { GameError, cleanTitle, type Article, type PageRef } from '../shared/game';
const API = 'https://ja.wikipedia.org/w/api.php';
const USER_AGENT = 'YuzoraWikiGolf/0.1 (https://github.com/Yuzora-Yu/Wiki-Golf)';
type WikiPage = {
  title: string;
  pageid: number;
  ns: number;
  missing?: boolean;
  pageprops?: { disambiguation?: string };
};
type WikiResponse = {
  error?: { code: string; info: string };
  parse?: {
    title: string;
    pageid: number;
    revid: number;
    text: string;
    links: { ns: number; title: string; exists?: boolean }[];
  };
  query?: { pages?: WikiPage[]; search?: { title: string }[] };
};
async function boundedJson(response: Response): Promise<WikiResponse> {
  const reader = response.body?.getReader();
  if (!reader) throw new GameError('Wikipediaから記事を取得できませんでした。', 502);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 6_000_000) {
      await reader.cancel();
      throw new GameError(
        'この記事は大きすぎるため表示できません。別のお題を選んでください。',
        413,
      );
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  return JSON.parse(new TextDecoder().decode(all)) as WikiResponse;
}
async function wiki(params: Record<string, string>, ttl = 300): Promise<WikiResponse> {
  const url = new URL(API);
  url.search = new URLSearchParams({
    ...params,
    format: 'json',
    formatversion: '2',
    maxlag: '5',
  }).toString();
  const key = new Request(url.toString());
  const cache = await caches.open('wiki-golf-wikipedia-v1');
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new GameError(
      response.status === 429
        ? 'Wikipediaが混み合っています。少し待ってからお試しください。'
        : 'Wikipediaに接続できませんでした。もう一度お試しください。',
      503,
    );
  const value = await boundedJson(response);
  if (value.error)
    throw new GameError(
      ['missingtitle', 'invalidtitle', 'nosuchpageid'].includes(value.error.code)
        ? 'その記事が見つかりません。記事名を選び直してください。'
        : 'Wikipediaから記事を取得できませんでした。時間をおいてお試しください。',
      value.error.code === 'missingtitle' ? 404 : 503,
    );
  if (ttl > 0)
    await cache.put(
      key,
      Response.json(value, { headers: { 'Cache-Control': `public, max-age=${ttl}` } }),
    );
  return value;
}
export async function resolve(title: unknown): Promise<PageRef> {
  const data = await wiki({
    action: 'query',
    titles: cleanTitle(title),
    redirects: '1',
    prop: 'pageprops',
    ppprop: 'disambiguation',
  });
  const page = data.query?.pages?.[0];
  if (
    !page ||
    page.missing ||
    page.ns !== 0 ||
    page.pageid < 1 ||
    page.pageprops?.disambiguation !== undefined
  )
    throw new GameError(
      '日本語Wikipediaの通常の記事を指定してください。曖昧さ回避ページは使えません。',
    );
  return { title: page.title, pageid: page.pageid };
}
export async function article(title: unknown): Promise<Article> {
  const data = await wiki({
    action: 'parse',
    page: cleanTitle(title),
    prop: 'text|links|revid',
    redirects: '1',
    disableeditsection: '1',
    disablelimitreport: '1',
    disabletoc: '1',
  });
  const p = data.parse;
  if (!p) throw new GameError('記事が見つかりません。', 404);
  return {
    title: p.title,
    pageid: p.pageid,
    revision: p.revid,
    html: p.text,
    links: [...new Set(p.links.filter((l) => l.ns === 0 && l.exists === true).map((l) => l.title))],
    source: `https://ja.wikipedia.org/w/index.php?title=${encodeURIComponent(p.title)}&oldid=${p.revid}`,
  };
}
export async function search(query: string): Promise<string[]> {
  if (query.trim().length < 1) return [];
  const data = await wiki(
    {
      action: 'query',
      list: 'search',
      srsearch: cleanTitle(query),
      srnamespace: '0',
      srlimit: '7',
      srprop: '',
    },
    60,
  );
  return data.query?.search?.map((p) => p.title) ?? [];
}
export async function randomPair(): Promise<{ start: PageRef; goal: PageRef }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const data = await wiki(
      {
        action: 'query',
        generator: 'random',
        grnnamespace: '0',
        grnlimit: '6',
        prop: 'pageprops',
        ppprop: 'disambiguation',
      },
      0,
    );
    const pages =
      data.query?.pages?.filter(
        (p) => p.ns === 0 && p.pageprops?.disambiguation === undefined && p.pageid > 0,
      ) ?? [];
    if (pages.length > 1)
      return {
        start: { title: pages[0].title, pageid: pages[0].pageid },
        goal: { title: pages[1].title, pageid: pages[1].pageid },
      };
  }
  throw new GameError('お題を選べませんでした。もう一度お試しください。', 503);
}
export async function backlinks(title: string): Promise<string[]> {
  const data = await wiki({
    action: 'query',
    titles: title,
    prop: 'linkshere',
    lhnamespace: '0',
    lhlimit: '100',
    lhshow: '!redirect',
  });
  const page = data.query?.pages?.[0] as
    (WikiPage & { linkshere?: { title: string }[] }) | undefined;
  return page?.linkshere?.map((p) => p.title) ?? [];
}
