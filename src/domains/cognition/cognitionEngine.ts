import type {
  ChatMessage,
  LibraryDoc,
  LinksStore,
  LLMProvider,
  MemoryStore,
  RulesStore,
  SynonymsStore,
} from '../../types/kaderbot';
import { isAssistantIdentityQuestion } from '../identity';
import { sansAccent, estRequeteDefinition } from './textPrimitives';
import { getDoc } from './libraryService';
import { buildPersonalContext } from './personalMemory';
import { buildLayeredMemoryContext } from './layeredMemoryService';
import {
  rechercherFournisseursLocaux,
  formaterResultatsLocaux,
  type LocalSearchResult,
} from './knowledgeCore';
import {
  corriger,
  rechercheHybride,
  rechercherFlou,
  trouverQuestionReponse,
} from './searchCore';
import {
  evaluerCalculMath,
  phraseDef,
  repondrePourquoi,
} from './inferenceCore';
import {
  construirePromptContextuelNova,
  extraireX,
  resoudrePronomsAvecHistorique,
} from './contextCore';

export interface ThinkCognitionInput {
  query: string;
  threadId?: string | null;
  activeDocIds?: string[];
  conversationMessages?: ChatMessage[];
  memoire: MemoryStore;
  regles: RulesStore;
  liens: LinksStore;
  synonymes: SynonymsStore;
  contexte: string[];
  provider: LLMProvider;
  systemPrompt?: string;
  modifiedIdentityTerms?: Iterable<string>;
  skipLocalLookup?: boolean;
  deferLocalOnlyFallback?: boolean;
  precomputedContext?: {
    personalContextBlock: string;
    promptToSend: string;
    hasActiveDocs: boolean;
    wasDocsTruncated: boolean;
  };
  onStatus?: (status: string) => void;
  deps?: {
    buildLayeredMemoryContext?: typeof buildLayeredMemoryContext;
    buildPersonalContext?: typeof buildPersonalContext;
    getDoc?: typeof getDoc;
    rechercherFournisseursLocaux?: typeof rechercherFournisseursLocaux;
  };
}

export interface LocalCognitionReply {
  text: string;
  source: 'local_memoire' | 'deduction' | 'systeme' | 'local_library';
  sujet?: string;
  pushContextSubject?: string;
  memoireMutated?: boolean;
}

export interface ThinkCognitionResult {
  answeredLocally: boolean;
  localReply?: LocalCognitionReply;
  personalContextBlock: string;
  promptToSend: string;
  hasActiveDocs: boolean;
  wasDocsTruncated: boolean;
  isSelfIdentityQuestion: boolean;
}

export async function assemblePersonalMemoryBlock(params: {
  query: string;
  threadId?: string | null;
  maxLayeredChars?: number;
  maxPersonalChars?: number;
  buildLayered?: typeof buildLayeredMemoryContext;
  buildPersonal?: typeof buildPersonalContext;
}): Promise<string> {
  try {
    const layeredFn = params.buildLayered || buildLayeredMemoryContext;
    const personalFn = params.buildPersonal || buildPersonalContext;
    const [layeredContext, rawPersonalContext] = await Promise.all([
      layeredFn({
        query: params.query,
        threadId: params.threadId,
        maxChars: params.maxLayeredChars ?? 4200,
      }),
      personalFn(params.maxPersonalChars ?? 1500),
    ]);
    const parts = [layeredContext, rawPersonalContext].filter(Boolean);
    if (parts.length === 0) return '';
    return `[CONTEXTE PERSONNEL & MÉMOIRE À 3 COUCHES — CONCERNE L'UTILISATEUR, PAS L'IDENTITÉ DE L'ASSISTANT]\n${parts.join('\n\n')}\n[FIN CONTEXTE]`;
  } catch {
    return '';
  }
}

export async function assembleDocumentContext(params: {
  query: string;
  activeDocIds?: string[];
  maxDocChars?: number;
  getDocFn?: typeof getDoc;
}): Promise<{
  promptToSend: string;
  hasActiveDocs: boolean;
  wasDocsTruncated: boolean;
}> {
  const docIds = params.activeDocIds || [];
  const maxDocChars = params.maxDocChars ?? 12000;
  let activeDocs: LibraryDoc[] = [];

  if (docIds.length > 0) {
    try {
      const fetchDoc = params.getDocFn || getDoc;
      const loaded = await Promise.all(docIds.map(id => fetchDoc(id)));
      activeDocs = loaded.filter((d): d is LibraryDoc => Boolean(d));
    } catch {
      activeDocs = [];
    }
  }

  if (activeDocs.length === 0) {
    return {
      promptToSend: params.query,
      hasActiveDocs: false,
      wasDocsTruncated: false,
    };
  }

  const totalDocChars = activeDocs.reduce((sum, d) => sum + d.text.length, 0);
  const wasDocsTruncated = totalDocChars > maxDocChars;

  let remainingBudget = maxDocChars;
  const sortedByLen = [...activeDocs].sort((a, b) => a.text.length - b.text.length);
  const allocationMap = new Map<string, number>();
  sortedByLen.forEach((doc, idx) => {
    const docsLeft = sortedByLen.length - idx;
    const fairShare = Math.floor(remainingBudget / docsLeft);
    const used = Math.min(doc.text.length, fairShare);
    allocationMap.set(doc.id, used);
    remainingBudget -= used;
  });

  const docsBlock = activeDocs
    .map(doc => {
      const limit = allocationMap.get(doc.id) ?? doc.text.length;
      const snippet = doc.text.length > limit ? doc.text.slice(0, limit) : doc.text;
      return `[${doc.name}]\n${snippet}`;
    })
    .join('\n\n');

  return {
    promptToSend: `DOCUMENT(S) FOURNI(S) PAR L'UTILISATEUR :\n${docsBlock}\n\nQUESTION :\n${params.query}`,
    hasActiveDocs: true,
    wasDocsTruncated,
  };
}

