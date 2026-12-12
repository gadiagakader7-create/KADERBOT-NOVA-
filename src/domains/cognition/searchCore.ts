import {
  GeneralRule,
  LinksStore,
  MemoryEntry,
  MemoryStore,
  RulesStore,
  SynonymsStore,
} from '../../types/kaderbot';
import {
  CachedMiniSearch,
  normalizeSearchTerm,
  searchRecordsWithScores,
  type SearchRecord,
} from '../../services/miniSearch';
import {
  MOTS_INTERROGATIFS_ET_VIDES,
  PRONOMS_CONTEXTE,
  extraireMotsCles,
  levenshteinPlafonnee,
  normaliserQuestionCle,
  sansAccent,
  similarite,
} from './textPrimitives';

type TransformersModule = typeof import('@xenova/transformers');

// Le moteur lourd n'est chargé qu'au premier besoin sémantique. Cela évite de
// ralentir le démarrage de l'interface publique et réduit le bundle initial.
let moduleTransformersPromise: Promise<TransformersModule> | null = null;

async function obtenirModuleTransformers(): Promise<TransformersModule> {
  if (!moduleTransformersPromise) {
    moduleTransformersPromise = import('@xenova/transformers').then(module => {
      // Configuration navigateur : modèle distant et cache local du navigateur.
      module.env.allowLocalModels = false;
      module.env.useBrowserCache = true;
      return module;
    });
  }
  return moduleTransformersPromise;
}

// Singleton d'extraction d'embeddings côté client
let extracteurEmbeddingsPromise: Promise<any> | null = null;

/**
 * Initialise de manière paresseuse le pipeline d'embeddings Xenova/all-MiniLM-L6-v2.
 * Ce modèle produit des vecteurs de dimension 384 rapides et optimisés pour la recherche sémantique.
 */
export async function obtenirExtracteurEmbeddings() {
  if (!extracteurEmbeddingsPromise) {
    extracteurEmbeddingsPromise = obtenirModuleTransformers().then(({ pipeline }) => pipeline(
      'feature-extraction',
      'Xenova/all-MiniLM-L6-v2',
      { quantized: true }
    ));
  }
  return extracteurEmbeddingsPromise;
}

/**
 * Calcule le vecteur d'embedding pour une chaîne de texte donnée.
 * La normalisation L2 et le pooling moyen sont appliqués pour une comparaison directe par produit scalaire.
 */
export async function calculerVecteur(texte: string): Promise<number[]> {
  if (!texte || !texte.trim()) return [];
  try {
    const extractor = await obtenirExtracteurEmbeddings();
    const output = await extractor(texte.trim(), { pooling: 'mean', normalize: true });
    return Array.from(output.data as Float32Array);
  } catch (error) {
    console.warn('Erreur lors du calcul de vecteur d’embedding:', error);
    return [];
  }
}

// Cache mémoire en arrière-plan pour éviter de recalculer les vecteurs déjà générés.
const cacheEmbeddings = new Map<string, number[]>();
// Partage les calculs en cours : deux appels simultanés pour le même texte
// attendent la même promesse au lieu de lancer deux inférences du modèle.
const calculsEmbeddingsEnCours = new Map<string, Promise<number[]>>();

function normaliserCleEmbedding(texte: string): string {
  return texte.trim().toLowerCase();
}

/**
 * Récupère un vecteur déjà en cache ou le calcule si nécessaire.
 */
export async function obtenirVecteurCache(texte: string): Promise<number[]> {
  const cle = normaliserCleEmbedding(texte);
  if (!cle) return [];

  const vecteurEnCache = cacheEmbeddings.get(cle);
  if (vecteurEnCache) return vecteurEnCache;

  const calculEnCours = calculsEmbeddingsEnCours.get(cle);
  if (calculEnCours) return calculEnCours;

  const nouveauCalcul = calculerVecteur(texte).then(vec => {
    if (vec.length > 0) {
      cacheEmbeddings.set(cle, vec);
    }
    return vec;
  }).finally(() => {
    calculsEmbeddingsEnCours.delete(cle);
  });

  calculsEmbeddingsEnCours.set(cle, nouveauCalcul);
  return nouveauCalcul;
}

