import './style.css';
import { articleFragment } from './article';
import { rankPlayers, type Article, type Mode, type Settings, type Snapshot } from '../shared/game';
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const app = $('#app');
const base = new URL('.', location.href);
const api =
  import.meta.env.VITE_API_ORIGIN && location.origin === 'https://yuzora-yu.github.io'
    ? new URL('/api/', import.meta.env.VITE_API_ORIGIN).href
    : new URL('api/', base).href;
const escape = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const flag =
  '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M19 38V8l21 7-21 9M8 40h23" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const arrow =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const dice =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
let mode: Mode = 'solo',
  session: { code: string; token: string } | null = null,
  state: Snapshot | null = null,
  loaded: Article | null = null,
  busy = false,
  socket: WebSocket | null = null,
  retries = 0,
  socketTimer: ReturnType<typeof setTimeout> | undefined,
  articleRequest = 0;
let pendingArticle: string | null = null;
let fields = {
  name: localStorage.getItem('wiki-golf-name') ?? 'プレイヤー',
  start: '富士山',
  goal: 'アイスクリーム',
  ranking: 'strokes',
  timeLimit: '300',
  maxPlayers: '8',
  cpuLevel: 'normal',
};
function toast(text: string) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 5000);
}
async function request<T>(path: string, body?: unknown, authenticated = false): Promise<T> {
  const response = await fetch(api + path, {
    signal: AbortSignal.timeout(45000),
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(authenticated && session ? { Authorization: 'Bearer ' + session.token } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok || data.ok === false) throw new Error(data.error ?? '接続できませんでした。');
  return data as T;
}
function button(label: string, action: string, cls = 'primary', extra = '') {
  return `<button class="${cls}" data-action="${action}" ${extra}>${label}</button>`;
}
function header() {
  return `<header class="site-header"><a href="${base.pathname}" class="brand" data-home>${flag}<span>Wiki<span class="brand-light">Golf</span><small>YU-ZORA GAMES</small></span></a><nav><button class="text-button" data-action="rules">遊び方</button><a href="https://yu-zora.com/games/" class="portal-link">GAMES ${arrow}</a></nav></header>`;
}
function footer() {
  return `<footer class="site-footer"><span>WikiGolf · 無料・登録不要</span><div><button class="text-button" data-action="privacy">プライバシー・出典</button><a href="https://github.com/Yuzora-Yu/Wiki-Golf" target="_blank" rel="noopener">GitHub ↗</a></div><small>Wikipediaの非公式ゲームです。</small></footer>`;
}
function readFields() {
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${key}"]`);
    if (el) fields[key] = el.value;
  }
}
function home() {
  app.innerHTML = `${header()}<main class="home-shell"><section class="intro"><p class="eyebrow"><span class="tiny-ball"></span> WIKIPEDIA LINK CHALLENGE</p><h1>そのリンクで、<br>ゴールへ。</h1><p class="intro-copy">Wikipediaの記事から記事へ。<br>リンクだけをたどって、最小打数を目指そう。</p><div class="route-demo"><span>富士山</span><i>···</i><span>アイスクリーム ${flag}</span></div><p class="demo-note">一見つながらない言葉も、どこかでつながっている。</p><div class="intro-meta"><span>1人でも、みんなでも</span><span>PC・スマートフォン対応</span></div></section>
 <section class="setup-card" aria-label="ゲームの設定"><div class="card-heading"><span class="eyebrow">NEW ROUND</span><span class="free-tag">FREE TO PLAY</span></div><div class="mode-tabs" role="tablist" aria-label="遊び方">${(
   [
     ['solo', 'ひとり'],
     ['cpu', 'CPU対戦'],
     ['friends', 'フレンド'],
   ] as [Mode, string][]
 )
   .map(
     ([id, label]) =>
       `<button role="tab" aria-selected="${mode === id}" data-mode="${id}">${label}</button>`,
   )
   .join(
     '',
   )}</div><form id="setup"><label class="field">プレイヤー名<input name="name" maxlength="32" autocomplete="nickname" value="${escape(fields.name)}" required></label><div class="course-heading"><h2>今回のお題</h2>${button(dice + ' ランダム', 'random', 'small-button', 'type="button"')}</div><div class="article-fields"><label class="field"><span class="article-field-label"><i class="start-dot"></i> スタート</span><input name="start" aria-label="スタート記事" value="${escape(fields.start)}" autocomplete="off" list="start-options" required><datalist id="start-options"></datalist></label><span class="course-arrow">${arrow}</span><label class="field"><span class="article-field-label">${flag} ゴール</span><input name="goal" aria-label="ゴール記事" value="${escape(fields.goal)}" autocomplete="off" list="goal-options" required><datalist id="goal-options"></datalist></label></div><p class="field-help">記事名は自由に変更できます。入力すると候補が表示されます。</p><div class="option-grid"><label class="field">制限時間<select name="timeLimit">${[
   ['0', 'なし'],
   ['180', '3分'],
   ['300', '5分'],
   ['600', '10分'],
   ['900', '15分'],
 ]
   .map(
     ([v, t]) => `<option value="${v}" ${fields.timeLimit === v ? 'selected' : ''}>${t}</option>`,
   )
   .join(
     '',
   )}</select></label><label class="field">${mode === 'cpu' ? 'CPUの強さ' : '順位の決め方'}${
   mode === 'cpu'
     ? `<select name="cpuLevel">${[
         ['easy', 'ゆっくり'],
         ['normal', 'ふつう'],
         ['hard', '手ごわい'],
       ]
         .map(
           ([v, t]) =>
             `<option value="${v}" ${fields.cpuLevel === v ? 'selected' : ''}>${t}</option>`,
         )
         .join('')}</select>`
     : `<select name="ranking"><option value="strokes" ${fields.ranking === 'strokes' ? 'selected' : ''}>打数 → タイム</option><option value="time" ${fields.ranking === 'time' ? 'selected' : ''}>タイム → 打数</option></select>`
 }</label>${mode === 'cpu' ? `<label class="field">順位の決め方<select name="ranking"><option value="strokes" ${fields.ranking === 'strokes' ? 'selected' : ''}>打数 → タイム</option><option value="time" ${fields.ranking === 'time' ? 'selected' : ''}>タイム → 打数</option></select></label>` : ''}${mode === 'friends' ? `<label class="field">定員<select name="maxPlayers">${[2, 3, 4, 5, 6, 7, 8].map((v) => `<option ${fields.maxPlayers === String(v) ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label class="field">順位の優先<p class="plain-note">同じお題で同時スタート</p></label>` : ''}</div><button class="primary start-button" type="submit">${mode === 'friends' ? 'ルームをつくる' : 'ラウンドをはじめる'} ${arrow}</button><p class="mode-description">${mode === 'solo' ? '自分のペースで、いちばん短い道を探そう。' : mode === 'cpu' ? 'CPUも記事のリンクを探索して進みます。' : '2～8人で対戦。ルームURLかコードを友だちに送ろう。'}</p></form>${mode === 'friends' ? `<div class="join-section"><span>ルームに参加する</span><form id="join"><input name="code" aria-label="ルームコード" placeholder="6文字のコード" maxlength="6" pattern="[A-Za-z2-9]{6}" required>${button('参加', 'join', 'secondary', 'type="submit"')}</form></div>` : ''}</section>
 <section class="how-strip" aria-label="ルール"><div><span>01</span><p><strong>2つの記事を決める</strong><small>ランダムでも、自分で選んでも。</small></p></div><div><span>02</span><p><strong>記事内のリンクで移動</strong><small>1回の記事移動が「1打」。</small></p></div><div><span>03</span><p><strong>ゴールにたどり着く</strong><small>少ない打数と短い時間に挑戦。</small></p></div></section></main>${footer()}`;
  bindHome();
}
function bindHome() {
  $('#setup').addEventListener('submit', (e) => {
    e.preventDefault();
    void create();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(
    (b) =>
      (b.onclick = () => {
        readFields();
        mode = b.dataset.mode as Mode;
        home();
      }),
  );
  $('#join')?.addEventListener('submit', (e) => {
    e.preventDefault();
    readFields();
    const code = $<HTMLInputElement>('[name=code]').value.toUpperCase().trim();
    void join(code);
  });
  for (const kind of ['start', 'goal']) {
    let timer: ReturnType<typeof setTimeout>;
    const input = $<HTMLInputElement>(`[name=${kind}]`);
    input.oninput = () => {
      clearTimeout(timer);
      const query = input.value;
      timer = setTimeout(async () => {
        try {
          const { titles } = await request<{ titles: string[] }>(
            'wiki/search?q=' + encodeURIComponent(query),
          );
          if (input.value === query)
            $(`#${kind}-options`).innerHTML = titles
              .map((t) => `<option value="${escape(t)}">`)
              .join('');
        } catch {
          /* Typing remains available if suggestions fail. */
        }
      }, 350);
    };
  }
}
async function lock<T>(work: () => Promise<T>) {
  if (busy) return;
  busy = true;
  document.body.classList.add('busy');
  try {
    return await work();
  } catch (e) {
    toast(e instanceof Error ? e.message : 'エラーが発生しました。');
  } finally {
    busy = false;
    document.body.classList.remove('busy');
  }
}
type Reply = { state: Snapshot; token?: string };
async function create() {
  readFields();
  await lock(async () => {
    const settings: Settings = {
      mode,
      ranking: fields.ranking as Settings['ranking'],
      timeLimit: Number(fields.timeLimit),
      maxPlayers: Number(fields.maxPlayers),
      cpuLevel: fields.cpuLevel as Settings['cpuLevel'],
    };
    const result = await request<Reply>('rooms', {
      name: fields.name,
      start: fields.start,
      goal: fields.goal,
      settings,
    });
    remember(result);
  });
}
async function join(code: string) {
  await lock(async () => {
    const result = await request<Reply>('rooms/' + encodeURIComponent(code) + '/join', {
      name: fields.name,
    });
    remember(result);
  });
}
function remember(result: Reply) {
  session = { code: result.state.code, token: result.token! };
  sessionStorage.setItem('wiki-golf-session', JSON.stringify(session));
  localStorage.setItem('wiki-golf-name', fields.name);
  history.replaceState(null, '', base.pathname + '?room=' + session.code);
  loaded = null;
  state = result.state;
  serverOffset = state.now - Date.now();
  renderRoom();
  connect();
}
async function command(action: string, body: Record<string, unknown> = {}) {
  if (!session) return;
  const result = await request<Reply>(`rooms/${session.code}/${action}`, body, true);
  receive(result.state);
}
function receive(next: Snapshot) {
  if (state?.code === next.code && state.version > next.version) return;
  serverOffset = next.now - Date.now();
  if (state?.round !== next.round) loaded = null;
  state = next;
  if (!next.players.some((p) => p.id === next.you)) return;
  renderRoom();
}
function connect() {
  if (!session) return;
  socket?.close();
  clearTimeout(socketTimer);
  const url = new URL(api + `rooms/${session.code}/socket`, location.origin);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(url, ['wiki-golf', 'token.' + session.token]);
  const active = socket;
  socket.onopen = () => {
    retries = 0;
    $('.connection-state')?.classList.remove('offline');
    if ($('.connection-state')) $('.connection-state').textContent = '● 接続中';
  };
  socket.onmessage = (e) => {
    if (e.data === 'pong') return;
    try {
      const message = JSON.parse(e.data);
      if (message.type === 'state') receive(message.state);
    } catch {
      /* Ignore invalid notifications. */
    }
  };
  socket.onclose = () => {
    if (socket !== active || !session) return;
    $('.connection-state')?.classList.add('offline');
    if ($('.connection-state')) $('.connection-state').textContent = '● 再接続中';
    socketTimer = setTimeout(
      () => {
        void command('state').catch((e) => toast(e.message));
        connect();
      },
      Math.min(15000, 1000 * 2 ** Math.min(retries++, 4)),
    );
  };
  socket.onerror = () => active.close();
}
setInterval(() => {
  if (socket?.readyState === WebSocket.OPEN) socket.send('ping');
}, 30000);
function myPlayer() {
  return state!.players.find((p) => p.id === state!.you)!;
}
function clock(ms: number, precise = true) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const text = `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
  return precise
    ? text +
        '.' +
        Math.floor(Math.max(0, ms) % 1000)
          .toString()
          .padStart(3, '0')
    : text;
}
let renderedKey = '';
function renderRoom() {
  if (!state) return;
  const me = myPlayer(),
    current = me.current ?? state.start;
  const key = [state.code, state.round, state.phase, me.status].join(':');
  if (key === renderedKey && document.querySelector('.room-shell')) {
    updateScoreboard();
    if (state.phase === 'playing') void loadArticle(current.title);
    return;
  }
  renderedKey = key;
  app.innerHTML = `${header()}<main class="room-shell"><div class="room-topline"><button class="text-button" data-action="exit">${arrow} トップへ</button><span class="connection-state">● 接続中</span><span class="round-mode">${state.settings.mode === 'solo' ? 'ひとりプレイ' : state.settings.mode === 'cpu' ? 'CPU対戦' : 'フレンド対戦'}</span></div><div class="course-bar"><div><small>START</small><strong>${escape(state.start.title)}</strong></div><span>${arrow}</span><div><small>GOAL</small><strong>${escape(state.goal.title)}</strong></div></div>${state.phase === 'lobby' ? lobby() : state.phase === 'finished' ? results() : playLayout()}</main>${footer()}`;
  if (state.phase === 'playing') void loadArticle(current.title);
  updateScoreboard();
  updateClock();
}
function lobby() {
  const s = state!,
    host = s.you === s.hostId,
    me = myPlayer();
  return `<section class="lobby-card"><p class="eyebrow">WAITING ROOM</p><h1>みんなが揃ったら、スタート。</h1><p class="muted">友だちにルームURL、または6文字のコードを送ってください。</p><div class="room-code"><small>ROOM CODE</small><strong>${s.code}</strong>${button('招待URLをコピー', 'invite', 'secondary')}</div><div class="lobby-settings"><span>${s.settings.ranking === 'strokes' ? '打数優先・同打数はタイム順' : 'タイム優先・同タイムは打数順'}</span><span>制限時間 ${s.settings.timeLimit ? s.settings.timeLimit / 60 + '分' : 'なし'}</span><span>最大${s.settings.maxPlayers}人</span></div><div id="scoreboard"></div><div class="lobby-actions">${button(me.ready ? '準備完了 ✓' : '準備OKにする', 'ready', me.ready ? 'secondary ready' : 'primary')}${host ? button('全員でスタート ' + arrow, 'start', 'primary') : ''}</div><p class="field-help">${host ? '全員が準備完了になると開始できます。' : 'ホストが開始すると、3秒のカウントダウン後に始まります。'}</p></section>`;
}
function playLayout() {
  const me = myPlayer();
  return `<div class="play-grid"><section class="reader-panel"><div class="reader-toolbar"><div class="reader-title"><span class="wiki-mark">W</span><span><small>いま読んでいる記事</small><strong id="article-title">${escape(me.current?.title ?? state!.start.title)}</strong></span></div><div class="reader-stats"><span><b id="stroke-count">${me.strokes}</b> 打</span><span class="game-clock">00:00</span>${button('拡大', 'expand', 'small-button')}</div></div><div class="article-scroll" id="article-scroll"><article id="wiki-body" class="wiki-body"><p class="loading">記事を読み込んでいます…</p></article><div id="article-credit" class="article-credit"></div></div><div class="reader-bottom"><span>記事内の青いリンクで移動 · 戻る操作は使いません</span>${button('ギブアップ', 'give-up', 'text-button')}</div></section><aside class="score-panel"><div class="score-heading"><span class="eyebrow">SCORECARD</span><span class="game-clock">00:00</span></div><h2>${state!.settings.mode === 'solo' ? '今回の記録' : 'ラウンドの状況'}</h2><div id="scoreboard"></div><div class="route-history"><h3>たどった記事</h3><ol id="route-list"></ol></div><p class="field-help">${state!.settings.ranking === 'strokes' ? '打数が少ない人が上位。同じ打数なら、到着が早い人が上位です。' : '到着が早い人が上位。同じタイムなら、打数が少ない人が上位です。'}</p>${me.status === 'finished' ? '<div class="finished-note">ゴール！<br><small>ほかのプレイヤーの終了を待っています。</small></div>' : ''}</aside></div><div class="countdown" id="countdown" hidden></div>`;
}
function results() {
  const s = state!,
    me = myPlayer(),
    finished = me.status === 'finished',
    stats = localStorage.getItem('wiki-golf-best');
  let best: Record<string, number> = {};
  try {
    best = JSON.parse(stats ?? '{}');
  } catch {
    best = {};
  }
  const recordKey = s.start.pageid + '-' + s.goal.pageid;
  if (finished && (!best[recordKey] || me.strokes < best[recordKey])) {
    best[recordKey] = me.strokes;
    try {
      localStorage.setItem('wiki-golf-best', JSON.stringify(best));
    } catch {
      /* Results still work with storage disabled. */
    }
  }
  return `<section class="results-card"><p class="eyebrow">ROUND COMPLETE</p><div class="finish-icon">${flag}</div><h1>${finished ? 'ナイスゴール！' : 'ラウンド終了'}</h1><p class="result-score">${finished ? `<strong>${me.strokes}</strong><span>打</span><small>${clock(me.elapsed ?? 0)}</small>` : '次は別の道を探してみよう。'}</p><div class="result-labels"><span>${s.settings.ranking === 'strokes' ? '打数 → タイム' : 'タイム → 打数'}</span><span>${s.settings.timeLimit ? '制限 ' + s.settings.timeLimit / 60 + '分' : '時間制限なし'}</span>${finished ? `<span>このお題の自己ベスト ${best[recordKey]}打</span>` : ''}</div><div id="scoreboard"></div><details class="all-routes"><summary>全員のルートを見る</summary>${s.players.map((p) => `<div><h3>${escape(p.name)} ${p.status === 'finished' ? '✓' : '（未到達）'}</h3><p>${(p.history ?? []).map((i) => escape(i.title)).join(' → ')}</p></div>`).join('')}</details><div class="result-actions">${button('結果をコピー', 'share', 'secondary')}${button('もう一度あそぶ ' + arrow, 'new-round', 'primary')}</div></section>`;
}
function updateScoreboard() {
  if (!state) return;
  const board = $('#scoreboard');
  if (!board) return;
  const ranked = rankPlayers(state.players, state.settings.ranking);
  board.innerHTML = ranked
    .map(
      (p, i) =>
        `<div class="player-row ${p.id === state!.you ? 'is-you' : ''}"><span class="player-avatar">${p.bot ? 'C' : escape(p.name.slice(0, 1))}</span><div><strong>${escape(p.name)} ${p.id === state!.you ? '<small>YOU</small>' : ''}${p.id === state!.hostId ? '<small>HOST</small>' : ''}</strong><span>${state!.phase === 'lobby' ? (p.ready ? '準備完了' : '準備中') : p.status === 'finished' ? 'ゴール · ' + clock(p.elapsed ?? 0) : p.status === 'gave-up' ? 'ギブアップ' : p.status === 'timeout' ? '時間切れ' : 'プレイ中'}</span></div><b>${state!.phase === 'lobby' ? (p.ready ? '✓' : '···') : `${p.strokes}<small>打</small>`}</b>${state!.phase === 'finished' ? `<em>${p.status === 'finished' ? i + 1 + '位' : '—'}</em>` : ''}</div>`,
    )
    .join('');
  const me = myPlayer();
  if ($('#route-list'))
    $('#route-list').innerHTML = (me.history ?? [])
      .map((p, i) => `<li><span>${i}</span>${escape(p.title)}</li>`)
      .join('');
  if ($('#stroke-count')) $('#stroke-count').textContent = String(me.strokes);
  if (state.phase === 'lobby') {
    const hostStart = $<HTMLButtonElement>('[data-action=start]');
    if (hostStart)
      hostStart.disabled = state.players.length < 2 || state.players.some((p) => !p.ready);
    const ready = $('[data-action=ready]');
    if (ready) {
      ready.textContent = me.ready ? '準備完了 ✓' : '準備OKにする';
      ready.className = me.ready ? 'secondary ready' : 'primary';
    }
  }
}
async function loadArticle(title: string) {
  if (!state || state.phase !== 'playing') return;
  if (loaded?.title === title && $('#wiki-body')?.dataset.title === title) return;
  if (pendingArticle === title) return;
  pendingArticle = title;
  const id = ++articleRequest;
  try {
    const next =
      loaded?.title === title
        ? loaded
        : await request<Article>('wiki/article?title=' + encodeURIComponent(title));
    if (id !== articleRequest || state?.phase !== 'playing') return;
    loaded = next;
    const body = $('#wiki-body');
    if (!body) return;
    body.replaceChildren(articleFragment(next));
    body.dataset.title = next.title;
    $('#article-title').textContent = next.title;
    $('#article-scroll').scrollTop = 0;
    $('#article-credit').innerHTML =
      `出典：<a href="${escape(next.source)}" target="_blank" rel="noopener noreferrer">Wikipedia「${escape(next.title)}」</a> / <a href="https://ja.wikipedia.org/w/index.php?title=${encodeURIComponent(next.title)}&action=history" target="_blank" rel="noopener noreferrer">執筆者・履歴</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ja" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a><br>ゲーム用に表示・リンク操作を調整しています。画像のライセンスは出典のファイルページをご確認ください。`;
  } catch (e) {
    if (id === articleRequest && $('#wiki-body'))
      $('#wiki-body').innerHTML =
        `<div class="article-error"><p>${escape((e as Error).message)}</p>${button('もう一度読み込む', 'retry', 'secondary')}</div>`;
  } finally {
    if (id === articleRequest) pendingArticle = null;
  }
}
function updateClock() {
  if (!state || state.startedAt === null) return;
  const now = Date.now() + serverOffset;
  const elapsed = Math.max(0, now - state.startedAt);
  document
    .querySelectorAll('.game-clock')
    .forEach(
      (el) =>
        (el.textContent = state!.endsAt
          ? clock(state!.endsAt - now, false)
          : clock(elapsed, false)),
    );
  const countdown = $<HTMLElement>('#countdown');
  if (countdown) {
    countdown.hidden = now >= state.startedAt;
    countdown.textContent = String(Math.ceil((state.startedAt - now) / 1000));
  }
  if (state.endsAt && now >= state.endsAt && state.phase === 'playing' && !deadlineRequested) {
    deadlineRequested = true;
    void command('state').catch(() => {
      deadlineRequested = false;
    });
  }
}
let serverOffset = 0,
  deadlineRequested = false;
