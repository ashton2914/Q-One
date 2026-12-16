<div align="center">
  <img src="../../../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="72" height="72" />

  <h1>Documentation Q-One</h1>

  <p><strong>Guides utilisateur publics, références de déploiement et documentation de plateforme pour l'écosystème Q-One</strong></p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="../zh-CN/README.md">简体中文</a> ·
    <a href="../zh-TW/README.md">繁體中文</a> ·
    <a href="../vi/README.md">Tiếng Việt</a> ·
    <a href="../ja/README.md">日本語</a> ·
    <a href="../ko/README.md">한국어</a> ·
    <strong>Français</strong> ·
    <a href="../de/README.md">Deutsch</a> ·
    <a href="../es/README.md">Español</a>
  </p>
</div>

---

Bienvenue sur le portail de documentation publique de **Q-One**. Cet espace regroupe les guides utilisateur, les instructions de déploiement et les références de plateforme pour les trois composants principaux de Q-One.

## Sommaire

### Q-One Desktop

L'application de bureau multiplateforme servant de poste de travail principal pour les dessins techniques, le bullage et les jeux d'annotations (Annotsets), la conception métrologique (MTD) et l'analyse des mesures.

- **[Projet et arborescence des pièces](./desktop/project.md)** — Structure de l'archive `.qone`, chiffrement, verrouillage à rédacteur unique et création d'arborescences de nomenclature d'assemblage (BOM).
- **[Dessin et annotations](./desktop/drawing.md)** — Cycle de vie des versions de dessin, création d'Annotsets, édition par lots en vue tableau, discussions, verrouillage, copie et comparaison.
- **[Conception métrologique (MTD)](./desktop/metrology.md)** — Plans de mesure en laboratoire et par calibre d'atelier, figures CAO, saisie des données de vérification GRR/ARR et tableaux de bord d'analyse MSA.
- **[Mesures et analyse](./desktop/measurement.md)** — Jeux de données FAI/CPK/Général, périmètre de mesure (Scope) non destructif, graphiques d'analyse statistique et rapports de synthèse CPK.

### Q-One Server

Le serveur auto-hébergé pour le stockage de projets dans le cloud, la collaboration multi-utilisateur en temps réel, le transport RPC/WebSocket chiffré de bout en bout (`E2EE`), le chiffrement `.qone` optionnel côté serveur avec un Server Keychain, les équipes imbriquées (Teams) et le contrôle d'accès au niveau des pièces.

- **[Guide de déploiement Q-One Server](./qone-server-deployment.md)** — Scripts d'installation en un clic pour Linux, macOS, Windows et Docker Compose, ainsi que la configuration initiale de l'interface web.

### Q-One SFC

Le système de suivi d'atelier (SFC — Shop-Floor Control) pour l'exécution de la production, le suivi qualité en cours de fabrication et l'intégration industrielle d'entreprise.

- *Les guides de déploiement et d'intégration en entreprise seront publiés ici.*
