# Kimi 実装ブリーフ (圧縮形)

## 1. 必読ファイル
- `SPEC.md`（正の仕様）
- `RECON.md`（実地調査と採用方針）
- `README.md`（読み込み手順）

## 2. 実装ゴール
PC版 X アナリティクスの万バズ潰れ問題を解決する Chrome 拡張 (MV3) 一式、ユニットテスト、単体デモを実装する。外部 CDN・外部ライブラリ・外部通信は一切禁止（完全オフライン自前 Canvas 描画）。認証情報・トークン・Cookie へのアクセス/保存/出力禁止。

## 3. 作成・更新するファイル

1. `extension/manifest.json` (MV3)
   - `manifest_version: 3`, `permissions: []`
   - `host_permissions`: `["https://x.com/*", "https://twitter.com/*", "https://analytics.x.com/*", "https://analytics.twitter.com/*"]`
   - `content_scripts`:
     - MAIN world (`world: "MAIN"`, `run_at: "document_start"`): `["src/inject.js"]`
     - ISOLATED world (`run_at: "document_idle"`): `["src/series.js", "src/chart.js", "src/content.js"]`
     - ともに上記 4 オリジンにマッチ（SPA 遷移対応のため）

2. `extension/src/series.js`（Node / ブラウザ両用 UMD 純粋関数モジュール）
   - `window.XAnalyticsSeries` および `module.exports` に公開。
   - `extractSeriesFromPayload(payload, sourceHint)`:
     - JSON 再帰探索（深さ制限・循環ガード付き）で以下 3 パターンすべてを汎用抽出:
       1. フラット配列型: `[{ timestamp/date/iso8601_time/day/time_bucket, impressions: 10000, follows: 5, ... }]`
       2. ネスト `metric_values` 型: `[{ timestamp: { iso8601_time } (または文字列), metric_values: [{ metric_type, metric_value }] }]`
       3. 系列別配列型 (`[{ metric_type/name/label, points/values/data/series: [{ date/timestamp, value/count }] }]`) および並列配列型 (`{ dates/timestamps/labels: [...], impressions: [...] }`)
     - 数値文字列（`"12345"`, `"12,345"`）も安全に数値化。日付は `YYYY-MM-DD` 等に正規化し昇順ソート・重複日統合。長さ 3 未満の配列は除外。
     - 優先度付け: `impressions` 系が最優先、次いで `follows` / `new_follows` / `engagements` / `profile_visits` / `likes` / `replies` / `retweets` / `reposts` / `bookmarks` 等。
     - 返却形式: `[{ id, label, priority, points: [{ date, timestamp, value }] }]`
   - `mergeSeriesList(existingList, incomingList)`: 系列 `id` 単位でマージ・優先度ソート。
   - `percentile(values, p)`: 0〜100 のパーセンタイル計算（線形補間、`p=99`, `p=95` 等）。
   - `computeStats(points)`: `{ count, min, max, median, p95, p99, sum }`。
   - `transformSeries(points, mode, options)`:
     - `mode = 'log'`: 非負値は `Math.log10(value + 1)`（負値がある場合は `-Math.log10(Math.abs(value) + 1)`）。`yMin`, `yMax`, `transformedPoints` を返す。
     - `mode = 'clip'`: `options.percentile`（既定 `99`、`95` 切替可）。上限 `cap = percentile(values, p)`（`cap <= 0` なら `max`）。超過点は `clipped: true`, `displayValue: cap`, `rawValue: value` とし、`clippedCount` と `cap` を返す。
     - `mode = 'linear'`: 生の値そのまま。
   - `formatCompactNumber(n)`: `0`, `500`, `1k`, `10k`, `100k`, `1M`, `20M` 等の読みやすい実数表記。
   - `buildYAxisTicks(mode, stats, transformResult)`: 対数モードでも `0, 10, 100, 1k, 10k, 100k, 1M, 10M` 等の**実数ラベル**と対応する変換後座標 `yValue` の配列を返す。

3. `extension/src/inject.js` (MAIN world, `run_at: "document_start"`)
   - 二重適用ガード（`window.__xargInjected`）。
   - `window.fetch` と `XMLHttpRequest.prototype.open/send` をフックし、JSON レスポンス本文のみ安全に抽出（`res.clone()` 使用、元レスポンス・例外挙動を一切壊さない）。
   - 認証ヘッダ・Cookie・リクエスト本文は一切参照/保存/出力しない。送信する URL 情報は `pathname` のみ（クエリ除外）。
   - サイズ上限ガード（例: 5MB 超は無視）を設け、`window.postMessage({ source: 'x-analytics-readable-graph', type: 'API_JSON', pathname, payload }, window.location.origin)` で通知。
   - `history.pushState` / `replaceState` / `popstate` を監視して `ROUTE_CHANGE` を通知。

