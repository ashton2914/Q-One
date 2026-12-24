# Q-One Server 部署指南

[← 返回 Q-One 文档首页](./README.md)

在内网或云主机部署 **Q-One Server**，提供端到端加密（`E2EE`）的 RPC/WebSocket 协同传输、可选的 Server Keychain 服务端 `.qone` 加密、嵌套团队及零件级访问控制。

> **版本兼容性**：为最大程度保障项目数据完整性，**Q-One 桌面端**在握手阶段要求 **Q-One Server** 的**前两位版本号（`major.minor`）严格相等**（例如 `0.1.x`，第三位修订号可不严格相等）。

---

## 1. Docker Compose 部署（推荐 — 直接拉取 GHCR 镜像）

在任意安装了 Docker 的设备上（无需克隆源码、无需 Rust/Node 编译环境），直接从 GitHub Container Registry（`ghcr.io`）拉取官方多架构镜像（`linux/amd64`、`linux/arm64`）：

### 稳定版本（从 `main` 构建 → `stable` / `latest`）

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=stable docker compose up -d
```

### 测试版本（从 `dev` 构建 → `dev`）

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=dev docker compose up -d
```

如需在后续 `docker compose pull && docker compose up -d` 时持久化所选频道，可在 `docker-compose.yml` 同级目录创建 `.env` 文件：

```env
# 生产环境使用 `stable`（或 `latest` / 固定版本号如 `0.1.1`），测试环境使用 `dev`
QONE_SERVER_TAG=stable
```

若 GHCR 包为私有权限，请先使用具备 `read:packages` 权限的 GitHub PAT 登录：

```bash
docker login ghcr.io -u <github-username>
```

如需从本地源码构建并启动：

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
```

---

## 2. 从源码编译安装（一键脚本）

Q-One Server 不再随 GitHub Release 发布预编译二进制文件；一键脚本会从对应分支（稳定版 `main` / 测试版 `dev`）拉取代码并在本地编译安装（需提前安装 `git`、`cargo`、`npm`）：

### Linux / macOS

- **稳定版本（`main`）**：
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
  ```
- **测试版本（`dev`）**：
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
  ```

### Windows（PowerShell）

- **稳定版本（`main`）**：
  ```powershell
  irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex
  ```
- **测试版本（`dev`）**：
  ```powershell
  $env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
  ```

---

## 首次启动配置

启动完成后：

1. 在浏览器中打开 `http://<服务器IP>:8742/web/`。
2. 创建初始 **Root Admin** 管理员账号。
3. 解锁 **Server Keychain**（如启用了服务端 `.qone` 加密模式）。
4. 在 **Q-One 桌面端** 中通过 **Server Manager** 连接。

## 部署资源

所有部署脚本与容器定义均位于 [`deploy/qone-server/`](../../../../deploy/qone-server/)：

- [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) 与 [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) — 基于 GHCR 镜像的容器化部署（推荐）
- [`docker-compose.build.yml`](../../../../deploy/qone-server/docker-compose.build.yml) — 本地源码构建的 Compose 覆盖配置
- [`publish-ghcr.sh`](../../../../deploy/qone-server/publish-ghcr.sh) — 多架构 GHCR 构建与推送脚本
- [`install.sh`](../../../../deploy/qone-server/install.sh) — Linux / macOS 源码编译安装脚本（`main` / `dev`）
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Windows PowerShell 源码编译安装脚本（`main` / `dev`）
