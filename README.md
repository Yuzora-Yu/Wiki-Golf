# WikiGolf

Wikipediaの記事から記事へ、本文内のリンクだけをたどってゴールを目指すブラウザゲーム。日本語Wikipedia対応。無料・登録不要です。

## 実装した遊び方

- **ひとりプレイ**：最小打数を目指し、この端末にお題ごとの自己ベストを保存。
- **CPU対戦**：実際のWikipediaリンクを探索して進むCPU。ゆっくり／ふつう／手ごわいの3段階。有料AIは使いません。
- **フレンド対戦**：2～8人。URLまたは6文字コードで参加し、全員の準備完了後にホストが開始。3秒の共通カウントダウン、進行状況の共有、再読み込み・切断後の復帰。
- **お題**：Wikipediaからのランダム選択／記事名の任意指定。入力候補つき。開始・終了は通常記事を指定し、同じ記事は選べません。
- **設定**：制限時間なし／3・5・10・15分。打数優先またはタイム優先。
- **記事ビューアー**：実際のWikipedia本文と画像を表示し、青い記事リンクで移動。拡大表示、ルート一覧、原文・版・執筆履歴・ライセンス表示。

1記事の移動を1打として数えます。記事内リンクで以前の記事へ移る場合も1打です。同じ記事へのリダイレクトや同一記事内の参照では打数を増やしません。打数優先では同打数をタイムで、タイム優先では同タイムを打数で比較します。未到達者は到達者より下位です。

## 開発

Node.js 24 と npm を使用します。開発サーバーとローカルWorkerを別々のターミナルで動かします。

```sh
npm ci
npm run types
npm run build
npm run dev:server
```

別ターミナル：

```sh
npm run dev
```

ブラウザで `http://127.0.0.1:5188/` を開きます。API・WebSocketはローカルWorker（8787）へ転送します。Wikipedia取得にはインターネット接続が必要です。友人の別端末からローカルURLへ直接参加はできません。インターネット越しの対戦にはWorkerの公開配信が必要です。

## 検証

```sh
npm run check
npm run test:e2e
```

`check` は整形チェック・TypeScript・Workersランタイムでのテスト・ビルドです。E2Eは上の2つの開発サーバーを起動して実行します。Microsoft Edgeのヘッドレスブラウザを使用します。E2Eは実際のWikipediaへ接続するため、記事変更・上流側の混雑の影響を受ける場合があります。

## 公開URL・配信

公開画面：**https://yuzora-yu.github.io/Wiki-Golf/**

ゲームサーバー：`https://yu-zora-wiki-golf.rikai-829.workers.dev`

GitHub Pagesは静的ファイルのみを配信するため、開発用TypeScriptをそのまま公開する設定では動きません。`.github/workflows/pages.yml` がmainへのpushごとに検証・Viteビルド・dist配信を実行します。Pages設定のBuild and deploymentは **GitHub Actions** です。

記事取得・CPU・フレンド対戦はCloudflare側で処理します。PagesからのAPI接続先は `.env.production` の公開URLです。秘密キーを置くファイルではありません。APIはGitHub PagesのOriginだけを追加許可し、認証ヘッダーのpreflightとWebSocketに対応しています。Worker自身や将来のyu-zora.com配下では同一OriginのAPIを使います。

GitHubへのpushで自動更新されるのは画面側です。`worker/`・ルールのサーバー実装・Wrangler設定を変更した場合は、検証後に `npm run deploy` でゲームサーバーも配信してください。

## 無料運用

フロントエンドはVite + TypeScript、ルーム管理はCloudflare Workers + SQLite-backed Durable Objects + WebSocket Hibernationです。DB製品や外部AIの契約、WikipediaのAPIキーは不要です。

[CloudflareのFreeプラン](https://developers.cloudflare.com/durable-objects/platform/pricing/)で利用できる構成です。無料枠には日次リクエスト・ストレージ等の上限があり、無制限ではありません。Freeプランの上限到達時は処理が失敗します。有料プランへの自動移行や有料APIをアプリから行う処理はありません。すでに有料のCloudflareアカウントへ配信する場合は、その契約とアカウント全体の利用量が適用されます。公開前に対象アカウントを確認してください。

```sh
npm run check
npx wrangler deploy --dry-run
npm run deploy
```

Worker名は `yu-zora-wiki-golf`。`GolfRoom` のSQLite-backed Durable Objectでルームを管理します。2026-12-13に公開配信しました。ゲームポータルへの紹介掲載はまだ行っていません。

最終的に `https://yu-zora.com/games/wiki-golf/` へ配置できるよう、相対アセットURLと同プレフィックスのAPI・静的アセット処理を実装しています。掲載時はこのWorkerへ `/games/wiki-golf/*` の経路を設定し、公開URL上で実際の2～8人対戦を再確認してからポータルの紹介・リンクを追加してください。既存の `game-portal` Worker全体を置き換える必要はありません。

## データ・記事の扱い

- 参加名・設定・経路・打数・時刻をルーム単位で保持。作成から24時間後のalarmで削除します。
- 参加用秘密キーはタブのsessionStorageに保存。名前・自己ベストは端末のlocalStorageに保存します。
- 相手のルートと現在記事は、ラウンド終了までは配信しません。秘密キーは公開スナップショットへ含めません。
- 記事HTMLはDOMPurifyで無害化し、スクリプト・フォーム・任意のゲーム操作属性・外部遷移を取り除きます。記事画像は許可したWikimedia配信元から直接取得します。
- [MediaWiki APIの作法](https://www.mediawiki.org/wiki/API:Etiquette)に従い、識別可能なUser-Agent・読み取りGET・キャッシュ・CPUの逐次探索を使用。Wikipedia上流には15秒のタイムアウトと6MBの応答上限を設定。
- 1ラウンドは150打、ルームは24時間が上限。時間制限「なし」でも、この運用上限は適用されます。
- ランダム記事同士の到達可能性や最短打数は保証しません。CPUも探索範囲に上限があるため、最短・必着を保証しません。

## ライセンス・出典

このリポジトリの独自コードはMIT。Wikipediaの記事本文・画像・商標にMITを適用するものではありません。

記事本文はWikipediaの執筆者によるもので、原則 **CC BY-SA 4.0**。各記事に原文・取得版・編集履歴・ライセンスのリンクを表示し、ゲーム向けの表示調整があることを示しています。画像等には個別のライセンスが適用されます。[Wikimedia利用規約](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use)も確認してください。Wikipediaの運営団体とは関係のない非公式ゲームです。

設計上の判断は [docs/DECISIONS.md](docs/DECISIONS.md)、今回の動作確認は `development_notes/2026-12-12/validation/` に保存しています。
