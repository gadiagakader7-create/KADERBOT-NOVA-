import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  '.aistudio',
  'data',
  'workspace',
  'dist',
  'build',
  'coverage',
  '.gradle',
]);

const EXCLUDED_RELATIVE_PREFIXES = [
  'android/app/build',
  'android/.gradle',
];

const EXCLUDED_FILENAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  '.env.test',
  '.DS_Store',
  'kaderbot-mobile-latest.zip',
  '.ota-version',
]);

const EXCLUDED_EXTENSIONS = new Set([
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.jks',
  '.keystore',
  '.log',
]);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.zip',
  '.gz',
  '.tar',
  '.jar',
  '.apk',
  '.aab',
  '.pdf',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.sqlite',
  '.db',
  '.mp3',
  '.mp4',
]);

interface CuratedFileSpec {
  relPath: string;
  lang: string;
  desc: string;
}

const CURATED_FILES: CuratedFileSpec[] = [
  { relPath: 'package.json', lang: 'json', desc: 'Configuration des dépendances et scripts du projet' },
  { relPath: '.gitignore', lang: 'bash', desc: 'Exclusions Git (bundles OTA locaux et builds Android)' },
  { relPath: '.env.example', lang: 'bash', desc: "Modèle des variables d'environnement serveur (LLM, Admin, Supabase, GitHub)" },
  { relPath: 'metadata.json', lang: 'json', desc: "Métadonnées de l'application AI Studio" },
  { relPath: 'tsconfig.json', lang: 'json', desc: 'Configuration TypeScript' },
  { relPath: 'vite.config.ts', lang: 'typescript', desc: 'Configuration du bundler Vite, aliases et shims' },
  { relPath: 'capacitor.config.ts', lang: 'typescript', desc: 'Configuration Capacitor Android et plugin OTA self-hosted (@capgo/capacitor-updater)' },
  { relPath: 'android/app/src/main/AndroidManifest.xml', lang: 'xml', desc: 'Manifeste Android avec permissions de stockage externe pour Capacitor Filesystem et icône @mipmap/ic_launcher' },
  { relPath: 'android/app/src/main/res/values/ic_launcher_background.xml', lang: 'xml', desc: "Couleur de fond sombre (#090B10) de l'icône adaptative Android" },
  { relPath: 'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', lang: 'xml', desc: "Définition de l'icône adaptative Android (fond #090B10 + foreground cerveau vert)" },
  { relPath: 'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', lang: 'xml', desc: "Définition de l'icône adaptative ronde Android" },
  { relPath: '.github/workflows/android-build.yml', lang: 'yaml', desc: "Workflow GitHub Actions de compilation automatique de l'APK Android Debug et génération d'icônes" },
  { relPath: 'index.html', lang: 'html', desc: "Point d'entrée HTML et métadonnées PWA/SEO" },
  { relPath: 'server.ts', lang: 'typescript', desc: 'Orchestrateur Express serveur, initialisation, feedbacks Supabase, routes OTA mobiles et démarrage' },
  { relPath: 'scripts/prepare-ota-bundle.sh', lang: 'bash', desc: 'Script Termux/Linux de build, archivage ZIP, SHA-256 et upload OTA vers Render' },
  { relPath: 'scripts/build-wikipedia-pilot-pack.py', lang: 'python', desc: 'Générateur de pack pilote de connaissances locales hors-ligne' },
  { relPath: 'scripts/generate_code_artifact.py', lang: 'python', desc: 'Script de génération des Artifacts AI Studio (Markdown complet + archive ZIP)' },
  { relPath: 'docs/local-resources-research.md', lang: 'markdown', desc: "Documentation d'architecture des ressources locales hors-ligne" },
  { relPath: 'src/server/httpRoutes.ts', lang: 'typescript', desc: 'Définition des endpoints REST (/api/agent, /api/chat, /api/memory, etc.)' },
  { relPath: 'src/server/adminRoutes.ts', lang: 'typescript', desc: 'Routes Admin protégées (403) pour sandbox, self-modify, identité/sync Supabase, feedbacks Supabase et exports sécurisés' },
  { relPath: 'src/server/artifactExport.ts', lang: 'typescript', desc: "Générateur serveur sécurisé des exports admin (archive ZIP et Markdown complet)" },
  { relPath: 'src/server/fileRoutes.ts', lang: 'typescript', desc: 'Route publique POST /api/files/extract (extraction texte PDF/DOCX/TXT/MD sans stockage)' },
  { relPath: 'src/server/storage.ts', lang: 'typescript', desc: 'Gestionnaire de persistance JSON (mémoire, logs, notes, quotas Brave)' },
  { relPath: 'src/server/webSearch.ts', lang: 'typescript', desc: 'Moteur de recherche Brave API et protection anti-SSRF' },
  { relPath: 'src/server/llmProviders.ts', lang: 'typescript', desc: 'Cascade de repli multi-fournisseurs (Groq, OpenRouter, Gemini)' },
  { relPath: 'src/server/ttsService.ts', lang: 'typescript', desc: 'Service serveur de synthèse vocale neuronale Gemini TTS (gemini-3.8-flash-lite-tts, voix Kore par défaut)' },
  { relPath: 'src/server/identityService.ts', lang: 'typescript', desc: "Service d'identité structurée (injection 12 000 car., SHA-256, hydratation au démarrage et sync Supabase)" },
  { relPath: 'src/server/supabaseIdentity.ts', lang: 'typescript', desc: "Client PostgREST Supabase pour la table public.app_identity (lecture, upsert et schéma SQL)" },
  { relPath: 'src/server/supabaseFeedback.ts', lang: 'typescript', desc: 'Persistance des retours utilisateurs et statuts admin dans Supabase' },
  { relPath: 'src/server/supabaseMemory.ts', lang: 'typescript', desc: 'Persistance Supabase des 3 couches de mémoire (travail, épisodique, long terme)' },
  { relPath: 'src/server/memoryExtractor.ts', lang: 'typescript', desc: 'Extracteur intelligent de faits, épisodes et mises à jour de mémoire (LLM + heuristique)' },
  { relPath: 'src/server/memoryRoutes.ts', lang: 'typescript', desc: 'Routes publiques (sync/extraction) et Admin (403) pour la mémoire à 3 couches' },
  { relPath: 'src/identity/xhybris_identity.md', lang: 'markdown', desc: "Fichier d'identité structuré d'XHYBRIS Nova (10 sections)" },
  { relPath: 'src/server/middleware.ts', lang: 'typescript', desc: 'Middlewares de sécurité (Rate limiting & Auth timing-safe)' },
  { relPath: 'src/agent/intentClassifier.ts', lang: 'typescript', desc: "Classificateur d'intentions ultra-rapide (Groq 20B)" },
  { relPath: 'src/agent/reactLoop.ts', lang: 'typescript', desc: 'Boucle ReAct 25 itérations (Pensée, Action, Observation, Synthèse)' },
  { relPath: 'src/agent/toolRegistry.ts', lang: 'typescript', desc: 'Définition et séparation PUBLIC_TOOLS / ADMIN_TOOLS' },
  { relPath: 'src/agent/toolImplementations.ts', lang: 'typescript', desc: 'Implémentations des outils publics et admin (avec recherche MiniSearch)' },
  { relPath: 'src/agent/toolSecurity.ts', lang: 'typescript', desc: 'Garde-fous de sécurité et validation des paramètres d’outils' },
  { relPath: 'src/agent/modelRouter.ts', lang: 'typescript', desc: 'Routage dynamique des modèles IA selon les tâches' },
  { relPath: 'src/agent/codeWorkspace.ts', lang: 'typescript', desc: 'Stockage virtuel persistant /workspace/ (generated, patches, tests) et diffs unifiés' },
  { relPath: 'src/agent/codeExecutor.ts', lang: 'typescript', desc: 'Exécution isolée Python/JS (Web Worker Pyodide/JS et sandbox serveur)' },
  { relPath: 'src/agent/selfModify.ts', lang: 'typescript', desc: 'Protocole strict pour lecture paginée de src/ et proposition de patches' },
  { relPath: 'src/types/agent.ts', lang: 'typescript', desc: 'Types de la boucle agentique et des politiques d’outils' },
  { relPath: 'src/types/kaderbot.ts', lang: 'typescript', desc: 'Typage TypeScript complet (ReAct, Mémoire, Messages, Bibliothèque, Notes personnelles, Graphe)' },
  { relPath: 'src/types/memory.ts', lang: 'typescript', desc: 'Types de la mémoire cognitive à 3 couches (travail, épisodique, long terme)' },
  { relPath: 'src/types/localResources.ts', lang: 'typescript', desc: 'Types de gestion des packs et ressources locales hors-ligne' },
  { relPath: 'src/types/providers.ts', lang: 'typescript', desc: 'Interfaces des fournisseurs locaux de connaissances et mémoire' },
  { relPath: 'src/utils/identityQuery.ts', lang: 'typescript', desc: "Détection des requêtes liées à l'identité d'XHYBRIS Nova et aux termes modifiés" },
  { relPath: 'src/services/apiService.ts', lang: 'typescript', desc: 'Service API client (agent ReAct, chat, identité + sync GitHub, feedbacks Supabase, exports admin, session X-Admin-Session)' },
  { relPath: 'src/services/feedbackService.ts', lang: 'typescript', desc: "Service client d'envoi et de suivi local des retours utilisateurs" },
  { relPath: 'src/services/miniSearch.ts', lang: 'typescript', desc: 'Moteur de recherche interne unifié MiniSearch (normalisation accents/ligatures et cache)' },
  { relPath: 'src/services/localProviders.ts', lang: 'typescript', desc: 'Fournisseurs locaux de recherche unifiés via MiniSearch (bibliothèque et mémoire)' },
  { relPath: 'src/services/localResourceManager.ts', lang: 'typescript', desc: "Gestionnaire de stockage et d'état des packs de ressources locales" },
  { relPath: 'src/services/localPackImporter.ts', lang: 'typescript', desc: 'Importateur local de packs documentaires dans IndexedDB' },
  { relPath: 'src/services/localResourceDownloader.ts', lang: 'typescript', desc: 'Téléchargement et installation progressive de packs hors-ligne' },
  { relPath: 'src/services/otaService.ts', lang: 'typescript', desc: 'Service OTA mobile (@capgo/capacitor-updater) : vérification silencieuse, contrôle SHA-256 et activation différée' },
  { relPath: 'src/services/filePickerService.ts', lang: 'typescript', desc: 'Service de navigation/lecture de fichiers locaux Android via @capacitor/filesystem' },
  { relPath: 'src/services/libraryService.ts', lang: 'typescript', desc: 'Bibliothèque locale IndexedDB (kaderbot_library) avec plafond 200 Mo et MiniSearch unifié' },
  { relPath: 'src/services/personalMemory.ts', lang: 'typescript', desc: 'Mémoire personnelle persistante IndexedDB (kaderbot_personal) partagée entre toutes les discussions' },
  { relPath: 'src/services/layeredMemoryService.ts', lang: 'typescript', desc: 'Service client local-first (IndexedDB + MiniSearch + sync Supabase) pour la mémoire à 3 couches' },
  { relPath: 'src/services/ttsService.ts', lang: 'typescript', desc: 'Service client de synthèse vocale neuronale (cache WAV, lecture/arrêt et repli hors-ligne)' },
  { relPath: 'src/hooks/usePWAInstall.ts', lang: 'typescript', desc: "Hook d'installation PWA" },
  { relPath: 'src/shims/style-to-js.ts', lang: 'typescript', desc: 'Shim ESM natif pour compatibilité style-to-js / react-markdown' },
  { relPath: 'src/core/cognitiveEngine.ts', lang: 'typescript', desc: 'Moteur cognitif, recherche hybride MiniSearch + vecteurs et déduction logique' },
  { relPath: 'src/main.tsx', lang: 'tsx', desc: "Point d'entrée React" },
  { relPath: 'src/index.css', lang: 'css', desc: 'Styles globaux Tailwind et thèmes' },
  { relPath: 'src/App.tsx', lang: 'tsx', desc: 'Composant racine, gestion des discussions, identité temps réel, mémoire personnelle, auth admin 2FA et navigation' },
  { relPath: 'src/components/AdminAuthScreen.tsx', lang: 'tsx', desc: "Écran d'authentification administrateur (Admin Token + Admin Authentification Keyword)" },
  { relPath: 'src/components/ChatTab.tsx', lang: 'tsx', desc: 'Interface Chat flottante unifiée, tiroirs gauche/droit (avec pastille sync Identité & exports admin), trombone et CodeCanvas inline' },
  { relPath: 'src/components/CodeCanvas.tsx', lang: 'tsx', desc: 'Affichage inline des blocs de code dans la conversation (sans exécution)' },
  { relPath: 'src/components/AttachSheet.tsx', lang: 'tsx', desc: 'Panneau inférieur d’ajout de documents (.txt, .md, .pdf, .docx), sélecteur Android et accès Bibliothèque' },
  { relPath: 'src/components/DeviceFileBrowserModal.tsx', lang: 'tsx', desc: 'Explorateur de fichiers Android via Capacitor Filesystem sans fichiers grisés' },
  { relPath: 'src/components/LibraryTab.tsx', lang: 'tsx', desc: 'Écran Bibliothèque locale (activation max 3 docs, jauge Mo, recherche MiniSearch, import/export)' },
  { relPath: 'src/components/LocalMoveIn.tsx', lang: 'tsx', desc: "Interface d'installation et d'information pour les ressources locales hors-ligne" },
  { relPath: 'src/components/CodeWorkspaceTab.tsx', lang: 'tsx', desc: "Atelier Admin d'auto-évolution (Générés, Patches en attente, Tests)" },
  { relPath: 'src/components/IdentityTab.tsx', lang: 'tsx', desc: "Onglet Admin d'édition de l'identité XHYBRIS Nova avec pastille rouge GitHub et bouton « Synchroniser »" },
  { relPath: 'src/components/FeedbacksTab.tsx', lang: 'tsx', desc: 'Onglet Admin de suivi, filtrage et résolution des feedbacks Supabase' },
  { relPath: 'src/components/MemoryTab.tsx', lang: 'tsx', desc: 'Onglet Admin « Mémoire (3 Couches) » : travail, épisodique, long terme et sync Supabase' },
  { relPath: 'src/components/KnowledgeGraphTab.tsx', lang: 'tsx', desc: 'Visualisation et gestion du graphe de connaissances' },
  { relPath: 'src/components/RulesTab.tsx', lang: 'tsx', desc: 'Gestion des règles logiques et inférences' },
  { relPath: 'src/components/SessionsTab.tsx', lang: 'tsx', desc: 'Gestion multi-sessions de la mémoire cognitive et exports sécurisés' },
  { relPath: 'src/components/ToolsTab.tsx', lang: 'tsx', desc: 'Atelier Texte (idées, traduction, correction, résumé)' },
  { relPath: 'src/components/SettingsModal.tsx', lang: 'tsx', desc: 'Modal des paramètres et configuration système' },
  { relPath: 'src/components/ActionMenuModal.tsx', lang: 'tsx', desc: "Menu d'actions rapides et interactions" },
  { relPath: 'src/components/Header.tsx', lang: 'tsx', desc: 'Composant Header historique conservé' },
];

