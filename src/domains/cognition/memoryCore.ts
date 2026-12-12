import { LinksStore, MemoryStore, RulesStore } from '../../types/kaderbot';
import {
  DEFAULT_POIDS,
  estRequeteDefinition,
  estSalutationPure,
  extraireMotsCles,
  normaliserQuestionCle,
  sansAccent,
} from './textPrimitives';

export { DEFAULT_POIDS };

export function decayMemoire(
  memoire: MemoryStore,
  _regles: RulesStore,
  joursSeuil = 7,
  taux = 0.98
): { modifs: number; supprimes: number } {
  const now = new Date();
  let modifs = 0;
  let supprimes = 0;

  for (const [sujet, entries] of Object.entries(memoire)) {
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      const last = new Date(entry.last_used || entry.created || now.toISOString());
      const deltaDays = Math.floor((now.getTime() - last.getTime()) / (1000 * 3600 * 24));
      if (deltaDays >= joursSeuil) {
        const joursOublie = deltaDays - joursSeuil + 1;
        const ancienPoids = entry.poids;
        const nouveauPoids = Math.max(0.1, ancienPoids * Math.pow(taux, joursOublie));
        if (nouveauPoids < ancienPoids - 0.02) {
          entry.poids = Number(nouveauPoids.toFixed(2));
          modifs++;
        }
        if (deltaDays > 30 && nouveauPoids < 0.25 && entry.hits < 3 && entries.length > 1) {
          entries.splice(i, 1);
          supprimes++;
        }
      }
    }
    if (entries.length === 0) {
      delete memoire[sujet];
    }
  }

  return { modifs, supprimes };
}

export function nettoyerMemoirePolluee(memoire: MemoryStore): number {
  if (!memoire) return 0;
  let nettoyes = 0;
  const nowIso = new Date().toISOString();

  for (const [sujet, entries] of Object.entries(memoire)) {
    if (!sujet.includes(' ') && entries.length > 0) {
      const entry = entries[0];
      if (entry.question_origine && entry.question_origine.trim().includes(' ')) {
        const qTrim = entry.question_origine.trim();
        const mots = extraireMotsCles(qTrim);

        const defCheck = estRequeteDefinition(qTrim);
        if (mots.length >= 2 && (!defCheck.estDef || defCheck.concept !== sujet)) {
          const newKey = normaliserQuestionCle(qTrim);
          if (!memoire[newKey]) {
            memoire[newKey] = [];
          }
          memoire[newKey].unshift({
            ...entry,
            type: 'question_reponse',
            mots_cles: mots,
            last_used: nowIso,
          });

          delete memoire[sujet];
          nettoyes++;
        }
      }
    }
  }

  return nettoyes;
}