/**
 * Calcule ou récupère en cache le vecteur d'un texte ou d'un sujet (384 dimensions).
 */
export async function obtenirVecteur(texte: string): Promise<number[]> {
  return obtenirVecteurCache(texte);
}

/**
 * Calcule la similarité cosinus entre deux vecteurs numériques.
 * Résultat compris entre -1.0 et 1.0 (ou 0.0 et 1.0 pour des vecteurs normalisés).
 */
export function similariteCosinus(vecA: number[], vecB: number[]): number {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let produit = 0;
  let normeA = 0;
  let normeB = 0;
  for (let i = 0; i < vecA.length; i++) {
    produit += vecA[i] * vecB[i];
    normeA += vecA[i] * vecA[i];
    normeB += vecB[i] * vecB[i];
  }
  if (normeA === 0 || normeB === 0) return 0;
  return produit / (Math.sqrt(normeA) * Math.sqrt(normeB));
}

interface HybridMemoRecord extends SearchRecord {
  sujet: string;
}

interface QaSearchRecord extends SearchRecord {
  sujet: string;
  entryIndex: number;
}

const hybridMemoSearchCache = new CachedMiniSearch<HybridMemoRecord>({
  fields: ['title', 'text'],
  storeFields: ['title', 'text'],
  boost: { title: 3 },
});
let lastHybridMemoSig = '';
let lastHybridMemoRecords: HybridMemoRecord[] = [];

const fuzzyKeySearchCache = new CachedMiniSearch<SearchRecord>({
  fields: ['title'],
  storeFields: ['title'],
  boost: { title: 3 },
});
let lastFuzzySig = '';
let lastFuzzyRecords: SearchRecord[] = [];

const qaSearchCache = new CachedMiniSearch<QaSearchRecord>({
  fields: ['title', 'text'],
  storeFields: ['title', 'text'],
  boost: { title: 3 },
});
let lastQaSig = '';
let lastQaRecords: QaSearchRecord[] = [];

function getMemorySignatureAndHybridRecords(memoire: MemoryStore): {
  signature: string;
  records: HybridMemoRecord[];
} {
  let totalEntries = 0;
  let totalTextLen = 0;
  let keyLenSum = 0;
  const entries = Object.entries(memoire);

  for (let i = 0; i < entries.length; i++) {
    const [sujet, list] = entries[i];
    keyLenSum += sujet.length;
    totalEntries += list.length;
    for (let j = 0; j < list.length; j++) {
      const item = list[j];
      totalTextLen += (item.def?.length || 0) + (item.question_origine?.length || 0);
    }
  }

  const firstKey = entries[0]?.[0] || '';
  const lastKey = entries[entries.length - 1]?.[0] || '';
  const signature = `${entries.length}:${totalEntries}:${totalTextLen}:${keyLenSum}:${firstKey}:${lastKey}`;

  if (signature !== lastHybridMemoSig) {
    lastHybridMemoSig = signature;
    lastHybridMemoRecords = entries.map(([sujet, list]) => ({
      id: sujet,
      sujet,
      title: sujet,
      text: list
        .map(item => `${item.def || ''} ${item.question_origine || ''} ${(item.mots_cles || []).join(' ')}`.trim())
        .join(' '),
    }));
  }

  return { signature, records: lastHybridMemoRecords };
}

