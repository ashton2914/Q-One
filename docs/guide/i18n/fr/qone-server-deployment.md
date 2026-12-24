# Q-One Server — Guide de déploiement

[← Retour à la documentation Q-One](./README.md)

Hébergez **Q-One Server** sur votre réseau interne ou sur une VM cloud avec transport RPC/WebSocket chiffré de bout en bout (`E2EE`), chiffrement `.qone` optionnel côté serveur via un Server Keychain, équipes imbriquées (Teams) et contrôle d'accès au niveau des pièces.

## Déploiement en un clic

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
```

Hôte, port, répertoire de données personnalisé ou compilation depuis les sources :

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

## Configuration initiale

Après le démarrage :

1. Ouvrez `http://<server-ip>:8742/web/` dans votre navigateur.
2. Créez le compte **Root Admin** initial.
3. Déverrouillez le **Server Keychain** (si le mode de chiffrement `.qone` côté serveur est activé).
4. Connectez-vous depuis **Q-One Desktop** via **Server Manager**.

## Ressources de déploiement

Tous les scripts de déploiement et définitions de conteneurs se trouvent dans [`deploy/qone-server/`](../../../../deploy/qone-server/) :

- [`install.sh`](../../../../deploy/qone-server/install.sh) — Installateur Linux / macOS
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Installateur Windows PowerShell
- [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) & [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) — Déploiement conteneurisé
