import { randomUUID } from 'crypto';
import { TOOL_POLICIES } from './toolRegistry';
import type { PendingAgentAction } from '../types/agent';
import { getIdentitySnapshot } from '../server/identityService';

export type PendingActionStore = Pick<Map<string, PendingAgentAction>, 'set'>;

export interface PendingActionOptions {
  ttlMs: number;
  store: PendingActionStore;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Valide les arguments avant toute exécution d’outil, y compris après approbation. */
export function validateToolArguments(tool: string, args: Record<string, unknown>): string | null {
  const policy = TOOL_POLICIES[tool];
  if (!policy) return `Outil non autorisé : ${tool}`;

  if (tool === 'search_web' || tool === 'search_news' || tool === 'memo_lookup') {
    const key = tool === 'memo_lookup' ? 'sujet' : 'query';
    if (!isNonEmptyString(args[key]) || String(args[key]).length > 500) return `Paramètre ${key} invalide.`;
  }
  if (tool === 'search_notes' && (!isNonEmptyString(args.query) || String(args.query).length > 500)) return 'Paramètre query invalide.';
  if (tool === 'list_events') {
    if (!isNonEmptyString(args.start_iso) || !isNonEmptyString(args.end_iso)) return 'Période de recherche requise.';
    if (Number.isNaN(Date.parse(String(args.start_iso))) || Number.isNaN(Date.parse(String(args.end_iso)))) return 'Dates ISO invalides.';
  }
  if (tool === 'create_event') {
    if (!isNonEmptyString(args.title) || !isNonEmptyString(args.start_iso) || !isNonEmptyString(args.end_iso)) return 'Titre et dates requis pour l’événement.';
    const start = Date.parse(String(args.start_iso));
    const end = Date.parse(String(args.end_iso));
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 'Période de l’événement invalide.';
    if (String(args.title).length > 200) return 'Titre d’événement trop long.';
  }
  if (tool === 'open_url' && (!isNonEmptyString(args.url) || String(args.url).length > 2048)) return 'Paramètre url invalide.';
  if (tool === 'memo_store' && (!isNonEmptyString(args.sujet) || !isNonEmptyString(args.definition))) return 'Sujet et définition requis.';
  if (tool === 'link_concepts' && (!isNonEmptyString(args.source) || !isNonEmptyString(args.cible))) return 'Source et cible requises.';
  if (tool === 'ask_user' && (!isNonEmptyString(args.question) || String(args.question).length > 500)) return 'Question invalide.';

  if (tool === 'create_note') {
    if (!isNonEmptyString(args.title) || !isNonEmptyString(args.body)) return 'Titre et contenu requis pour la note.';
    if (String(args.title).length > 200 || String(args.body).length > 10000) return 'Note trop longue.';
    if (args.tags !== undefined && (!Array.isArray(args.tags) || args.tags.some(tag => !isNonEmptyString(tag)))) return 'Tags invalides.';
  }

  if (tool === 'send_message') {
    if (!['sms', 'telegram', 'whatsapp'].includes(String(args.channel))) return 'Canal de message non autorisé.';
    if (!isNonEmptyString(args.target) || !isNonEmptyString(args.text)) return 'Destinataire et texte requis.';
    if (String(args.text).length > 4000) return 'Message trop long.';
    if ((args.channel === 'sms' || args.channel === 'telegram') && args.confirm !== true) return 'Confirmation explicite requise pour ce canal.';
  }

  if (tool === 'generate_code_for_canvas') {
    if (!isNonEmptyString(args.language) || !isNonEmptyString(args.code)) return 'Langage et code requis.';
    if (String(args.code).length > 50000) return 'Code trop volumineux.';
  }

  if (tool === 'speak_aloud') {
    if (!isNonEmptyString(args.text) || String(args.text).length > 4000) {
      return 'Le texte à lire à voix haute doit contenir entre 1 et 4000 caractères.';
    }
    if (
      args.voice !== undefined &&
      !['Kore', 'Zephyr', 'Charon', 'Fenrir', 'Puck'].includes(String(args.voice).trim())
    ) {
      return 'Voix TTS invalide (attendu : Kore, Zephyr, Charon, Fenrir ou Puck).';
    }
  }

  if (tool === 'code_workspace') {
    if (!['list', 'read', 'write', 'delete'].includes(String(args.action))) return 'Action code_workspace invalide.';
    if (args.action !== 'list' && !isNonEmptyString(args.path)) return 'Chemin virtuel requis.';
  }

  if (tool === 'execute_code') {
    if (!['python', 'javascript'].includes(String(args.language))) return 'Langage non supporté.';
    if (!isNonEmptyString(args.code) || String(args.code).length > 50000) return 'Code invalide ou trop volumineux.';
  }

  if (tool === 'self_modify') {
    if (args.action === 'list') {
      return null;
    }
    if (!isNonEmptyString(args.targetPath)) {
      return 'targetPath requis pour self_modify (ou utilise action="list").';
    }
    if (args.action === 'read') {
      return null;
    }
    const hasFullContent = isNonEmptyString(args.newContent);
    const hasSearchReplace = isNonEmptyString(args.search) && typeof args.replace === 'string';
    const hasEdits =
      Array.isArray(args.edits) &&
      args.edits.length > 0 &&
      args.edits.every(
        (e: any) => e && typeof e === 'object' && isNonEmptyString(e.search) && typeof e.replace === 'string'
      );
    if (!hasFullContent && !hasSearchReplace && !hasEdits) {
      return 'Fournis action="list", action="read", edits: [{search, replace}], search + replace, ou newContent complet pour self_modify.';
    }
  }

  if (tool === 'update_identity') {
    const sectionNum = Number(args.section);
    if (!Number.isInteger(sectionNum) || sectionNum < 1 || sectionNum > 10) {
      return 'Numéro de section invalide (attendu : entier de 1 à 10).';
    }
    if (sectionNum === 8) {
      return "La section 8 (JOURNAL D'ÉVOLUTION) est protégée et mise à jour automatiquement.";
    }
    if (!['append', 'replace'].includes(String(args.action))) {
      return 'Paramètre action invalide (attendu : "append" ou "replace").';
    }
    if (!isNonEmptyString(args.content) || String(args.content).length > 5000) {
      return 'Le contenu de la section doit être une chaîne non vide (max 5000 caractères).';
    }
  }
  return null;
}

export function summarizePendingAction(tool: string, args: Record<string, unknown>): string {
  if (tool === 'memo_store') return `Mémoriser « ${String(args.sujet)} » : ${String(args.definition).slice(0, 180)}`;
  if (tool === 'link_concepts') return `Créer le lien « ${String(args.source)} » → « ${String(args.cible)} »`;
  if (tool === 'create_note') return `Créer la note « ${String(args.title)} »`;
  if (tool === 'send_message') return `Envoyer un message ${String(args.channel)} à ${String(args.target)} : « ${String(args.text).slice(0, 180)} »`;
  if (tool === 'create_event') return `Créer l’événement « ${String(args.title || 'sans titre')} »`;
  if (tool === 'self_modify') return `Proposer un patch sur « ${String(args.targetPath || '')} »`;
  if (tool === 'update_identity') {
    const sectionNum = Number(args.section);
    const snap = getIdentitySnapshot();
    const secTitle = snap.sections.find(s => s.number === sectionNum)?.title || `Section ${sectionNum}`;
    const actionLabel = args.action === 'replace' ? 'remplacer' : 'ajouter à';
    return `Modifier l'identité — ${actionLabel} « ${sectionNum}. ${secTitle} » : « ${String(args.content || '').trim().slice(0, 180)} »`;
  }
  return `Autoriser l’action ${tool}`;
}

export function createPendingAction(
  tool: string,
  args: Record<string, unknown>,
  options: PendingActionOptions
): PendingAgentAction {
  const action: PendingAgentAction = {
    id: randomUUID(),
    tool,
    args,
    summary: summarizePendingAction(tool, args),
    risk: TOOL_POLICIES[tool]?.risk === 'external' ? 'external' : 'write',
    expiresAt: new Date(Date.now() + options.ttlMs).toISOString(),
  };
  options.store.set(action.id, action);
  return action;
}
