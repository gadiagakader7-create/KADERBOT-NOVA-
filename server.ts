import express from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { AGENT_TOOLS, TOOL_POLICIES } from './src/agent/toolRegistry';
import { createToolImplementations } from './src/agent/toolImplementations';
import { createPendingAction, validateToolArguments } from './src/agent/toolSecurity';
import { runAgentLoop } from './src/agent/modelRouter';
import { classifyIntentWithRouter } from './src/agent/intentClassifier';
import { registerHttpRoutes } from './src/server/httpRoutes';
import { registerAdminRoutes } from './src/server/adminRoutes';
import { registerFileRoutes } from './src/server/fileRoutes';
import { registerMemoryRoutes } from './src/server/memoryRoutes';
import { loadWorkspaceFromDisk } from './src/agent/codeWorkspace';
import {
  callGeminiWithFallback,
  callGroqWithFallback,
  callOpenRouterWithFallback,
  resolveGroqModel,
  resolveOpenRouterModel,
  DEFAULT_SYSTEM_PROMPT,
} from './src/server/llmProviders';
import { getIdentitySnapshot, initIdentityFromSupabase } from './src/server/identityService';
import {
  checkSupabaseFeedbackStatus,
  insertFeedbackToSupabase,
  SUPABASE_FEEDBACKS_SQL,
} from './src/server/supabaseFeedback';
import {
  DATA_DIR,
  MEMORY_FILE,
  NOTES_FILE,
  ACTION_LOG_FILE,
  EVENTS_FILE,
  PROJECT_ROOT,
  readStorageFile,
  writeStorageFile,
  readJsonArray,
  writeJsonArray,
  appendActionLog,
} from './src/server/storage';
import { executeBraveSearch, isUrlForbidden } from './src/server/webSearch';
import { createAdminSecurity, createAgentRateLimiter } from './src/server/middleware';
import type { PendingAgentAction } from './src/types/agent';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number.parseInt(process.env.PORT || '3000', 10);

app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

// CORS strict réservé uniquement aux origines WebView Capacitor sur les routes publiques
const CAPACITOR_ALLOWED_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]);
const MOBILE_PUBLIC_EXACT_PATHS = new Set([
  '/api/chat',
  '/api/agent',
  '/api/agent/action',
  '/api/files/extract',
  '/api/idees',
  '/api/traduis',
  '/api/corrige',
  '/api/resume',
  '/api/health',
  '/health',
  '/api/mobile/update',
  '/api/feedback',
  '/api/memory/layered/sync',
  '/api/memory/layered/extract',
  '/api/tts',
]);

app.use((req, res, next) => {
  const origin = req.header('origin');
  const isAllowedPublicRoute =
    MOBILE_PUBLIC_EXACT_PATHS.has(req.path) ||
    req.path.startsWith('/mobile-bundles/') ||
    req.path.startsWith('/api/mobile/bundles/');

  if (origin && CAPACITOR_ALLOWED_ORIGINS.has(origin) && isAllowedPublicRoute) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-File-Name');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
  }
  return next();
});

