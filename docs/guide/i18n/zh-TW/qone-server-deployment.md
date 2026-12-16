# Q-One Server — 部署指南

[← 返回 Q-One 文件中心](./README.md)

在您的內部網路或雲端虛擬機上託管 **Q-One Server**，支援端對端加密 RPC/WebSocket 傳輸（`E2EE`）、可選的伺服器端 `.qone` 加密與伺服器金鑰鏈、巢狀團隊以及零件級存取控制。

## 一鍵部署

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
```

自訂主機/連接埠/資料目錄或從原始碼建置：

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

## 首次執行設定

啟動完成後：

1. 在瀏覽器中開啟 `http://<server-ip>:8742/web/`。
2. 建立初始 **Root Admin**（根管理員）帳戶。
3. 解鎖**伺服器金鑰鏈（Server Keychain）**（若已啟用伺服器端 `.qone` 加密模式）。
4. 在 **Q-One Desktop** 中透過 **Server Manager（伺服器管理員）** 連線伺服器。

## 部署資源

所有部署腳本與容器定義皆位於 [`deploy/qone-server/`](../../../../deploy/qone-server/)：

- [`install.sh`](../../../../deploy/qone-server/install.sh) — Linux / macOS 安裝腳本
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Windows PowerShell 安裝腳本
- [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) 與 [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) — 容器化部署
