# x-analytics-readable-graph

目的: X（Twitter）アカウントアナリティクスで、1日の万バズに Y軸が引っ張られて残りの日が潰れるグラフを、読める形に描き直す Chrome 拡張。
状態: 進行中（2026-12-07 開始）
正の仕様: SPEC.md / 調査: RECON.md（実装過程で作成） / 進捗: PROGRESS.md

## 読み込み手順（完成後）
1. Mac で Chrome を開き chrome://extensions を開く
2. 右上「デベロッパーモード」を ON
3. 「パッケージ化されていない拡張機能を読み込む」で、このフォルダ直下の `extension/` フォルダを選ぶ
4. x.com のアナリティクス画面を開く（または再読み込みする）