function isExcludedRelativePath(relPosix: string): boolean {
  for (const prefix of EXCLUDED_RELATIVE_PREFIXES) {
    if (relPosix === prefix || relPosix.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  const baseName = path.posix.basename(relPosix);
  if (EXCLUDED_FILENAMES.has(baseName)) return true;
  if (baseName.startsWith('.env.') && baseName !== '.env.example') return true;
  const ext = path.posix.extname(baseName).toLowerCase();
  if (EXCLUDED_EXTENSIONS.has(ext)) return true;
  return false;
}

function isInsideProjectRoot(resolvedRoot: string, candidatePath: string): boolean {
  const resolvedCandidate = path.resolve(candidatePath);
  return resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(`${resolvedRoot}${path.sep}`);
}

function detectLanguageFromPath(relPosix: string): string {
  const ext = path.posix.extname(relPosix).toLowerCase();
  switch (ext) {
    case '.ts':
      return 'typescript';
    case '.tsx':
      return 'tsx';
    case '.js':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.jsx':
      return 'jsx';
    case '.json':
      return 'json';
    case '.md':
      return 'markdown';
    case '.py':
      return 'python';
    case '.sh':
      return 'bash';
    case '.yml':
    case '.yaml':
      return 'yaml';
    case '.xml':
      return 'xml';
    case '.html':
      return 'html';
    case '.css':
      return 'css';
    default:
      return 'text';
  }
}

function chooseSafeFence(content: string): string {
  const matches = content.match(/`{3,}/g);
  if (!matches || matches.length === 0) return '```';
  const maxLen = Math.max(...matches.map(m => m.length));
  return '`'.repeat(Math.max(3, maxLen + 1));
}

function walkDirectoryFiles(resolvedRoot: string, currentDir: string, relBase = ''): string[] {
  const results: string[] = [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (!isInsideProjectRoot(resolvedRoot, fullPath)) continue;

    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(fullPath);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;

    const relPosix = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (stat.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      if (isExcludedRelativePath(relPosix)) continue;
      results.push(...walkDirectoryFiles(resolvedRoot, fullPath, relPosix));
    } else if (stat.isFile()) {
      if (isExcludedRelativePath(relPosix)) continue;
      results.push(relPosix);
    }
  }

  return results;
}

export async function buildProjectZipBuffer(projectRoot: string): Promise<{
  buffer: Buffer;
  filename: string;
  fileCount: number;
}> {
  const resolvedRoot = path.resolve(projectRoot);
  const zip = new JSZip();
  const relFiles = walkDirectoryFiles(resolvedRoot, resolvedRoot);

  for (const relPosix of relFiles) {
    const fullPath = path.resolve(resolvedRoot, ...relPosix.split('/'));
    if (!isInsideProjectRoot(resolvedRoot, fullPath)) continue;
    zip.file(relPosix, fs.readFileSync(fullPath));
  }

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    buffer,
    filename: 'kaderbot_projet_complet.zip',
    fileCount: relFiles.length,
  };
}

export function buildCompleteMarkdownBuffer(projectRoot: string): {
  buffer: Buffer;
  filename: string;
  fileCount: number;
} {
  const resolvedRoot = path.resolve(projectRoot);
  const specs: CuratedFileSpec[] = [];
  const includedSet = new Set<string>();

  for (const item of CURATED_FILES) {
    const fullPath = path.resolve(resolvedRoot, ...item.relPath.split('/'));
    if (!isInsideProjectRoot(resolvedRoot, fullPath)) continue;
    if (!fs.existsSync(fullPath)) continue;
    try {
      const stat = fs.lstatSync(fullPath);
      if (stat.isSymbolicLink() || !stat.isFile()) continue;
    } catch {
      continue;
    }
    if (isExcludedRelativePath(item.relPath)) continue;
    specs.push(item);
    includedSet.add(item.relPath);
  }

  // Inclut automatiquement tout nouveau fichier texte sous src/, docs/ ou scripts/
  for (const extraDir of ['src', 'docs', 'scripts']) {
    const dirFull = path.resolve(resolvedRoot, extraDir);
    if (!isInsideProjectRoot(resolvedRoot, dirFull) || !fs.existsSync(dirFull)) continue;
    const discovered = walkDirectoryFiles(resolvedRoot, dirFull, extraDir);
    for (const relPosix of discovered) {
      if (includedSet.has(relPosix)) continue;
      const ext = path.posix.extname(relPosix).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) continue;
      specs.push({
        relPath: relPosix,
        lang: detectLanguageFromPath(relPosix),
        desc: `Fichier du module ${extraDir}/`,
      });
      includedSet.add(relPosix);
    }
  }

  const tocLines: string[] = [];
  const bodyChunks: string[] = [];

  for (const spec of specs) {
    const fullPath = path.resolve(resolvedRoot, ...spec.relPath.split('/'));
    if (!isInsideProjectRoot(resolvedRoot, fullPath)) continue;
    const content = fs.readFileSync(fullPath, 'utf8');
    const lineCount = content.length === 0 ? 0 : content.split('\n').length;
    const anchor = spec.relPath.replace(/[/.]/g, '');
    const fence = chooseSafeFence(content);

    tocLines.push(`- [\`${spec.relPath}\`](#${anchor}) — ${spec.desc} *(${lineCount} lignes)*`);
    bodyChunks.push(
      `<a id="${anchor}"></a>\n` +
        `## Fichier : \`${spec.relPath}\`\n\n` +
        `> **Description** : ${spec.desc}\n\n` +
        `${fence}${spec.lang}\n` +
        `${content.endsWith('\n') ? content : `${content}\n`}` +
        `${fence}\n\n---\n\n`
    );
  }

  const header =
    `# Code Source Complet — XHYBRIS Nova (Architecture Modulaire)\n\n` +
    `Ce document rassemble l'intégralité du code source à jour de l'application **XHYBRIS Nova** (exporté de façon sécurisée depuis l'espace administrateur) :\n` +
    `- **Identité & Sync Supabase** : \`src/identity/xhybris_identity.md\`, \`supabaseIdentity.ts\` (table \`public.app_identity\`), \`identityService.ts\` (injection \`[IDENTITÉ]\` étendue à 12 000 caractères sur les sections 1 à 7, 9 et 10, hydratation au démarrage, SHA-256 et synchronisation manuelle \`POST /api/admin/identity/sync\`), \`identityQuery.ts\` et \`IdentityTab.tsx\`.\n` +
    `- **Feedbacks Supabase** : persistance complète dans Supabase (\`supabaseFeedback.ts\`), envoi via \`POST /api/feedback\` (\`feedbackService.ts\`), et gestion admin dans \`FeedbacksTab.tsx\`.\n` +
    `- **Moteur de recherche interne unifié (MiniSearch)** : \`miniSearch.ts\`, \`localProviders.ts\`, \`cognitiveEngine.ts\`, \`libraryService.ts\`, \`toolImplementations.ts\` et \`LibraryTab.tsx\`.\n` +
    `- **Ressources locales & Bibliothèque** : packs hors-ligne (\`localResourceManager.ts\`, \`localPackImporter.ts\`, \`localResourceDownloader.ts\`, \`LocalMoveIn.tsx\`), extraction TXT/MD/PDF/DOCX sans stockage serveur (\`fileRoutes.ts\`), persistance IndexedDB (\`kaderbot_library\`, 200 Mo max).\n` +
    `- **Serveur modulaire & sécurisé** : \`httpRoutes\`, \`adminRoutes\`, \`artifactExport\`, \`fileRoutes\`, \`storage\`, \`webSearch\`, \`llmProviders\`, \`middleware\` (double couche \`ADMIN_TOKEN\` + \`ADMIN_AUTH_KEYWORD\`, sessions en mémoire \`X-Admin-Session\`).\n` +
    `- **Boucle Agentique & Auto-évolution** : \`reactLoop\` (Groq / OpenRouter / Gemini), \`codeWorkspace\`, \`codeExecutor\`, \`selfModify\`.\n` +
    `- **Android Capacitor, OTA & Icônes** : \`capacitor.config.ts\`, OTA self-hosted (\`@capgo/capacitor-updater\`, \`otaService.ts\`), Safe Area, \`DeviceFileBrowserModal.tsx\`, workflow \`.github/workflows/android-build.yml\`.\n\n` +
    `---\n\n` +
    `## Sommaire des Fichiers Inclus\n` +
    `${tocLines.join('\n')}\n\n` +
    `---\n\n`;

  const markdown = header + bodyChunks.join('');
  return {
    buffer: Buffer.from(markdown, 'utf8'),
    filename: 'kaderbot_code_source_complet.md',
    fileCount: specs.length,
  };
}