setInterval(updateClock, 200);
function modal(title: string, html: string) {
  const dialog = document.createElement('dialog');
  dialog.className = 'info-modal';
  dialog.innerHTML = `<div class="modal-heading"><h2>${escape(title)}</h2><button class="small-button" autofocus>閉じる ×</button></div><div class="modal-content">${html}</div>`;
  document.body.append(dialog);
  dialog.querySelector('button')!.onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.showModal();
}
function cleanup() {
  socket?.close();
  socket = null;
  clearTimeout(socketTimer);
  session = null;
  state = null;
  loaded = null;
  renderedKey = '';
  articleRequest++;
  pendingArticle = null;
  deadlineRequested = false;
  sessionStorage.removeItem('wiki-golf-session');
  history.replaceState(null, '', base.pathname);
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('コピーしました。');
  } catch {
    modal('コピーするテキスト', `<textarea readonly rows="5">${escape(text)}</textarea>`);
  }
}
document.addEventListener('click', (e) => {
  const link = (e.target as Element).closest<HTMLAnchorElement>('a[data-wiki-title]');
  if (link) {
    e.preventDefault();
    if (!state || !session || myPlayer().status !== 'playing') return;
    void lock(async () => {
      await command('move', {
        target: link.dataset.wikiTitle,
        from: myPlayer().current!.pageid,
        round: state!.round,
      });
    });
    return;
  }
  const homeLink = (e.target as Element).closest('[data-home]');
  if (homeLink && session) {
    e.preventDefault();
    modal(
      'ラウンドを退出しますか？',
      `<p>途中で退出するとギブアップになります。</p>${button('退出する', 'confirm-exit', 'primary')}`,
    );
    return;
  }
  const target = (e.target as Element).closest<HTMLElement>('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'random')
    void lock(async () => {
      readFields();
      target.setAttribute('disabled', '');
      try {
        const pair = await request<{ start: { title: string }; goal: { title: string } }>(
          'wiki/random',
        );
        fields.start = pair.start.title;
        fields.goal = pair.goal.title;
        home();
      } finally {
        target.removeAttribute('disabled');
      }
    });
  if (action === 'rules')
    modal(
      '遊び方',
      `<ol><li>スタートとゴールの記事を選びます。</li><li>記事を読み、本文内の青いリンクを押して移動します。1回の移動が1打です。</li><li>ゴールの記事へ到着したらクリア。途中で読み込み直しても、ルートと打数は続きます。</li></ol><p>検索はお題選びだけに使います。プレイ中は履歴から戻る・外部リンクで近道することはできません。記事内リンクで以前の記事へ移動する場合も1打です。</p><p>打数優先／タイム優先と時間制限を設定できます。同順位条件はもう一方の記録で比較します。CPUは実際のリンクを順番に探索するため、必ず最短経路を見つけるわけではありません。</p><p>フレンド対戦は2～8人。準備完了後、ホストが開始します。ゴールした人は、全員の終了まで待機します。ルームは作成から24時間、1ラウンドは最大150打です。</p>`,
    );
  if (action === 'privacy')
    modal(
      'プライバシー・出典',
      `<p>登録・支払いは不要です。名前、ルーム設定、たどった記事、打数、時刻を対戦のためサーバーに保存し、ルーム作成から24時間後に削除します。参加用の秘密キーはこのタブのsessionStorage、名前と自己ベストはこの端末のlocalStorageに保存します。</p><p>記事を開くとWikipediaへ取得要求が送られます。記事画像はWikimediaの配信元からブラウザが直接読み込みます。アクセスに伴う情報は各配信元へ送信されます。広告・解析用スクリプトは組み込んでいません。</p><p>記事本文はWikipediaの執筆者によるもので、原則<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ja" target="_blank" rel="noopener">CC BY-SA 4.0</a>です。各記事に原文・版・履歴へのリンクを表示します。画像等は個別ライセンスに従います。Wikipediaの運営団体とは関係のない非公式ゲームです。</p><p>ゲームのソース：<a href="https://github.com/Yuzora-Yu/Wiki-Golf" target="_blank" rel="noopener">GitHub</a> ／ <a href="https://yu-zora.com/contact/" target="_blank" rel="noopener">お問い合わせ</a></p>`,
    );
  if (action === 'ready') void lock(() => command('ready', { ready: !myPlayer().ready }));
  if (action === 'start') void lock(() => command('start'));
  if (action === 'invite') void copy(new URL('?room=' + session!.code, base).href);
  if (action === 'expand') {
    const panel = $('.reader-panel');
    panel.classList.toggle('reader-expanded');
    target.textContent = panel.classList.contains('reader-expanded') ? '元に戻す' : '拡大';
  }
  if (action === 'retry') void loadArticle(myPlayer().current!.title);
  if (action === 'give-up')
    modal(
      'ギブアップしますか？',
      `<p>このラウンドのプレイを終了します。</p>${button('ギブアップする', 'confirm-give-up', 'primary')}`,
    );
  if (action === 'confirm-give-up') {
    document.querySelector('dialog')?.close();
    void lock(() => command('give-up', { from: myPlayer().current!.pageid, round: state!.round }));
  }
  if (action === 'exit')
    modal(
      'ラウンドを退出しますか？',
      `<p>進行中ならギブアップになります。</p>${button('退出する', 'confirm-exit', 'primary')}`,
    );
  if (action === 'confirm-exit') {
    document.querySelector('dialog')?.close();
    void lock(async () => {
      await command('leave');
      cleanup();
      home();
    });
  }
  if (action === 'new-round') {
    cleanup();
    home();
  }
  if (action === 'share') {
    const me = myPlayer();
    void copy(
      `WikiGolf｜${state!.start.title} → ${state!.goal.title}\n${me.status === 'finished' ? me.strokes + '打 / ' + clock(me.elapsed ?? 0) : '未到達'}\n${base.href}`,
    );
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('.reader-expanded')) {
    $('.reader-expanded').classList.remove('reader-expanded');
    $('[data-action=expand]').textContent = '拡大';
  }
});
async function boot() {
  home();
  let saved: typeof session = null;
  try {
    saved = JSON.parse(sessionStorage.getItem('wiki-golf-session') ?? 'null');
  } catch {
    /* Invalid state is ignored. */
  }
  const invitation = new URL(location.href).searchParams.get('room')?.toUpperCase();
  if (saved?.code && saved?.token && (!invitation || invitation === saved.code)) {
    session = saved;
    try {
      const result = await request<Reply>('rooms/' + saved.code + '/state', undefined, true);
      state = result.state;
      serverOffset = state.now - Date.now();
      renderRoom();
      connect();
      return;
    } catch (e) {
      cleanup();
      toast((e as Error).message);
    }
  }
  if (invitation) {
    mode = 'friends';
    home();
    $<HTMLInputElement>('[name=code]').value = invitation;
    $<HTMLInputElement>('[name=name]').focus();
    toast('名前を入力して「参加」を押してください。');
  }
}
void boot();
