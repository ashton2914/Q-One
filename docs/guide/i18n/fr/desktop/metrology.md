# Q-One Desktop — Conception métrologique (MTD)

[← Retour à la documentation Q-One](../README.md)

Le module **Métrologie (MTD)** fait le lien entre les dessins techniques et les données qualité de production. Il vous permet de concevoir la façon dont chaque cote sera mesurée en laboratoire et en atelier, de valider la capabilité du système de mesure via l'**Analyse des systèmes de mesure (MSA)** et d'examiner les diagnostics statistiques avant de vous fier aux mesures de production.

---

## 1. Qu'est-ce que le MTD et comment vérifier et analyser un système de mesure

### Objectif de la conception métrologique (MTD)

Un dessin définit *quelles* sont les tolérances de la pièce ; la **Conception métrologique** définit *comment* les mesurer de manière cohérente via deux canaux complémentaires :

- **Processus de mesure en laboratoire (`Lab`)** : Méthodes de laboratoire de haute précision (ex. MMT/CMM, projecteur optique, montage dédié).
- **Calibre d'atelier (`Gage`)** : Outils d'inspection sur ligne de production (ex. pige/calibre tampon, calibre passe/ne passe pas, micromètre) avec fréquence d'inspection définie.

### Deux méthodologies de vérification MSA

Avant d'utiliser un système de mesure en production, **Vérifier (Verify)** et **Analyser (Analyze)** valident sa répétabilité, sa reproductibilité et sa justesse :

| Étude | S'applique à | Méthode | Indicateurs clés |
| --- | --- | --- | --- |
| **GRR** (Gage R&R) | **Variable** (sorties numériques continues) | ANOVA à deux facteurs | Total GR&R `% Tol`, Total Gage R&R `% SV`, Nombre de catégories distinctes (`ndc`), Répétabilité vs. Reproductibilité vs. Variation pièce à pièce |
| **ARR** (Attribute Agreement) | **Attribut** (sorties conformité `OK` / `NG`) | Analyse de concordance et Kappa de Fleiss | % Intra-évaluateur, % Inter-évaluateurs, % Tous vs. Standard, `κ` de Fleiss, Taux de non-détection (`β`), Taux de fausse alarme (`α`), plus Zone grise et %GRR analytique lorsque des valeurs de référence numériques sont fournies |

### Cycle de vie du module

MTD suit un flux de travail en trois étapes contrôlées :

1. **Conception métrologique** : Rédigez les plans Lab & Gage, les figures géométriques CAO et les étapes de mesure, puis cliquez sur **Verrouiller**.
2. **Vérifier (Verify)** : Une fois verrouillé, saisissez ou importez les essais d'étude GRR / ARR.
3. **Analyser (Analyze)** : Inspectez les KPI automatisés, les verdicts (`PASS`, `MARGINAL`, `FAIL`) et les graphiques de diagnostic par cote.

---

## 2. Création d'une conception métrologique dans Q-One

### Prérequis et création d'une conception

- Assurez-vous de disposer d'une **pièce active** avec au moins un **Annotset verrouillé** dans **Dessin**.
- Ouvrez **Métrologie** dans la barre d'activité et cliquez sur **Nouvelle conception**.
- Saisissez un **Nom de conception** et sélectionnez l'**Annotset verrouillé** auquel la lier.

### Sélection des cotes

Les nouveaux rapports MTD démarrent vides afin que vous puissiez définir leur périmètre proprement :

1. Cliquez sur **Ajouter des cotes** dans la liste des cotes.
2. Sélectionnez les cotes manuellement ou par lots à l'aide des filtres : **Page**, **Type** d'annotation, plage de **N° de bulle** (ex. `1-10, 15`) et **Masquer déjà ajoutées**.
3. Cliquez sur **Ajouter la sélection** pour les inclure. Retirer une cote ultérieurement la masque du rapport sans perdre les données de conception de mesure déjà saisies si vous la réajoutez.

### Rédaction des plans Lab et Calibre d'atelier

Pour chaque cote sélectionnée, rédigez les spécifications dans les quadrants **Processus de mesure en laboratoire** et **Calibre d'atelier** :

- **Plans multiples (`+ Plan`)** : Ajoutez plusieurs plans candidats par canal, activez/sélectionnez ceux qui sont actifs (au moins un doit rester sélectionné), renommez ou supprimez des plans.
- **Métadonnées du canal** :
  - *Lab* : **Nom de l'équipement** (ex. `Zeiss Contura CMM`) et **Nom du montage** (ex. `Datum A-B Nest`).
  - *Gage* : **Nom du calibre** (ex. `Pin Gage 25.00`) et **Fréquence d'inspection** (ex. `100%`, `5 pcs / shift`).
- **Type de sortie** : Choisissez **Variable** (dirigé vers **GRR** dans Vérifier/Analyser) ou **Attribut** (dirigé vers **ARR**).
- **État de contrainte** : Sélectionnez `Free`, `Restrict` ou `Constraint`.
- **Étapes de mesure** : Saisissez une étape et appuyez sur `⌘/Ctrl+Entrée` (ou cliquez sur **Ajouter**). Réordonnez les étapes vers le haut/bas, et tapez `@` pour lier des **éléments MTD** (`P1`, `L1`, cercles, ellipses) ou des **Cotes / Points d'annotation** directement dans les instructions d'étape.

### Création des figures Lab et Gage

Utilisez les quadrants **Figures Lab** et **Figures Gage** pour illustrer le montage, les références et les trajectoires de palpage :

