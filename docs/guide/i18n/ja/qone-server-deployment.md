# Q-One Server デプロイガイド

[← Q-One ドキュメントへ戻る](./README.md)

エンドツーエンド暗号化（`E2EE`）の RPC/WebSocket 通信、Server Keychain によるオプションのサーバー側 `.qone` 暗号化、階層型チーム、部品単位のアクセス制御を備えた **Q-One Server** を社内ネットワークやクラウド VM にホストします。

> **バージョン互換性**: プロジェクトデータの整合性を最大限に保護するため、**Q-One Desktop** はハンドシェイク時に **Q-One Server** の **`major.minor` バージョン**が一致することを要求します（例: `0.1.x`、パッチ番号は異なっても構いません）。

---

## 1. Docker Compose デプロイ（推奨 — GHCR ビルド済みイメージ）

Docker がインストールされた任意のマシンで（ソースコードや Rust/Node 環境不要）、GitHub Container Registry（`ghcr.io`）からマルチアーキテクチャ（`linux/amd64`、`linux/arm64`）イメージを直接取得できます：

### 安定版（`main` ビルド → `stable` / `latest`）

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=stable docker compose up -d
```

### 開発・テスト版（`dev` ビルド → `dev`）

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=dev docker compose up -d
```

`docker compose pull && docker compose up -d` の際に選択したチャネルを保持するには、`docker-compose.yml` と同じディレクトリに `.env` を作成します：

```env
# 本番環境では `stable`（または `latest` / `0.1.1` などの固定バージョン）、テスト環境では `dev`
QONE_SERVER_TAG=stable
```

GHCR パッケージがプライベートの場合は、`read:packages` 権限を持つ GitHub PAT で先にログインしてください：

```bash
docker login ghcr.io -u <github-username>
```

ローカルソースからビルドして起動する場合：

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
```

---

## 2. ソースからビルドしてインストール（ワンクリックスクリプト）

Q-One Server のバイナリは GitHub Releases には同梱されなくなりました。ワンクリックスクリプトは選択したブランチ（安定版 `main` / テスト版 `dev`）をクローンしてローカルでコンパイルします（`git`、`cargo`、`npm` が必要）：

### Linux / macOS

- **安定版（`main`）**：
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
  ```
- **開発・テスト版（`dev`）**：
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
  ```

### Windows（PowerShell）

- **安定版（`main`）**：
  ```powershell
  irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex
  ```
- **開発・テスト版（`dev`）**：
  ```powershell
  $env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
  ```

---

## 初回起動セットアップ

起動後：

1. ブラウザで `http://<server-ip>:8742/web/` を開きます。
2. 初期の **Root Admin** アカウントを作成します。
3. **Server Keychain** のロックを解除します（サーバー側 `.qone` 暗号化モードが有効な場合）。
4. **Q-One Desktop** の **Server Manager** から接続します。

## デプロイリソース

すべてのデプロイスクリプトとコンテナ定義は [`deploy/qone-server/`](../../../../deploy/qone-server/) にあります：

- [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) & [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) — GHCR 経由のコンテナデプロイ（推奨）
- [`docker-compose.build.yml`](../../../../deploy/qone-server/docker-compose.build.yml) — ローカルソースビルド用 Compose オーバーライド
- [`publish-ghcr.sh`](../../../../deploy/qone-server/publish-ghcr.sh) — マルチアーキテクチャ GHCR ビルド＆プッシュスクリプト
- [`install.sh`](../../../../deploy/qone-server/install.sh) — Linux / macOS ソースビルドインストーラー（`main` / `dev`）
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Windows PowerShell ソースビルドインストーラー（`main` / `dev`）
