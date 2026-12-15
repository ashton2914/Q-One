# Q-One Server — Deployment Guide

[← Back to Q-One Documentation](./README.md) · [Repository README](../../README.md)

Host **Q-One Server** on your internal network or cloud VM with end-to-end encrypted RPC/WebSocket transport (`E2EE`), optional server-side `.qone` encryption with a Server Keychain, nested Teams, and part-level access control.

## One-Click Deployment

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
```

Custom host/port/data directory or source build:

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

## First-Run Setup

After startup:

1. Open `http://<server-ip>:8742/web/` in your browser.
2. Create the initial **Root Admin** account.
3. Unlock the **Server Keychain** (if server-side `.qone` encryption mode is enabled).
4. Connect from **Q-One Desktop** via **Server Manager**.

## Deployment Assets

All deployment scripts and container definitions live in [`deploy/qone-server/`](../../deploy/qone-server/):

- [`install.sh`](../../deploy/qone-server/install.sh) — Linux / macOS installer
- [`install.ps1`](../../deploy/qone-server/install.ps1) — Windows PowerShell installer
- [`Dockerfile`](../../deploy/qone-server/Dockerfile) & [`docker-compose.yml`](../../deploy/qone-server/docker-compose.yml) — Containerized deployment
