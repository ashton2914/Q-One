# Q-One Desktop — Projet et arborescence des pièces

[← Retour à la documentation Q-One](../README.md)

Le module **Projet** constitue le socle de tout espace de travail Q-One Desktop. Il gère votre archive projet `.qone`, la sécurité et le verrouillage, ainsi que l'**arborescence des pièces (nomenclature d'assemblage / BOM)** qui organise les pièces et leurs dessins techniques 2D.

---

## 1. Structure et persistance du fichier projet `.qone`

Chaque projet Q-One est stocké dans un fichier **`.qone`** unique et portable — une archive ZIP autonome qui regroupe vos métadonnées d'ingénierie ainsi que tous les dessins et figures joints.

### Contenu d'une archive `.qone`

| Entrée | Contenu |
| --- | --- |
| `project.json` | Métadonnées structurées du projet : `parts`, `drawings`, `dimensions`, `pointGroups`, `measurements`, `metrologyDesigns`, `assets` et `workspaceState` (afin de restaurer à la réouverture le module actif, la pièce, le dessin, le zoom et la position de défilement). |
| `drawings/` | Fichiers de dessins techniques PDF intégrés et attachés aux pièces. |
| `assets/` | Ressources image intégrées (`PNG`, `JPEG`, `WebP`, `GIF`) importées ou collées dans les figures de conception métrologique (MTD). |

### Enregistrement et sauvegarde automatique en temps réel

- **Écritures atomiques** : L'enregistrement écrit d'abord dans un fichier temporaire, puis remplace de manière atomique l'archive `.qone` cible afin qu'un plantage ou une coupure de courant ne puisse pas corrompre un fichier existant.
- **Sauvegarde automatique en temps réel** : Activée par défaut dans **Fichier > Préférences… > Enregistrement**. Lorsqu'elle est activée sur un fichier `.qone` déjà enregistré, les modifications sont persistées automatiquement en temps réel.
- **Enregistrement initial** : Les nouveaux projets non enregistrés nécessitent un premier **Fichier > Enregistrer** (`⌘/Ctrl+S`) ou **Fichier > Enregistrer sous…** pour choisir un emplacement `.qone` sur le disque.

### Protection par verrouillage à rédacteur unique

Pour éviter les écrasements silencieux lorsqu'un même fichier `.qone` est ouvert dans deux fenêtres Q-One ou via un dossier synchronisé :