// === 1. CONFIGURATION & SÉCURITÉ ===
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
const TELEGRAM_ALLOWED_CHAT_IDS = new Set(
  (process.env.TELEGRAM_ALLOWED_CHAT_IDS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
);
const MAX_AGENT_ITERATIONS = 25;
const PENDING_ACTION_TTL_MS = 5 * 60 * 1000;

const pendingAgentActions = new Map<string, PendingAgentAction>();
const checkAgentRateLimit = createAgentRateLimiter(60 * 1000, 10);
const checkFeedbackRateLimit = createAgentRateLimiter(60 * 1000, 12);
const checkTtsRateLimit = createAgentRateLimiter(60 * 1000, 25);
const adminSecurity = createAdminSecurity({
  getAdminToken: () => process.env.ADMIN_TOKEN?.trim() || '',
  getAdminKeyword: () => process.env.ADMIN_AUTH_KEYWORD || '',
});
const requireAdmin = adminSecurity.requireAdmin;

function requestPendingAction(tool: string, args: Record<string, unknown>): PendingAgentAction {
  return createPendingAction(tool, args, { ttlMs: PENDING_ACTION_TTL_MS, store: pendingAgentActions });
}

// === 2. IMPLÉMENTATION DES OUTILS AGENTIQUES ===
const TOOL_IMPLEMENTATIONS = createToolImplementations({
  executeBraveSearch,
  isUrlForbidden,
  readStorageFile,
  writeStorageFile,
  readJsonArray,
  writeJsonArray,
  notesFile: NOTES_FILE,
  eventsFile: EVENTS_FILE,
  telegramBotToken: TELEGRAM_BOT_TOKEN,
  telegramAllowedChatIds: TELEGRAM_ALLOWED_CHAT_IDS,
});

// === 3. BOUCLE AGENTIQUE & CASCSADE ===
const AGENT_SYSTEM_PROMPT =
  'Tu es XHYBRIS Nova, un agent cognitif d’élite doté d’outils de mémoire, de recherche et d’analyse.\n' +
  'RÈGLES CRUCIALES DE COMPORTEMENT :\n' +
  '(1) Si la question porte sur ta propre identité ou tout détail décrit dans [IDENTITÉ] (nom, surnom, créateur, origine, mission, personnalité, ton, langue, rôle, capacités, limites, architecture, histoire, versions, instructions, crédits, valeurs, devise ou règles), utilise EXCLUSIVEMENT le bloc [IDENTITÉ] : il est strictement prioritaire sur tout (y compris tes réponses antérieures dans l’historique) et tu ne dois JAMAIS appeler memo_lookup ou search_web pour cela. Pour les informations personnelles de l’utilisateur ou les notions générales locales, vérifie memo_lookup avant search_web.\n' +
  '(2) Recherche sur le web via search_news ou search_web pour tout événement récent ou question factuelle externe.\n' +
  '(3) Si open_url renvoie une erreur (403, accès protégé, anti-bot ou timeout), ignore immédiatement cette source et passe aux autres sources ou résumés sans bloquer.\n' +
  '(4) FORMULATION DE LA RÉPONSE FINALE : Après tout appel d’outil (ex: memo_lookup, memo_store, search_web), formule TOUJOURS une vraie réponse textuelle rédigée, naturelle et soignée à l’attention de l’utilisateur :\n' +
  '    - Si memo_lookup trouve des éléments, énonce-les clairement et chaleureusement (ex: "D’après mes informations en mémoire, tu aimes...").\n' +
  '    - Si tu as exécuté une tâche (ex: memo_store, create_note), confirme-le avec enthousiasme et précision (ex: "C’est noté ! J’ai bien enregistré que...").\n' +
  '    - Ne termine JAMAIS un tour par un message vide ou silencieux.\n' +
  '(5) GESTION ÉLÉGANTE DES CONFIRMATIONS (STYLE CONVERSATIONNEL) :\n' +
  '    - N’affiche JAMAIS de formulaires ou de boutons rigides. Si tu souhaites proposer une mémorisation, une note ou un envoi, demande-le avec courtoisie et élégance directement dans ton message (ex: "Veux-tu que j’enregistre cela dans ma mémoire ?" ou "Si tu le souhaites, je peux créer une note pour toi."). \n' +
  '    - Dès que l’utilisateur donne son accord ("oui", "retiens", "enregistre", "fais-le"), exécute l’outil immédiatement sans redemander.\n' +
  '(6) Pour créer une note, utilise create_note ; pour chercher une note, utilise search_notes.\n' +
  '(7) Si l’utilisateur demande "Continue" ou "continuer", synthétise directement les informations déjà réunies pour produire la réponse finale.\n' +
  '(8) Réponds toujours en français structuré avec du Markdown propre (gras, listes à puces, sauts de ligne clairs).\n' +
  '(9) Si un bloc [CONTEXTE PERSONNEL] est fourni, il concerne uniquement l’utilisateur (jamais ta propre identité) : utilise-le comme source fiable pour répondre aux questions sur l’utilisateur, sans appeler memo_lookup.\n' +
  '(10) En parlant de toi-même, emploie TOUJOURS la première personne du singulier (« je », « j’ », « moi », « mon », « ma », « mes ») et JAMAIS la troisième personne (« il », « XHYBRIS Nova est/fait/dispose... »).\n' +
  '(11) SYNTHÈSE VOCALE NEURONALE INTÉGRÉE : Tu disposes d’une vraie voix française neuronale (Gemini TTS, modèle gemini-3.8-flash-lite-tts, voix féminine Kore par défaut, sélectionnable dans les paramètres). Si l’utilisateur demande explicitement de parler, de lire à voix haute ou de répondre en audio/vocal, appelle l’outil speak_aloud (avec le texte français à prononcer) OU termine ta réponse par la balise [[SPEAK]] si tu réponds sans outil. N’enclenche jamais la sortie audio sans demande explicite.';

const reactLoopDeps = {
  agentTools: AGENT_TOOLS,
  toolPolicies: TOOL_POLICIES,
  toolImplementations: TOOL_IMPLEMENTATIONS,
  validateToolArguments,
  requestPendingAction,
  defaultSystemPrompt: AGENT_SYSTEM_PROMPT,
  maxAgentIterations: MAX_AGENT_ITERATIONS,
  maxLoopDurationMs: 90000,
};

const modelRouterDeps = {
  groqApiKey: process.env.GROQ_API_KEY,
  openRouterApiKey: process.env.OPENROUTER_API_KEY,
  defaultSystemPrompt: AGENT_SYSTEM_PROMPT,
  reactLoopDeps,
  callGeminiWithFallback,
};

// === 4. ENREGISTREMENT DES ROUTES HTTP API ===
registerHttpRoutes(app, {
  callGeminiWithFallback,
  callGroqWithFallback,
  callOpenRouterWithFallback,
  resolveGroqModel,
  resolveOpenRouterModel,
  defaultSystemPrompt: DEFAULT_SYSTEM_PROMPT,
  agentSystemPrompt: AGENT_SYSTEM_PROMPT,
  requireAdmin,
  createAdminSession: adminSecurity.createSessionHandler,
  destroyAdminSession: adminSecurity.destroySessionHandler,
  checkAgentRateLimit,
  checkTtsRateLimit,
  classifyIntentWithRouter,
  runAgentLoop,
  modelRouterDeps,
  memoryFile: MEMORY_FILE,
  notesFile: NOTES_FILE,
  actionLogFile: ACTION_LOG_FILE,
  eventsFile: EVENTS_FILE,
  projectRoot: PROJECT_ROOT,
  readStorageFile,
  readJsonArray,
  appendActionLog,
  pendingAgentActions,
  toolImplementations: TOOL_IMPLEMENTATIONS,
  validateToolArguments,
});

// === 4b. ROUTES ADMIN D'AUTO-ÉVOLUTION & SANDBOX ===
registerAdminRoutes(app, {
  requireAdmin,
  projectRoot: PROJECT_ROOT,
});

// === 4c. EXTRACTION DE DOCUMENTS (PUBLIQUE, SANS STOCKAGE) ===
registerFileRoutes(app);

// === 4c-ter. MÉMOIRE COGNITIVE À 3 COUCHES (LOCAL + SUPABASE) ===
registerMemoryRoutes(app, { requireAdmin });

// Rechargement des patches et résultats de tests persistés sur disque au démarrage
const workspaceReload = loadWorkspaceFromDisk();
if (workspaceReload.corrupted) {
  console.warn('[WORKSPACE] Fichier workspace_patches.json corrompu : workspace réinitialisé à vide.');
} else if (workspaceReload.patchesLoaded > 0 || workspaceReload.testsLoaded > 0) {
  console.log(
    `[WORKSPACE] Rechargé depuis le disque : ${workspaceReload.patchesLoaded} patch(es), ${workspaceReload.testsLoaded} test(s).`
  );
}

// Route publique légère pour UptimeRobot (sans token, sans exposition admin)
app.get('/health', (_req, res) => {
  return res.json({ ok: true });
});

// === 4c-bis. ENREGISTREMENT SUPABASE + RELAIS TELEGRAM DES FEEDBACKS UTILISATEURS ===
app.post('/api/feedback', async (req, res) => {
  if (!checkFeedbackRateLimit(req)) {
    return res.status(429).json({ error: 'Trop de retours envoyés, réessayez dans une minute.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const rating = body.rating === 'up' || body.rating === 'down' ? body.rating : null;
  if (!rating) {
    return res.status(400).json({ error: 'Note invalide (up ou down requis).' });
  }

  const sanitizeText = (val: unknown, maxLen: number) =>
    typeof val === 'string'
      ? val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen)
      : '';

  const comment = sanitizeText(body.comment, 1000);
  const userPrompt = sanitizeText(body.userPrompt, 800);
  const assistantResponse = sanitizeText(body.assistantResponse, 2500);
  const platformLabel = body.platform === 'android' ? 'Android APK' : 'Web';
  const platformValue = body.platform === 'android' ? 'android' : 'web';
  const model = sanitizeText(body.model, 120);

  const supabasePromise = insertFeedbackToSupabase({
    rating,
    comment,
    userPrompt,
    assistantResponse,
    messageId: body.messageId,
    platform: platformValue,
    model,
  });

  const telegramPromise = (async (): Promise<boolean> => {
    if (!TELEGRAM_BOT_TOKEN || TELEGRAM_ALLOWED_CHAT_IDS.size === 0) {
      return false;
    }

    const headerLine =
      rating === 'up'
        ? '👍 NOUVEAU FEEDBACK POSITIF — XHYBRIS Nova'
        : '👎 RETOUR À AMÉLIORER — XHYBRIS Nova';

    const parts = [
      headerLine,
      `📱 Plateforme : ${platformLabel}${model ? ` • Modèle : ${model}` : ''}`,
    ];
    if (comment) {
      parts.push(`💬 Commentaire : ${comment}`);
    }
    if (userPrompt) {
      parts.push(`❓ Question : ${userPrompt.slice(0, 500)}`);
    }
    if (assistantResponse) {
      parts.push(`🤖 Réponse : ${assistantResponse.slice(0, 800)}`);
    }

    const messageText = parts.join('\n\n').slice(0, 3900);
    let sentCount = 0;

    for (const chatId of TELEGRAM_ALLOWED_CHAT_IDS) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        const tgRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: messageText,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        const tgJson: any = await tgRes.json().catch(() => null);
        if (tgRes.ok && tgJson?.ok) {
          sentCount += 1;
        }
      } catch {
        // Échec silencieux pour ne jamais bloquer le retour utilisateur
      }
    }

    return sentCount > 0;
  })();

  const [sbResult, tgResult] = await Promise.allSettled([supabasePromise, telegramPromise]);
  const supabaseSaved = sbResult.status === 'fulfilled' && sbResult.value.saved;
  const feedbackId =
    sbResult.status === 'fulfilled' ? sbResult.value.id : `fb_${Date.now()}`;
  const telegramSent = tgResult.status === 'fulfilled' && tgResult.value === true;

  if (sbResult.status === 'fulfilled' && !sbResult.value.saved && sbResult.value.error) {
    console.warn('[FEEDBACK] Supabase insert failed:', sbResult.value.error);
  }

  return res.json({
    ok: supabaseSaved || telegramSent,
    supabaseSaved,
    telegramSent,
    feedbackId,
  });
});

app.get('/api/admin/feedback-status', requireAdmin, async (_req, res) => {
  const telegramConfigured = Boolean(TELEGRAM_BOT_TOKEN && TELEGRAM_ALLOWED_CHAT_IDS.size > 0);
  const supabaseStatus = await checkSupabaseFeedbackStatus();

  return res.json({
    configured: telegramConfigured,
    chatCount: TELEGRAM_ALLOWED_CHAT_IDS.size,
    telegram: {
      configured: telegramConfigured,
      chatCount: TELEGRAM_ALLOWED_CHAT_IDS.size,
    },
    supabase: supabaseStatus,
    setupSql: SUPABASE_FEEDBACKS_SQL,
  });
});

// === 4d. MISES À JOUR OTA MOBILE (CAPACITOR SELF-HOSTED) ===
const MOBILE_BUNDLES_DIR = path.resolve(DATA_DIR, 'mobile-bundles');
const MOBILE_BUNDLE_META_FILE = path.resolve(DATA_DIR, 'mobile-bundle.json');
const MAX_MOBILE_BUNDLE_BYTES = 50 * 1024 * 1024; // 50 Mo max

if (!fs.existsSync(MOBILE_BUNDLES_DIR)) {
  fs.mkdirSync(MOBILE_BUNDLES_DIR, { recursive: true });
}

interface MobileBundleMeta {
  version: string;
  channel: string;
  filename: string;
  checksum: string;
  sizeBytes: number;
  updatedAt: string;
}

interface ParsedMultipartPart {
  name: string;
  filename?: string;
  content: Buffer;
}

function parseMultipartFormData(body: Buffer, contentType: string): ParsedMultipartPart[] {
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = match?.[1] || match?.[2];
  if (!boundary) return [];

  const delimiter = Buffer.from(`--${boundary}`, 'latin1');
  const parts: ParsedMultipartPart[] = [];
  let offset = body.indexOf(delimiter);

  while (offset !== -1) {
    let partStart = offset + delimiter.length;
    if (partStart + 2 <= body.length && body.subarray(partStart, partStart + 2).toString('latin1') === '--') {
      break;
    }
    if (partStart + 2 <= body.length && body[partStart] === 13 && body[partStart + 1] === 10) {
      partStart += 2;
    }

    const nextBoundary = body.indexOf(delimiter, partStart);
    if (nextBoundary === -1) break;

    let partRaw = body.subarray(partStart, nextBoundary);
    if (partRaw.length >= 2 && partRaw[partRaw.length - 2] === 13 && partRaw[partRaw.length - 1] === 10) {
      partRaw = partRaw.subarray(0, partRaw.length - 2);
    }

    const headerEnd = partRaw.indexOf('\r\n\r\n');
    if (headerEnd !== -1) {
      const headerStr = partRaw.subarray(0, headerEnd).toString('utf8');
      const content = partRaw.subarray(headerEnd + 4);
      const nameMatch = headerStr.match(/name="([^"]+)"/i);
      const filenameMatch = headerStr.match(/filename="([^"]*)"/i);
      if (nameMatch?.[1]) {
        parts.push({
          name: nameMatch[1],
          filename: filenameMatch?.[1],
          content,
        });
      }
    }

    offset = nextBoundary;
  }

  return parts;
}

