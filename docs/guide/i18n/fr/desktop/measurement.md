# Q-One Desktop — Mesures et analyse

[← Retour à la documentation Q-One](../README.md)

Le module **Mesures** enregistre les résultats d'inspection réels — Contrôle premier article (**FAI**), Capabilité procédé (**CPK**) et mesures **Générales** — ancrés à un **Annotset verrouillé** immuable, et fournit des analyses statistiques en temps réel, des graphiques de distribution et des synthèses de capabilité.

---

## 1. Ajout et gestion des rapports de mesure (jeux de données)

### Prérequis et création d'un jeu de données

- Assurez-vous de disposer d'une **pièce active** avec au moins un **Annotset verrouillé** dans **Dessin**.
- Ouvrez **Mesures** dans la barre d'activité et cliquez sur **Nouveau** (**Nouvelle mesure**).
- Configurez :
  - **Type de jeu de données** : `FAI`, `CPK` ou `General` (détermine les statistiques et vues de synthèse activées).
  - **Nom du jeu de données** : ex. `T1 FAI — 5 pcs` ou `MP CPK — 32 pcs`.
  - **Annotset verrouillé ancré** : L'instantané immuable de dessin/annotations sur lequel ce jeu de données s'appuie.

### Personnalisation des attributs et saisie des données d'échantillon

- **Colonnes d'attributs** : Cliquez sur **Ajouter un attribut** pour ajouter des colonnes de métadonnées en tête (telles que `Cavity`, `Lot`, `Operator`, `Date`). Faites glisser les en-têtes de colonne pour les réordonner, double-cliquez pour renommer ou supprimez une colonne depuis son menu.
- **Lignes d'échantillons** : Cliquez sur **Ajouter une ligne** pour ajouter des échantillons, dupliquer des lignes ou supprimer des lignes (au moins une ligne est toujours conservée). Vous pouvez copier/coller des blocs TSV directement depuis Excel ou des rapports MMT.
- **Modes de saisie des exigences** : Pour les annotations `Requirement`, cliquez sur le badge de mode de la colonne pour basculer entre **Numérique (`NUM`)**, **Texte (`TXT`)** et **PASS / FAIL (`P/F`)**.

### Gestion et reliaison des jeux de données

Depuis le menu d'actions `⋯` d'un jeu de données :

