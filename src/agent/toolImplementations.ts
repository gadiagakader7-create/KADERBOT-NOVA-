import { randomUUID } from 'crypto';
import {
  deleteFile as deleteWorkspaceFile,
  listFiles as listWorkspaceFiles,
  normalizeWorkspacePath,
  readFile as readWorkspaceFile,
  saveTestResult,
  writeFile as writeWorkspaceFile,
} from './codeWorkspace';
import { executeCode } from './codeExecutor';
import {
  buildMultiTargetedPatchContent,
  buildTargetedPatchContent,
  formatTargetFileRead,
  isDirectoryInSrc,
  listSourceFiles,
  runSelfModifyProtocol,
  type TargetedPatchEdit,
} from './selfModify';
import { updateIdentitySection } from '../server/identityService';
import { resolveTtsVoice, sanitizeTextForSpeech } from '../server/ttsService';
import { normalizeSearchTerm, searchRecords } from '../services/miniSearch';

export type ToolImplementation = (args: Record<string, any>) => Promise<string>;

export interface ToolImplementationDeps {
  executeBraveSearch: (query: string, isNews: boolean) => Promise<string>;
  isUrlForbidden: (url: string) => { forbidden: boolean; reason?: string };
  readStorageFile: () => any;
  writeStorageFile: (data: any) => void;
  readJsonArray: <T>(filePath: string) => T[];
  writeJsonArray: <T>(filePath: string, data: T[]) => void;
  notesFile: string;
  eventsFile: string;
  telegramBotToken: string;
  telegramAllowedChatIds: Set<string>;
}

interface KaderbotEvent {
  id: string;
  title: string;
  startIso: string;
  endIso: string;
  location?: string;
  description?: string;
  createdAt: string;
}

interface KaderbotNote {
  id: string;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Implémentations concrètes des outils agentiques.
 * Les dépendances sont injectées pour garder la boucle ReAct indépendante du stockage et des APIs externes.
 */
export function createToolImplementations(deps: ToolImplementationDeps): Record<string, ToolImplementation> {
  const {
    executeBraveSearch,
    isUrlForbidden,
    readStorageFile,
    writeStorageFile,
    readJsonArray,
    writeJsonArray,
    notesFile,
    eventsFile,
    telegramBotToken,
    telegramAllowedChatIds,
  } = deps;

return {
  search_web: async ({ query }: { query?: string }) => {
    if (!query?.trim()) return 'Requête de recherche vide.';
    return await executeBraveSearch(query.trim(), false);
  },

  search_news: async ({ query }: { query?: string }) => {
    if (!query?.trim()) return 'Requête d’actualité vide.';
    return await executeBraveSearch(query.trim(), true);
  },

  open_url: async ({ url }: { url?: string }) => {
    if (!url?.trim()) return 'URL manquante.';
    const cleanUrl = url.trim();
    const check = isUrlForbidden(cleanUrl);
    if (check.forbidden) {
      return `Accès refusé : ${check.reason || 'Domaine interdit'}`;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const resp = await fetch(cleanUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
          'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
          'Sec-Ch-Ua': '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"',
          'Sec-Ch-Ua-Mobile': '?0',
          'Sec-Ch-Ua-Platform': '"Windows"',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
          'Sec-Fetch-User': '?1',
          'Upgrade-Insecure-Requests': '1',
        },
      });
      clearTimeout(timeoutId);

      if (!resp.ok) {
        if (resp.status === 403 || resp.status === 401) {
          return `Erreur HTTP ${resp.status} (Accès refusé / Anti-bot) : Le site bloque l'accès automatique. Ignore cette URL et poursuis avec les autres sources disponibles.`;
        }
        return `Erreur HTTP ${resp.status} (${resp.statusText}) lors de l'accès à la page. Ignore cette URL et passe aux autres sources.`;
      }

      let html = await resp.text();

      // Détection de protection Cloudflare / Captcha
      if (
        html.includes('cf-browser-verification') ||
        html.includes('Cloudflare Ray ID') ||
        html.includes('Attention Required! | Cloudflare') ||
        html.includes('Just a moment...')
      ) {
        return `Erreur HTTP 403 (Challenge Cloudflare / Anti-bot) : Cette page nécessite une vérification interactive de navigateur. Ignore cette source et passe à une autre.`;
      }

      // Retirer les balises script, style, nav, footer, header et leur contenu
      html = html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ');
      html = html.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ');
      html = html.replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, ' ');
      html = html.replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, ' ');
      html = html.replace(/<header\b[^<]*(?:(?!<\/header>)<[^<]*)*<\/header>/gi, ' ');

