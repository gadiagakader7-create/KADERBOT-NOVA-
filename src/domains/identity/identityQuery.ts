export interface IdentitySnapshotSectionsLike {
  sections?: Array<{
    number: number;
    content: string;
  }>;
}

const COMMON_STOPWORDS = new Set([
  'alors', 'ainsi', 'apres', 'aucun', 'aucune', 'aussi', 'autre', 'autres', 'avant', 'avec',
  'avoir', 'bien', 'bloc', 'capable', 'cela', 'celle', 'celui', 'cette', 'ceux', 'chaque',
  'chez', 'comme', 'comment', 'contre', 'dans', 'depuis', 'deux', 'doit', 'donc', 'dont',
  'elle', 'elles', 'encore', 'entre', 'etre', 'fait', 'faire', 'faut', 'fois', 'hors',
  'ici', 'identite', 'jamais', 'juste', 'leur', 'leurs', 'lire', 'local', 'locale', 'locales',
  'lors', 'mais', 'meme', 'merci', 'mise', 'mode', 'moins', 'monde', 'neuf', 'niveau', 'notre',
  'nous', 'nouveau', 'nouvelle', 'nouvelles', 'outil', 'outils', 'parle', 'parmi', 'partir',
  'peut', 'peux', 'plus', 'pour', 'pourquoi', 'premier', 'premiere', 'prive', 'propre',
  'quand', 'quel', 'quelle', 'quelles', 'quels', 'quelque', 'question', 'quoi', 'reponse',
  'reponds', 'reste', 'rien', 'sais', 'sans', 'section', 'selon', 'sera', 'serai', 'seul',
  'seule', 'seulement', 'sont', 'sous', 'suis', 'suivant', 'suivre', 'temps', 'texte',
  'toujours', 'tous', 'tout', 'toute', 'toutes', 'tres', 'trop', 'utilisateur', 'version',
  'vers', 'veux', 'voir', 'votre', 'vous', 'vrai', 'vraie', 'xhybris', 'nova', 'kaderbot',
  'assistant', 'francais', 'markdown', 'serveur', 'github', 'render', 'memoire', 'donnee',
  'donnees', 'admin', 'public', 'publique', 'ligne', 'lignes', 'modification', 'modifications',
]);

function normalizeText(value: string): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[œ]/gi, 'oe')
    .replace(/[æ]/gi, 'ae')
    .toLowerCase();
}

function getEditableSectionLines(snapshot?: IdentitySnapshotSectionsLike | null): string[] {
  if (!snapshot?.sections) return [];
  const lines: string[] = [];
  for (const sec of snapshot.sections) {
    if (sec.number === 8) continue;
    for (const line of sec.content.split('\n')) {
      const cleanLine = normalizeText(line).trim();
      if (cleanLine) lines.push(cleanLine);
    }
  }
  return lines;
}

export function extractModifiedIdentityTerms(
  previousSnapshot: IdentitySnapshotSectionsLike | null | undefined,
  nextSnapshot: IdentitySnapshotSectionsLike
): string[] {
  const prevLines = new Set(getEditableSectionLines(previousSnapshot));
  const nextLines = getEditableSectionLines(nextSnapshot);
  const changedLines = nextLines.filter(line => !prevLines.has(line));

  const sourceLines = changedLines.length > 0 ? changedLines : [];
  const terms = new Set<string>();
  for (const line of sourceLines) {
    const tokens = line
      .replace(/[^a-z0-9_-]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    for (const token of tokens) {
      if (token.length >= 4 && !COMMON_STOPWORDS.has(token)) {
        terms.add(token);
      }
    }
  }
  return Array.from(terms);
}

export function isAssistantIdentityQuestion(
  rawText: string,
  modifiedIdentityTerms: Iterable<string> = []
): boolean {
  const clean = normalizeText(rawText).trim();
  if (!clean) return false;

  const asksAboutUser =
    /\b(?:qui suis[- ]je|sur moi|de moi|me concerne|me connais|sais[- ]tu de moi)\b/i.test(clean);
  const mentionsExplicitAssistant =
    /\b(?:xhybris|kaderbot)\b/i.test(clean) ||
    /\b(?:ton|ta)\s+(?:identite|fiche)\b/i.test(clean);

  if (asksAboutUser && !mentionsExplicitAssistant) {
    return false;
  }

  if (mentionsExplicitAssistant) {
    return true;
  }

  if (
    /\bnova\b/i.test(clean) &&
    /\b(?:qui|quel|quelle|ton|ta|tes|tu|es|identite|assistant|version|mission|histoire|createur)\b/i.test(clean)
  ) {
    return true;
  }

  if (
    /\b(?:qui es[- ]?tu|tu es qui|presente[- ]?toi|parle[- ]?moi de toi|decris[- ]?toi|comment t.?appelles|comment tu t.?appelles|que sais[- ]tu faire|que peux[- ]tu faire|comment fonctionnes[- ]?tu|qui t.?a cree|qui t.?a developpe|par qui as[- ]?tu|qui est ton createur)\b/i.test(
      clean
    )
  ) {
    return true;
  }

  if (
    /\b(?:ton|ta|tes)\s+(?:nom|prenom|surnom|titre|version|createur|auteur|developpeur|fondateur|origine|histoire|role|mission|personnalite|ton|style|langue|pronom|capacites?|limites?|architecture|fonctionnement|instructions?|prompts?|credits?|regles?|valeurs?|devise|objectifs?|but|statut|identite|fiche|modifications?|nouveautes?|preferences?|couleurs?|secrets?)\b/i.test(
      clean
    )
  ) {
    return true;
  }

  if (
    /\b(?:quel(?:le)?s?\s+(?:est|sont)\s+(?:ton|ta|tes)|ta nouvelle|ton nouveau|tes nouvelles|tes nouveaux|retrouves[- ]?tu|qu.?est[- ]?ce qui a change|qu.?as[- ]?tu modifie|quelle modification)\b/i.test(
      clean
    )
  ) {
    return true;
  }

  const promptTokens = new Set(
    clean
      .replace(/[^a-z0-9_-]+/g, ' ')
      .split(/\s+/)
      .filter(token => token.length >= 4)
  );

  for (const term of modifiedIdentityTerms) {
    const normalizedTerm = normalizeText(term).trim();
    if (normalizedTerm.length >= 4 && promptTokens.has(normalizedTerm)) {
      return true;
    }
  }

  return false;
}
