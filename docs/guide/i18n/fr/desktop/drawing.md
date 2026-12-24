# Q-One Desktop — Dessin et annotations

[← Retour à la documentation Q-One](../README.md)

Les modules **Dessin** et **Annotations** constituent le cœur de l'espace d'inspection technique dans Q-One Desktop, transformant des dessins PDF 2D statiques en **Annotsets** (jeux d'annotations) structurés et suivis par révision.

---

## 1. Flux de travail complet sur les dessins

Q-One est conçu autour d'un cycle de révision reproductible :

1. **Importer une version de dessin** : Joignez un dessin PDF 2D à la pièce active et attribuez-lui son libellé de version (ex. `A`, `B`, `C`).
2. **Configurer les grilles (optionnel)** : Définissez les zones de bordure du dessin par page (`A1`, `B3`, etc.) en mode **Grille** afin que les discussions et emplacements puissent référencer les coordonnées standard du dessin.
3. **Créer et remplir un Annotset** : Bullez et capturez toutes les cotes, cadres GD&T, exigences, notes, références (datums) et points d'inspection — soit de manière interactive sur le canevas PDF, soit par lots via la **Vue tableau** (module **Annotations**).
4. **Vérifier et discuter des problèmes** : Utilisez **Vérifier (`K`)** pour recouper les annotations avec le texte du PDF et le mode **Discussion** pour consigner les questions avec mention `@` et les suivre de `Ouvert` à `Résolu`.
5. **Sélectionner et verrouiller l'Annotset** : Marquez l'Annotset officiel comme **Sélectionné** et **Verrouillez-le** pour créer un instantané immuable destiné aux jeux de données de **Conception métrologique (MTD)** et de **Mesures**.
6. **Itérer sur les nouvelles révisions** : Lorsqu'une nouvelle révision PDF arrive, importez la nouvelle version, **Copiez** l'Annotset précédent et **Collez-le** sur le nouveau dessin, **Déplacez (`M`)** les bulles décalées, **Comparez (`L`)** côte à côte, **Vérifiez (`K`)** par rapport au nouveau texte PDF, mettez à jour et **Verrouillez** le nouvel Annotset.

### Modes d'espace de travail Annotset et affichage PDF

Dans **Dessin**, le sélecteur de mode supérieur propose quatre vues pour l'Annotset actif :

- **Pages** : Visionneuse de pages PDF épurée et sans distraction (`Clean PDF`).
- **Grille** : Configurez les zones de bordure lignes/colonnes par page (`+ Ligne X`, `+ Ligne Y`, `Grille auto`, `Tout auto`, `Copier la grille` / `Coller la grille`, sens des libellés lignes/colonnes et noms personnalisés).
- **Annotation** : Canevas PDF interactif avec superposition de bulles, barre latérale droite **Annotations** et outils de création/édition.
- **Discussion** : Fils de discussion rattachés à l'Annotset. Tapez `@` pour mentionner une page (`@P1`), une zone de grille (`@P1-A1`) ou une annotation (`@#1`), cliquez sur n'importe quelle pastille de mention pour y accéder et la mettre en surbrillance sur le PDF, et basculez les fils entre **Ouvert** et **Résolu**.

Utilisez le menu déroulant **Affichage** dans la barre d'outils Dessin pour régler le **Thème d'arrière-plan** (`Clair` / `Sombre`), l'**Épaisseur de trait** (`Original` / `Trait fin` / `Personnalisé`), le **Contraste élevé** (traits et images monochromes) et **Afficher la grille**.

---

## 2. Importation et gestion des versions de dessin

Ouvrez la barre latérale **Dessins** à gauche du module **Dessin** (basculez entre **Dessins** et **Annotations** via l'en-tête de la barre latérale) :

- **Importer** : Cliquez sur **Importer un dessin PDF** pour importer un fichier `.pdf` pour la pièce active. Chaque fichier importé obtient sa propre carte de version indiquant le nombre de pages et le nombre d'Annotsets.
- **Modifier le libellé de version** : Double-cliquez sur le badge `Version:` (ou ouvrez le menu `⋯` de la version → **Modifier la version**) pour définir un code de révision tel que `A`, `B`, `Rev 02`.
- **Trier les versions** : Basculez entre **Personnalisé** (glisser pour réordonner), **A → Z** et **Z → A**.
- **Marquer comme Dernière** : Cliquez sur **Définir comme dernière** (ou **Définir comme dernière** dans le menu `⋯`) pour désigner la révision officielle actuelle avec le badge **Dernière (Latest)**.
- **Supprimer le dessin** : Ouvrez le menu `⋯` de la version → **Supprimer le dessin**. Les dessins référencés par un jeu de données de mesure ne peuvent pas être supprimés.

---

## 3. Création/édition d'Annotsets et édition par lots en mode Tableau

### Gestion des Annotsets

Chaque version de dessin peut contenir plusieurs **Annotsets** (par exemple, un brouillon en cours, un brouillon généré par IA et une version verrouillée) :

- **Nouvel Annotset** : Cliquez sur **Nouvel Annotset** sur une carte de dessin pour créer un Annotset vierge.
- **Renommer / Dupliquer / Supprimer** : Double-cliquez sur le nom d'un Annotset pour le renommer, ou utilisez son menu d'actions `⋯` pour **Dupliquer l'Annotset**, **Renommer** ou **Supprimer l'Annotset**. (Vous ne pouvez pas supprimer l'unique Annotset restant sur un dessin, un Annotset verrouillé ou un Annotset référencé par un jeu de données de mesure.)

### Six types d'annotations

| Type | Badge / Couleur | Champs principaux |
| --- | --- | --- |
| **Linéaire (Linear)** | `LINEAR` (émeraude) | ID de bulle, Type (ex. `CTF`), Qté, Nominal, `+Tol`, `-Tol`, Unité (`mm`/`in`/`deg`), Description, Points et Notes liés |
| **GD&T** | `GD&T` (cyan) | 14 caractéristiques ISO/ASME (Forme, Profil, Orientation, Position, Battement), zone cylindrique `⌀`, Tolérance, Condition de matière (`MMC`/`LMC`/`RFS`), Références 1re/2e/3e, Points et Notes liés |
| **Exigence (Requirement)** | `REQ` (ambre) | Spécifications non linéaires (ex. Poids, Couple, Angle) avec **Type de saisie** configurable (`Numérique`, `Texte`, `PASS / FAIL`) pour Mesures |
| **Note** | `NOTE` (bleu ciel) | N° de note (ex. `N1`) et Texte de note ; peut être liée aux cotes |
| **Référence (Datum)** | `DATUM` (ambre) | Identifiant de référence global (ex. `A`, `B`, `C`) et description ; sélectionnable dans les emplacements de référence GD&T et Point |
| **Point** | `POINT` (violet) | N° de point (ex. `P1`), coordonnées `X / Y / Z`, Références de coordonnées ; peuvent être regroupés en **Groupes de points** |

### Outils interactifs du canevas et raccourcis

- **Déplacer (`C`) et Texte (`V`)** : Déplacez-vous par glissement ou avec `WASD`, zoomez avec `Q` / `E`, ajustez à la fenêtre avec `R`, ou passez en mode **Texte (`V`)** pour sélectionner et copier du texte depuis le PDF.
- **Marquer une zone / Marquer un point et Reconnaissance auto (`G`)** : Faites glisser sur le PDF pour encadrer une cote (**Marquer une zone** / **Redessiner**) ou cliquez pour placer un point (**Marquer un point** / **Repositionner**), puis appuyez sur **`G`** (**Auto**) pour extraire le texte PDF et préremplir Nominal, Tolérances, GD&T ou coordonnées de Point. Les champs numériques prennent aussi en charge l'évaluation `=formule` (ex. `=50/2` + `Entrée`).
- **Saisie de points (`P`)** : Capturez rapidement des points de coordonnées sur une page :
  1. Marquez la ligne verticale **`X = 0`**, la ligne horizontale **`Y = 0`** et un point **Ancrage (Anchor)** éloigné avec ses valeurs réelles `Ref X` et `Ref Y`.
  2. Cliquez sur **Placer** puis cliquez successivement sur le dessin — Q-One incrémente automatiquement les ID de points et calcule les coordonnées réelles.
  3. Utilisez **Copier / Coller** pour réutiliser l'étalonnage entre pages ou **Recalculer** pour régénérer les coordonnées d'un groupe de points existant.
- **Points liés et Jeux de définition conjointe (Joint Definition Sets)** : Dans un éditeur Linéaire ou GD&T, liez des Points et Notes de la même page. Lorsque plusieurs points définissent conjointement une seule entité (ex. 15 points définissant 1 plan de planéité), créez un **Jeu de définition conjointe** (`New Set`) et glissez-y les points afin que l'ensemble compte pour `1` dans `Qté`.
- **Déplacement par lots (`M`)** : Cliquez ou tracez un rectangle de sélection autour de plusieurs marqueurs, appuyez sur `Espace` pour confirmer la sélection, faites glisser le groupe ensemble et appuyez sur `Entrée` pour terminer.
- **Vérifier (`K`)** : Exécutez **Vérification auto** (éléments sélectionnés ou **Tout vérifier automatiquement**) pour comparer les spécifications d'annotation enregistrées au texte PDF sous-jacent, en marquant les éléments `Verified`, `Suspicious` ou `Flagged`, ou joignez des notes de **Vérification manuelle**.
- **Création assistée par IA (MCP)** : Lorsqu'elle est activée dans **Fichier > Préférences… > MCP**, des clients IA externes peuvent lire les Annotsets existants et créer de nouveaux Annotsets `AI Generate - ` sans jamais modifier ni supprimer les Annotsets existants.

### Édition par lots en mode Tableau (`Annotations` / `Vue tableau`)

Cliquez sur **Vue tableau** dans la barre latérale Annotations — ou passez au module **Annotations** dans la barre d'activité — pour inspecter et éditer les annotations par lots dans une grille de type tableur :

- **Mode Vue vs. Édition** : Naviguez en toute sécurité en mode **Vue**, ou passez en mode **Édition** pour modifier les cellules directement.
- **Onglets de catégorie et recherche** : Filtrez par `Tout`, `Linéaire`, `GD&T`, `Exigence`, `Note`, `Référence` ou `Point`, ainsi que par recherche plein texte sur l'ID, la valeur ou les notes.
- **Opérations de tableur** :
  - `Entrée` ou `F2` pour éditer une cellule ; `⌘/Ctrl+Z` et `⌘/Ctrl+⇧+Z` pour Annuler/Rétablir.
  - `⌘/Ctrl+C` / `X` / `V` pour copier/couper/coller en TSV avec Excel ou des feuilles externes (le menu contextuel propose aussi **Copier avec en-têtes** et **Copier avec en-têtes et spécifications**).
  - `⌘/Ctrl+D` (**Recopier vers le bas**) ou faites glisser la poignée de coin de la cellule pour remplir vers le bas.
  - **Ajouter une ligne**, **Insérer une ligne au-dessus/en dessous**, **Dupliquer les lignes**, **Supprimer les lignes** et **Localiser sur le dessin** (revient directement à la bulle sur le PDF).
  - **Protection contre les ID en double** : Si des ID collés ou modifiés entrent en collision avec des annotations existantes, Q-One vous propose de **Rejeter la saisie** ou de **Renommer automatiquement** vers des ID uniques.

---

## 4. Sélection, verrouillage et copie d'Annotsets entre versions de dessin

### Marquer comme Sélectionné

Chaque version de dessin peut avoir un Annotset **Sélectionné** (affiché avec un badge **Sélectionné**), représentant le jeu d'annotations officiel de cette version de dessin. Ouvrez le menu `⋯` de l'Annotset et cliquez sur **Marquer comme sélectionné**.

### Verrouiller un Annotset

Cliquez sur **Verrouiller** (ou **Verrouiller l'Annotset** dans le menu `⋯`) pour figer définitivement un Annotset :

- Les Annotsets verrouillés affichent une bannière **Verrouillé (lecture seule)** et ne peuvent être ni modifiés ni supprimés.
- **Pourquoi verrouiller ?** Les **Conceptions métrologiques (MTD)** et les **Jeux de données de mesure** s'ancrent exclusivement sur des **Annotsets verrouillés**, garantissant que les spécifications de mesure et les ID de bulles ne dérivent jamais une fois l'inspection ou la MSA commencée.
- **Besoin de modifications ultérieures ?** Cliquez sur **Dupliquer pour éditer** sur un Annotset verrouillé pour créer une copie modifiable.

### Copier un Annotset vers une autre version de dessin

Lorsqu'une nouvelle révision de dessin (`Rev B`) est importée :

1. Sur la version de dessin précédente (`Rev A`), ouvrez le menu `⋯` de l'Annotset source et choisissez **Copier l'Annotset**.
2. Passez à la version de dessin cible (`Rev B`) et cliquez sur **Coller** (ou `⋯` → **Coller "<name>"**).
3. Utilisez **Déplacer (`M`)** pour ajuster les positions des bulles décalées, **Comparer (`L`)** pour un diff côte à côte de type Git (filtres `Sync PDF` / `Free PDF`, `All` / `Changes`), et **Vérifier (`K`)** pour contrôler chaque cote par rapport au nouveau texte PDF avant de verrouiller.

---

**Précédent** : [← Projet et arborescence des pièces](./project.md) · **Suivant** : [Conception métrologique (MTD) →](./metrology.md)