4. `extension/src/chart.js` (自前 Canvas 2D 描画モジュール、`window.XAnalyticsChart`)
   - 外部ライブラリなし、HiDPI (`devicePixelRatio`) 対応、X ダーク画面に馴染む高コントラスト UI。
   - 365日分でも潰れず鮮明に見える棒グラフ描画（`log` / `clip` / `linear`）。
   - `clip` モードでは超過棒を別色（アンバー/オレンジ系）＋上端にクリップマーカー（▲ または破線＋`CLIP` バッジ）＋上部注記（「上限 P99 (xx) でクリップ: N日超過」）で視認可能にする。
   - `log` モードでは Y 軸に実数表記（`1k`, `10k`, `100k`, `1M`, `10M` 等）とグリッド線を描画。
   - X 軸に重ならない間隔で日付ラベルを描画。
   - マウスホバーで縦クロスヘア＋日付・実数値（クリップ時は「上限超過 / 実数: ...」併記）のツールチップ表示。
   - プログラムからホバー位置を指定できるメソッド（`setHoverIndex(idx)`）を用意（デモ・検収用）。

5. `extension/src/content.js` (ISOLATED world)
   - `isAnalyticsPage(location)`（`x.com/i/account_analytics*`, `twitter.com/i/account_analytics*`, `analytics.x.com/*`, `analytics.twitter.com/*`）のときだけ Shadow DOM パネルを表示。SPA 遷移で自動表示/非表示。
   - Shadow DOM 内に以下を実装:
     - モード切替ボタン: `対数 (log10)`（既定） / `外れ値クリップ`（99% / 95% 切替付き） / `元の線形`
     - 系列セレクタ (`<select>`)（インプレッション優先、フォロー推移等の他系列へ切替）
     - 統計ミニバー: `最大値` / `中央値` / `P99` / `対象日数`（クリップ時は超過日数も表示）
     - 自前 Canvas グラフ領域＋折りたたみ・最小化ボタン
     - 未受信時は待機ステータス表示（認証情報・生 JSON は表示しない）
   - `window.addEventListener('message', ...)` で `event.source === window` と `event.origin === window.location.origin` を検証した上で `XAnalyticsSeries.extractSeriesFromPayload` を実行し、検出系列をマージして再描画。

6. `tests/series.test.js` (`node --test`)
   - 依存ゼロ。Node 標準 `node:test` と `node:assert/strict` を使用。
   - 必須検証:
     - 364日が1万前後（例: 8,000〜12,000）＋1日だけ20,000,000 の合成データで:
       - `computeStats`（max=20,000,000, median≒10,000, p99 が外れ値に潰されない値, count=365）
       - `transformSeries(..., 'log')` の `log10(value + 1)` 精度と、10k と 20M の相対高さが十分読めること
       - `transformSeries(..., 'clip', { percentile: 99 })` および `{ percentile: 95 }` で超過点のみ `clipped: true` になること
       - `transformSeries(..., 'linear')`
       - `buildYAxisTicks` が対数モードで実数ラベル（`1k`, `10k`, `100k`, `1M` 等）を返すこと
     - `extractSeriesFromPayload` が 3 パターンすべて（フラット配列 / ネスト `metric_values` / 系列別配列・並列配列）から `impressions` と `follows` を抽出でき、`impressions` が最優先されること。

7. `demo/demo.html`
   - `../extension/src/series.js` と `../extension/src/chart.js` を直接読み込む完全オフライン単体デモ。
   - 365日（364日≒1万前後＋1日だけ2,000万）のインプレッション＋フォロー推移（バズ日スパイク付き）を含む X GraphQL 想定 JSON を `extractSeriesFromPayload` 経由で読み込んで表示。
   - 拡張と同じ UI（モード切替: 対数 / クリップ99% / クリップ95% / 線形、系列セレクタ、統計表示、ホバーツールチップ）。
   - URL クエリ `?mode=log|clip|linear&p=99|95&series=impressions|follows&hover=180` に対応し、初期描画状態で即座に指定モード/ホバーを確認できるようにする。

8. `README.md`
   - 既存の読み込み手順を維持しつつ、構成・テスト実行 (`node --test tests/series.test.js`)・デモ確認方法・制約事項（外部通信なし、実ログイン画面は未実測の旨）を簡潔に更新。

## 4. 完了確認（Kimi側で実行）
- `node --test tests/series.test.js` が全通過すること。
- `extension/manifest.json` が妥当な JSON (MV3) であること。
- 構文エラーがないこと（`node --check` で各 JS ファイル確認）。
- 完了後、作成・変更ファイル一覧とテスト結果を簡潔に報告すること。