      let text = html.replace(/<[^>]+>/g, ' ');
      text = text
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
      text = text.replace(/\s+/g, ' ').trim();

      if (!text || text.length < 50) {
        return 'La page web ne contient aucun contenu textuel exploitable. Passe à une autre source.';
      }
      return text.slice(0, 5000);
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return "Délai d'attente dépassé (timeout 6s) pour ouvrir la page web. Ignore cette URL et passe aux autres.";
      }
      return `Erreur lors de la lecture de la page (${err.message}). Ignore cette source.`;
    }
  },

  memo_lookup: async ({ sujet }: { sujet?: string }) => {
    if (!sujet?.trim()) return 'Sujet manquant pour memo_lookup.';
    const storage = readStorageFile();
    const memoire: Record<string, any[]> = storage.memoire || {};
    const liens: Record<string, string[]> = storage.liens || {};
    const regles: Record<string, any[]> = storage.regles || {};

    const allKeys = Array.from(
      new Set([...Object.keys(memoire), ...Object.keys(liens), ...Object.keys(regles)])
    );
    if (allKeys.length === 0) {
      return `Aucune information trouvée dans la mémoire locale pour le sujet "${sujet}".`;
    }

    const cleanSujet = sujet.trim();
    const normQuery = normalizeSearchTerm(cleanSujet);
    const exactKey = allKeys.find(k => normalizeSearchTerm(k) === normQuery);

    const records = allKeys.map(key => ({
      id: key,
      title: key,
      text: [
        ...(memoire[key] || []).map((m: any) => m?.def || String(m)),
        ...(liens[key] || []),
        ...(regles[key] || []).map((r: any) => `${r.quant} ${r.prop}`),
      ].join('\n'),
    }));

    let searchMatches = searchRecords(records, cleanSujet, {
      fields: ['title', 'text'],
      limit: 5,
    });
    if (!exactKey && searchMatches.length === 0) {
      searchMatches = searchRecords(records, cleanSujet, {
        fields: ['title', 'text'],
        limit: 5,
        fuzzy: term => (term.length >= 6 ? 0.3 : 0.2),
      });
    }

    const primaryKey = exactKey || searchMatches[0]?.id;
    if (!primaryKey) {
      return `Aucune information trouvée dans la mémoire locale pour le sujet "${sujet}".`;
    }

    const directMatches = memoire[primaryKey] || [];
    const links = liens[primaryKey] || [];
    const rules = regles[primaryKey] || [];

    let out =
      primaryKey.toLowerCase() === cleanSujet.toLowerCase()
        ? `Informations mémoire locale pour "${primaryKey}" :\n`
        : `Informations mémoire locale pour "${primaryKey}" (recherche : "${cleanSujet}") :\n`;
    if (directMatches.length > 0) {
      out += directMatches.map((m: any, idx: number) => `- Définition/Fait [${idx + 1}] : ${m.def || m}`).join('\n') + '\n';
    }
    if (links.length > 0) {
      out += `- Héritage / Liens : ${links.join(', ')}\n`;
    }
    if (rules.length > 0) {
      out += `- Règles logiques : ${rules.map((r: any) => `${r.quant} sont ${r.prop}`).join('; ')}\n`;
    }

    const extraKeys = searchMatches
      .map(m => m.id)
      .filter(k => k !== primaryKey && (memoire[k]?.length || regles[k]?.length || liens[k]?.length))
      .slice(0, 2);
    if (!exactKey && extraKeys.length > 0) {
      out += `- Autres sujets proches : ${extraKeys.join(', ')}\n`;
    }

    return out.trim();
  },

  search_notes: async ({ query, limit = 10 }: { query?: string; limit?: number }) => {
    if (!query?.trim()) return 'Requête de notes vide.';
    const maxResults = Math.min(Math.max(Number(limit) || 10, 1), 20);
    const allNotes = readJsonArray<KaderbotNote>(notesFile);
    const notes = searchRecords(
      allNotes.map(note => ({
        ...note,
        id: note.id,
        title: note.title,
        text: `${note.body}\n${(note.tags || []).join(' ')}`,
      })),
      query,
      { fields: ['title', 'text'], limit: maxResults }
    );
    if (notes.length === 0) return `Aucune note trouvée pour « ${query.trim()} ».`;
    return notes
      .map(note => `- ${note.title}${note.tags.length ? ` [${note.tags.join(', ')}]` : ''}\n  ${note.body.slice(0, 500)} (id: ${note.id})`)
      .join('\n');
  },

  list_events: async ({ start_iso, end_iso, limit = 20 }: { start_iso?: string; end_iso?: string; limit?: number }) => {
    const start = Date.parse(String(start_iso || ''));
    const end = Date.parse(String(end_iso || ''));
    if (Number.isNaN(start) || Number.isNaN(end)) return 'Dates ISO invalides.';
    const events = readJsonArray<KaderbotEvent>(eventsFile)
      .filter(event => Date.parse(event.startIso) < end && Date.parse(event.endIso) > start)
      .sort((a, b) => Date.parse(a.startIso) - Date.parse(b.startIso))
      .slice(0, Math.min(Math.max(Number(limit) || 20, 1), 50));
    if (events.length === 0) return 'Aucun événement trouvé dans cette période.';
    return events
      .map(event => `- ${event.title} : ${event.startIso} → ${event.endIso}${event.location ? ` | ${event.location}` : ''}`)
      .join('\n');
  },

  create_event: async ({ title, start_iso, end_iso, location, description }: { title?: string; start_iso?: string; end_iso?: string; location?: string; description?: string }) => {
    if (!title?.trim() || !start_iso || !end_iso) return 'Titre et dates requis pour l’événement.';
    const event: KaderbotEvent = {
      id: randomUUID(),
      title: title.trim(),
      startIso: new Date(start_iso).toISOString(),
      endIso: new Date(end_iso).toISOString(),
      location: location?.trim() || undefined,
      description: description?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    const events = readJsonArray<KaderbotEvent>(eventsFile);
    events.push(event);
    writeJsonArray(eventsFile, events.slice(-1000));

    const toCalendarDate = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const calendarUrl = new URL('https://calendar.google.com/calendar/render');
    calendarUrl.searchParams.set('action', 'TEMPLATE');
    calendarUrl.searchParams.set('text', event.title);
    calendarUrl.searchParams.set('dates', `${toCalendarDate(event.startIso)}/${toCalendarDate(event.endIso)}`);
    if (event.location) calendarUrl.searchParams.set('location', event.location);
    if (event.description) calendarUrl.searchParams.set('details', event.description);
    return `Événement « ${event.title} » créé. Ajoute-le à ton agenda Google ici : ${calendarUrl.toString()}`;
  },

  create_note: async ({ title, body, tags = [] }: { title?: string; body?: string; tags?: string[] }) => {
    if (!title?.trim() || !body?.trim()) return 'Titre et contenu requis pour créer une note.';
    const now = new Date().toISOString();
    const note: KaderbotNote = {
      id: randomUUID(),
      title: title.trim(),
      body: body.trim(),
      tags: Array.isArray(tags) ? tags.map(tag => String(tag).trim()).filter(Boolean).slice(0, 20) : [],
      createdAt: now,
      updatedAt: now,
    };
    const notes = readJsonArray<KaderbotNote>(notesFile);
    notes.push(note);
    writeJsonArray(notesFile, notes.slice(-1000));
    return `Note « ${note.title} » créée avec succès.`;
  },

  send_message: async ({ channel, target, text }: { channel?: string; target?: string; text?: string }) => {
    if (!channel || !target?.trim() || !text?.trim()) return 'Canal, destinataire et texte requis.';
    if (channel === 'whatsapp') {
      const shareUrl = `https://wa.me/?text=${encodeURIComponent(text.trim())}`;
      return `Message WhatsApp préparé pour ${target.trim()} (aucun envoi automatique). Ouvre ce lien puis appuie sur Envoyer : ${shareUrl}`;
    }
    if (channel === 'telegram') {
      if (!telegramBotToken) return 'TELEGRAM_BOT_TOKEN n’est pas configuré sur Render.';
      if (!telegramAllowedChatIds.has(target.trim())) return `Le chat Telegram ${target.trim()} n’est pas autorisé par l’allowlist.`;
      const response = await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: target.trim(), text: text.trim() }),
      });
      const payload: any = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) return `Échec Telegram : ${payload?.description || `HTTP ${response.status}`}`;
      return `Message Telegram envoyé à ${target.trim()}.`;
    }
    return 'L’envoi SMS n’est pas disponible depuis la Web App. Utilise un lien sms: ou un compagnon Android.';
  },

  memo_store: async ({ sujet, definition }: { sujet?: string; definition?: string }) => {
    if (!sujet?.trim() || !definition?.trim()) {
      return 'Sujet ou définition manquant pour memo_store.';
    }
    const storage = readStorageFile();
    const key = sujet.trim().toLowerCase();
    if (!storage.memoire[key]) {
      storage.memoire[key] = [];
    }

    const now = new Date().toISOString();
    storage.memoire[key].push({
      def: definition.trim(),
      poids: 1.0,
      hits: 1,
      source: 'agent',
      type: 'concept',
      created: now,
      last_used: now,
    });

    writeStorageFile(storage);
    return `Le fait "${sujet}" a été mémorisé avec succès dans la mémoire cognitive locale.`;
  },

  link_concepts: async ({ source, cible }: { source?: string; cible?: string }) => {
    if (!source?.trim() || !cible?.trim()) {
      return 'Source ou cible manquante pour link_concepts.';
    }
    const storage = readStorageFile();
    const sKey = source.trim().toLowerCase();
    const cKey = cible.trim().toLowerCase();

    if (!storage.liens[sKey]) {
      storage.liens[sKey] = [];
    }

    if (!storage.liens[sKey].includes(cKey)) {
      storage.liens[sKey].push(cKey);
      writeStorageFile(storage);
      return `Lien d'héritage enregistré : "${source}" est un/une "${cible}".`;
    }
    return `Le lien d'héritage "${source}" -> "${cible}" existait déjà.`;
  },

  ask_user: async ({ question }: { question?: string }) => {
    return `Question posée à l'utilisateur : ${question || 'Pouvez-vous préciser votre demande ?'}`;
  },

  generate_code_for_canvas: async ({ language, code }: { language?: string; code?: string }) => {
    const cleanLang = (language || 'text').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'text';
    const cleanCode = String(code ?? '').replace(/\n$/, '');
    return `\`\`\`${cleanLang}\n${cleanCode}\n\`\`\``;
  },

  code_workspace: async ({ action, path: filePath, content }: { action?: string; path?: string; content?: string }) => {
    try {
      const rawPath = String(filePath || '').trim().replace(/^\/+/, '');
      if (rawPath === 'src' || rawPath.startsWith('src/')) {
        return `Erreur : code_workspace gère uniquement le stockage virtuel /workspace/. Pour lister ou lire le code source réel dans src/, utilise l'outil self_modify avec action="list" ou action="read" et targetPath="${rawPath}".`;
      }
      if (action === 'list') {
        const files = listWorkspaceFiles(filePath || '/workspace/');
        if (files.length === 0) return 'Le stockage virtuel /workspace/ est actuellement vide.';
        return files.map(f => `${f.path} (${f.size} octets)`).join('\n');
      }
      if (action === 'read') {
        if (!filePath) return 'Chemin requis.';
        const data = readWorkspaceFile(filePath);
        return data !== null ? data : `Fichier virtuel introuvable : ${filePath}`;
      }
      if (action === 'write') {
        if (!filePath) return 'Chemin requis.';
        const norm = normalizeWorkspacePath(filePath, '/workspace/generated/');
        if (norm.startsWith('/workspace/patches/')) {
          return 'Erreur : utilisez self_modify pour créer un patch dans /workspace/patches/.';
        }
        const entry = writeWorkspaceFile(norm, String(content ?? ''));
        return `Fichier virtuel enregistré : ${entry.path} (${entry.size} octets).`;
      }
      if (action === 'delete') {
        if (!filePath) return 'Chemin requis.';
        const deleted = deleteWorkspaceFile(filePath);
        return deleted ? `Fichier virtuel supprimé : ${filePath}` : `Fichier introuvable : ${filePath}`;
      }
      return `Action code_workspace inconnue : ${action}`;
    } catch (err: any) {
      return `Erreur code_workspace : ${err?.message || 'Erreur inconnue'}`;
    }
  },

  execute_code: async ({ language, code, isTest, timeoutMs }: { language?: 'python' | 'javascript'; code?: string; isTest?: boolean; timeoutMs?: number }) => {
    if (language !== 'python' && language !== 'javascript') {
      return 'Erreur : langage doit être "python" ou "javascript".';
    }
    const result = await executeCode({
      language,
      code: String(code ?? ''),
      isTest: Boolean(isTest),
      timeoutMs: typeof timeoutMs === 'number' ? timeoutMs : undefined,
    });
    if (Array.isArray(result.filesCreated)) {
      for (const f of result.filesCreated) {
        try {
          const norm = normalizeWorkspacePath(f.path, '/workspace/generated/');
          if (!norm.startsWith('/workspace/patches/')) {
            writeWorkspaceFile(norm, f.content);
          }
        } catch {}
      }
    }
    saveTestResult({
      language,
      label: `Agent execute_code (${language})`,
      success: result.success,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
      filesCreated: result.filesCreated,
    });
    return JSON.stringify(result, null, 2);
  },

  self_modify: async ({
    action,
    targetPath,
    startLine,
    endLine,
    edits,
    newContent,
    search,
    replace,
    testCode,
  }: {
    action?: 'list' | 'read' | 'propose';
    targetPath?: string;
    startLine?: number;
    endLine?: number;
    edits?: TargetedPatchEdit[];
    newContent?: string;
    search?: string;
    replace?: string;
    testCode?: string;
  }) => {
    try {
      const cleanTarget = String(targetPath || '').trim();
      if (action === 'list' || (action === 'read' && isDirectoryInSrc(cleanTarget))) {
        const files = listSourceFiles(cleanTarget || 'src');
        if (files.length === 0) return `Aucun fichier source autorisé trouvé dans ${cleanTarget || 'src'}.`;
        return `Fichiers source dans ${cleanTarget || 'src/'} (${files.length}) :\n` +
          files.map(f => `- ${f.path} (${f.lines} lignes, ${f.size} octets)`).join('\n');
      }

      if (action === 'read') {
        return formatTargetFileRead(cleanTarget, startLine, endLine);
      }

      const resolvedNewContent =
        Array.isArray(edits) && edits.length > 0
          ? buildMultiTargetedPatchContent(cleanTarget, edits)
          : typeof newContent === 'string' && newContent.trim().length > 0
          ? newContent
          : buildTargetedPatchContent(cleanTarget, String(search ?? ''), String(replace ?? ''));

      const outcome = await runSelfModifyProtocol({
        targetPath: cleanTarget,
        newContent: resolvedNewContent,
        testCode: typeof testCode === 'string' ? testCode : undefined,
      });
      return outcome.message;
    } catch (err: any) {
      return `Erreur protocole self_modify : ${err?.message || 'Erreur inconnue'}`;
    }
  },

  update_identity: async ({
    section,
    action,
    content,
  }: {
    section?: number;
    action?: 'append' | 'replace';
    content?: string;
  }) => {
    try {
      const res = await updateIdentitySection(
        Number(section),
        action === 'replace' ? 'replace' : 'append',
        String(content ?? '')
      );
      return `${res.message} Le journal (section 8) a été mis à jour automatiquement et l'identité rechargée en mémoire.`;
    } catch (err: any) {
      return `Erreur update_identity : ${err?.message || 'Erreur inconnue'}`;
    }
  },

  speak_aloud: async ({ text, voice }: { text?: string; voice?: string }) => {
    const cleaned = sanitizeTextForSpeech(String(text || ''));
    if (!cleaned) {
      return 'Erreur : aucun texte exploitable à lire à voix haute.';
    }
    const resolvedVoice = voice ? resolveTtsVoice(voice) : 'voix configurée par défaut (Kore)';
    return `Lecture vocale neuronale (Gemini TTS) programmée dans l'interface avec la voix ${resolvedVoice}. Formule maintenant ta réponse écrite naturellement en français sans ajouter de balise technique.`;
  },
};
}
