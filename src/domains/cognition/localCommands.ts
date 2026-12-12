import type { ChatMessage, LinksStore, MemoryStore, RulesStore } from '../../types/kaderbot';
import { sansAccent } from './textPrimitives';
import {
  chercherDansMemoire,
  obtenirVecteurCache,
  rechercherFlou,
} from './searchCore';
import {
  rechercherFournisseursLocaux,
  formaterResultatsLocaux,
} from './knowledgeCore';
import {
  naviguerLiens,
  trouverLiensCommuns,
} from './inferenceCore';
import {
  detecterEtat,
  estSalutation,
  extraireQuantificateur,
  repondreEtat,
  repondreSalutation,
} from './contextCore';
import { deleteNote, listNotes } from './personalMemory';
import { deleteLocalMemoryRecord } from './layeredMemoryService';

export interface LocalCognitionCommandInput {
  text: string;
  activeSession: string;
  sessions: string[];
  memoire: MemoryStore;
  regles: RulesStore;
  liens: LinksStore;
  contexte: string[];
  callbacks: {
    onResetContext?: () => void;
    onPushContext?: (subject: string) => void;
    onCreateSession?: (sessionName: string) => void;
    onAddLink?: (source: string, target: string) => void;
    onDeleteLink?: (source: string, target: string) => void;
    onAddRule?: (quant: 'tous' | 'aucun' | 'certains', sujet: string, prop: string, poids: number) => void;
    onAddMemoryFacts?: (subject: string, definitions: string[]) => void;
    onDeleteMemorySubject?: (subject: string) => void;
    onAdjustWeight?: (subject: string, delta: number) => void;
  };
  deps?: {
    listNotes?: typeof listNotes;
    deleteNote?: typeof deleteNote;
    deleteLocalMemoryRecord?: typeof deleteLocalMemoryRecord;
    rechercherFournisseursLocaux?: typeof rechercherFournisseursLocaux;
    obtenirVecteurCache?: typeof obtenirVecteurCache;
  };
}

export interface LocalCognitionCommandResult {
  handled: boolean;
  reply?: string;
  source?: NonNullable<ChatMessage['meta']>['source'];
  sujet?: string;
}

/**
 * Traite les commandes directes sur les notes personnelles (`mes notes`, `oublie la note N`),
 * sans avoir besoin du contexte documentaire ni d'un appel serveur.
 */
export async function tryExecutePersonalNotesCommand(
  text: string,
  deps?: {
    listNotes?: typeof listNotes;
    deleteNote?: typeof deleteNote;
    deleteLocalMemoryRecord?: typeof deleteLocalMemoryRecord;
  }
): Promise<LocalCognitionCommandResult> {
  const msgClean = sansAccent(text.trim().toLowerCase());
  const listNotesFn = deps?.listNotes || listNotes;
  const deleteNoteFn = deps?.deleteNote || deleteNote;
  const deleteLayeredFn = deps?.deleteLocalMemoryRecord || deleteLocalMemoryRecord;

  if (msgClean === 'mes notes') {
    try {
      const notes = await listNotesFn();
      if (notes.length === 0) {
        return { handled: true, reply: 'Aucune note personnelle enregistrée pour le moment.', source: 'systeme' };
      }
      const lines = notes.map((n, idx) => `${idx + 1}. **${n.title}** : ${n.body}`);
      return {
        handled: true,
        reply: `Notes personnelles enregistrées (${notes.length}) :\n${lines.join('\n')}`,
        source: 'systeme',
      };
    } catch {
      return { handled: true, reply: 'Impossible de lire les notes personnelles locales.', source: 'systeme' };
    }
  }

  const forgetNoteMatch = msgClean.match(/^(?:oublie|oublier)\s+(?:la\s+)?note\s+(\d+)$/);
  if (forgetNoteMatch) {
    const noteIndex = Number.parseInt(forgetNoteMatch[1], 10);
    try {
      const notes = await listNotesFn();
      if (notes.length === 0) {
        return { handled: true, reply: 'Aucune note personnelle enregistrée à supprimer.', source: 'systeme' };
      }
      if (noteIndex < 1 || noteIndex > notes.length) {
        return {
          handled: true,
          reply: `Numéro invalide. Tu as ${notes.length} note${notes.length > 1 ? 's' : ''} enregistrée${notes.length > 1 ? 's' : ''}.`,
          source: 'systeme',
        };
      }
      const target = notes[noteIndex - 1];
      await deleteNoteFn(target.id);
      await deleteLayeredFn('longTerm', `ltm_legacy_${target.id}`).catch(() => {});
      return {
        handled: true,
        reply: `Note ${noteIndex} supprimée : « ${target.title} ».`,
        source: 'systeme',
      };
    } catch {
      return { handled: true, reply: 'Impossible de supprimer cette note personnelle.', source: 'systeme' };
    }
  }

  return { handled: false };
}

/**
 * Traite les commandes cognitives locales (contexte, sessions, graphe de liens,
 * apprentissage/oubli explicite, recherche interne, salutations et renforcements).
 */
