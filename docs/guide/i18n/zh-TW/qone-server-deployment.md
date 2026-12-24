# Q-One Server 部署指南

[← 返回 Q-One 文件首頁](./README.md)

在內網或雲端主機部署 **Q-One Server**，提供端對端加密（`E2EE`）的 RPC/WebSocket 協同傳輸、可選的 Server Keychain 伺服端 `.qone` 加密、巢狀團隊及零件級存取控制。

> **版本相容性**：為最大程度保障專案資料完整性，**Q-One 桌面端**在交握階段要求 **Q-One Server** 的**前兩位版本號（`major.minor`）嚴格相等**（例如 `0.1.x`，第三位修訂號可不嚴格相等）。

---

## 1. Docker Compose 部署（推薦 — 直接拉取 GHCR 映像）

在任何已安裝 Docker 的設備上（無需複製原始碼、無需 Rust/Node 編譯環境），直接從 GitHub Container Registry（`ghcr.io`）拉取官方多架構映像（`linux/amd64`、`linux/arm64`）：

### 穩定版本（從 `main` 建置 → `stable` / `latest`）

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=stable docker compose up -d
```

### 測試版本（從 `dev` 建置 → `dev`）

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=dev docker compose up -d
```

如需在後續 `docker compose pull && docker compose up -d` 時保留所選頻道，可在 `docker-compose.yml` 同層目錄建立 `.env` 檔案：

```env
# 正式環境使用 `stable`（或 `latest` / 指定版本如 `0.1.1`），測試環境使用 `dev`
QONE_SERVER_TAG=stable
```

若 GHCR 套件為私有權限，請先使用具備 `read:packages` 權限的 GitHub PAT 登入：

```bash
docker login ghcr.io -u <github-username>
```

如需從本地原始碼建置並啟動：

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
```

---

## 2. 從原始碼編譯安裝（一鍵腳本）

Q-One Server 不再隨 GitHub Release 發布預編譯二進位檔；一鍵腳本會從對應分支（穩定版 `main` / 測試版 `dev`）拉取程式碼並在本地編譯安裝（需先安裝 `git`、`cargo`、`npm`）：

### Linux / macOS

- **穩定版本（`main`）**：
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
  ```
- **測試版本（`dev`）**：
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
  ```

### Windows（PowerShell）

- **穩定版本（`main`）**：
  ```powershell
  irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex
  ```
- **測試版本（`dev`）**：
  ```powershell
  $env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
  ```

---

## 首次啟動設定

啟動完成後：

1. 在瀏覽器開啟 `http://<伺服器IP>:8742/web/`。
2. 建立初始 **Root Admin** 管理員帳號。
3. 解鎖 **Server Keychain**（如已啟用伺服端 `.qone` 加密模式）。
4. 在 **Q-One 桌面端** 透過 **Server Manager** 連線。

## 部署資源

所有部署腳本與容器定義均位於 [`deploy/qone-server/`](../../../../deploy/qone-server/)：

- [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) 與 [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) — 透過 GHCR 映像進行容器化部署（推薦）
- [`docker-compose.build.yml`](../../../../deploy/qone-server/docker-compose.build.yml) — 本地原始碼建置的 Compose 覆寫設定
- [`publish-ghcr.sh`](../../../../deploy/qone-server/publish-ghcr.sh) — 多架構 GHCR 建置與推送腳本
- [`install.sh`](../../../../deploy/qone-server/install.sh) — Linux / macOS 原始碼編譯安裝腳本（`main` / `dev`）
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Windows PowerShell 原始碼編譯安裝腳本（`main` / `dev`）
