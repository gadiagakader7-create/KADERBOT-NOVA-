import {
  ChatMessage,
  LinksStore,
  MemoryStore,
  RulesStore,
  SynonymsStore,
} from '../../types/kaderbot';
import {
  INTENTIONS_KEYWORDS,
  MOTS_INTERROGATIFS_ET_VIDES,
  MOTS_VIDES,
  PE,
  PRONOMS_CONTEXTE,
  RS,
  SALUTATIONS,
  STYLES_IDEES,
  SUITES,
  estRequeteDefinition,
  estSalutationPure,
  extraireIsA,
  extraireMotsCles,
  levenshtein,
  normaliserQuestionCle,
  sansAccent,
  similarite,
} from './textPrimitives';
import {
  corriger,
  rechercherFlou,
  trouverQuestionReponse,
} from './searchCore';
import { phraseDef } from './inferenceCore';

export {
  INTENTIONS_KEYWORDS,
  MOTS_INTERROGATIFS_ET_VIDES,
  MOTS_VIDES,
  PE,
  PRONOMS_CONTEXTE,
  RS,
  SALUTATIONS,
  STYLES_IDEES,
  SUITES,
  estRequeteDefinition,
  estSalutationPure,
  extraireIsA,
  extraireMotsCles,
  levenshtein,
  normaliserQuestionCle,
  sansAccent,
  similarite,
};

/**
 * Résout les pronoms anaphoriques ("il", "elle", "ça", "sa taille") à l'aide des 5 derniers messages
 * pour enrichir la question et préserver la continuité du dialogue.
 */
export function resoudrePronomsAvecHistorique(
  question: string,
  historiqueMessages: ChatMessage[]
): string {
  if (!question) return '';
  const qClean = sansAccent(question.toLowerCase().trim());
  const mots = qClean.match(/\w+/g) || [];

  const aPronom = mots.some(w => PRONOMS_CONTEXTE.has(w));
  if (!aPronom || !historiqueMessages || historiqueMessages.length === 0) {
    return question;
  }

  const recents = historiqueMessages.slice(-5).reverse();
  for (const msg of recents) {
    if (msg.meta?.sujet) {
      return `${question} (${msg.meta.sujet})`;
    }
    const motsCles = extraireMotsCles(msg.text);
    if (motsCles.length > 0) {
      return `${question} (${motsCles[0]})`;
    }
  }

  return question;
}

export function extraireQuantificateur(phrase: string): {
  quant: 'tous' | 'aucun' | 'certains';
  sujet: string;
  prop: string;
} | null {
  const q = sansAccent(phrase.toLowerCase().trim());
  const patterns = [
    /^(tous|toutes)\s+(?:les\s+)?([a-z]+)\s+(?:ne\s+)?([a-z\s]+)/,
    /^(aucun|aucune)\s+(?:les\s+)?([a-z]+)\s+(?:ne\s+)?([a-z\s]+)/,
    /^(certains|certaines)\s+(?:les\s+)?([a-z]+)\s+(?:ne\s+)?([a-z\s]+)/,
    /^(chaque)\s+([a-z]+)\s+([a-z\s]+)/,
  ];

  for (const pat of patterns) {
    const m = q.match(pat);
    if (m) {
      const quantRaw = m[1];
      const sujetRaw = m[2];
      const propRaw = m[3];
      let quant: 'tous' | 'aucun' | 'certains' = 'tous';
      if (['tous', 'toutes', 'chaque'].includes(quantRaw)) quant = 'tous';
      else if (['aucun', 'aucune'].includes(quantRaw)) quant = 'aucun';
      else quant = 'certains';
      return {
        quant,
        sujet: sujetRaw.trim(),
        prop: propRaw.trim(),
      };
    }
  }
  return null;
}

export function classifierIntention(question: string): string {
  try {
    const q = sansAccent(question.toLowerCase());
    const scores: Record<string, number> = {};
    for (const [intent, motscles] of Object.entries(INTENTIONS_KEYWORDS)) {
      let sc = 0;
      for (const mc of motscles) {
        const mcNorm = sansAccent(mc.toLowerCase());
        if (q.includes(mcNorm)) {
          sc += q.startsWith(mcNorm) ? 2 : 1;
        }
      }
      scores[intent] = sc;
    }
    let best = 'incompris';
    let maxSc = 0;
    for (const [k, v] of Object.entries(scores)) {
      if (v > maxSc) {
        maxSc = v;
        best = k;
      }
    }
    return maxSc === 0 ? 'incompris' : best;
  } catch {
    return 'incompris';
  }
}

export function detecterEtat(msg: string): string | null {
  const mn = sansAccent(msg.toLowerCase().trim());
  for (const [p, d] of Object.entries(PE)) {
    if (mn.includes(sansAccent(p))) return p;
    for (const s of d.synonymes) {
      if (mn.includes(sansAccent(s))) return p;
    }
  }
  return null;
}

export function repondreEtat(etat: string): string {
  const choices = PE[etat]?.reponses || ['Je comprends.'];
  return choices[Math.floor(Math.random() * choices.length)];
}

