# RECON — X Analytics Readable Graph 実地調査記録

- 実施日時: 2026-12-07
- 実施環境: macOS (mini) / Google Chrome `158.0.8127.108` / Node `v26.13.1`

## 1. ログイン済み Chrome プロファイル複製による実画面調査（ブロック結果）

- 本人 Chrome プロファイル想定パス `/Users/naoki/Library/Application Support/Google/Chrome/` への参照を試みたが、macOS のアクセス権限（TCC / サンドボックス）により `Operation not permitted` でブロックされた。
  - **重要**: 本人の実 Chrome プロファイル本体には一切接触・改変していない。
- 同階層の `/Users/naoki/Library/Application Support/Google/Chrome-headless/` は空ディレクトリ（0件）。
- T3 Code 共有ブラウザの `default` プロファイルで `https://x.com/i/account_analytics` を開いたが未ログイン状態であり、ログインオンボーディング画面へリダイレクトされた（確認後タブをクローズ）。
- **結論**: 権限制限・認証のバイパスは行わない方針のため、**ログイン済み X アナリティクス画面が実際に叩く API エンドポイントおよびレスポンス JSON 構造の実測は未実施（ブロック）**。

## 2. 未ログイン状態で実地確認できた URL リダイレクト

`curl -sI` およびブラウザ遷移で以下を確認した:

| アクセス URL | 確認した挙動 |
|---|---|
| `https://analytics.x.com` | `307 /about` → `301 https://x.com/i/account_analytics` → `307 /i/jf/onboarding/web?redirect_after_login=%2Fi%2Faccount_analytics&mode=login` |
| `https://analytics.twitter.com` | `307 /about` → （最終的に `x.com/i/account_analytics` 経由でログイン誘導） |
| `https://x.com/i/account_analytics` | `307 /i/jf/onboarding/web?redirect_after_login=%2Fi%2Faccount_analytics&mode=login` |
| `https://x.com/i/account_analytics/content` | `307 /i/jf/onboarding/web?redirect_after_login=%2Fi%2Faccount_analytics%2Fcontent&mode=login` |

### 確定した拡張機能の URL 対象方針

- 現在の X アナリティクス本体は `https://x.com/i/account_analytics` 配下（および旧ドメイン `analytics.x.com` / `analytics.twitter.com` / `twitter.com/i/account_analytics`）。
- ただし `x.com` は SPA であり、ホーム画面等からクライアントサイド遷移で `/i/account_analytics` へ移動するとページ再読み込みが起きない。
- したがって:
  - `manifest.json` の `host_permissions` / `content_scripts.matches` は最小限の 4 オリジン（`https://x.com/*`, `https://twitter.com/*`, `https://analytics.x.com/*`, `https://analytics.twitter.com/*`）とする。
  - グラフパネル UI の表示・有効化は、URL が `/i/account_analytics` 配下、または `analytics.x.com` / `analytics.twitter.com` ホストのときに限定し、`history.pushState` / `replaceState` / `popstate` 監視で SPA 遷移に追従する。

## 3. 採用するデータ取得方式（代替経路: SPEC 方針 A — 汎用傍受方式）

ログイン済み実測が塞がれたため、特定エンドポイントや特定 JSON キー名への決め打ちは避け、**SPEC 方針 A（MAIN world での汎用 `fetch` / `XMLHttpRequest` レスポンス傍受 ＋ 汎用時系列抽出）** で成立させる。

1. **傍受層 (`extension/src/inject.js`, MAIN world, `run_at: "document_start"`)**
   - `window.fetch`（`response.clone()` を非同期読み取りし元のレスポンスを破壊しない）および `XMLHttpRequest` をフック。
   - リクエストの認証ヘッダ・Cookie・トークン・資格情報は**一切参照・保存・出力・送信しない**。
   - JSON レスポンス本文のみをパースし、`window.postMessage`（`targetOrigin = window.location.origin`）で ISOLATED world へ渡す。送る URL メタ情報はクエリ文字列を除いた `pathname` のみ。
   - アナリティクス画面表示中（または `analytics` / `graphql` / `metrics` 等の API パス）の JSON を対象とし、外部通信は一切行わない。

2. **汎用時系列抽出 (`extension/src/series.js`)**
   実 API のレスポンス形状の揺れを吸収するため、JSON ツリーを再帰探索して以下の 3 パターンすべてから日次系列を抽出する（既知メトリクス名 `impressions`, `follows`, `new_follows`, `engagements`, `profile_visits`, `likes`, `replies`, `retweets`, `reposts`, `bookmarks` 等を優先スコアリング）:
   - **パターン 1（フラット配列型）**: `[{ date/timestamp/iso8601_time/day: "...", impressions: 12000, follows: 5 }, ...]`
   - **パターン 2（ネスト `metric_values` 型 — X GraphQL 想定）**: `[{ timestamp: { iso8601_time: "..." }, metric_values: [{ metric_type: "Impressions", metric_value: 12000 }, ...] }, ...]`
   - **パターン 3（系列別配列 / 並列配列型）**: `[{ metric_type/name: "Impressions", series/points/values: [{ date, value }, ...] }]` および `{ dates/timestamps: [...], impressions: [...] }`
   - 複数レスポンスが来た場合は系列キー単位でマージし、日付昇順ソート・重複日正規化を行う。`impressions` 系を既定選択とし、他の系列（フォロー推移等）は UI の系列セレクタで切替可能とする。

## 4. 検収・未検証範囲の前提

- ヘッドレス Chrome (`Google Chrome 158.0.8127.108 --headless=new`) の動作は確認済み。
- ユニットテスト（`node --test`）および `demo/demo.html` を使った 3 モード描画のヘッドレス Chrome スクリーンショット検収を実施する。
- **未検証範囲**: ログイン済み `x.com/i/account_analytics` 実画面上での API 傍受・描画確認は、本環境から Chrome プロファイルへアクセスできないため未実施。本人環境で `extension/` を読み込んだ実画面確認が必要。