/**
 * Point d'entrée unifié du domaine Cognition (Maillon 2 : "Que sais-je ?").
 * Assemble le contexte personnel/documentaire et tente une résolution cognitive locale
 * (sémantique, déduction logique, Q&A, définitions, calcul, ou ressources locales hors-ligne).
 */
export async function thinkCognition(input: ThinkCognitionInput): Promise<ThinkCognitionResult> {
  const query = input.query.trim();
  const isSelfIdentityQuestion = isAssistantIdentityQuestion(query, input.modifiedIdentityTerms);

  let personalContextBlock: string;
  let promptToSend: string;
  let hasActiveDocs: boolean;
  let wasDocsTruncated: boolean;

  if (input.precomputedContext) {
    personalContextBlock = input.precomputedContext.personalContextBlock;
    promptToSend = input.precomputedContext.promptToSend;
    hasActiveDocs = input.precomputedContext.hasActiveDocs;
    wasDocsTruncated = input.precomputedContext.wasDocsTruncated;
  } else {
    const [assembledPersonal, docContext] = await Promise.all([
      assemblePersonalMemoryBlock({
        query,
        threadId: input.threadId,
        buildLayered: input.deps?.buildLayeredMemoryContext,
        buildPersonal: input.deps?.buildPersonalContext,
      }),
      assembleDocumentContext({
        query,
        activeDocIds: input.activeDocIds,
        getDocFn: input.deps?.getDoc,
      }),
    ]);
    personalContextBlock = assembledPersonal;
    promptToSend = docContext.promptToSend;
    hasActiveDocs = docContext.hasActiveDocs;
    wasDocsTruncated = docContext.wasDocsTruncated;
  }
  const shouldSkipLocal =
    Boolean(input.skipLocalLookup) ||
    hasActiveDocs ||
    (isSelfIdentityQuestion && input.provider !== 'local_only');

  if (shouldSkipLocal) {
    return {
      answeredLocally: false,
      personalContextBlock,
      promptToSend,
      hasActiveDocs,
      wasDocsTruncated,
      isSelfIdentityQuestion,
    };
  }

  const msgClean = sansAccent(query.toLowerCase());
  const recentMessages = (input.conversationMessages || []).slice(-5);

  input.onStatus?.('Analyse ta demande...');
  const questionResolue = resoudrePronomsAvecHistorique(query, recentMessages);

  input.onStatus?.('Recherche dans ma mémoire...');
  const matchHybride = await rechercheHybride(questionResolue, input.memoire);
  if (matchHybride) {
    matchHybride.entry.hits += 1;
    matchHybride.entry.last_used = new Date().toISOString();
    const rep = matchHybride.entry.def;
    const reponseFluide =
      matchHybride.entry.type === 'concept' &&
      !rep.includes('\n') &&
      !rep.toLowerCase().startsWith('est ') &&
      !rep.toLowerCase().startsWith('un ') &&
      !rep.toLowerCase().startsWith('une ')
        ? `${matchHybride.sujet.charAt(0).toUpperCase() + matchHybride.sujet.slice(1)} est ${rep}.`
        : rep;

    return {
      answeredLocally: true,
      localReply: {
        text: reponseFluide,
        source: 'local_memoire',
        sujet: matchHybride.sujet,
        pushContextSubject: matchHybride.sujet,
        memoireMutated: true,
      },
      personalContextBlock,
      promptToSend,
      hasActiveDocs,
      wasDocsTruncated,
      isSelfIdentityQuestion,
    };
  }

  if (msgClean.includes('pourquoi')) {
    const whyAnswer = repondrePourquoi(query, input.memoire, input.regles, input.liens, input.synonymes);
    if (whyAnswer) {
      const s = extraireX(query, input.memoire, input.regles, input.synonymes, input.contexte);
      return {
        answeredLocally: true,
        localReply: {
          text: whyAnswer,
          source: 'deduction',
          sujet: s || undefined,
          pushContextSubject: s || undefined,
        },
        personalContextBlock,
        promptToSend,
        hasActiveDocs,
        wasDocsTruncated,
        isSelfIdentityQuestion,
      };
    }
  }

  const qaMatch = trouverQuestionReponse(query, input.memoire);
  if (qaMatch) {
    qaMatch.entry.hits += 1;
    qaMatch.entry.last_used = new Date().toISOString();
    return {
      answeredLocally: true,
      localReply: {
        text: qaMatch.entry.def,
        source: 'local_memoire',
        sujet: qaMatch.sujet,
        pushContextSubject: qaMatch.sujet,
        memoireMutated: true,
      },
      personalContextBlock,
      promptToSend,
      hasActiveDocs,
      wasDocsTruncated,
      isSelfIdentityQuestion,
    };
  }

  const defCheck = estRequeteDefinition(query);
  if (defCheck.estDef && defCheck.concept) {
    const candX = corriger(defCheck.concept, input.memoire, input.regles, input.synonymes) || defCheck.concept;
    const localDef = phraseDef(candX, query, input.memoire, input.regles, input.liens, input.synonymes);
    if (localDef) {
      return {
        answeredLocally: true,
        localReply: {
          text: localDef,
          source: 'local_memoire',
          sujet: candX,
          pushContextSubject: candX,
        },
        personalContextBlock,
        promptToSend,
        hasActiveDocs,
        wasDocsTruncated,
        isSelfIdentityQuestion,
      };
    }
  }

  const wordsCount = query.split(/\s+/).length;
  if (wordsCount <= 2) {
    const flouMatch = rechercherFlou(query, input.memoire, input.regles, 0.72);
    if (flouMatch) {
      const flouDef = phraseDef(flouMatch, query, input.memoire, input.regles, input.liens, input.synonymes);
      if (flouDef) {
        return {
          answeredLocally: true,
          localReply: {
            text: `Tu voulais sans doute parler de "${flouMatch}" : ${flouDef}`,
            source: 'local_memoire',
            sujet: flouMatch,
            pushContextSubject: flouMatch,
          },
          personalContextBlock,
          promptToSend,
          hasActiveDocs,
          wasDocsTruncated,
          isSelfIdentityQuestion,
        };
      }
    }
  }

  const resultatCalcul = evaluerCalculMath(query);
  if (resultatCalcul) {
    return {
      answeredLocally: true,
      localReply: {
        text: resultatCalcul,
        source: 'systeme',
      },
      personalContextBlock,
      promptToSend,
      hasActiveDocs,
      wasDocsTruncated,
      isSelfIdentityQuestion,
    };
  }

  if (input.provider === 'local_only' && !input.deferLocalOnlyFallback) {
    const localReply = await resolveLocalOnlyCognition({
      query,
      memoire: input.memoire,
      regles: input.regles,
      liens: input.liens,
      synonymes: input.synonymes,
      contexte: input.contexte,
      systemPrompt: input.systemPrompt,
      onStatus: input.onStatus,
      rechercherFournisseursLocaux: input.deps?.rechercherFournisseursLocaux,
    });
    return {
      answeredLocally: true,
      localReply,
      personalContextBlock,
      promptToSend,
      hasActiveDocs,
      wasDocsTruncated,
      isSelfIdentityQuestion,
    };
  }

  return {
    answeredLocally: false,
    personalContextBlock,
    promptToSend,
    hasActiveDocs,
    wasDocsTruncated,
    isSelfIdentityQuestion,
  };
}

