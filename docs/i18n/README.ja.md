<div align="center">
  <img src="../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="96" height="96" />

  <h1>Q-One</h1>

  <p><strong>すべての人のためのオールインワン品質管理ハブ</strong></p>

  <p>
    <a href="https://github.com/ashton2914/Q-One/releases/latest">
      <img src="https://img.shields.io/github/v/release/ashton2914/Q-One?label=stable&style=flat-square&color=10b981" alt="Latest Stable Release" />
    </a>
    <a href="https://github.com/ashton2914/Q-One/releases">
      <img src="https://img.shields.io/github/v/release/ashton2914/Q-One?include_prereleases&label=pre-release&style=flat-square&color=f59e0b" alt="Latest Pre-release" />
    </a>
    <a href="../../LICENSE">
      <img src="https://img.shields.io/github/license/ashton2914/Q-One?style=flat-square&color=525252" alt="MIT License" />
    </a>
  </p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <a href="./README.vi.md">Tiếng Việt</a> ·
    <strong>日本語</strong> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.fr.md">Français</a> ·
    <a href="./README.de.md">Deutsch</a> ·
    <a href="./README.es.md">Español</a>
  </p>
</div>

## 設計思想

**Q-One** は **Quality in One** を意味します。エンドツーエンド（End-to-End）の品質要件と結果をひとつのワークスペースに統合し、次の 2 つの軸で連携させることを設計思想としています。

- **時間軸**：製品ライフサイクルのあらゆる段階を接続します——製品管理設計・故障モード影響解析（FMEA）、設計図面と個別の要求仕様、測定システムの設計・検証・解析、工程検証と解析、そして工程内管理・歩留まり追跡・継続的改善までを一貫してつなぎます。
- **空間軸**：原材料から部品、システムアセンブリに至るすべての階層と製造ステップを網羅し、すべての部品および受入検査から完成品出荷までの各工程を連携させます。

最小限の依存関係、低い動作要件、クロスプラットフォーム対応、そして完全なオフライン動作を徹底することで、多様かつ要求の厳しい、セキュリティ重視の製造現場でも確実に稼働するよう設計されています。

## コア構成

Q-One エコシステムは、以下の 3 つの統合コンポーネントで構成されています。

- **Q-One**：すべてのユーザーワークフローおよび操作を担うデスクトップアプリケーション。
- **Q-One Server**：プロジェクトファイルのクラウドホスティング、マルチユーザーコラボレーション、権限管理を提供するサーバーアプリケーション。
- **Q-One SFC**：Q-One が開発した製造現場管理システム（Shop-Floor Control / SFC）。

これら 3 つのコンポーネントが連携し、完全な Q-One プラットフォームを構成します。

## ミッション

私たちのミッションは、世界中の製造品質管理に携わる方々へ、効率的で実用性が高く、完全に自立制御可能なソリューションを提供し、生産性向上と品質リスクの低減を支援することです。

**Q-One** は自由ソフトウェア（Libre Software）であり、MIT License のもとでオープンソースとして公開し続けます。**Q-One Server** はコア機能をオープンソースとして維持しつつ、将来的には企業向けの有償ライセンスを提供する予定です。**Q-One SFC** は企業利用向けに開発されており、商用ライセンスが必要です。

## ドキュメント

公開ドキュメントハブから利用ガイドやデプロイ手順をご確認いただけます：

- **[Q-One ドキュメント](../guide/README.md)** — Q-One Desktop、Q-One Server、Q-One SFC の公開ドキュメントハブ。
- **[Q-One Server デプロイガイド](../guide/qone-server-deployment.md)** — Linux / macOS / Windows / Docker Compose ワンクリックデプロイと初期設定。

## ライセンス

本プロジェクトは [MIT License](../../LICENSE) のもとで公開されています。
