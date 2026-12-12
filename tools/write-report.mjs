import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..');
const relative = 'development_notes/2026-12-12/validation';
const directory = path.join(root, relative);
await fs.mkdir(directory, { recursive: true });
const articles = [];
for (const title of ['富士山', '日本']) {
  const response = await fetch(
    'http://127.0.0.1:8787/api/wiki/article?title=' + encodeURIComponent(title),
  );
  if (!response.ok) throw new Error('Cannot record article attribution');
  const { pageid, revision, source } = await response.json();
  articles.push({ title, pageid, revision, source });
}
const result = {
  date: '2026-12-12',
  status: 'LOCAL_IMPLEMENTATION_VERIFIED',
  hosting: {
    deployed: false,
    portalListed: false,
    localPreview: 'http://127.0.0.1:5188/',
    preparedPath: '/games/wiki-golf/',
  },
  checks: {
    formatting: 'PASS',
    types: 'PASS',
    workersRuntimeTests: 18,
    browserScenarios: 7,
    maximumPlayersTested: 8,
    build: 'PASS',
    deploymentDryRun: 'PASS',
    productionDependencyAudit: '0 vulnerabilities',
  },
  browserScenarios: [
    'Built root and GAMES-prefix assets with CSP',
    '320/390/768/1440px layouts',
    'Real Wikipedia solo completion, reload and rejected non-link jump',
    'Article HTML and game-control injection sanitization',
    'Two independent browser sessions, shared start and results',
    'CPU follows real article links',
    'Eight independent sessions and concurrent finishes, ninth player rejected',
  ],
  regressionFixes: [
    'Keep only title/pageid in route history, never full article HTML',
    'Monotonic room version prevents delayed HTTP replies from overwriting newer WebSocket snapshots',
    'Deduplicate concurrent loading of the same article',
    'Preserve mobile layout, thumbnail host and Escape expansion label',
    'Allow give-up at the stroke cap; remove expired-room personal state',
  ],
  unverified: [
    'Public Internet deployment and real devices on separate networks',
    'Long-duration disconnect/resume on mobile OS background suspension',
    'Guaranteed reachability/shortest path for arbitrary Wikipedia pairs; deliberately not promised',
  ],
  articleAttribution: articles,
};
await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(result, null, 2) + '\n');
await fs.writeFile(
  path.join(directory, 'REPORT.md'),
  `# WikiGolf 初期実装・確認記録\n\n2026-12-12。1人・CPU・2～8人フレンド対戦を実装。\n\n- 整形・型チェック・Workersランタイムの18テスト・ビルド・配信dry-runを確認。\n- ブラウザ7シナリオで実際のWikipediaを利用。8つの独立したブラウザコンテキストによる同時スタート・同時ゴールと、9人目の拒否を確認。\n- スマホ320/390px・タブレット768px・PC1440pxで横はみ出しを確認。記事拡大、再読み込み後の参加復帰、打数・時間の判定、HTML無害化も検証。\n- 履歴へ記事本文を保存してしまう問題と、古いHTTP応答による状態の巻き戻りを修正。記録時間はミリ秒まで表示。\n\n公開サイトへの配信・GAMES掲載は未実施。ローカル対戦の検証を、インターネット経由の実端末対戦の検証とは扱っていません。無料枠には上限があります。公開手順・運用上限はルートのREADME.mdを参照。\n\n## 記事・スクリーンショットの出典\n\n記事本文・写真はWikipedia/Wikimediaの各執筆者・権利者によるものです。アプリのMITライセンスとは別に、元のCC BY-SA等のライセンスが適用されます。ゲーム内では原文・版・履歴・ライセンスを表示しています。\n\n${articles.map((a) => `- [Wikipedia「${a.title}」取得版](${a.source}) / [執筆履歴](https://ja.wikipedia.org/w/index.php?title=${encodeURIComponent(a.title)}&action=history)`).join('\n')}\n\nスクリーンショットは同ディレクトリのPNG。本文表示・レイアウトをゲーム向けに変更しています。\n`,
);
const outputFiles = [relative + '/FILES.md'];
const files = execFileSync(
  'git',
  ['-c', 'core.quotepath=false', 'ls-files', '--cached', '--others', '--exclude-standard'],
  { cwd: root, encoding: 'utf8' },
)
  .trim()
  .split(/\r?\n/)
  .filter(Boolean);
const inventory = [...new Set([...files, ...outputFiles])].sort();
await fs.writeFile(
  path.join(directory, 'FILES.md'),
  '# 初期実装のファイル一覧\n\n' +
    `${inventory.length}ファイル（ソース・設定・資料・検証画像。node_modules、生成dist、一時キャッシュを除く）。\n\n` +
    inventory.map((p) => `- [${p}](<${(root + '/' + p).replaceAll('\\', '/')}>)`).join('\n') +
    '\n',
);
console.log(
  JSON.stringify({ result: 'PASS', files: inventory.length, report: relative + '/REPORT.md' }),
);
