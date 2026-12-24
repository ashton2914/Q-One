# Q-One Server — Deployment Guide

[← Back to Q-One Documentation](./README.md)

Host **Q-One Server** on your internal network or cloud VM with end-to-end encrypted RPC/WebSocket transport (`E2EE`), optional server-side `.qone` encryption with a Server Keychain, nested Teams, and part-level access control.

> **Version Compatibility**: To maximize project data integrity, **Q-One Desktop** requires a matching **`major.minor`** **Q-One Server** version during handshake (e.g., `0.1.x`; patch versions may differ).

---

## 1. Docker Compose (Recommended — Prebuilt GHCR Image)

On any target machine with Docker installed (no source checkout or Rust/Node toolchain required), pull the official multi-arch (`linux/amd64`, `linux/arm64`) image directly from GitHub Container Registry (`ghcr.io`):

### Stable Channel (`main` → `stable` / `latest`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=stable docker compose up -d
```

### Dev / Test Channel (`dev` → `dev`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=dev docker compose up -d
```

To persist your channel selection across `docker compose pull && docker compose up -d`, create a `.env` file next to `docker-compose.yml`:

```env
# Use `stable` (or `latest` / pinned e.g. `0.1.1`) for production, or `dev` for testing
QONE_SERVER_TAG=stable
```

If the GHCR package is private, log in first with a GitHub PAT (`read:packages`):

```bash
docker login ghcr.io -u <github-username>
```

To build locally from source instead of pulling from GHCR:

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
```

---

## 2. Build from Source (One-Click Scripts)

Q-One Server binaries are no longer attached to GitHub Releases. The one-click scripts clone the selected branch (`main` for Stable, `dev` for Dev) and compile locally (requires `git`, `cargo`, and `npm`):

### Linux / macOS

- **Stable (`main`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
  ```
- **Dev (`dev`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
  ```

### Windows (PowerShell)

- **Stable (`main`)**:
  ```powershell
  irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex
  ```
- **Dev (`dev`)**:
  ```powershell
  $env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
  ```

---

## First-Run Setup

After startup:

1. Open `http://<server-ip>:8742/web/` in your browser.
2. Create the initial **Root Admin** account.
3. Unlock the **Server Keychain** (if server-side `.qone` encryption mode is enabled).
4. Connect from **Q-One Desktop** via **Server Manager**.

## Deployment Assets

All deployment scripts and container definitions live in [`deploy/qone-server/`](../../deploy/qone-server/):

- [`docker-compose.yml`](../../deploy/qone-server/docker-compose.yml) & [`Dockerfile`](../../deploy/qone-server/Dockerfile) — Containerized deployment via GHCR (Recommended)
- [`docker-compose.build.yml`](../../deploy/qone-server/docker-compose.build.yml) — Compose override for local source builds
- [`publish-ghcr.sh`](../../deploy/qone-server/publish-ghcr.sh) — Multi-arch GHCR build & push helper
- [`install.sh`](../../deploy/qone-server/install.sh) — Linux / macOS source-build installer (`main` / `dev`)
- [`install.ps1`](../../deploy/qone-server/install.ps1) — Windows PowerShell source-build installer (`main` / `dev`)
