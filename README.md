# x-analytics-readable-graph

目的: X（Twitter）アカウントアナリティクスで、1日の万バズに Y軸が引っ張られて残りの日が潰れるグラフを、読める形に描き直す Chrome 拡張（MV3）。
状態: 実装済み（2026-12-07）
正の仕様: SPEC.md / 調査: RECON.md / 進捗: PROGRESS.md

## 仕組み

- `extension/src/inject.js`（MAIN world）がページの fetch/XHR の **JSON レスポンス本文のみ** を傍受し、postMessage で content script へ渡す（認証情報・Cookie・リクエスト本文は一切参照しない。URL は pathname のみ）。
- `extension/src/series.js` が日次系列を汎用抽出（フラット配列 / ネスト metric_values / 系列別・並列配列の 3 パターン対応、impressions 優先）し、対数変換・外れ値クリップ・統計を計算する純粋関数モジュール。
- `extension/src/chart.js` が外部ライブラリなしの自前 Canvas 描画（HiDPI 対応、ホバーツールチップ付き）。
- `extension/src/content.js` がアナリティクス画面（`/i/account_analytics` 配下・`analytics.x.com` 等）でのみ Shadow DOM パネルを表示。SPA 遷移に追従。

## 読み込み手順

1. Mac で Chrome を開き chrome://extensions を開く
2. 右上「デベロッパーモード」を ON
3. 「パッケージ化されていない拡張機能を読み込む」で、このフォルダ直下の `extension/` フォルダを選ぶ
4. x.com のアナリティクス画面を開く（または再読み込みする）

## パネルの使い方

- **対数 (log10)**（既定）: バズ日と通常日を同じグラフで読める。Y 軸目盛は実数表記（1k / 10k / 100k / 1M …）
- **外れ値クリップ**: P99（既定）または P95 を軸上限にし、超過日はアンバー色＋▲マーカー＋CLIP 破線で明示
- **元の線形**: X 標準と同じ線形スケール
- 系列セレクタで インプレッション / フォロー推移 などを切替（検出できた系列のみ表示）
- 統計ミニバー: 最大値 / 中央値 / P99 / 対象日数（クリップ時は超過日数も）

## テスト

```
node --test tests/series.test.js
```

合成データ（364日が1万前後＋1日だけ2,000万）で log/clip/linear 変換・パーセンタイル・3パターンの系列抽出を検証。

## デモ（オフライン単体確認）

`demo/demo.html` をブラウザで開く（拡張不要・外部通信なし）。拡張と同じ UI で 3 モードを確認できる。
URL クエリ例: `demo/demo.html?mode=clip&p=99&series=impressions&hover=180`

## 制約事項

- 外部 CDN・外部ライブラリ・外部通信・解析サービスは一切なし（完全オフラインで完結）
- 認証情報・トークン・Cookie の参照／保存／出力なし
- データはページが受け取った JSON の再利用のみ
- **未検証範囲**: ログイン済みの実 X アナリティクス画面での API 傍受・描画は、開発環境から Chrome プロファイルへアクセスできず未実測（RECON.md 参照）。実 API 形状の揺れは汎用抽出で吸収する設計だが、本人環境での実画面確認が必要

## English summary
A Chrome extension that redraws X (Twitter) account analytics daily charts so a single viral day no longer crushes the rest of the year into invisibility. It intercepts the same JSON responses the analytics page itself loads (no data ever leaves the browser, no external libraries), extracts daily series, and renders them next to the original chart with switchable scales: log10, outlier clipping (P99 / P95), and the original linear scale. Other series such as follows can be selected when present in the page data.

Install: open chrome://extensions, enable Developer mode, choose "Load unpacked", and select the extension/ folder. Then open x.com/i/account_analytics.

## License
MIT (see LICENSE)