function getFuzzyKeysAndRecords(
  memoire: MemoryStore,
  regles: RulesStore
): { signature: string; records: SearchRecord[] } {
  const mKeys = Object.keys(memoire);
  const rKeys = Object.keys(regles);
  const signature = `${mKeys.length}:${rKeys.length}:${mKeys[0] || ''}:${mKeys[mKeys.length - 1] || ''}:${rKeys[0] || ''}:${rKeys[rKeys.length - 1] || ''}`;

  if (signature !== lastFuzzySig) {
    const uniqueKeys = Array.from(new Set([...mKeys, ...rKeys]));
    lastFuzzySig = `${signature}:${uniqueKeys.length}`;
    lastFuzzyRecords = uniqueKeys.map(cle => ({
      id: cle,
      title: cle,
      text: cle,
    }));
  }

  return { signature: lastFuzzySig, records: lastFuzzyRecords };
}

function getQaRecords(memoire: MemoryStore): { signature: string; records: QaSearchRecord[] } {
  let qaCount = 0;
  let qaLenSum = 0;
  const entries = Object.entries(memoire);

  for (let i = 0; i < entries.length; i++) {
    const [sujet, list] = entries[i];
    for (let j = 0; j < list.length; j++) {
      const item = list[j];
      if (item.question_origine || item.type === 'question_reponse' || sujet.includes(' ')) {
        qaCount++;
        qaLenSum += sujet.length + (item.question_origine?.length || 0) + (item.mots_cles?.length || 0);
      }
    }
  }

  const signature = `${qaCount}:${qaLenSum}`;
  if (signature !== lastQaSig) {
    lastQaSig = signature;
    const records: QaSearchRecord[] = [];
    for (const [sujet, list] of entries) {
      list.forEach((entry, entryIndex) => {
        const origQ = entry.question_origine || (entry.type === 'question_reponse' ? sujet : null);
        if (!origQ && !sujet.includes(' ')) return;
        const qSource = origQ || sujet;
        const storedKeywords =
          entry.mots_cles && entry.mots_cles.length > 0 ? entry.mots_cles : extraireMotsCles(qSource);
        if (storedKeywords.length === 0) return;

        records.push({
          id: `${sujet}::${entryIndex}`,
          sujet,
          entryIndex,
          title: qSource,
          text: storedKeywords.join(' '),
        });
      });
    }
    lastQaRecords = records;
  }

  return { signature, records: lastQaRecords };
}

/**
 * Recherche Hybride optimisée pour les grandes bases de mémoire (12 000+ entrées).
 * 1. Filtrage rapide via MiniSearch.
 * 2. Comparaison vectorielle cosinus (> 0.82 par défaut).
 */
export async function rechercheHybride(
  question: string,
  memoire: MemoryStore,
  seuilSimilarite = 0.82
): Promise<{ sujet: string; entry: MemoryEntry; score: number } | null> {
  if (!question || !memoire || Object.keys(memoire).length === 0) return null;

  const qClean = sansAccent(question.toLowerCase());
  let motsCles = extraireMotsCles(qClean);

  if (motsCles.length === 0) {
    const tokens = qClean
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 2 && !MOTS_INTERROGATIFS_ET_VIDES.has(w) && !PRONOMS_CONTEXTE.has(w));
    if (tokens.length > 0) {
      motsCles = tokens;
    } else {
      return null;
    }
  }

  const { signature, records } = getMemorySignatureAndHybridRecords(memoire);
  const miniResults = hybridMemoSearchCache.searchWithScores(
    records,
    signature,
    motsCles.join(' '),
    { limit: 30, boost: { title: 3 } }
  );

  const candidats: Array<{ sujet: string; entry: MemoryEntry }> = [];
  for (const { record } of miniResults) {
    const entries = memoire[record.sujet] || [];
    for (const entry of entries) {
      candidats.push({ sujet: record.sujet, entry });
    }
  }

  if (candidats.length === 0) {
    return null;
  }

  const sujetsAIndexer = Array.from(new Set(
    candidats
      .filter(({ entry }) => !entry.vecteur || entry.vecteur.length === 0)
      .map(({ sujet }) => sujet)
  ));
  const BATCH_SIZE = 4;
  for (let debut = 0; debut < sujetsAIndexer.length; debut += BATCH_SIZE) {
    const lot = sujetsAIndexer.slice(debut, debut + BATCH_SIZE);
    await Promise.all(lot.map(async sujet => {
      const vec = await obtenirVecteur(sujet);
      if (vec.length === 0) return;
      for (const candidat of candidats) {
        if (candidat.sujet === sujet && (!candidat.entry.vecteur || candidat.entry.vecteur.length === 0)) {
          candidat.entry.vecteur = vec;
        }
      }
    }));
  }

  const questionVec = await obtenirVecteur(question);
  if (!questionVec || questionVec.length === 0) {
    return null;
  }

  let meilleurResultat: { sujet: string; entry: MemoryEntry; score: number } | null = null;
  let maxScore = -1;

  for (const item of candidats) {
    const entryVec = item.entry.vecteur;

    if (entryVec && entryVec.length > 0) {
      const score = similariteCosinus(questionVec, entryVec);
      if (score > maxScore) {
        maxScore = score;
        meilleurResultat = {
          sujet: item.sujet,
          entry: item.entry,
          score,
        };
      }
    }
  }

  if (meilleurResultat && maxScore > seuilSimilarite) {
    return meilleurResultat;
  }

  return null;
}

