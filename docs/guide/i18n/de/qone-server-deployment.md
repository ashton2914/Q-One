# Q-One Server – Bereitstellungsleitfaden

[← Zurück zur Q-One-Dokumentation](./README.md)

Hosten Sie **Q-One Server** in Ihrem internen Netzwerk oder auf einer Cloud-VM mit Ende-zu-Ende-verschlüsseltem RPC/WebSocket-Transport (`E2EE`), optionaler serverseitiger `.qone`-Verschlüsselung über eine Server Keychain, verschachtelten Teams und teilebasierter Zugriffskontrolle.

> **Versionskompatibilität**: Um die Integrität der Projektdaten maximal zu schützen, erfordert **Q-One Desktop** beim Handshake eine übereinstimmende **`major.minor`**-Version von **Q-One Server** (z. B. `0.1.x`; Patch-Versionen dürfen abweichen).

---

## 1. Docker Compose (Empfohlen — Vorgebautes GHCR-Image)

Auf jedem Zielrechner mit installiertem Docker (kein Source-Checkout und keine Rust/Node-Toolchain erforderlich) können Sie das offizielle Multi-Architektur-Image (`linux/amd64`, `linux/arm64`) direkt aus der GitHub Container Registry (`ghcr.io`) beziehen:

### Stabile Version (`main` → `stable` / `latest`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=stable docker compose up -d
```

### Entwicklungs- / Testversion (`dev` → `dev`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=dev docker compose up -d
```

Um Ihre Kanalwahl über `docker compose pull && docker compose up -d` beizubehalten, legen Sie neben `docker-compose.yml` eine `.env`-Datei an:

```env
# Verwenden Sie `stable` (oder `latest` / z. B. `0.1.1`) für Produktion, oder `dev` für Tests
QONE_SERVER_TAG=stable
```

Wenn das GHCR-Paket privat ist, melden Sie sich zuerst mit einem GitHub PAT (`read:packages`) an:

```bash
docker login ghcr.io -u <github-username>
```

Für einen lokalen Build aus den Quellen statt GHCR:

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
```

---

## 2. Aus dem Quellcode kompilieren (Ein-Klick-Skripte)

Q-One Server-Binärdateien werden nicht mehr über GitHub Releases verteilt. Die Skripte klonen den gewählten Branch (`main` für Stable, `dev` für Dev) und kompilieren lokal (erfordert `git`, `cargo` und `npm`):

### Linux / macOS

- **Stabil (`main`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
  ```
- **Entwicklung / Test (`dev`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
  ```

### Windows (PowerShell)

- **Stabil (`main`)**:
  ```powershell
  irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex
  ```
- **Entwicklung / Test (`dev`)**:
  ```powershell
  $env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
  ```

---

## Ersteinrichtung

Nach dem Start:

1. Öffnen Sie `http://<server-ip>:8742/web/` im Browser.
2. Erstellen Sie das initiale **Root Admin**-Konto.
3. Entsperren Sie die **Server Keychain** (falls die serverseitige `.qone`-Verschlüsselung aktiviert ist).
4. Verbinden Sie sich über **Server Manager** in **Q-One Desktop**.

## Bereitstellungsressourcen

Alle Skripte und Container-Definitionen befinden sich in [`deploy/qone-server/`](../../../../deploy/qone-server/):

- [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) & [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) — Container-Bereitstellung über GHCR (Empfohlen)
- [`docker-compose.build.yml`](../../../../deploy/qone-server/docker-compose.build.yml) — Compose-Override für lokale Source-Builds
- [`publish-ghcr.sh`](../../../../deploy/qone-server/publish-ghcr.sh) — Multi-Arch-GHCR-Build- & Push-Hilfsskript
- [`install.sh`](../../../../deploy/qone-server/install.sh) — Linux / macOS Source-Installer (`main` / `dev`)
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Windows PowerShell Source-Installer (`main` / `dev`)
