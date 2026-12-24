# Q-One Server — デプロイガイド

[← Q-One ドキュメントに戻る](./README.md)

エンドツーエンド暗号化 RPC/WebSocket 通信（`E2EE`）、Server Keychain によるオプションのサーバー側 `.qone` 暗号化、ネストされたチーム、およびパーツ単位のアクセス制御を備えた **Q-One Server** を、社内ネットワークまたはクラウド VM 上でホストできます。

## ワンクリックデプロイ

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
```

ホスト/ポート/データディレクトリのカスタマイズまたはソースビルド：

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --host 0.0.0.0 --port 8742 --from-source
```

### Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
```

### Docker Compose

```bash
docker compose -f deploy/qone-server/docker-compose.yml up -d --build
```

## 初回セットアップ

起動後の手順：

1. ブラウザーで `http://<server-ip>:8742/web/` を開きます。
2. 初期の **Root Admin** アカウントを作成します。
3. **Server Keychain** のロックを解除します（サーバー側 `.qone` 暗号化モードが有効な場合）。
4. **Q-One Desktop** の **Q-One Server マネージャー** から接続します。

## デプロイアセット

すべてのデプロイスクリプトおよびコンテナ定義は [`deploy/qone-server/`](../../../../deploy/qone-server/) に格納されています：

- [`install.sh`](../../../../deploy/qone-server/install.sh) — Linux / macOS インストーラー
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Windows PowerShell インストーラー
- [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) & [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) — コンテナ化デプロイ