- L'ouverture d'un fichier `.qone` acquiert un verrou exclusif enregistrant l'utilisateur, l'ordinateur, l'ID de processus et l'horodatage.
- Si un autre processus détient le verrou, Q-One affiche la boîte de dialogue **Le fichier projet est verrouillé** avec les détails du détenteur.
- Vous pouvez annuler ou choisir **Forcer le déverrouillage et ouvrir** pour reprendre le verrou (si le processus précédent est toujours en cours d'exécution, son prochain enregistrement sera bloqué et il devra utiliser **Enregistrer sous…**).

### Chiffrement optionnel de l'archive

Vous pouvez protéger par mot de passe les archives `.qone` sensibles grâce à la dérivation de clé **Argon2id** et au chiffrement authentifié **XChaCha20-Poly1305** :

1. Ouvrez **Fichier > Mot de passe du projet…**.
2. Choisissez **Définir le mot de passe**, **Modifier le mot de passe** ou **Supprimer le mot de passe**.
3. Les fichiers `.qone` chiffrés affichent un badge **Chiffré** et demandent le mot de passe à chaque ouverture.

### Préférences locales vs. Données du projet

Q-One sépare strictement les **préférences utilisateur** des **données du projet** :

- **Données du projet (`.qone`)** : Pièces, dessins, annotations, conceptions métrologiques, jeux de données de mesure et état d'affichage de l'espace de travail.
- **Préférences utilisateur (`~/.config/qone/settings.json`)** : Langue de l'interface (`Auto` ou langue explicite), activation de la sauvegarde automatique, mode de tri de la liste des dessins, paramètres d'affichage PDF par défaut (thème Clair/Sombre, épaisseur de trait, contraste élevé, superposition de grille), zoom de l'interface (`50%–200%`, `⌘/Ctrl + / - / 0`), configuration du serveur MCP et canal de mise à jour (`Stable` vs `Pre-release`).

### Ouverture et collaboration à distance

- **Ouvrir un projet local** : Utilisez **Fichier > Ouvrir un projet…** ou glissez-déposez un fichier `.qone` directement sur la fenêtre Q-One.
- **Projets sur serveur distant** : Utilisez **Fichier > Q-One Server Manager** pour vous connecter à un **Q-One Server** auto-hébergé via un transport chiffré de bout en bout (`E2EE`), collaborer avec les membres de l'équipe avec contrôle d'accès au niveau des pièces, et éventuellement **Exporter un `.qone` hors ligne**.

---

## 2. Arborescence des pièces (Nomenclature d'assemblage / BOM)

Le canevas **Projet** vous permet de construire une hiérarchie visuelle de **nomenclature d'assemblage (BOM)** où chaque nœud représente une pièce ou un sous-assemblage.

### Création et édition de pièces

1. Sur un projet vide, cliquez sur **Ajouter la première pièce** (ou cliquez sur **Ajouter une pièce** dans la barre d'outils supérieure).
2. **Édition sur place** : Double-cliquez sur n'importe quelle carte de pièce ou cliquez sur **Modifier** pour configurer :
   - **Nom de la pièce** (ex. `Metal C-Cover`)
   - **Référence / Numéro de pièce** (ex. `M1292339`)
   - **Révision** (ex. `Rev B`)
   - **Notes** (matière, procédé, notes fournisseur)
   - **Dessins** : Cliquez sur **Attacher un PDF** pour joindre un ou plusieurs dessins PDF 2D directement à la pièce, cliquez sur **Ouvrir dans Dessin** pour accéder directement à un dessin, ou supprimez un dessin.
3. Cliquez sur **Terminé** pour finir l'édition de la carte.

### Construction des hiérarchies parent–enfant

Chaque carte de pièce dispose d'un **port gauche** (connexion parent) et d'un **port droit** (connexion sous-pièce) :

- **Attacher une sous-pièce** : Tirez un câble depuis le **port droit** d'une carte parent vers une autre carte de pièce pour faire de la cible une sous-pièce.
- **Changer de parent ou promouvoir à la racine** : Tirez le **port gauche** d'une carte enfant vers une autre carte parent, ou déposez-le sur une zone vide du canevas pour le détacher et le promouvoir en **pièce racine**. Vous pouvez également cliquer sur **Dissocier** sur la carte ou cliquer sur le câble de connexion pour déconnecter.
- **Suppression d'une pièce parent** : La suppression d'une pièce supprime cette pièce (ainsi que ses dessins/dimensions attachés après confirmation), tandis que ses pièces enfants directes sont **détachées et promues en pièces racines** — elles ne sont pas supprimées.

### Navigation dans le canevas

- Utilisez les contrôles en bas à droite pour faire un **Zoom arrière**, **Zoom avant** ou **Ajuster** toute l'arborescence BOM à la fenêtre.
- Faites glisser une zone vide du canevas pour vous déplacer dans les grands assemblages.

### Activation des pièces et flux multi-fenêtres

Les modules tels que **Dessin**, **Annotations**, **Métrologie (MTD)** et **Mesures** opèrent sur la pièce actuellement **Active** :

- **Activer dans cette fenêtre** : Cliquez sur **Activer** sur une carte de pièce pour charger cette pièce dans les modules de la fenêtre principale.
- **Activer dans une nouvelle fenêtre / Afficher la fenêtre de pièce** : Depuis les options d'activation de la carte, ouvrez une pièce dans sa propre fenêtre indépendante afin d'inspecter ou d'éditer plusieurs pièces côte à côte.
- **Modules et onglets détachables** : Pour les projets locaux, vous pouvez également ouvrir des modules ou onglets individuels dans des fenêtres séparées (**Ouvrir dans une fenêtre séparée** / **Réintégrer dans la fenêtre principale**) ; toutes les modifications sont synchronisées en direct avec la fenêtre principale du projet.

---

**Suivant** : [Dessin et annotations →](./drawing.md)
