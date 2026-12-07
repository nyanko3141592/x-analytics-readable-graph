# PROGRESS
- 2026-12-07 12:42 担当（シロ）がプロジェクト作成、SPEC策定。次: Neon PM が RECON＋実装計画、Kimi が実装。
- 2026-12-07 12:47 Neon PM: RECON 実施・`RECON.md` / `BRIEF-KIMI.md` 作成。
  - ログイン済み Chrome プロファイル複製（`~/Library/Application Support/Google/Chrome/`）は macOS 権限（`Operation not permitted`）でブロック（本体未接触・未改変）。T3 共有ブラウザは未ログイン。
  - 未ログイン状態で `analytics.x.com` → `/about` → `x.com/i/account_analytics` のリダイレクトを確認し、SPEC 方針 A（MAIN world 汎用 fetch/XHR 傍受＋汎用時系列抽出＋SPA 遷移追従）を確定。
  - Kimi (`kimi` / `claude-sonnet-5-5`) 実装スレッドを 1 本起動。
- 2026-12-07 12:57 Kimi が全8ファイル（`extension/manifest.json`, `extension/src/{series,inject,chart,content}.js`, `tests/series.test.js`, `demo/demo.html`, `README.md`）を実装し 17 テスト通過まで完了した直後、追加チェック中に Kimi 側 5 時間クォータ上限（429）で終了。
- 2026-12-07 12:59 Neon PM 検収完了:
  - **ユニットテスト**: `node --test tests/series.test.js` 全 17 件通過（0 fail）。
  - **構文・Manifest・セキュリティ確認**: 全 JS の `node --check` 通過、`extension/manifest.json` は MV3 / `permissions: []` / 最小限 4 オリジン（`x.com`, `twitter.com`, `analytics.x.com`, `analytics.twitter.com`）。外部 CDN・外部ライブラリ・外部通信・認証情報参照なしを確認。
  - **PM レビュー修正（2点）**:
    1. `extension/src/chart.js`: 対数モードで Y 軸の `0` と `1` ラベルが近接していたため、近接ラベル間引き（最小 14px 間隔）を追加し再検証。
    2. `extension/src/inject.js` + `extension/src/content.js`: `document_start` → `document_idle` 間の早期 API レスポンス取りこぼしを防ぐため、`inject.js` 側リングバッファ（最大20件）＋ `CONTENT_READY` 再送ハンドシェイクを追加。
  - **デモ描画検収（ヘッドレス Chrome 158.0.8127.108, 1280x820）**: `screenshots/` に 5 枚保存し目視確認済み:
    - `screenshots/demo-linear.png`: 元の線形（1日の2,000万スパイクで残り364日が潰れる問題再現）
    - `screenshots/demo-log.png`: 対数スケール（`log10(value+1)`、実数目盛 `0〜10M`、ホバーツールチップ確認）
    - `screenshots/demo-clip-p99.png`: 外れ値クリップ P99（超過日をアンバー＋▲＋CLIP 破線＋実数ツールチップ表示）
    - `screenshots/demo-clip-p95.png`: 外れ値クリップ P95 切替確認
    - `screenshots/demo-follows-clip.png`: 系列セレクタでフォロー推移切替＋P99 クリップ確認
  - **未検証範囲（明記）**: ログイン済みの実 `x.com/i/account_analytics` 画面上での拡張読み込み・実 API 傍受・実画面スクリーンショットは、本環境から Chrome ログイン済みプロファイルへアクセスできないため未実施。本人環境の Chrome（`chrome://extensions`）で `extension/` を読み込んで実画面確認を行う必要あり。
- 2026-12-07 13:10 担当（シロ）追加検証: SSHではプロファイル複製自体は可能（Neon側はT3文脈でTCCブロックだった点と相違）。ただし複製プロファイル＋ヘッドレスChrome（GUIセッション／LaunchAgent経由）はプロセスがアイドルのまま停止し、実画面スクリーンショット取得には至らず。試行用のLaunchAgent・スクリプト・複製プロファイル（ログイン情報を含む）は全て削除済み。実画面確認は本人Chromeでの読み込み確認が残作業。
