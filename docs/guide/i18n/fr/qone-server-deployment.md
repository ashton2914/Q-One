# Guide de déploiement Q-One Server

[← Retour à la documentation Q-One](./README.md)

Hébergez **Q-One Server** sur votre réseau interne ou VM cloud avec transport RPC/WebSocket chiffré de bout en bout (`E2EE`), chiffrement `.qone` côté serveur optionnel via Server Keychain, équipes imbriquées et contrôle d'accès par pièce.

> **Compatibilité de version** : Pour protéger au maximum l'intégrité des données, **Q-One Desktop** exige une correspondance sur **`major.minor`** avec **Q-One Server** lors du handshake (par ex. `0.1.x` ; les versions de correctif peuvent différer).

---

## 1. Docker Compose (Recommandé — Image GHCR précompilée)

Sur toute machine équipée de Docker (sans dépôt source ni chaîne Rust/Node), récupérez directement l'image multi-architecture (`linux/amd64`, `linux/arm64`) depuis GitHub Container Registry (`ghcr.io`) :

### Canal Stable (`main` → `stable` / `latest`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=stable docker compose up -d
```

### Canal Dev / Test (`dev` → `dev`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=dev docker compose up -d
```

Pour conserver votre choix de canal lors de `docker compose pull && docker compose up -d`, créez un fichier `.env` à côté de `docker-compose.yml` :

```env
# Utilisez `stable` (ou `latest` / ex. `0.1.1`) en production, ou `dev` pour les tests
QONE_SERVER_TAG=stable
```

Si le paquet GHCR est privé, connectez-vous d'abord avec un PAT GitHub (`read:packages`) :

```bash
docker login ghcr.io -u <github-username>
```

Pour compiler localement depuis les sources au lieu d'utiliser GHCR :

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
```

---

## 2. Compiler depuis les sources (Scripts en un clic)

Les binaires Q-One Server ne sont plus publiés dans les GitHub Releases. Les scripts clonent la branche choisie (`main` pour Stable, `dev` pour Dev) et compilent localement (`git`, `cargo`, `npm` requis) :

### Linux / macOS

- **Stable (`main`)** :
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
  ```
- **Dev / Test (`dev`)** :
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
  ```

### Windows (PowerShell)

- **Stable (`main`)** :
  ```powershell
  irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex
  ```
- **Dev / Test (`dev`)** :
  ```powershell
  $env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
  ```

---

## Configuration initiale

Après le démarrage :

1. Ouvrez `http://<server-ip>:8742/web/` dans votre navigateur.
2. Créez le compte initial **Root Admin**.
3. Déverrouillez le **Server Keychain** (si le mode de chiffrement `.qone` côté serveur est activé).
4. Connectez-vous depuis **Q-One Desktop** via **Server Manager**.

## Ressources de déploiement

Tous les scripts et définitions de conteneurs se trouvent dans [`deploy/qone-server/`](../../../../deploy/qone-server/) :

- [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) & [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) — Déploiement conteneurisé via GHCR (Recommandé)
- [`docker-compose.build.yml`](../../../../deploy/qone-server/docker-compose.build.yml) — Surcharge Compose pour compilation locale
- [`publish-ghcr.sh`](../../../../deploy/qone-server/publish-ghcr.sh) — Script multi-arch de compilation et publication GHCR
- [`install.sh`](../../../../deploy/qone-server/install.sh) — Installateur source Linux / macOS (`main` / `dev`)
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Installateur source Windows PowerShell (`main` / `dev`)
