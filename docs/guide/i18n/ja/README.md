<div align="center">
  <img src="../../../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="72" height="72" />

  <h1>Q-One ドキュメント</h1>

  <p><strong>Q-One エコシステムの公開ユーザーガイド、デプロイリファレンス、プラットフォームドキュメント</strong></p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="../zh-CN/README.md">简体中文</a> ·
    <a href="../zh-TW/README.md">繁體中文</a> ·
    <a href="../vi/README.md">Tiếng Việt</a> ·
    <strong>日本語</strong> ·
    <a href="../ko/README.md">한국어</a> ·
    <a href="../fr/README.md">Français</a> ·
    <a href="../de/README.md">Deutsch</a> ·
    <a href="../es/README.md">Español</a>
  </p>
</div>

---

**Q-One** 公開ドキュメントハブへようこそ。ここでは、Q-One の 3 つのコアコンポーネントに関するユーザー向けガイド、デプロイ手順、およびプラットフォームリファレンスを提供しています。

## 目次

### Q-One Desktop

エンジニアリング図面、バルーン付けと注記セット（Annotset）、計測設計（MTD）、および測定分析のための主要なワークステーションとして機能するクロスプラットフォームのデスクトップアプリケーションです。

- **[プロジェクト & パーツツリー](./desktop/project.md)** — `.qone` アーカイブ構造、暗号化、シングルライターロック、およびアセンブリ BOM パーツツリーの作成。
- **[図面 & 注記](./desktop/drawing.md)** — 図面バージョンのライフサイクル、Annotset 作成、テーブル形式での一括編集、ディスカッション、ロック、コピー、および比較。
- **[計測設計 (MTD)](./desktop/metrology.md)** — ラボおよび現場ゲージの測定計画、CAD 図形、GRR/ARR 検証データ入力、および MSA 分析ダッシュボード。
- **[測定 & 分析](./desktop/measurement.md)** — FAI/CPK/General データセット、非破壊の測定範囲（Scope）、統計分析チャート、および CPK サマリーレポート。

### Q-One Server

クラウドプロジェクト保存、リアルタイムのマルチユーザーコラボレーション、エンドツーエンド暗号化 RPC/WebSocket 通信（`E2EE`）、Server Keychain によるオプションのサーバー側 `.qone` 暗号化、ネストされたチーム、およびパーツ単位のアクセス制御を備えたセルフホスト型サーバーです。

- **[Q-One Server デプロイガイド](./qone-server-deployment.md)** — Linux、macOS、Windows、Docker Compose 向けのワンクリックインストールスクリプト、および初期 Web UI セットアップ。

### Q-One SFC

製造実行、工程内品質追跡、およびエンタープライズ製造連携のための現場管理（SFC）システムです。

- *エンタープライズ向けのデプロイおよび連携ガイドは今後こちらに公開されます。*
