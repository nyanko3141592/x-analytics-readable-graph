# PMブリーフ (Neon向け, 圧縮形)
目的: SPEC.md の Chrome拡張を、調査→Kimi実装→検収まで回す。
読むファイル: SPEC.md, README.md, PROGRESS.md（この3つのみ。リポジトリ全読み禁止）
現状: フォルダ作成直後。コードなし。調査未実施。
あなたの作業:
1. RECON: mini の Chrome ログイン済みプロファイルを複製し（本体は触らない）、ヘッドレスChrome等で Xアナリティクス画面を開いて、URL・ページが叩くAPI・レスポンスJSON構造（系列フィールド）を実地確認し RECON.md に記録。塞がれたら塞がれた事実と代替経路（汎用傍受方式で成立させる）を明記。
2. Kimi実装ブリーフを BRIEF-KIMI.md に圧縮形で書き、T3 provider kimi (sonnet tier) スレッドを1本だけ起動して実装させる（並行2本まで、1スレッド1タスク）。
3. 検収: テスト実行結果、demoスクリーンショット、可能なら実画面スクリーンショットを確認し、結果を PROGRESS.md に書き戻す。
完了条件: extension/ 一式 + tests通過 + screenshots/ + README読み込み手順が揃うこと。