- **Ajouter des sources** : Cliquez sur **Ajouter un dessin lié** pour importer le dessin PDF lié, **Ajouter une image** pour importer une photo/capture CAO, ou collez directement depuis le presse-papiers (`⌘/Ctrl+V`).
- **Outils de superposition géométrique CAO** :
  - **Sélectionner / Rectangle** et **Main / Déplacer** (`Zoom avant/arrière`, `Réinitialiser la vue`, **Centrer sur la cote**).
  - **Placer un point (`P1…`)** : Cliquez pour placer des points, ou tapez `@` pour référencer un point d'une autre figure ou une annotation `POINT` du dessin.
  - **Tracer une ligne auxiliaire (`L1…`)** : Reliez des points ou exécutez **Ajuster une ligne (Fit Line)**.
  - Outils de construction **Cercle (3+ pts)**, **Ellipse (4+ pts)** et **Ligne médiane (2 lignes ou 2 pts)**.
  - **Déplacer et mettre à l'échelle** pour ajuster les superpositions, et **Verrouiller / Déverrouiller la figure** pour protéger les figures finalisées.

### Reliaison et verrouillage de la conception

- **Relier (Rebind)** : Lorsqu'un nouvel Annotset verrouillé est publié, ouvrez le menu `⋯` de la conception → **Relier** pour créer une nouvelle copie liée à l'Annotset verrouillé cible. Les étapes Lab/Gage migrent directement, tandis que les figures PDF se déverrouillent avec un rappel `Rebound: review alignment`.
- **Verrouiller** : Une fois vos plans et figures métrologiques terminés, cliquez sur **Verrouiller**. Le verrouillage fige définitivement toutes les spécifications et figures de conception (utilisez **Dupliquer pour éditer** si vous avez besoin de modifications ultérieures) et débloque **Vérifier** et **Analyser**.

---

## 3. Ajout de données de vérification du système de mesure (`Verify`)

Basculez le sélecteur de sous-module supérieur sur **Vérifier (Verify)** (nécessite une conception verrouillée) :

1. **Choisir l'étude et le canal** : Sélectionnez **GRR** (Variable) ou **ARR** (Attribut), et basculez entre **Lab** et **Gage**. Seules les cotes dont le type de sortie du canal correspond à l'étude choisie apparaissent en colonnes.
2. **Configurer les paramètres d'étude** : Cliquez sur **Paramètres d'étude** pour définir :
   - *Valeurs par défaut GRR* : `10` Pièces × `3` Opérateurs × `3` Essais, variation d'étude `6σ`, Conforme `≤ 10%`, Marginal `≤ 30%`.
   - *Valeurs par défaut ARR* : `30` Pièces × `3` Évaluateurs × `3` Essais, Concordance conforme `≥ 90%`, `κ` de Fleiss min `≥ 0.75`, Taux de non-détection max `β ≤ 2%`, Fausse alarme max `α ≤ 5%`.
3. **Générer les lignes** : Cliquez sur **Appliquer et générer les lignes** pour générer des lignes structurées `Part × Operator × Trial` (les valeurs existantes sont conservées lors de la régénération).
4. **Saisir ou importer des données** :
   - Saisissez les valeurs directement ou collez des données TSV depuis des exports Excel/MMT.
   - Utilisez **Recopier vers le bas**, **Ajouter une ligne** ou **Supprimer les lignes**.
   - Pour **ARR**, renseignez la ligne **Standards de référence (`OK / NG`)** pour chaque pièce (ou saisissez des valeurs de référence numériques pour débloquer les diagnostics analytiques de zone grise). Vous pouvez aussi faire un clic droit ou utiliser **Définir la sélection OK** / **Définir la sélection NG** en masse.
   - Cliquez sur **Importer depuis une conception…** pour récupérer les colonnes de vérification correspondantes d'une autre conception métrologique, ou sur **Effacer les données d'étude** pour réinitialiser les valeurs tout en conservant les paramètres.

---

## 4. Analyse des données de vérification (`Analyze`)

Passez à **Analyser (Analyze)** et sélectionnez n'importe quelle cote dans l'étude/canal correspondant pour inspecter les résultats MSA en direct et le **Verdict** global (`PASS`, `MARGINAL`, `FAIL` ou `NO DATA`).

### Tableau de bord GRR (Variable)

- **Cartes KPI** : **Total GR&R (% Tol)**, **Total Gage R&R (% SV)**, **Catégories distinctes (`ndc`)**, **% Tol observé** et **% Valeurs répétées**.
- **Graphiques de diagnostic** :
  1. **Composantes de la variation** (`Répétabilité` / `Reproductibilité` / `Pièce`)
  2. **Mesures par pièce**
  3. **Mesures par opérateur**
  4. **Interaction Pièce × Opérateur**
  5. **Carte R (Étendue)**
  6. **Carte X̄ (Moyenne)**

### Tableau de bord ARR (Attribut)

- **Cartes KPI** : **Intra-évaluateur**, **Inter-évaluateurs**, **Tous vs Standard**, **Kappa de Fleiss (`κ`)**, **Taux de non-détection (`β`)** et **Fausse alarme (`α`)**.
- **Diagnostics de référence numérique** (lorsque des valeurs de référence numériques sont saisies dans Vérifier) : **Zone grise (%Tol)**, **Écart de frontière (%Tol)**, **%GRR analytique**, **Courbe de probabilité de détection** et commentaire de diagnostic automatisé (distinguant une forte capabilité du calibre d'une large dispersion d'échantillon ou d'une faible capabilité).
- **Graphiques et tableaux** : **Concordance des évaluateurs (%)** et **Matrice de concordance pièce par pièce**.

Utilisez **Voir dans Dessin**, **Voir dans Conception** et **Voir dans Analyser** pour naviguer instantanément entre l'emplacement d'une cote sur le dessin, son plan de mesure et ses résultats MSA.

---

**Précédent** : [← Dessin et annotations](./drawing.md) · **Suivant** : [Mesures et analyse →](./measurement.md)
