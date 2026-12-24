# Q-One Server — Deployment Guide

[← Back to Q-One Documentation](./README.md)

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

### Docker Compose (GHCR Image)

On any target machine with Docker installed (no source checkout or Rust/Node toolchain required), copy [`docker-compose.yml`](../../deploy/qone-server/docker-compose.yml) and run:

```bash
# If the GHCR package is private, log in first with a GitHub PAT (read:packages)
docker login ghcr.io -u <github-username>

docker compose pull
docker compose up -d
```

#### Release Channels (`QONE_SERVER_TAG`)

- **Stable channel** (published from `main`): `QONE_SERVER_TAG=latest` (default) or `QONE_SERVER_TAG=stable` (or pin a specific version such as `0.1.1`).
- **Dev / test channel** (published from `dev`): `QONE_SERVER_TAG=dev` (never overwrites `latest` or `stable`).

To switch a server to the `dev` channel, create a `.env` file next to `docker-compose.yml`:

```env
QONE_SERVER_TAG=dev
```

Then pull and recreate the container:

```bash
docker compose pull
docker compose up -d
```

To build and push a multi-arch (`linux/amd64`, `linux/arm64`) image from your own machine to GHCR:

```bash
docker login ghcr.io -u <github-username>
./deploy/qone-server/publish-ghcr.sh
```

To build and run locally from source instead of pulling from GHCR:

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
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
- [`Dockerfile`](../../deploy/qone-server/Dockerfile) & [`docker-compose.yml`](../../deploy/qone-server/docker-compose.yml) — Containerized deployment via GHCR
- [`docker-compose.build.yml`](../../deploy/qone-server/docker-compose.build.yml) — Compose override for local source builds
- [`publish-ghcr.sh`](../../deploy/qone-server/publish-ghcr.sh) — Multi-arch GHCR build & push helper
