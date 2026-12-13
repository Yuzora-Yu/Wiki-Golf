# GitHub Pages 公開・スマホ表示の検証

2026-12-13。公開URL: https://yuzora-yu.github.io/Wiki-Golf/

## 原因と対応

- Pagesのmain/root直接配信では、開発用 `/src/main.ts` がvideo/mp2tとして返り、ブラウザで実行されていなかった。
- GitHub Actionsで整形・型・ルール／サーバーテスト・Viteビルドを実行し、distだけをPagesへ配信する構成へ変更した。
- 専用Workerを公開。GitHub Pagesだけを追加のCORS許可Originとして、認証ヘッダーのpreflightとWebSocket接続に対応した。
- ゲームサーバーを `yu-zora-wiki-golf` へ配信。確認した公開バージョン: `5b0be874-254b-47fe-89bc-023ce234f959`。
- 初回の公開ソースコミット: `35dc5e29d63b746bf8eb311fc85f93c43f9801fc`。対応する[Pages workflow](https://github.com/Yuzora-Yu/Wiki-Golf/actions/runs/49057626607)は成功。

## 確認結果

- `npm run check`: 整形・型チェック・19テスト・ビルドが成功。
- ローカルのPlaywright 7シナリオが成功。8つの独立セッションの同時ゴールを含む。
- `node tools/verify-public.mjs`: 実際のGitHub Pagesから、タッチ操作ありのAndroidサイズでランダム出題・任意出題・記事移動・1打ゴールを確認。
- 公開APIを使うCPUが、実在する記事リンクでゴールすることを確認。
- 公開PagesのPCとスマホ相当の別ブラウザコンテキストで、招待URL・参加・準備・同時開始・再読み込み復帰・両者の結果表示を確認。
- 公開ブラウザが利用したAPIとWebSocketの接続先が専用Workerであること、ページのJavaScript実行エラーがないことを確認。
- ユーザーが開いていたEdgeのPagesタブを再読み込みし、ゲームの初期画面が表示されることも確認。

実機スマートフォンでの操作はユーザー確認に委ねる。上のスマホ検証はブラウザのタッチ・画面サイズのエミュレーションであり、実機テストと同一には扱わない。

`pages-*.png` は公開Pages、その他のPNGは今回のローカル検証。前日の記録は復元し、今回の結果は本日フォルダへ保存した。記事の写真・本文の権利はWikipedia/Wikimediaの各出典に従う。

## 今後の更新

画面はmainへpushするとPagesへ自動配信される。Worker側の変更は `npm run deploy` で別途配信する。公開用API URLは `.env.production`。無料枠の利用上限はREADMEを参照。既存ポータルや別ゲームの本番環境は変更していない。