export async function tryExecuteLocalCognitionCommand(
  input: LocalCognitionCommandInput
): Promise<LocalCognitionCommandResult> {
  const { text, activeSession, sessions, memoire, regles, liens, contexte, callbacks, deps } = input;
  const msgLower = text.toLowerCase();
  const msgClean = sansAccent(msgLower);

  // 1. Commandes de contexte explicites
  if (msgLower === 'reset contexte' || msgLower === 'vider contexte') {
    callbacks.onResetContext?.();
    return { handled: true, reply: 'Contexte conversationnel réinitialisé.', source: 'systeme' };
  }

  if (msgLower === 'contexte') {
    return {
      handled: true,
      reply:
        contexte.length === 0
          ? 'Aucun échange en contexte actuellement.'
          : `Fil conducteur actuel (${contexte.length} concepts récents) : ${contexte.join(' → ')}`,
      source: 'systeme',
    };
  }

  // 4. Commandes de sessions
  if (msgLower === 'session' || msgLower === 'session active') {
    return {
      handled: true,
      reply: `Session active : ${activeSession}\nSujets en mémoire : ${Object.keys(memoire).length}\nRègles actives : ${Object.values(regles).reduce((acc, l) => acc + l.length, 0)}`,
    };
  }

  if (msgLower === 'sessions' || msgLower === 'lister: sessions') {
    return {
      handled: true,
      reply: `Sessions disponibles :\n${sessions.map(s => ` - ${s}${s === activeSession ? ' (active)' : ''}`).join('\n')}\n\nPour changer : écris "session <nom>"`,
    };
  }

  if (msgLower.startsWith('session ')) {
    const newName = text.split(' ')[1]?.trim().toLowerCase();
    if (newName) {
      callbacks.onCreateSession?.(newName);
      return { handled: true };
    }
  }

  // 5. Commandes de liens taxonomiques
  if (msgLower.startsWith('lie:') || msgLower.startsWith('lie ')) {
    const rest = text.includes(':') ? text.split(':')[1].trim() : text.slice(3).trim();
    if (rest.includes('->')) {
      const [source, target] = rest.split('->').map(s => s.trim().toLowerCase());
      callbacks.onAddLink?.(source, target);
      return { handled: true, reply: `Lien cognitif établi : ${source} -> ${target}`, source: 'local_memoire' };
    }
    return { handled: true, reply: 'Format : lie: source -> cible (ex: lie: moineau -> oiseau)' };
  }

  if (msgLower.startsWith('delie:') || msgLower.startsWith('delie ')) {
    const rest = text.includes(':') ? text.split(':')[1].trim() : text.slice(5).trim();
    if (rest.includes('->')) {
      const [source, target] = rest.split('->').map(s => s.trim().toLowerCase());
      callbacks.onDeleteLink?.(source, target);
      return { handled: true, reply: `Lien supprimé : ${source} -> ${target}`, source: 'local_memoire' };
    }
    return { handled: true, reply: 'Format requis : delie: source -> cible' };
  }

  if (msgLower.startsWith('liens:') || msgLower.startsWith('liens ')) {
    const target = text.includes(':') ? text.split(':')[1].trim().toLowerCase() : text.slice(5).trim().toLowerCase();
    const parents = liens[target] || [];
    const children = Object.keys(liens).filter(k => (liens[k] || []).includes(target));
    const chain = naviguerLiens(target, liens, 8);
    let rep = `Liens pour "${target}" :\nParents : ${parents.join(', ') || 'aucun'}\nEnfants : ${children.join(', ') || 'aucun'}`;
    if (chain.length > 1) {
      rep += `\nChaîne complète : ${chain.join(' → ')}`;
    }
    return { handled: true, reply: rep, source: 'local_memoire' };
  }

  if (msgLower.startsWith('cousins:') || msgLower.startsWith('cousins ')) {
    const rest = text.includes(':') ? text.split(':')[1].trim() : text.slice(7).trim();
    const [s1, s2] = rest.split(',').map(s => s.trim().toLowerCase());
    if (s1 && s2) {
      const communs = trouverLiensCommuns(s1, s2, liens);
      return {
        handled: true,
        reply:
          communs.length > 0
            ? `Ancêtres conceptuels communs entre ${s1} et ${s2} : ${communs.join(', ')}`
            : `Aucun ancêtre commun trouvé entre ${s1} et ${s2}.`,
      };
    }
    return { handled: true, reply: 'Format : cousins: sujet1, sujet2' };
  }

  // 6. Commandes d'apprentissage explicites
  if (msgLower.startsWith('retiens:')) {
    const content = text.split(':')[1]?.trim();
    if (!content) {
      return { handled: true, reply: 'Format : retiens: sujet = définition' };
    }

    const rq = extraireQuantificateur(content);
    if (rq) {
      callbacks.onAddRule?.(rq.quant, rq.sujet, rq.prop, 0.85);
      return {
        handled: true,
        reply: `Règle enregistrée : ${rq.quant} les ${rq.sujet}s ${rq.prop}`,
        source: 'regle',
      };
    }

    if (content.includes('=')) {
      const [sujetRaw, defsRaw] = content.split('=').map(s => s.trim());
      const s = sujetRaw.toLowerCase();
      const defsList = defsRaw.split('|').map(d => d.trim()).filter(Boolean);
      if (s && defsList.length > 0) {
        callbacks.onAddMemoryFacts?.(s, defsList);
        const vecFn = deps?.obtenirVecteurCache || obtenirVecteurCache;
        vecFn(`${s} : ${defsList[0]}`)
          .then(vec => {
            if (vec.length > 0 && memoire[s]?.[0]) {
              memoire[s][0].vecteur = vec;
            }
          })
          .catch(() => {});
        callbacks.onPushContext?.(s);
        return {
          handled: true,
          reply: `Fait retenu pour "${s}" : ${defsList.join(' | ')}`,
          source: 'local_memoire',
          sujet: s,
        };
      }
    }
    return { handled: true, reply: 'Format : retiens: sujet = définition' };
  }

  if (msgLower.startsWith('oublier:')) {
    const rest = text.split(':')[1]?.trim().toLowerCase() || '';
    if (!rest) {
      return { handled: true, reply: 'Format : oublier: sujet' };
    }
    const found = Boolean(memoire[rest] || regles[rest]);
    if (found) {
      callbacks.onDeleteMemorySubject?.(rest);
    }
    return {
      handled: true,
      reply: found ? `J'ai complètement oublié "${rest}".` : `Je ne connaissais pas "${rest}".`,
      source: 'systeme',
    };
  }

  if (msgLower.startsWith('chercher:')) {
    const query = text.slice(text.indexOf(':') + 1).trim();
    if (!query) {
      return { handled: true, reply: 'Format : chercher: mot-clé', source: 'systeme' };
    }
    const memoMatches = chercherDansMemoire(query, memoire, regles, liens, 6);
    const localSearchFn = deps?.rechercherFournisseursLocaux || rechercherFournisseursLocaux;
    const localMatches = await localSearchFn(query, { limit: 4 });
    const parts: string[] = [];

    if (memoMatches.length > 0) {
      parts.push(
        `**Mémoire cognitive**\n${memoMatches
          .map(m => {
            const firstDef = m.definitions[0];
            const summary = firstDef || (m.rules[0] ? `${m.rules[0].quant} ${m.rules[0].prop}` : m.links.join(', '));
            return `- **${m.sujet}**${summary ? ` : ${summary}` : ''}`;
          })
          .join('\n')}`
      );
    }

    const localFormatted = formaterResultatsLocaux(localMatches);
    if (localFormatted) {
      parts.push(localFormatted);
    }

    return {
      handled: true,
      reply: parts.length > 0 ? parts.join('\n\n') : `Aucun résultat interne trouvé pour « ${query} ».`,
      source: memoMatches.length > 0 ? 'local_memoire' : 'systeme',
    };
  }

  if (msgLower.startsWith('proche:')) {
    const query = text.slice(text.indexOf(':') + 1).trim();
    if (!query) {
      return { handled: true, reply: 'Format : proche: mot', source: 'systeme' };
    }
    const bestMatch = rechercherFlou(query, memoire, regles, 0.55);
    const nearby = chercherDansMemoire(query, memoire, regles, liens, 5);
    if (!bestMatch && nearby.length === 0) {
      return { handled: true, reply: `Aucun concept proche trouvé pour « ${query} ».`, source: 'systeme' };
    }

    const subjects = Array.from(
      new Set([...(bestMatch ? [bestMatch] : []), ...nearby.map(item => item.sujet)])
    ).slice(0, 5);

    const lines = subjects.map(s => {
      const def = memoire[s]?.[0]?.def || (regles[s]?.[0] ? `${regles[s][0].quant} ${regles[s][0].prop}` : '');
      return `- **${s}**${def ? ` : ${def}` : ''}`;
    });
    return {
      handled: true,
      reply: `Concepts proches pour « ${query} » :\n${lines.join('\n')}`,
      source: 'local_memoire',
      sujet: subjects[0],
    };
  }

  // 7. Salutations & états
  const salutation = estSalutation(text);
  if (salutation) {
    return { handled: true, reply: repondreSalutation(salutation), source: 'systeme' };
  }

  const etat = detecterEtat(text);
  if (etat) {
    return { handled: true, reply: repondreEtat(etat), source: 'systeme' };
  }

  // Renforcements positifs ou négatifs ("oui", "c'est ça", "non pas ça")
  if (['oui', "c'est ca", 'exact', 'parfait', 'merci'].includes(msgClean)) {
    if (contexte.length > 0) {
      callbacks.onAdjustWeight?.(contexte[contexte.length - 1], 0.1);
      return { handled: true };
    }
  }
  if (['non', 'pas ca', 'faux', 'erreur'].includes(msgClean)) {
    if (contexte.length > 0) {
      callbacks.onAdjustWeight?.(contexte[contexte.length - 1], -0.15);
      return { handled: true };
    }
  }

  return { handled: false };
}
