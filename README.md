# XHYBRIS Nova

Assistant cognitif hybride **local-first**, multi-fournisseurs et multi-plateformes (Web, PWA et Android APK), né d’un script Python autonome conçu sous Pydroid 3 et structuré autour d’un pipeline unifié **Identité → Cognition → Action**.

---

## Vue d’ensemble

XHYBRIS Nova combine trois approches complémentaires :
1. **Un moteur cognitif local (`src/domains/cognition/`)** capable d’apprendre, de relier des concepts, d’inférer des règles logiques, de rechercher dans des notes personnelles, une mémoire à 3 couches et une bibliothèque documentaire hors ligne via **MiniSearch** et vecteurs sémantiques.
2. **Une boucle agentique ReAct (`src/agent/` & `src/domains/action/`)** jusqu’à 25 itérations (Pensée → Action → Observation → Synthèse) avec recherche web Brave protégée contre le SSRF, lecture de pages, outils texte, synthèse vocale et bac à sable d’exécution.
3. **Une architecture modulaire à 4 domaines (`src/domains/`)** permettant d’évoluer sur un même cœur logique pour le Web (React + Express), le mobile (Capacitor Android + OTA) et l’export autonome Pydroid 3.

---

## Architecture du pipeline

Chaque message utilisateur suit l’ordre strict orchestré par `src/domains/pipeline/novaPipeline.ts` :

```
Message utilisateur
   │
   ▼
1. IDENTITÉ (src/domains/identity/)
   ├─ Charge l'identité structurée en 10 sections (xhybris_identity.md)
   ├─ Détecte les questions sur XHYBRIS Nova et les termes mis à jour
   └─ Synchronisation optionnelle via Supabase / GitHub
   │
   ▼
2. COGNITION (src/domains/cognition/)
   ├─ Mémoire personnelle & mémoire à 3 couches (travail, épisodique, long terme)
   ├─ Recherche hybride (exacte, floue, Q&A, définitions, graphes, règles, calcul)
   ├─ Assemblage de documents actifs (max 3 fichiers) ou recherche locale hors ligne
   └─ Réponse immédiate si résolu localement (ou mode `local_only`)
   │
   ▼
3. ACTION (src/domains/action/ & src/agent/)
   ├─ Commandes rapides (idées, traduction, correction, résumé, outils)
   ├─ Routeur d'intention & cascade LLM (Gemini, Groq, OpenRouter)
   └─ Boucle ReAct (outils publics / outils admin isolés)
```

---

## Fonctionnalités principales

### Espace Public (Discussion & Hors-ligne)
- **Chat unifié & fils persistants** : historique local avec recherche MiniSearch, renommage, suppression et régénération.
- **Mode Local & Emménagement progressif** :
  - Vérifie l’espace disponible et propose l’installation d’un pack documentaire hors ligne (`public/local-packs/wikipedia-fr-pilot/`, ~306 Ko compressés pour 1 352 fiches Wikipédia francophones sous licence CC BY-SA 4.0 / GFDL).
  - La progression de téléchargement, la vérification **SHA-256** et l’import `.tar.gz` → NDJSON → IndexedDB s’affichent directement dans la pastille supérieure du chat sans bloquer la saisie.
  - En mode `local_only`, `LocalLibraryProvider` et `LocalMemoryProvider` interrogent automatiquement toute la bibliothèque et les notes personnelles hors ligne.
- **Bibliothèque locale (`kaderbot_library`)** : stockage IndexedDB jusqu’à **300 Mo**, ajout de fichiers `.txt`, `.md`, `.pdf`, `.docx` (extraction serveur sans stockage persistant sur `/api/files/extract`), séparation entre documents personnels et packs hors ligne, pagination et recherche MiniSearch.
- **Atelier Texte & Synthèse vocale** : génération d’idées, traduction, résumé, correction et lecture vocale neuronale (`/api/tts` Gemini TTS avec repli navigateur).

### Espace Administrateur (Protégé 2FA)
L’accès admin repose sur un double contrôle (`ADMIN_TOKEN` + `ADMIN_AUTH_KEYWORD`) et une session dédiée (`X-Admin-Session`).
- **Cerveau & Graphe / Règles & Inférence** : visualisation et édition des concepts pondérés, synonymes, liens logiques et règles `tous les X sont Y`.
- **Mémoire à 3 couches** : inspection et synchronisation Supabase de la mémoire de travail, épisodique et long terme.
- **Identité temps réel** : éditeur des 10 sections de `src/identity/xhybris_identity.md` avec détection de désynchronisation Supabase et sauvegarde distante.
- **Atelier Code & Auto-évolution** : espace virtuel `/workspace/`, exécution isolée Python/JS et protocole strict de patches (`selfModify.ts`).
- **Feedbacks** : remontée utilisateurs vers Supabase et relais Telegram, avec filtrage et suivi de résolution.
- **Sessions, Pydroid 3 & Exports** : gestion multi-sessions, mécanisme d’oubli intelligent (*decay*), sauvegarde/restauration JSON, export de scripts **Pydroid 3** (Mode Terminal & Tkinter), archive `.ZIP`, documentation complète `.MD` et téléchargement de ce `README.md`.

