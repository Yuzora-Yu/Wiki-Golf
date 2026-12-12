# WikiGolf 初期実装・確認記録

2026-12-12。1人・CPU・2～8人フレンド対戦を実装。

- 整形・型チェック・Workersランタイムの18テスト・ビルド・配信dry-runを確認。
- ブラウザ7シナリオで実際のWikipediaを利用。8つの独立したブラウザコンテキストによる同時スタート・同時ゴールと、9人目の拒否を確認。
- スマホ320/390px・タブレット768px・PC1440pxで横はみ出しを確認。記事拡大、再読み込み後の参加復帰、打数・時間の判定、HTML無害化も検証。
- 履歴へ記事本文を保存してしまう問題と、古いHTTP応答による状態の巻き戻りを修正。記録時間はミリ秒まで表示。

公開サイトへの配信・GAMES掲載は未実施。ローカル対戦の検証を、インターネット経由の実端末対戦の検証とは扱っていません。無料枠には上限があります。公開手順・運用上限はルートのREADME.mdを参照。

## 記事・スクリーンショットの出典

記事本文・写真はWikipedia/Wikimediaの各執筆者・権利者によるものです。アプリのMITライセンスとは別に、元のCC BY-SA等のライセンスが適用されます。ゲーム内では原文・版・履歴・ライセンスを表示しています。

- [Wikipedia「富士山」取得版](https://ja.wikipedia.org/w/index.php?title=%E5%AF%8C%E5%A3%AB%E5%B1%B1&oldid=112064573) / [執筆履歴](https://ja.wikipedia.org/w/index.php?title=%E5%AF%8C%E5%A3%AB%E5%B1%B1&action=history)
- [Wikipedia「日本」取得版](https://ja.wikipedia.org/w/index.php?title=%E6%97%A5%E6%9C%AC&oldid=112111181) / [執筆履歴](https://ja.wikipedia.org/w/index.php?title=%E6%97%A5%E6%9C%AC&action=history)

スクリーンショットは同ディレクトリのPNG。本文表示・レイアウトをゲーム向けに変更しています。
