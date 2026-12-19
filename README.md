# アイカツアンコール！ カードスキャナー

[アプリを開く](https://aikatsu-scanner.frgm.dev/)

スマートフォンでカード裏面を読み取り、カード番号ごとの所持枚数を記録する非公式アプリです。

## 開発

Vite+ と pnpm を使います。

```sh
vp install
vp dev
```

PC では localhost で開けます。スマートフォンのカメラを使う場合は `vp run build` で生成した `dist/` を HTTPS のサイトのルートに配置してください。OCR 用ファイルは Vite 設定の読み込み時に依存パッケージから `public/ocr/` にコピーされます。

## 読み取りと保存

1. カメラにカード下部の QR と番号（アクセサリーは右下）を一緒に映します。写真を選ぶと、複数の QR を検出した場合は順に確認できます。
2. ZXing WASM で検出した四隅を基準に番号欄を射影補正し、番号欄の白い帯が左右どちらにあるかを判定して Tesseract.js で読み取ります。対象は末尾が英数字16文字のアンコール用 URL です。QR のリンクにはアクセスしません。
3. 読み取れないときは「リトライ」で撮り直すか、手入力できます。番号とレアリティを確認し、必要なら修正して追加します。登録した QR は次回から保存済みの番号が候補になります。全カードリストとの照合は行いません。
4. コレクションで枚数を調整できます。最後の1枚を削除しても QR と番号の対応は残ります。

写真はブラウザ内だけで処理します。所持枚数と QR の対応は同じブラウザの同じオリジンの IndexedDB に保存されます。端末間同期はありません。サイトデータを消去すると記録も消えます。

## 検証

```sh
vp check
vp run build
vp exec playwright install chromium
vp exec playwright test
```

Playwright はビルド済みのサイトを起動します。カメラのテストには Canvas の映像を使います。手元の検証写真がプロジェクト直下にある場合は、写真ごとの登録テストも実行します。実写真は Git に含めていません。

## 公開

Cloudflare Workers の静的アセットとして `dist/` を配信します。公開先は `cloudflare.config.ts` で指定します。Workers Builds が `main` への push ごとに `pnpm run build` を実行し、本番へデプロイします。

手動で更新する場合は、権限のあるアカウントで Cloudflare CLI にログインしてから以下を実行します。

```sh
vp run build
cf deploy dist --dry-run
cf deploy dist
```

開発環境や ngrok で登録したカードは、公開サイトには引き継がれません。
