<div align="center">
  <img src="src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="96" height="96" />

  <h1>Q-One</h1>

  <p><strong>All-in-one quality management hub for EVERYONE</strong></p>

  <p>
    <a href="https://github.com/ashton2914/Q-One/releases/latest">
      <img src="https://img.shields.io/github/v/release/ashton2914/Q-One?label=stable&style=flat-square&color=10b981" alt="Latest Stable Release" />
    </a>
    <a href="https://github.com/ashton2914/Q-One/releases">
      <img src="https://img.shields.io/github/v/release/ashton2914/Q-One?include_prereleases&label=pre-release&style=flat-square&color=f59e0b" alt="Latest Pre-release" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/github/license/ashton2914/Q-One?style=flat-square&color=525252" alt="MIT License" />
    </a>
  </p>
</div>

## Q-One Server — One-Click Deployment

Host **Q-One Server** on your internal network or cloud VM with end-to-end encrypted RPC/WebSocket transport (`E2EE`), optional server-side `.qone` encryption, nested Teams, and part-level access control.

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

After startup, open `http://<server-ip>:8742/web/` in your browser to create the initial Root Admin account, unlock the Server Keychain, and connect from Q-One Desktop via **Server Manager**.

## License

This project is licensed under the [MIT License](./LICENSE).