/**
 * Pré-calcul des vecteurs pour toute la mémoire (jusqu'à 12 000+ entrées).
 */
export async function precalculerTousLesVecteurs(
  memoire: MemoryStore,
  onProgress?: (pourcentage: number) => void
): Promise<MemoryStore> {
  if (!memoire) return memoire;
  const sujets = Object.keys(memoire);
  const total = sujets.length;
  if (total === 0) {
    onProgress?.(100);
    return memoire;
  }

  const BATCH_SIZE = 4;

  for (let debut = 0; debut < total; debut += BATCH_SIZE) {
    const fin = Math.min(debut + BATCH_SIZE, total);
    const lot = sujets.slice(debut, fin);

    await Promise.all(lot.map(async sujet => {
      const entries = memoire[sujet] || [];

      const needVec = entries.some(e => !e.vecteur || e.vecteur.length === 0);
      if (!needVec) return;

      const vec = await obtenirVecteur(sujet);
      if (vec.length === 0) return;

      for (const entry of entries) {
        if (!entry.vecteur || entry.vecteur.length === 0) {
          entry.vecteur = vec;
        }
      }
    }));

    const traites = fin;
    onProgress?.(Math.round((traites / total) * 100));

    await new Promise<void>(resolve => setTimeout(resolve, 10));
  }

  return memoire;
}

/**
 * Compare sémantiquement la question de l'utilisateur avec toutes les connaissances stockées.
 */
export async function trouverSensSimilaire(
  question: string,
  memoire: MemoryStore,
  seuilSimilarite = 0.80
): Promise<{ sujet: string; entry: MemoryEntry; score: number } | null> {
  if (!question || !memoire || Object.keys(memoire).length === 0) return null;

  try {
    const matchRapide = await rechercheHybride(question, memoire, seuilSimilarite);
    if (matchRapide) return matchRapide;

    const questionVec = await obtenirVecteurCache(question);
    if (!questionVec || questionVec.length === 0) return null;

    const candidats = Object.entries(memoire).flatMap(([sujet, entries]) =>
      entries.map(entry => ({ sujet, entry }))
    );

    const BATCH_SIZE = 4;
    for (let debut = 0; debut < candidats.length; debut += BATCH_SIZE) {
      const lot = candidats.slice(debut, debut + BATCH_SIZE);
      await Promise.all(lot.map(async ({ sujet, entry }) => {
        if (entry.vecteur && entry.vecteur.length > 0) return;

        const texteRef = entry.question_origine
          ? `${entry.question_origine} (${sujet})`
          : `${sujet} : ${entry.def}`;
        entry.vecteur = await obtenirVecteurCache(texteRef);
      }));
    }

    let meilleurMatch: { sujet: string; entry: MemoryEntry; score: number } | null = null;
    let maxScore = -1;

    for (const { sujet, entry } of candidats) {
      const entryVec = entry.vecteur;
      if (entryVec && entryVec.length > 0) {
        const score = similariteCosinus(questionVec, entryVec);
        if (score > maxScore) {
          maxScore = score;
          meilleurMatch = { sujet, entry, score };
        }
      }
    }

    if (meilleurMatch && maxScore >= seuilSimilarite) {
      return meilleurMatch;
    }
    return null;
  } catch (err) {
    console.warn('Erreur lors de la recherche sémantique:', err);
    return null;
  }
}