export function estSalutation(q: string): string | null {
  const qq = sansAccent(q.toLowerCase().trim().replace(/[!?.]/g, ''));
  for (const mi of ["c'est quoi", 'quoi sert', 'chercher', 'retiens', 'lire', 'oublier', 'resume', 'definir', 'synonymes', 'pourquoi', 'parle moi']) {
    if (qq.includes(mi)) return null;
  }
  for (const s of SALUTATIONS) {
    if (qq === s || qq.startsWith(s + ' ') || qq.endsWith(' ' + s)) return s;
  }
  return null;
}

export function repondreSalutation(c: string): string {
  const list = RS[c] || ['Salut !'];
  const base = list[Math.floor(Math.random() * list.length)];
  if (['bonjour', 'salut', 'coucou', 'hey', 'yo', 'hello'].includes(c)) {
    const suite = SUITES[Math.floor(Math.random() * SUITES.length)];
    return base + suite;
  }
  return base;
}

export function resoudreContexte(question: string, contexte: string[]): string | null {
  const q = sansAccent(question.toLowerCase());
  const mots = q.match(/\w+/g) || [];
  if (mots.length <= 6 && contexte.length > 0) {
    for (const p of PRONOMS_CONTEXTE) {
      if (q.includes(` ${p} `) || q.startsWith(`${p} `) || q.includes(`${p}'`)) {
        return contexte[contexte.length - 1];
      }
    }
  }
  return null;
}

export function extraireX(
  qs: string,
  memoire: MemoryStore,
  regles: RulesStore,
  synonymes: SynonymsStore,
  contexte: string[]
): string | null {
  const ql = sansAccent(qs.toLowerCase().trim());
  if (estSalutationPure(ql)) return null;

  const mPourquoi = ql.match(/pourquoi\s+(?:le|la|les|un|une)?\s*([a-z]+)/);
  if (mPourquoi) {
    const cand = corriger(mPourquoi[1].trim(), memoire, regles, synonymes) || mPourquoi[1].trim();
    if (!MOTS_VIDES.has(cand) && !PRONOMS_CONTEXTE.has(cand)) return cand;
  }

  const defCheck = estRequeteDefinition(qs);
  if (defCheck.estDef && defCheck.concept) {
    const cand = corriger(defCheck.concept, memoire, regles, synonymes) || defCheck.concept;
    if (!MOTS_VIDES.has(cand)) return cand;
  }

  const ctx = resoudreContexte(qs, contexte);
  if (ctx) return ctx;

  const qClean = ql.replace(/[^a-z0-9 ]/g, ' ');
  const mots = qClean.split(/\s+/).filter(w => w.length >= 2 && !MOTS_VIDES.has(w) && !PRONOMS_CONTEXTE.has(w));

  if (mots.length === 1 || mots.length === 2) {
    const multiCand = mots.join(' ');
    if (memoire[multiCand] || regles[multiCand]) return multiCand;

    for (let i = mots.length - 1; i >= 0; i--) {
      const w = mots[i];
      const c = corriger(w, memoire, regles, synonymes);
      if (c && !estSalutationPure(c)) return c;
      const flou = rechercherFlou(w, memoire, regles, 0.72);
      if (flou && !estSalutationPure(flou)) return flou;
    }
  }

  return null;
}

/**
 * Construit un prompt chirurgical spécifiquement adapté pour le modèle local Nova.
 * Utilisé UNIQUEMENT pour le moteur local hors-ligne, jamais injecté dans les requêtes Cloud standard.
 */
export function construirePromptContextuelNova(
  question: string,
  memoire: MemoryStore,
  regles: RulesStore,
  liens: LinksStore,
  synonymes: SynonymsStore,
  contexte: string[],
  systemPromptDefaut?: string
): { promptComplet: string; faitTrouve: string | null; source: string } {
  const qaMatch = trouverQuestionReponse(question, memoire);
  let faitTrouve: string | null = null;
  let source = 'systeme';
  let sujetDeclencheur = '';

  if (qaMatch) {
    faitTrouve = qaMatch.entry.def;
    source = 'local_memoire';
    sujetDeclencheur = qaMatch.sujet;
  } else {
    const defCheck = estRequeteDefinition(question);
    const candX = defCheck.estDef && defCheck.concept
      ? defCheck.concept
      : extraireX(question, memoire, regles, synonymes, contexte);

    if (candX) {
      const defLocal = phraseDef(candX, question, memoire, regles, liens, synonymes);
      if (defLocal) {
        faitTrouve = defLocal;
        source = 'local_memoire';
        sujetDeclencheur = candX;
      }
    }
  }

  const blocMemoire = faitTrouve
    ? `[FAIT VÉRIFIÉ EN MÉMOIRE LOCALE SUR "${sujetDeclencheur.toUpperCase()}"]\n- ${faitTrouve}`
    : `[MÉMOIRE LOCALE]\nAucun fait spécifique pré-enregistré sur ce sujet exact. Réponds avec fluidité, politesse et précision.`;

  const instructionsSysteme =
    systemPromptDefaut ||
    "Tu es XHYBRIS Nova, un assistant virtuel bilingue (FR/EN), poli, chaleureux et concis. " +
    "Tu réponds toujours en français, en 2 à 4 phrases maximum. " +
    "Ne parle jamais à la place de l'utilisateur et n'invente pas d'informations fausses.";

  const promptComplet = `${instructionsSysteme}\n\n${blocMemoire}\n\nUtilisateur: ${question}\nXHYBRIS Nova:`;

  return { promptComplet, faitTrouve, source };
}