/**
 * Résolution locale finale lorsque le moteur `local_only` est actif :
 * interroge la bibliothèque locale / fournisseurs hors-ligne puis le prompt contextuel Nova.
 */
export async function resolveLocalOnlyCognition(params: {
  query: string;
  memoire: MemoryStore;
  regles: RulesStore;
  liens: LinksStore;
  synonymes: SynonymsStore;
  contexte: string[];
  systemPrompt?: string;
  onStatus?: (status: string) => void;
  rechercherFournisseursLocaux?: typeof rechercherFournisseursLocaux;
}): Promise<LocalCognitionReply> {
  const query = params.query.trim();
  params.onStatus?.('Recherche dans mes ressources locales...');
  const localSearchFn = params.rechercherFournisseursLocaux || rechercherFournisseursLocaux;
  const localSearch: LocalSearchResult = await localSearchFn(query, { limit: 3 });
  const localSearchText = formaterResultatsLocaux(localSearch);
  if (localSearchText) {
    return {
      text: localSearchText,
      source: localSearch.knowledge.length > 0 ? 'local_library' : 'local_memoire',
    };
  }

  const { faitTrouve } = construirePromptContextuelNova(
    query,
    params.memoire,
    params.regles,
    params.liens,
    params.synonymes,
    params.contexte,
    params.systemPrompt
  );
  if (faitTrouve) {
    return {
      text: faitTrouve,
      source: 'local_memoire',
    };
  }

  const candX = extraireX(query, params.memoire, params.regles, params.synonymes, params.contexte);
  return {
    text: candX
      ? `Je n'ai pas encore d'information sur "${candX}" dans ma mémoire locale. Tu peux me l'enseigner avec : retiens: ${candX} = ...`
      : "Je n'ai pas cette notion en mémoire locale. Tu peux me l'enseigner avec : retiens: sujet = définition",
    source: 'systeme',
  };
}