export function corriger(
  mot: string,
  memoire: MemoryStore,
  regles: RulesStore,
  synonymes: SynonymsStore
): string | null {
  const m = mot.toLowerCase().trim();
  if (synonymes[m]) {
    const v = synonymes[m];
    if (typeof v === 'string') return v;
  }
  for (const [canon, lst] of Object.entries(synonymes)) {
    if (Array.isArray(lst) && lst.includes(m)) {
      return canon;
    }
  }
  if (memoire[m] || regles[m]) return m;
  const sa = sansAccent(m);
  for (const key of [...Object.keys(memoire), ...Object.keys(regles)]) {
    if (sansAccent(key.toLowerCase()) === sa) return key;
  }
  return rechercherFlou(m, memoire, regles, 0.72);
}

export function singulariser(
  mot: string,
  memoire: MemoryStore,
  regles: RulesStore,
  synonymes: SynonymsStore
): string {
  const m = mot.toLowerCase().trim();
  if (m.endsWith('aux')) {
    const base = m.slice(0, -3) + 'al';
    if (corriger(base, memoire, regles, synonymes)) return base;
    return m.slice(0, -1);
  }
  if (m.endsWith('eaux')) {
    return m.slice(0, -1);
  }
  if (m.endsWith('s') && m.length > 3) {
    const sing = m.slice(0, -1);
    if (corriger(sing, memoire, regles, synonymes) || memoire[sing] || regles[sing]) {
      return sing;
    }
    return sing;
  }
  return m;
}

export function rechercherFlou(
  mot: string,
  memoire: MemoryStore,
  regles: RulesStore,
  seuil = 0.7
): string | null {
  const motNorm = normalizeSearchTerm(mot);
  if (!motNorm) return null;

  const { signature, records } = getFuzzyKeysAndRecords(memoire, regles);
  if (records.length === 0) return null;

  const miniCandidates = fuzzyKeySearchCache.searchWithScores(records, signature, motNorm, {
    limit: 20,
    prefix: true,
    fuzzy: term => {
      if (term.length <= 2) return 0;
      if (term.length <= 5) return 1;
      return Math.min(3, Math.max(1, Math.ceil(term.length * Math.max(0.2, 1 - seuil))));
    },
    boost: { title: 3 },
  });

  let meilleur: string | null = null;
  let meilleurScore = 0.0;

  for (const { record } of miniCandidates) {
    const cle = record.title;
    const normalise = normalizeSearchTerm(cle);
    const maxLen = Math.max(motNorm.length, normalise.length);
    const plafond = Math.floor(maxLen * (1 - Math.max(0, seuil - 0.25)));

    const distance = levenshteinPlafonnee(motNorm, normalise, plafond);
    if (distance > plafond) continue;

    let score = maxLen ? 1.0 - distance / maxLen : 0.0;
    if (motNorm.includes(normalise) || normalise.includes(motNorm)) score += 0.15;
    if (motNorm.length >= 3 && normalise.startsWith(motNorm.slice(0, 3))) score += 0.1;
    if (score > meilleurScore) {
      meilleurScore = score;
      meilleur = cle;
    }
  }
  return meilleurScore >= seuil ? meilleur : null;
}

