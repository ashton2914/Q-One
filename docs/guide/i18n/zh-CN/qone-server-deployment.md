# Q-One Server — 部署指南

[← 返回 Q-One 文档中心](./README.md)

在您的内部网络或云端虚拟机上托管 **Q-One Server**，支持端到端加密 RPC/WebSocket 传输（`E2EE`）、可选的服务端 `.qone` 加密与服务器密钥链、嵌套团队以及零件级访问控制。

## 一键部署

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
```

自定义主机/端口/数据目录或从源码构建：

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

## 首次运行配置

启动完成后：

1. 在浏览器中打开 `http://<server-ip>:8742/web/`。
2. 创建初始 **Root Admin**（根管理员）账户。
3. 解锁**服务器密钥链（Server Keychain）**（如果启用了服务端 `.qone` 加密模式）。
4. 在 **Q-One Desktop** 中通过 **Server Manager（服务器管理器）** 连接服务器。

## 部署资源

所有部署脚本和容器定义均位于 [`deploy/qone-server/`](../../../../deploy/qone-server/)：

- [`install.sh`](../../../../deploy/qone-server/install.sh) — Linux / macOS 安装脚本
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Windows PowerShell 安装脚本
- [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) 与 [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) — 容器化部署
