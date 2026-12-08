# 👣 Atavisme

<p align="center">
  <a href="https://github.com/planetsLightningArrester/atavismo/blob/main/README.zh-cn.md"><b>简体中文</b></a> |
  <a href="https://github.com/planetsLightningArrester/atavismo/blob/main/README.en-us.md"><b>English</b></a> |
  <a href="https://github.com/planetsLightningArrester/atavismo/blob/main/README.es-mx.md"><b>Español</b></a> |
  <a href="https://github.com/planetsLightningArrester/atavismo/blob/main/README.fr-fr.md"><b>Français</b></a> |
  <a href="https://github.com/planetsLightningArrester/atavismo/blob/main/README.md"><b>Português</b></a>
</p>

<h2 align="center">Visionneuse et explorateur de généalogie GEDCOM multiplateforme haute performance conçu avec <a href="https://www.electronjs.org/"><b>Electron.js</b></a> et <a href="https://svelte.dev/"><b>Svelte</b></a></h2>

# Sommaire

- [👣 Atavisme](#-atavisme)
- [Sommaire](#sommaire)
  - [✨ Fonctionnalités](#-fonctionnalités)
  - [🚀 Utilisation](#-utilisation)
  - [💻 Développement](#-développement)
    - [⚙️ Configuration](#️-configuration)
    - [🧪 Tests et performances](#-tests-et-performances)
  - [📜 Licence](#-licence)

## ✨ Fonctionnalités

- **Moteur d'analyse GEDCOM sans dépendance externe** : Analyseur syntaxique (AST) personnalisé en TypeScript pur prenant en charge les normes GEDCOM 5.5, 5.5.1 et 7.0 (`INDI`, `FAM`, `SOUR`, `REPO`, `OBJE`, `SUBM`, citations de sources avec évaluation `QUAY`, notes multilignes `CONT`/`CONC` et diagnostics d'intégrité des références croisées) sans aucune bibliothèque tierce.
- **Visualisations interactives de l'arbre (D3.js / SVG)** :
  - **Arbre d'ascendance**, **Arbre de descendance**, **Graphique en sablier**, **Graphique en éventail (Éventail 180° et Roue complète 360°)** et **Cellules familiales**.
  - Déplacement et zoom fluides accélérés matériellement, profondeur de générations configurable, accès rapide à un individu et exportation haute résolution en **SVG** et **PNG**.
- **Inspecteur d'entités, recherche et explorateur multimédia** :
  - **Chronologie de vie interactive** avec calcul automatique de l'âge à chaque événement, causes de décès et pastilles de citations de sources intégrées.
  - Explorateurs dédiés pour les **Sources (`SOUR`)**, les **Dépôts d'archives (`REPO`)** et les **Pièces jointes multimédias (`OBJE`)** avec références croisées bidirectionnelles.
  - **Visionneuse multimédia et paquets de projet GEDZIP (`.gedz` / `.gdz`)** : Prise en charge complète des conteneurs GEDCOM 7.0 avec empaquetage/dépaquetage automatique, cartes d'aperçu, lecture audio et vidéo intégrée et ouverture dans l'application système par défaut.
  - **Recherche floue (Fuzzy Search)** insensible aux accents et tolérante aux fautes de frappe, accompagnée de filtres avancés par statut vital, plage d'années de naissance, citations et médias.
- **Analyses généalogiques et calculateur de parenté** :
  - **Calculateur de parenté et de consanguinité (LCA)** : Déterminez les liens de parenté entre deux individus (par consanguinité ou par alliance), les degrés civil et canonique, le pourcentage d'ADN partagé estimé, les ancêtres communs les plus proches et le parcours généalogique étape par étape.
  - **Tableau de bord démographique et migratoire** : Espérance de vie moyenne par sexe, records de longévité, histogrammes chronologiques des naissances et décès par période historique, tranches d'âge au décès et **Flux migratoires (Origine → Destination)**.
- **Support multilingue** : Entièrement traduit en Français (`fr-FR`), Anglais (`en-US`), Portugais (`pt-BR`), Espagnol (`es-MX`) et Chinois simplifié (`zh-CN`).
- **Jeu de données d'exemple inclus** : Livré avec un fichier généalogique complet et interconnecté de 10 993 lignes (`sample.gedcom`, 229 individus, 100 familles sur 7 générations).

## 🚀 Utilisation

### Ouverture de fichiers
- Glissez-déposez n'importe quel fichier `.ged`, `.gedcom`, `.gedz`, `.gdz` ou `.txt` directement dans la fenêtre de l'application.
- Ou cliquez sur **Ouvrir un fichier GEDCOM** dans la barre de navigation supérieure pour sélectionner un fichier via l'explorateur natif.
- Cliquez sur **Charger l'arbre d'exemple** pour explorer instantanément le jeu de données multigénérationnel inclus.

## 💻 Développement

### ⚙️ Configuration

```bash
# Cloner le dépôt
git clone https://github.com/planetsLightningArrester/atavismo.git
cd atavismo

# Installer les dépendances pour la racine, le backend et le frontend
npm ci

# Démarrer le serveur de développement (avec rechargement à chaud)
npm run start
```

### 🧪 Tests et performances

```bash
# Exécuter les vérifications de sécurité (Electronegativity), svelte-check et ESLint
npm run lint

# Compiler les bundles frontend et backend
npm run build

# Compiler la cible de test et exécuter la suite complète (tests unitaires + E2E Playwright)
npm run test

# Exécuter les tests unitaires et E2E en réutilisant la compilation backend existante
npm run test:run

# Exécuter la suite autonome de tests de performance en plein écran (métriques CPU / FPS / CDP)
npm run test:perf
```

## 📜 Licence

Ce projet est distribué sous licence [GNU GPLv3](LICENSE).