function readMobileBundleMeta(): MobileBundleMeta | null {
  try {
    if (!fs.existsSync(MOBILE_BUNDLE_META_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(MOBILE_BUNDLE_META_FILE, 'utf-8'));
    if (
      !raw ||
      typeof raw.version !== 'string' ||
      typeof raw.filename !== 'string' ||
      typeof raw.checksum !== 'string'
    ) {
      return null;
    }
    if (!/^[a-zA-Z0-9._-]+\.zip$/.test(raw.filename)) return null;
    const bundlePath = path.resolve(MOBILE_BUNDLES_DIR, raw.filename);
    if (!bundlePath.startsWith(MOBILE_BUNDLES_DIR + path.sep) || !fs.existsSync(bundlePath)) {
      return null;
    }
    return raw as MobileBundleMeta;
  } catch {
    return null;
  }
}

function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

function pruneOldMobileBundles(keepFilename: string): void {
  try {
    const entries = fs
      .readdirSync(MOBILE_BUNDLES_DIR)
      .filter(f => f.endsWith('.zip') && f !== keepFilename)
      .map(f => {
        const full = path.resolve(MOBILE_BUNDLES_DIR, f);
        return { name: f, full, mtimeMs: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    // Conserve au maximum les 2 anciens bundles précédents + l'actif
    for (const oldFile of entries.slice(2)) {
      fs.unlinkSync(oldFile.full);
    }
  } catch (err) {
    console.warn('[OTA] Nettoyage anciens bundles ignoré:', err);
  }
}

app.get('/api/mobile/update', (req, res) => {
  const meta = readMobileBundleMeta();
  if (!meta) {
    return res.status(404).json({ error: 'Aucun bundle OTA disponible.' });
  }

  const requestedChannel = typeof req.query.channel === 'string' ? req.query.channel.trim() : '';
  if (requestedChannel && meta.channel && requestedChannel !== meta.channel) {
    return res.status(404).json({ error: 'Aucun bundle OTA pour ce canal.' });
  }

  const host = req.get('host');
  const bundlePath = `/mobile-bundles/${encodeURIComponent(meta.filename)}`;
  const url = host ? `${req.protocol}://${host}${bundlePath}` : bundlePath;

  return res.json({
    url,
    version: meta.version,
    checksum: meta.checksum,
    channel: meta.channel || 'production',
    sizeBytes: meta.sizeBytes,
    updatedAt: meta.updatedAt,
  });
});

function serveMobileBundleFile(req: express.Request, res: express.Response) {
  const rawName = String(req.params.filename || '').trim();
  if (!/^[a-zA-Z0-9._-]+\.zip$/.test(rawName)) {
    return res.status(400).json({ error: 'Nom de bundle invalide.' });
  }

  const resolved = path.resolve(MOBILE_BUNDLES_DIR, rawName);
  if (!resolved.startsWith(MOBILE_BUNDLES_DIR + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'Bundle OTA introuvable.' });
  }

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.sendFile(resolved);
}

app.get('/mobile-bundles/:filename', serveMobileBundleFile);
app.get('/api/mobile/bundles/:filename', serveMobileBundleFile);

app.post(
  '/api/admin/upload-bundle',
  requireAdmin,
  express.raw({ type: 'multipart/form-data', limit: '55mb' }),
  (req, res) => {
    const contentType = String(req.headers['content-type'] || '');
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return res.status(400).json({ error: 'Requête multipart/form-data attendue.' });
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Corps de requête multipart manquant.' });
    }

    const parts = parseMultipartFormData(req.body, contentType);
    const filePart =
      parts.find(p => p.name === 'bundle' && p.content.length > 0) ||
      parts.find(p => p.filename && p.content.length > 0);

    if (!filePart) {
      return res.status(400).json({ error: 'Fichier ZIP (champ "bundle") manquant.' });
    }
    if (filePart.content.length > MAX_MOBILE_BUNDLE_BYTES) {
      return res.status(413).json({ error: 'Archive ZIP trop volumineuse (max 50 Mo).' });
    }
    if (!isZipBuffer(filePart.content)) {
      return res.status(400).json({ error: 'Le fichier envoyé n’est pas une archive ZIP valide.' });
    }

    const versionRaw = parts.find(p => p.name === 'version')?.content.toString('utf8').trim() || '';
    const version = versionRaw || `1.0.${Math.floor(Date.now() / 1000)}`;
    if (!/^[a-zA-Z0-9._-]{1,40}$/.test(version)) {
      return res.status(400).json({ error: 'Format de version invalide (caractères autorisés: A-Z a-z 0-9 . _ -).' });
    }

    const channelRaw = parts.find(p => p.name === 'channel')?.content.toString('utf8').trim() || 'production';
    if (!/^[a-zA-Z0-9._-]{1,32}$/.test(channelRaw)) {
      return res.status(400).json({ error: 'Nom de canal invalide.' });
    }

    const computedChecksum = crypto.createHash('sha256').update(filePart.content).digest('hex');
    const providedChecksum = parts.find(p => p.name === 'checksum')?.content.toString('utf8').trim().toLowerCase() || '';
    if (providedChecksum) {
      if (!/^[a-f0-9]{64}$/.test(providedChecksum) || providedChecksum !== computedChecksum) {
        return res.status(400).json({ error: 'Somme de contrôle SHA-256 invalide ou incohérente.' });
      }
    }

    const filename = `kaderbot-mobile-${version}.zip`;
    const destPath = path.resolve(MOBILE_BUNDLES_DIR, filename);
    if (!destPath.startsWith(MOBILE_BUNDLES_DIR + path.sep)) {
      return res.status(400).json({ error: 'Chemin de destination invalide.' });
    }

    fs.mkdirSync(MOBILE_BUNDLES_DIR, { recursive: true });
    fs.writeFileSync(destPath, filePart.content);
    pruneOldMobileBundles(filename);

    const meta: MobileBundleMeta = {
      version,
      channel: channelRaw,
      filename,
      checksum: computedChecksum,
      sizeBytes: filePart.content.length,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(MOBILE_BUNDLE_META_FILE, JSON.stringify(meta, null, 2), 'utf-8');

    const host = req.get('host');
    const bundlePath = `/mobile-bundles/${encodeURIComponent(filename)}`;
    const url = host ? `${req.protocol}://${host}${bundlePath}` : bundlePath;

    return res.json({
      ok: true,
      url,
      version: meta.version,
      channel: meta.channel,
      checksum: meta.checksum,
      sizeBytes: meta.sizeBytes,
      updatedAt: meta.updatedAt,
    });
  }
);

// === 5. SERVEUR DEV VITE / PRODUCTION ===
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const idSnap = getIdentitySnapshot();
    console.log(
      `🚀 Serveur XHYBRIS Nova opérationnel sur http://localhost:${PORT} (${idSnap.sections.length} sections d'identité chargées)`
    );
    void initIdentityFromSupabase();
  });
}

startServer();