export function trouverQuestionReponse(
  question: string,
  memoire: MemoryStore,
  seuilSimilarite = 0.72
): { sujet: string; entry: MemoryEntry; score: number } | null {
  if (!question || !memoire) return null;
  const qNorm = normaliserQuestionCle(question);
  const qKeywords = extraireMotsCles(question);

  if (qKeywords.length === 0) return null;

  const { signature, records } = getQaRecords(memoire);
  if (records.length === 0) return null;

  const candidates = qaSearchCache.searchWithScores(
    records,
    signature,
    qKeywords.join(' '),
    { limit: 40, boost: { title: 3 } }
  );

  let bestMatch: { sujet: string; entry: MemoryEntry; score: number } | null = null;
  let maxScore = 0;

  for (const { record } of candidates) {
    const entry = memoire[record.sujet]?.[record.entryIndex];
    if (!entry) continue;

    const origQ = entry.question_origine || (entry.type === 'question_reponse' ? record.sujet : null);
    const qSource = origQ || record.sujet;
    const storedQNorm = normaliserQuestionCle(qSource);
    const storedKeywords =
      entry.mots_cles && entry.mots_cles.length > 0 ? entry.mots_cles : extraireMotsCles(qSource);

    if (storedKeywords.length === 0) continue;

    if (qNorm === storedQNorm) {
      return { sujet: record.sujet, entry, score: 1.0 };
    }

    const simText = similarite(qNorm, storedQNorm);
    const intersection = storedKeywords.filter(k => qKeywords.includes(k));

    if (storedKeywords.length >= 2) {
      const recallStored = intersection.length / storedKeywords.length;
      const precisionQ = intersection.length / qKeywords.length;

      if (intersection.length >= 2 && recallStored >= 0.70 && precisionQ >= 0.40) {
        const score = (recallStored * 0.6) + (precisionQ * 0.2) + (simText * 0.2);
        if (score > maxScore && score >= seuilSimilarite) {
          maxScore = score;
          bestMatch = { sujet: record.sujet, entry, score };
        }
      }
    } else if (storedKeywords.length === 1 && qKeywords.length === 1) {
      if (storedKeywords[0] === qKeywords[0] && simText >= 0.85) {
        if (simText > maxScore && simText >= seuilSimilarite) {
          maxScore = simText;
          bestMatch = { sujet: record.sujet, entry, score: simText };
        }
      }
    }
  }

  return bestMatch;
}

export interface CognitiveMemorySearchMatch {
  sujet: string;
  definitions: string[];
  rules: GeneralRule[];
  links: string[];
  score: number;
}

/**
 * Recherche interne unifiée dans la mémoire cognitive (concepts, règles, liens) via MiniSearch.
 */
export function chercherDansMemoire(
  query: string,
  memoire: MemoryStore,
  regles: RulesStore,
  liens: LinksStore,
  limit = 10
): CognitiveMemorySearchMatch[] {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const subjects = Array.from(
    new Set([...Object.keys(memoire), ...Object.keys(regles), ...Object.keys(liens)])
  );
  if (subjects.length === 0) return [];

  const records = subjects.map(sujet => {
    const defs = (memoire[sujet] || []).map(item => item.def);
    const rules = (regles[sujet] || []).map(rule => `${rule.quant} ${rule.prop}`);
    const links = liens[sujet] || [];
    return {
      id: sujet,
      title: sujet,
      text: [...defs, ...rules, ...links].join('\n'),
      definitions: defs,
      rulesList: regles[sujet] || [],
      linksList: links,
    };
  });

  return searchRecordsWithScores(records, cleanQuery, {
    fields: ['title', 'text'],
    limit,
    boost: { title: 3 },
  }).map(({ record, score }) => ({
    sujet: record.title,
    definitions: record.definitions,
    rules: record.rulesList,
    links: record.linksList,
    score,
  }));
}
