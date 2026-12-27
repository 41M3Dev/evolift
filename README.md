# KORVYXA

Application personnelle de suivi sportif et de transformation physique : musculation série par série, cardio et
préparation d'événements, composition corporelle et mensurations, photos de progression, nutrition, sommeil et
récupération, objectifs, statistiques et analyses.

C'est une **Progressive Web App installable** qui fonctionne **hors ligne** : toutes les saisies sont d'abord
enregistrées sur l'appareil, puis synchronisées avec le serveur dès que le réseau revient, avec détection des conflits
entre appareils.

---

## Sommaire

1. [Fonctionnalités](#fonctionnalités)
2. [Choix techniques](#choix-techniques)
3. [Architecture](#architecture)
4. [Installation](#installation)
5. [Lancement](#lancement)
6. [Tests](#tests)
7. [Déploiement](#déploiement)
8. [Sécurité et confidentialité](#sécurité-et-confidentialité)
9. [Limitations connues](#limitations-connues)
10. [Structure du projet](#structure-du-projet)

---

## Fonctionnalités

Toutes les fonctionnalités ci-dessous sont implémentées. La colonne « Vérifié » indique comment elles l'ont été.

| Module | Contenu | Vérifié |
| --- | --- | --- |
| **Tableau de bord** | Poids et évolution, composition corporelle estimée, nombre de séances, volume, temps d'activité, records récents, cardio, objectifs, nutrition du jour, sommeil. Périodes 7 j / 30 j / 3 mois / 6 mois / 1 an / personnalisée. Blocs activables et réordonnables (synchronisés entre appareils). | E2E + captures |
| **Corps** | Poids, % masse grasse / musculaire / hydrique (présentés comme estimations), tours de taille, poitrine, bras, cuisse, hanches, **mensurations personnalisées**, commentaires. Historique, graphiques, rythme moyen par semaine, comparaison entre deux dates, masses grasse/musculaire dérivées. | Unitaires + E2E |
| **Photos** | Ajout depuis l'appareil photo ou la galerie, angle (face/profil/dos), **vue avant/après avec curseur**. Les photos sont redimensionnées et **débarrassées de leurs métadonnées EXIF (GPS)** avant enregistrement. | Captures |
| **Musculation** | Séances libres ou depuis un modèle, **saisie série par série** (charge, répétitions, durée ou distance selon l'exercice), séries d'échauffement exclues des stats, ressenti (RPE), repos, notes, **minuteur de repos** automatique, réordonnancement, duplication, modification, suppression. Pré-remplissage avec la dernière performance. | Unitaires + E2E |
| **Programmes** | Programmes regroupant des séances types (exercices, séries, répétitions visées, charge, repos, consignes). | Build + typage |
| **Bibliothèque d'exercices** | 65 exercices de départ (dont poigne / avant-bras et HYROX), modifiable, extensible, archivage. | Tests serveur |
| **Progression** | Historique par exercice, **records personnels** (charge, 1RM estimé Epley, répétitions, volume, durée, distance), évolution des charges et des répétitions, volume, **comparaison de deux séances**, **détection progression / stagnation / régression**. | Unitaires |
| **Cardio** | Course, marche, vélo, tapis, rameur, elliptique, activités personnalisées. Distance, durée, vitesse, allure, FC moyenne/max, calories estimées, dénivelé, ressenti. Statistiques par jour/semaine/mois, évolution de l'allure, meilleures performances. | Unitaires |
| **Événements** | Préparation HYROX, course, semi, marathon, trail… : compte à rebours, temps visé, étapes de préparation, séances rattachées, volume hebdomadaire, résultat. | Build + typage |
| **Nutrition** | Calories, protéines, glucides, lipides, fibres, eau. Objectifs quotidiens, **saisie rapide** (aliments favoris, portions × 0,5/1/1,5/2), saisie manuelle toujours possible, historique, moyennes **sur les seuls jours renseignés**, objectifs vs réel. Aucune API payante. | Unitaires |
| **Récupération** | Durée et qualité du sommeil, fatigue, énergie, courbatures, récupération, FC au repos. Graphiques et **tendance avec le volume d'entraînement** (coefficient de Pearson, présentée comme une tendance, jamais un diagnostic, et seulement à partir de 8 points). | Unitaires |
| **Objectifs** | Poids, composition, force, répétitions, distance, endurance, fréquence, nutrition, libre. Valeur de départ, cible, date cible facultative, progression, historique. **Calcul automatique à partir des données saisies** (points d'étape manuels pour les objectifs libres). | Unitaires |
| **Analyses** | Comparaison de deux périodes sur 16 indicateurs, volume et séries par période, répartition par groupe musculaire, progression par exercice, **régularité** (séances/semaine, semaines actives, interruptions ≥ 8 jours), physique vs performance (poids, masse grasse, force, allure côte à côte). | Unitaires |
| **Données** | Export **JSON complet**, **CSV par table** ou toutes les tables en .zip (format Excel FR), **import JSON** (restauration, y compris dans un autre compte) et **import CSV**, état de synchronisation, résolution des conflits. | Unitaires + E2E |
| **Compte** | Inscription, connexion, sessions par appareil (révocables), changement de mot de passe (déconnecte les autres appareils), **suppression du compte et de toutes les données**. | Tests serveur + E2E |
| **PWA** | Manifest, icônes (dont maskable), service worker, installation mobile et bureau, **fonctionnement hors ligne réel**, raccourcis « Démarrer une séance » / « Ajouter une pesée », mise à jour proposée (jamais imposée en pleine séance). | E2E |
| **Interface** | Thème sombre par défaut, clair ou système, mobile d'abord (navigation basse, saisie à une main), barre latérale sur tablette/ordinateur, accessibilité (libellés, focus, lecteur d'écran, vue tableau pour chaque graphique). | Captures |

Aucune donnée fictive n'est présentée : un indicateur sans donnée affiche « — » et les graphiques un état vide.

---

## Choix techniques

| Domaine | Choix | Raison |
| --- | --- | --- |
| Frontend | **React 19 + TypeScript**, Vite 8, React Router 8 | Préférences du cahier des charges, typage de bout en bout. |
| Style | CSS moderne (variables, `color-mix`, grilles), sans framework | Contrôle fin du rendu mobile, bundle léger, thèmes par jetons. |
| Graphiques | **Recharts 3** | Composants React déclaratifs, infobulles, réactifs à la taille. Palette validée daltonisme (CVD) et contraste. |
| Stockage local | **IndexedDB via Dexie 4** | Base locale persistante et requêtable, requêtes « live » qui rafraîchissent l'UI à chaque changement (local ou synchronisé). |
| PWA | **vite-plugin-pwa** (Workbox) | Précache de toute l'application, mise à jour contrôlée. |
| Backend | **Node 24 + Express 5**, API REST | Préférences du cahier des charges. Node 24 exécute TypeScript nativement : pas d'étape de compilation serveur. |
| Base | **PostgreSQL 17 + Knex** | Modèle relationnel, migrations, contraintes `CHECK` et clés étrangères. |
| Validation | **Zod 4**, schémas **partagés** client/serveur (`shared/`) | Une seule définition des règles, appliquée au formulaire et à l'API. |
| Tests | Node test runner + Supertest (API), Vitest + fake-indexeddb (client), **Playwright** (E2E) | |

---

## Architecture

```
┌──────────────────────── Navigateur (PWA) ────────────────────────┐
│  React ──lit── useLiveQuery ──► IndexedDB (une base par compte)   │
│    │                               ▲                              │
│    └─écrit─► repo.ts ─validation Zod─┘──► outbox (file d'attente) │
│                                         │                         │
│  Service worker : précache de l'app     SyncEngine ◄── en ligne,  │
│                                         │   retour au premier     │
└─────────────────────────────────────────│── plan, toutes les 60 s ┘
                         POST /api/sync/push │ GET /api/sync/pull?since=
┌────────────────────────── Serveur ───────▼────────────────────────┐
│ Express : helmet (CSP), rate limit, CSRF, sessions httpOnly        │
│ Moteur de synchro : validation Zod, propriété, versions, cascades  │
│ PostgreSQL : 19 tables utilisateur + users, sessions, catalogue    │
└────────────────────────────────────────────────────────────────────┘
```

### Synchronisation hors ligne

- **Identifiants générés sur l'appareil** (UUID v4) : on peut tout créer hors ligne, y compris des relations
  (séance → exercices → séries).
- Chaque écriture locale est validée, appliquée à IndexedDB et ajoutée à l'**outbox** dans la même transaction.
  Plusieurs modifications d'une même ligne sont fusionnées en une seule entrée.
- Chaque ligne serveur porte une **version** (verrouillage optimiste) et un **numéro de séquence global**
  (`server_seq`). Le client envoie la version sur laquelle il s'est basé ; si la ligne a changé entre-temps, le serveur
  répond **conflit** au lieu d'écraser.
- Les **conflits ne sont jamais résolus en silence** : l'utilisateur choisit « garder cet appareil » ou « garder le
  serveur » (écran Données → Synchronisation, et bandeau d'alerte).
- Les suppressions sont des **pierres tombales** (`deleted_at`), propagées aux autres appareils avec les mêmes règles
  de cascade que le serveur (une séance supprimée emporte ses séries ; un exercice utilisé ne peut pas être supprimé,
  seulement archivé).
- Le pull reçoit les changements par pages, dans l'ordre de séquence, et n'écrase jamais une ligne qui a encore une
  modification locale en attente.
- Les envois sont idempotents : renvoyer un lot dont la réponse a été perdue ne crée pas de faux conflit.

### Catalogue d'exercices

La table `exercise_catalog` est commune à tous les comptes, en lecture seule et **hors synchronisation** : elle est
distincte de la bibliothèque `exercises` de chaque utilisateur. Elle est remplie à chaque démarrage, après les
migrations, depuis `server/src/data/exercises.json`
([free-exercise-db](https://github.com/yuhonas/free-exercise-db), domaine public, sans les images). L'import est
rejouable. Les noms français (`name_fr`) viennent de `exercises.fr.json`, version traduite reliée par l'`id` : ils ne
sont remplis que s'ils sont vides en base, jamais écrasés. L'application ne l'utilise pas encore.

### Isolation des données

Chaque table utilisateur a une contrainte `unique (user_id, id)` et ses enfants la référencent par une **clé étrangère
composite** `(user_id, parent_id)` : il est structurellement impossible de rattacher une ligne à la donnée d'un autre
compte. Côté appareil, chaque compte a sa propre base IndexedDB, effacée à la déconnexion.

---

## Installation

Prérequis : **Node.js ≥ 24.3**, **Docker** (pour PostgreSQL) ou un PostgreSQL ≥ 14 existant.

```bash
git clone https://gitlab.com/41M3Dev/evolift.git
cd evolift
npm install
cp .env.example .env          # adaptez si besoin
npm run db:up                 # PostgreSQL 17 dans Docker, port 5433
npm run migrate               # crée le schéma (aussi fait automatiquement au démarrage)
```

Avec un PostgreSQL existant, renseignez simplement `DATABASE_URL` dans `.env`.

### Variables d'environnement

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `DATABASE_URL` | — (obligatoire) | Connexion PostgreSQL. |
| `PORT` | `4000` | Port de l'API (et du frontend en production). |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Origine autorisée en développement (contrôle CSRF). |
| `SESSION_TTL_DAYS` | `30` | Durée d'une session sans activité (prolongée à l'usage). |
| `ALLOW_REGISTRATION` | `true` | Passez à `false` une fois votre compte créé pour fermer les inscriptions. |
| `TRUST_PROXY` | `false` | `true` derrière un reverse proxy (Nginx, Caddy, Traefik). |
| `COOKIE_SECURE` | `true` en production | Cookie de session réservé à HTTPS. |
| `STATIC_DIR` | `client/dist` en production | Dossier du frontend compilé servi par Express. |

---

## Lancement

### Développement

```bash
npm run dev
```

- Frontend Vite avec rechargement à chaud : <http://localhost:5173>
- API : <http://localhost:4000> (les appels `/api` du frontend sont relayés par Vite)

Ouvrez <http://localhost:5173>, créez un compte, c'est prêt. Le service worker n'est actif qu'en build de production
(voir ci-dessous) : pour tester le hors-ligne, utilisez la production locale.

### Production locale (PWA complète, hors ligne compris)

```bash
npm run build                 # compile le frontend + génère le service worker
NODE_ENV=production COOKIE_SECURE=false npm start
```

Ouvrez <http://localhost:4000>. Pour tester le hors-ligne : DevTools → Application → Service workers → cochez
« Offline », ou coupez le réseau, puis rechargez.

### Installer l'application

- **Android / Chrome / Edge** : menu → « Installer l'application » (ou l'invite automatique).
- **iPhone / iPad** : Safari → Partager → « Sur l'écran d'accueil ».
- **Ordinateur** : icône d'installation dans la barre d'adresse de Chrome ou Edge.

L'installation requiert HTTPS (sauf sur `localhost`).

---

## Tests

| Commande | Contenu | Résultat lors de la livraison |
| --- | --- | --- |
| `npm test -w server` | 33 tests d'intégration API contre une **vraie base PostgreSQL** `<base>_test` : authentification, cookies, CSRF, sessions, mot de passe, export, suppression du compte, synchronisation (conflits, idempotence, cascades, restrictions, pagination, isolation entre comptes, injection de nom de table), catalogue d'exercices (import rejouable, filtres, accès). | 33/33 ✔ |
| `npm test -w client` | 36 tests unitaires : calculs (1RM, records, tendances, composition, allure, moyennes nutritionnelles, objectifs, régularité, corrélations), CSV, sauvegarde/restauration, **moteur de synchronisation** (file hors ligne, fusion, conflits, résolution, cascades, validation). | 36/36 ✔ |
| `npm run test:e2e` | 4 scénarios Playwright (Chromium, profil Pixel 7) sur le **build de production avec service worker** et une base `<base>_e2e` recréée à chaque lancement. | 4/4 ✔ |
| `npm run typecheck` | Vérification TypeScript des trois paquets. | ✔ |

Scénarios E2E :
1. Inscription → pesée → séance série par série → **coupure réseau** → rechargement de l'app hors ligne → nouvelle
   série et fin de séance hors ligne → navigation hors ligne → **retour du réseau** → synchronisation vérifiée côté
   serveur → **second appareil** qui se connecte et retrouve tout.
2. **Conflit** : modification simultanée de la même pesée sur deux appareils → alerte → choix de la version.
3. Export JSON puis **suppression du compte** (connexion ensuite refusée).
4. Manifest, icônes et service worker installables.

Pré-requis E2E : `npx playwright install chromium` (une fois) et PostgreSQL démarré.

---

## Déploiement

### Docker Compose (recommandé)

```bash
cp .env.example .env
# Dans .env : POSTGRES_PASSWORD fort, ALLOW_REGISTRATION=true pour créer votre compte
docker compose --profile prod up -d --build
```

L'application écoute sur `127.0.0.1:4000` ; placez un reverse proxy HTTPS devant. Exemple **Caddy** (certificat
automatique) :

```
korvyxa.mondomaine.fr {
  reverse_proxy 127.0.0.1:4000
}
```

Exemple **Nginx** :

```nginx
server {
  listen 443 ssl http2;
  server_name korvyxa.mondomaine.fr;
  # ssl_certificate / ssl_certificate_key …
  client_max_body_size 15m;   # sauvegardes et photos
  location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Une fois votre compte créé, passez `ALLOW_REGISTRATION=false` puis `docker compose --profile prod up -d`.

### Sans Docker

```bash
npm ci && npm run build
NODE_ENV=production DATABASE_URL=postgres://… TRUST_PROXY=true node server/src/index.ts
```

(à faire tourner sous systemd ou pm2). Les migrations s'appliquent au démarrage.

### Sauvegardes

```bash
docker compose exec db pg_dump -U korvyxa korvyxa | gzip > korvyxa-$(date +%F).sql.gz
# Restauration :
gunzip -c korvyxa-AAAA-MM-JJ.sql.gz | docker compose exec -T db psql -U korvyxa korvyxa
```

Chaque utilisateur peut aussi exporter ses propres données depuis l'écran **Données** (JSON ou CSV).

---

## Sécurité et confidentialité

- **Mots de passe** hachés avec scrypt (paramètres OWASP, sel unique), comparaison à temps constant, temps de réponse
  identique pour un e-mail inconnu.
- **Sessions** côté serveur : jeton aléatoire de 256 bits dans un cookie `httpOnly`, `SameSite=Lax`, `Secure` en
  production ; seule son empreinte SHA-256 est stockée. Révocables appareil par appareil ; changement de mot de passe =
  déconnexion des autres appareils.
- **CSRF** : en-tête personnalisé obligatoire sur toute requête de modification + vérification de l'origine.
- **Injections** : requêtes paramétrées (Knex), noms de tables limités à une liste blanche, schémas Zod stricts
  (champs inconnus refusés), contraintes `CHECK` en base, neutralisation des formules dans les exports CSV.
- **En-têtes** : CSP stricte (aucun script externe ni inline), `X-Frame-Options`, `nosniff`, HSTS en HTTPS ;
  `Cache-Control: no-store` sur toute l'API.
- **Limitation de débit** sur l'API et renforcée sur la connexion / l'inscription.
- **Aucun service tiers** : polices auto-hébergées, aucune analytique, aucune API externe.
- **Photos** : EXIF (dont position GPS) supprimé sur l'appareil avant tout envoi.
- **Suppression du compte** : efface en cascade toutes les données du serveur et la copie locale.
- Les estimations (composition corporelle, calories, 1RM) sont signalées comme telles et ne constituent pas un avis
  médical.

---

## Limitations connues

Ce qui n'est pas fait, ou fait avec un compromis assumé :

- **Mot de passe oublié** : aucun service d'e-mail n'est configuré, donc pas de réinitialisation par lien. Un
  administrateur peut réinitialiser un compte en base. À ajouter si un fournisseur SMTP est disponible.
- **Pas de base alimentaire externe** (choix du cahier des charges : pas d'API payante obligatoire). La saisie est
  manuelle, accélérée par la liste d'aliments personnels et les favoris.
- **Pas d'import direct depuis une montre ou une balance connectée** (Garmin, Withings, Apple Santé…) ; l'import CSV
  est l'alternative.
- **Conflits résolus ligne par ligne** (on garde la version entière de l'appareil ou du serveur), pas de fusion champ
  par champ.
- **Première connexion sur un nouvel appareil** : une connexion réseau est nécessaire pour télécharger les données.
  Ensuite, tout fonctionne hors ligne.
- **Déconnexion** : efface la copie locale ; l'application avertit s'il reste des modifications non envoyées.
- **Synchronisation en arrière-plan** : elle a lieu quand l'application est ouverte (au retour du réseau, au retour au
  premier plan, toutes les 60 s). L'API Background Sync n'est pas utilisée (non supportée par Safari).
- **Photos** stockées en base (JPEG redimensionné à 1280 px, ~150–300 Ko). Adapté à un usage personnel ; pour des
  milliers de photos, un stockage objet (S3) serait préférable.
- **Minuteur de repos** : vibration uniquement sur Android ; pas de notification système quand l'app est en arrière-plan.
- **Tests E2E** exécutés sur Chromium (émulation mobile). Safari iOS et Firefox n'ont pas été testés sur appareil réel.
- **Limitation de débit en mémoire** : suffisante pour une instance unique ; plusieurs instances nécessiteraient un
  stockage partagé (Redis).
- Les écrans Programmes/Séances types et Événements sont vérifiés par la compilation, le typage et la navigation, mais
  ne font pas l'objet d'un scénario E2E dédié.

---

## Structure du projet

```
├── shared/                 Schémas Zod, énumérations, registre des tables, bibliothèque d'exercices
├── server/
│   ├── src/
│   │   ├── index.ts        Point d'entrée (migrations puis démarrage), app.ts configure Express
│   │   ├── config/         Variables d'environnement, connexion Knex
│   │   ├── routes/         /api/auth, /api/sync, /api/catalog, /api/v1/:table
│   │   ├── middlewares/    Authentification, CSRF, limitation de débit, validation, erreurs
│   │   │   └── validators/ Règles de validation par ressource (Zod)
│   │   ├── controllers/    Traitement des requêtes par ressource
│   │   ├── models/         Accès aux données (héritent de BaseModel)
│   │   ├── services/       Moteur de synchronisation, import du catalogue d'exercices
│   │   ├── data/           Catalogue d'exercices source (JSON, anglais et français)
│   │   ├── utils/          Hachage des mots de passe
│   │   └── db/             Migrations et leur exécuteur
│   └── test/               Tests d'intégration (PostgreSQL réel)
├── client/
│   ├── public/             Icônes PWA
│   └── src/
│       ├── db/             IndexedDB (Dexie), écriture + outbox, hooks de lecture
│       ├── sync/           Client API, moteur de synchronisation
│       ├── domain/         Calculs métier purs (testés)
│       ├── components/     Composants d'interface, graphiques, formulaires
│       ├── features/       Écrans (un dossier par module)
│       └── styles/         Jetons de design, base, composants
├── e2e/                    Scénarios Playwright
├── scripts/                Génération des icônes, serveur E2E
├── Dockerfile, docker-compose.yml
└── .env.example
```

### API REST

Toutes les routes (sauf `health`, `register`, `login`) exigent une session.

| Méthode | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | État du serveur et de la base. |
| `POST` | `/api/auth/register` · `/login` · `/logout` | Compte et session. |
| `GET` / `PATCH` | `/api/auth/me` · `/api/auth/profile` | Profil. |
| `POST` | `/api/auth/password` | Changement de mot de passe. |
| `GET` / `DELETE` | `/api/auth/sessions[/:id]` | Appareils connectés. |
| `GET` | `/api/auth/export` | Export JSON de toutes les données (depuis le serveur). |
| `DELETE` | `/api/auth/account` | Suppression du compte (mot de passe requis). |
| `POST` / `GET` | `/api/sync/push` · `/api/sync/pull?since=` | Synchronisation. |
| `GET` | `/api/catalog?q=&muscle=&equipment=&limit=&offset=` | Catalogue d'exercices (recherche dans les noms français et anglais, `limit` ≤ 1000, réponse avec `total`). |
| `GET` | `/api/catalog/:id` | Détail d'un exercice du catalogue. |
| `GET` | `/api/v1/:table?from=&to=&limit=&offset=` | Liste (filtrage par date). |
| `GET` / `PUT` / `DELETE` | `/api/v1/:table/:id` | Lecture, création/remplacement (`baseVersion` optionnel), suppression. |

Les requêtes de modification doivent porter l'en-tête `X-Requested-With: korvyxa`.
