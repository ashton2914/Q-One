# Q-One Server — Bereitstellungsleitfaden

[← Zurück zur Q-One Dokumentation](./README.md)

Betreiben Sie **Q-One Server** in Ihrem internen Netzwerk oder auf einer Cloud-VM mit Ende-zu-Ende-verschlüsseltem RPC/WebSocket-Transport (`E2EE`), optionaler serverseitiger `.qone`-Verschlüsselung über einen Server-Schlüsselbund, verschachtelten Teams und Zugriffssteuerung auf Teileebene.

## Ein-Klick-Bereitstellung

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
```

Benutzerdefinierter Host, Port, Datenverzeichnis oder Build aus dem Quellcode:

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

## Ersteinrichtung

Nach dem Start:

1. Öffnen Sie `http://<server-ip>:8742/web/` in Ihrem Browser.
2. Erstellen Sie das initiale **Root-Admin**-Konto.
3. Entsperren Sie den **Server-Schlüsselbund** (falls der serverseitige `.qone`-Verschlüsselungsmodus aktiviert ist).
4. Verbinden Sie sich von **Q-One Desktop** aus über den **Q-One Server-Manager**.

## Bereitstellungsdateien

Alle Bereitstellungsskripte und Container-Definitionen befinden sich in [`deploy/qone-server/`](../../../../deploy/qone-server/):

- [`install.sh`](../../../../deploy/qone-server/install.sh) — Installer für Linux / macOS
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Installer für Windows PowerShell
- [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) & [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) — Containerisierte Bereitstellung