### Application Android (Capacitor + OTA)
- Wrapper natif Android dans `android/` configuré par `capacitor.config.ts`.
- Explorateur de fichiers natif via `@capacitor/filesystem`.
- Mises à jour **OTA self-hosted** via `@capgo/capacitor-updater`, endpoints `/api/mobile/update` & `/api/admin/upload-bundle` (avec vérification SHA-256) et script `scripts/prepare-ota-bundle.sh`.
- Compilation automatisée par GitHub Actions (`.github/workflows/android-build.yml`).

---

## Structure du projet

```text
.
├── server.ts                          # Orchestrateur Express, OTA mobile, feedbacks et Vite/dist
├── public/local-packs/                # Packs documentaires hors-ligne (pilote Wikipédia FR)
├── docs/                              # Notes d'architecture (ex: local-resources-research.md)
├── scripts/                           # Build de packs locaux, script OTA Termux/Linux, artifacts
├── android/                           # Projet natif Capacitor Android
└── src/
    ├── App.tsx                        # Point d'entrée UI, navigation, états et hooks
    ├── domains/
    │   ├── identity/                  # Identité 10 sections & sync Supabase
    │   ├── cognition/                 # Moteur cognitif, mémoire, bibliothèque IndexedDB, MiniSearch
    │   ├── action/                    # Commandes rapides, exécuteur d'actions & TTS client
    │   └── pipeline/                  # Pipeline unifié Identité -> Cognition -> Action
    ├── agent/                         # Boucle ReAct, registre d'outils, sandbox & self-modify
    ├── server/
    │   ├── routes/                    # Endpoints découpés (chat/tools, agent, memory, export, test)
    │   └── *.ts                       # Auth timing-safe, providers LLM, Brave Search, Supabase, TTS
    ├── services/                      # Client API (façade + modules), packs locaux, OTA, MiniSearch
    ├── hooks/                         # Hooks métier (auth admin, threads, mémoire, emménagement)
    └── components/                    # Vues modulaires (chat/, memory/, LibraryTab, IdentityTab, etc.)
```

---

## Installation et démarrage rapide

### Prérequis
- Node.js 20+ (ou environnement compatible `tsx` / `npm`)
- Au moins une clé LLM côté serveur (`GEMINI_API_KEY`, `GROQ_API_KEY` ou `OPENROUTER_API_KEY`) pour le mode cloud

### 1. Configuration des variables d’environnement
Copiez `.env.example` et renseignez vos secrets côté serveur :

```bash
cp .env.example .env
```

Variables principales (voir `.env.example` pour la liste complète) :
- `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `BRAVE_SEARCH_API_KEY`
- `ADMIN_TOKEN` et `ADMIN_AUTH_KEYWORD` (requis pour l’espace administrateur)
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (feedbacks, identité et mémoire 3 couches)
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHAT_IDS` (alertes feedbacks optionnelles)
- `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_BRANCH` (persistance identité sur hébergement éphémère)
- `VITE_XHYBRIS_LIBRARY_MANIFEST_URL` (optionnel — par défaut utilise `/local-packs/wikipedia-fr-pilot/manifest.json`)

### 2. Commandes disponibles

```bash
# Installer les dépendances
npm install

# Démarrer le serveur Express + Vite en développement (port 3000)
npm run dev

# Vérifier les types TypeScript
npm run lint

# Compiler le bundle frontend de production (dist/)
npm run build

# Lancer le serveur en production
npm start
```

---

## Sécurité et confidentialité

- Les clés API, tokens et secrets restent exclusivement côté serveur (`process.env`).
- Les fichiers joints par les utilisateurs dans la Bibliothèque ou le chat sont extraits en mémoire vive puis stockés localement dans IndexedDB sur l’appareil.
- Les packs hors ligne sont vérifiés par **SHA-256** et contrôle de taille avant décompression et import.
- Les routes administrateur sont isolées derrière `requireAdmin` / `adminGuard` (rejet HTTP `401`/`403` avec comparaison timing-safe).