- **Dupliquer le jeu de données** : Clone le jeu de données (y compris les attributs, le périmètre et les valeurs d'échantillons).
- **Changer de type** : Bascule un jeu de données existant entre `FAI`, `CPK` et `General`.
- **Relier l'Annotset…** : Lorsqu'un nouvel Annotset verrouillé est publié, créez une **copie reliée non destructive** ancrée sur le nouvel Annotset. Q-One affiche un **Aperçu de l'impact de reliaison** détaillant les colonnes **Ajoutées**, **Modifiées** et **Supprimées** ainsi que le nombre de cellules conservées, affectées et supprimées avant de créer la nouvelle copie.
- **Supprimer le jeu de données** : Supprime définitivement le jeu de données après confirmation.

---

## 2. Configuration du périmètre de mesure (Onglet `Scope`)

Les grands dessins contiennent souvent des dizaines ou des centaines d'annotations, alors qu'un rapport d'inspection spécifique peut n'en couvrir qu'un sous-ensemble (par exemple, les cotes `CTF` ou les entités de la page 2). Utilisez l'onglet **Périmètre (Scope)** pour contrôler quelles annotations apparaissent en colonnes sans perdre aucune donnée enregistrée :

- **Facettes de filtrage** : Affinez la liste par **Type d'annotation** (`Linear`, `GD&T`, `Requirement`), **Type de cote** (tel que `CTF` ou `Untyped`), **Page**, **Statut** (`In Scope`, `Excluded`, `Has Data`) ou recherche plein texte.
- **Actions en masse et par ligne** :
  - Cochez/décochez individuellement les annotations, ou utilisez **Tout sélectionner** / **Tout désélectionner**.
  - Utilisez **Définir comme périmètre** (inclure uniquement les annotations correspondant au filtre actuel et exclure toutes les autres), **Inclure la correspondance** ou **Exclure la correspondance**.
- **Garantie non destructive** : Exclure une annotation masque ses colonnes dans la grille et la Synthèse sans supprimer aucune valeur déjà stockée dans `rows[].values`.
- **Points supplémentaires (Supplemental Points)** : Les colonnes de points liés dans l'onglet **Supplémentaire (Supplemental)** suivent automatiquement les annotations GD&T incluses dans le périmètre.
- Cliquez sur **Ouvrir la grille** pour revenir directement au tableur **Dimensions**.

---

## 3. Analyse des données de mesure (`Dimensions`, `Supplemental` & `Dimension Details`)

### Grilles de tableur et statistiques épinglées

Basculez entre l'onglet **Dimensions** (cotes mesurables principales) et l'onglet **Supplémentaire (Supplemental)** (points liés individuels pour les entités GD&T) :

- **Actions de colonne** : Ouvrez le menu de n'importe quelle colonne pour **Voir dans Dessin**, **Voir dans Annotations** ou **Voir les points supplémentaires**.
- **Lignes de statistiques épinglées** : Épinglez ou désépinglez des lignes statistiques directement sous l'en-tête des spécifications pour une visibilité instantanée sur toutes les colonnes :
  - **General** : `Max`, `Min`, `Mean`, `Std Dev`.
  - **FAI** : `Max`, `Min`, `Mean`, `Std Dev`, `Max % Tol`, `Min % Tol` et **`Judgment`** (`PASS`, `ALERT` lorsque l'utilisation de la tolérance atteint ≥ 65%, ou `REJECT`).
  - **CPK** : `Max`, `Min`, `Mean`, `Std Dev`, `Cp`, `CpkU`, `CpkL`, `Cpk`, `Actual Yield` et `Est. Yield`.

### Barre latérale droite Détails de la cote (`Dimension Details`)

Sélectionnez une ou plusieurs colonnes de cotes dans la grille pour les inspecter dans la barre latérale repliable et redimensionnable **Détails de la cote** :

- **Aperçu du dessin** : Aperçu PDF recadré en direct centré sur le marqueur de la cote sélectionnée. Zoomez/dézoomez, réinitialisez la vue ou faites défiler le focus entre la cote, ses points liés et ses notes liées.
- **Carte de statistiques** : Affiche les statistiques CPK, FAI ou General complètes pour la colonne active.
- **Distribution et courbe en cloche** : Trace un histogramme d'échantillon superposé à une courbe en cloche normale et aux marqueurs Nominal / LSL / USL (la courbe en cloche nécessite au moins 2 valeurs numériques distinctes avec `σ > 0`).
- **Boîte à moustaches (Box Plot)** : Affiche les quartiles, la médiane et les moustaches. Activez **Normaliser (Normalize)** pour convertir les valeurs en `% de la tolérance spécifiée` (`-100%` LSL à `+100%` USL), ce qui facilite la comparaison de cotes de tailles nominales différentes sur une même échelle.
- **Comparaison multi-colonnes** : Sélectionnez plusieurs colonnes (ou cliquez sur **Tout développer** sur les cotes multi-instances comme `4X` ou les jeux de points liés) pour comparer leurs boîtes à moustaches et statistiques côte à côte ; cliquez sur n'importe quel élément de la liste de comparaison pour l'inspecter seul.

---

## 4. Consultation des rapports de synthèse (Onglet `Summary`)

Pour les jeux de données **CPK**, l'onglet **Synthèse (Summary)** agrège la capabilité procédé sur chaque colonne de cote incluse dans le périmètre :

- **Vue d'ensemble de la capabilité CPK** :
  - Affiche la **couverture évaluée** (`evaluated / total`) et un badge **N/A** (les colonnes sans `Cpk` valide — comme les colonnes non numériques ou à données insuffisantes — sont exclues des dénominateurs de pourcentage de capabilité).
  - Affiche quatre cartes interactives de niveau de capabilité :
    - **`≥ 1.33 (4σ)`** — Capable
    - **`1.00 – 1.33`** — Marginal
    - **`< 1.00`** — Incapable
    - **`N/A`** — Non évalué / Non numérique
- **Tableau de synthèse de capabilité des cotes** :
  - Cliquez sur n'importe quelle carte de niveau ci-dessus pour filtrer le tableau sur ce niveau de capabilité (ou cliquez sur **Tout afficher**).
  - Triez les colonnes par `ID`, `Cpk`, `Cp`, `Mean`, `Std Dev`, `Actual Yield`, `Est. Yield` ou Nombre d'échantillons (`n`).
  - **Simple clic** sur une ligne pour inspecter son aperçu de dessin et ses graphiques de distribution dans la barre latérale **Détails de la cote**, ou **double-clic** / clic sur le bouton **Localiser (`↗`)** pour accéder directement à cette colonne dans la grille **Dimensions**.

---

**Précédent** : [← Conception métrologique (MTD)](./metrology.md) · [Retour au portail de documentation ↑](../README.md)