export function apprendreDeLLM(
  question: string,
  reponseLLM: string,
  memoire: MemoryStore,
  provider: 'gemini' | 'groq' | 'auto' = 'gemini'
): { sujet: string; def: string; type: 'concept' | 'question_reponse' } | null {
  try {
    if (!question || !reponseLLM) return null;
    const qTrim = question.trim();
    let repTrim = reponseLLM.trim();
    if (qTrim.length < 3 || repTrim.length < 5) return null;

    const qClean = sansAccent(qTrim.toLowerCase());
    if (estSalutationPure(qClean) || qClean.startsWith('retiens:') || qClean.startsWith('regle:') || qClean.startsWith('lien:')) {
      return null;
    }

    for (const intro of ['Voici ', 'Bien sûr', 'Bien sur', "D'accord", 'Daccord', 'Avec plaisir', 'Absolument']) {
      if (repTrim.startsWith(intro)) {
        const parts = repTrim.split('. ');
        if (parts.length > 1) {
          repTrim = parts.slice(1).join('. ');
        }
        break;
      }
    }

    const nowIso = new Date().toISOString();

    const defCheck = estRequeteDefinition(qTrim);
    if (defCheck.estDef && defCheck.concept) {
      const concept = defCheck.concept;
      if (!memoire[concept]) {
        memoire[concept] = [];
      }

      const exists = memoire[concept].find(it => it.def.toLowerCase() === repTrim.toLowerCase());
      if (exists) {
        exists.poids = Math.min(1.0, exists.poids + 0.05);
        exists.hits += 1;
        exists.last_used = nowIso;
      } else {
        memoire[concept].unshift({
          def: repTrim,
          poids: 0.85,
          hits: 1,
          source: provider === 'groq' ? 'groq' : 'gemini',
          question_origine: qTrim,
          type: 'concept',
          last_used: nowIso,
          created: nowIso,
        });
      }
      return { sujet: concept, def: repTrim, type: 'concept' };
    }

    const motsCles = extraireMotsCles(qTrim);
    if (motsCles.length === 0) return null;

    const canonicalKey = normaliserQuestionCle(qTrim);
    if (!memoire[canonicalKey]) {
      memoire[canonicalKey] = [];
    }

    const exists = memoire[canonicalKey].find(it => it.def.toLowerCase() === repTrim.toLowerCase());
    if (exists) {
      exists.poids = Math.min(1.0, exists.poids + 0.05);
      exists.hits += 1;
      exists.last_used = nowIso;
    } else {
      memoire[canonicalKey].unshift({
        def: repTrim,
        poids: 0.85,
        hits: 1,
        source: provider === 'groq' ? 'groq' : 'gemini',
        question_origine: qTrim,
        mots_cles: motsCles,
        type: 'question_reponse',
        last_used: nowIso,
        created: nowIso,
      });
    }

    return { sujet: canonicalKey, def: repTrim, type: 'question_reponse' };
  } catch {
    return null;
  }
}

export const SEED_MEMORY: MemoryStore = {
  moineau: [
    { def: 'un petit oiseau migrateur ou sédentaire', poids: 0.9, hits: 3, source: 'manuel', last_used: new Date().toISOString(), created: new Date().toISOString() },
  ],
  oiseau: [
    { def: 'un animal à plumes doté d’ailes', poids: 0.95, hits: 5, source: 'manuel', last_used: new Date().toISOString(), created: new Date().toISOString() },
  ],
  animal: [
    { def: 'un être vivant doué de sensibilité et de mouvement', poids: 0.98, hits: 8, source: 'manuel', last_used: new Date().toISOString(), created: new Date().toISOString() },
  ],
  python: [
    { def: 'un langage de programmation interprété polyvalent et puissant', poids: 0.92, hits: 4, source: 'manuel', last_used: new Date().toISOString(), created: new Date().toISOString() },
  ],
  ia: [
    { def: 'intelligence artificielle capable d’apprendre et de raisonner', poids: 0.95, hits: 6, source: 'manuel', last_used: new Date().toISOString(), created: new Date().toISOString() },
  ],
  groq: [
    { def: 'un fournisseur ultra-rapide d’inférence LLM pour modèles open source', poids: 0.9, hits: 3, source: 'manuel', last_used: new Date().toISOString(), created: new Date().toISOString() },
  ],
};

export const SEED_RULES: RulesStore = {
  oiseau: [
    { quant: 'tous', prop: 'a des ailes et pond des œufs', poids: 0.95, hits: 4, last_used: new Date().toISOString(), created: new Date().toISOString() },
    { quant: 'certains', prop: 'volent très haut', poids: 0.85, hits: 2, last_used: new Date().toISOString(), created: new Date().toISOString() },
  ],
  animal: [
    { quant: 'tous', prop: 'respire et a besoin de nourriture', poids: 0.98, hits: 5, last_used: new Date().toISOString(), created: new Date().toISOString() },
  ],
};

export const SEED_LINKS: LinksStore = {
  moineau: ['oiseau'],
  oiseau: ['animal'],
};
