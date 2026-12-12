export const DEFAULT_POIDS = 0.8;

export const MOTS_VIDES = new Set([
  'le', 'la', 'les', 'un', 'une', 'des',
  'de', 'du', 'd', 'dans', 'sur', 'sous',
  'et', 'ou', 'mais', 'donc', 'car',
  'est', 'sont', 'etre', 'a', 'au', 'aux',
  'pour', 'par', 'avec', 'sans',
  'qui', 'que', 'quoi', 'qu', 'comment',
  'pourquoi', 'quand', 'ou',
  'je', 'tu', 'il', 'elle', 'nous', 'vous', 'ils', 'elles',
  'mon', 'ton', 'son', 'ma', 'ta', 'sa',
  'ce', 'cet', 'cette', 'ces',
  'en', 'y',
]);

export const PRONOMS_CONTEXTE = new Set([
  'il', 'elle', 'ils', 'elles', 'l', 'le', 'la', 'les', 'lui',
  'leur', 'ca', 'cela', 'ce', 'cet', 'cette', 'son', 'sa', 'ses',
  'leur', 'leurs', 'celui', 'celle', "l'", "qu'il", "qu'elle",
]);

export const SALUTATIONS = [
  'bonjour', 'salut', 'coucou', 'hey', 'yo', 'bonsoir', 'wesh',
  'hello', 'bjr', 'slt', 'au revoir', 'a bientot', 'a plus',
  'merci', 'de rien',
];

export const RS: Record<string, string[]> = {
  bonjour: ['Bonjour !', 'Salut !', 'Coucou !', 'Hey, content de te voir !', 'Bonjour, comment ça va aujourd’hui ?'],
  salut: ['Salut !', 'Bonjour !', 'Hey !', 'Salut, quoi de neuf ?'],
  coucou: ['Coucou !', 'Salut !', 'Bonjour !', 'Coucou, tu vas bien ?'],
  hey: ['Hey !', 'Salut !', 'Bonjour !'],
  yo: ['Yo !', 'Salut !', 'Bonjour !'],
  bonsoir: ['Bonsoir !', 'Salut !', 'Bonsoir, comment s’est passée ta journée ?'],
  wesh: ['Wesh !', 'Salut !', 'Wesh bien ou quoi ?'],
  hello: ['Hello !', 'Bonjour !', 'Salut !'],
  bjr: ['Bonjour !', 'Salut !'],
  slt: ['Salut !', 'Bonjour !'],
  'au revoir': ['Au revoir !', 'À bientôt !', 'Salut !', 'À plus tard !'],
  'a bientot': ['À bientôt !', 'Au revoir !', 'On se revoit vite !'],
  'a plus': ['À plus !', 'À bientôt !', 'Salut !'],
  merci: ['De rien !', 'Avec plaisir !', 'Je t’en prie !', 'Pas de souci, c’est normal !'],
  'de rien': ['Il n’y a pas de quoi !', 'C’est normal !', 'Avec plaisir !'],
};

export const SUITES = [
  ' Tu vas bien ?',
  ' Comment ça va ?',
  ' Ça va ?',
  ' Quoi de neuf ?',
  ' Content de te voir !',
];

export const PE: Record<string, { reponses: string[]; synonymes: string[] }> = {
  'je suis content': { reponses: ['Super ! Content pour toi !', 'Génial ! Qu’est-ce qui te rend content ?', 'Tant mieux ! Profite bien !'], synonymes: ['je suis joyeux'] },
  'je suis triste': { reponses: ['Oh, je suis désolé... Qu’est-ce qui ne va pas ?', 'Tu veux en parler ? Je suis là.'], synonymes: ['j’ai du chagrin'] },
  'je suis en colere': { reponses: ['Calme-toi, respire profondément.', 'Qu’est-ce qui t’énerve ?'], synonymes: ['je ne suis pas content'] },
  "j'ai peur": { reponses: ['N’aie pas peur, je suis là.', 'Qu’est-ce qui te fait peur ?'], synonymes: ['je suis inquiet'] },
  'je suis surpris': { reponses: ['Surprenant, non ?', 'Je ne m’y attendais pas non plus !'], synonymes: ["c'est etonnant"] },
  "je t'aime": { reponses: ['Moi aussi, je t’apprécie !', 'C’est gentil !', 'Ça me touche vraiment.'], synonymes: ['tu es important'] },
  'je suis decu': { reponses: ['C’est dommage...', 'Je comprends, ce n’est pas ce que tu espérais.'], synonymes: ["pas ce que j'esperais"] },
  'je suis fatigue': { reponses: ['Repose-toi bien.', 'Tu devrais faire une petite pause.'], synonymes: ['besoin de repos'] },
  'je suis calme': { reponses: ['C’est parfait, reste comme ça.', 'Cool, zen attitude !'], synonymes: ['paisible'] },
  'je suis stresse': { reponses: ['Respire profondément...', 'Prends une pause, ça ira mieux.'], synonymes: ['pression'] },
  'ca me fait plaisir': { reponses: ['Tant mieux !', 'Ça fait plaisir à entendre !'], synonymes: ['content de ca'] },
  "ca m'enerve": { reponses: ['Calme-toi, ça va passer.', 'Je comprends, c’est énervant.'], synonymes: ['en colere'] },
};

export const STYLES_IDEES: Record<string, string> = {
  serieux: 'Sois concret, pragmatique et professionnel.',
  drole: 'Sois humoristique, décalé et amusant.',
  poetique: 'Sois poétique, imagé et sensible.',
  absurde: 'Sois totalement absurde, inattendu et loufoque.',
  creatif: 'Sois original, surprenant et imaginatif.',
  scientifique: 'Sois rigoureux, factuel et précis.',
  philosophique: 'Sois profond, réflexif et nuancé.',
};

export const INTENTIONS_KEYWORDS: Record<string, string[]> = {
  salutation: ['bonjour', 'salut', 'coucou', 'hey', 'yo', 'bjr', 'slt', 'bonsoir', 'hello', 'wesh'],
  definition: ["c'est quoi", 'c quoi', "qu'est ce que", 'quest ce que', 'qui est', 'definition', "c'est quoi un", "c'est quoi une", 'parle moi de', 'parle-moi de', 'dis moi ce que', "c'est qui"],
  usage: ['a quoi sert', 'sert a quoi', 'a quoi ca sert', 'pour quoi faire', 'utilite', 'comment utiliser', 'sert a'],
  pourquoi: ['pourquoi', 'raison', 'cause', 'explique pourquoi', 'pourquoi est ce que'],
  emotion: ['je suis', "j'ai peur", "je t'aime", 'je suis triste', 'je suis content', 'fatigue', 'colere', 'stresse', 'peur'],
  memoire_ajout: ['retiens', 'apprends', 'souviens', 'enregistre', 'note que'],
  memoire_suppression: ['oublier', 'supprime', 'efface'],
  recherche: ['chercher', 'lister', 'resume', 'cherche', 'liste'],
  synonyme: ['synonymes', 'synonyme', 'equivaut', 'pareil que', 'veut dire'],
};

export const MOTS_INTERROGATIFS_ET_VIDES = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'l',
  'ce', 'cet', 'cette', 'ces',
  'mon', 'ton', 'son', 'ma', 'ta', 'sa', 'mes', 'tes', 'ses',
  'notre', 'votre', 'leur', 'nos', 'vos', 'leurs',
  'je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles',
  'me', 'te', 'se', 'moi', 'toi', 'lui', 'eux',
  'est', 'sont', 'etre', 'ete', 'etes', 'sommes', 'suis', 'es',
  'a', 'ai', 'as', 'ont', 'avons', 'avez', 'avoir', 'eu',
  'dans', 'en', 'sur', 'sous', 'par', 'pour', 'avec', 'sans', 'vers', 'chez',
  'et', 'ou', 'mais', 'donc', 'car', 'ni',
  'qui', 'que', 'quoi', 'qu', 'dont', 'ou',
  'comment', 'pourquoi', 'quand', 'combien', 'quel', 'quelle', 'quels', 'quelles',
  'peux', 'peut', 'peuvent', 'pouvez', 'pourrais', 'pourrait',
  'sais', 'sait', 'savez', 'savent',
  'veux', 'veut', 'voulez', 'veulent',
  'dis', 'dit', 'dites', 'dire',
  'explique', 'expliquer', 'donne', 'donner', 'raconte', 'raconter',
  'fait', 'faire', 'font', 'fais',
  'voici', 'voila', 'bonjour', 'salut', 'merci',
]);

export function sansAccent(text: string): string {
  if (!text) return '';
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function levenshtein(a: string, b: string): number {
  if (a.length < b.length) return levenshtein(b, a);
  if (b.length === 0) return a.length;
  let lignePrec = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const ligne = [i + 1];
    for (let j = 0; j < b.length; j++) {
      const cout = a[i] === b[j] ? 0 : 1;
      ligne.push(Math.min(ligne[j] + 1, lignePrec[j + 1] + 1, lignePrec[j] + cout));
    }
    lignePrec = ligne;
  }
  return lignePrec[b.length];
}

/**
 * Variante court-circuitée de Levenshtein : elle s'arrête dès que la distance
 * dépasse le plafond demandé. La recherche floue n'a pas besoin de connaître
 * la distance exacte d'une clé qui ne pourra jamais atteindre son seuil.
 */
export function levenshteinPlafonnee(a: string, b: string, plafond: number): number {
  if (a.length < b.length) return levenshteinPlafonnee(b, a, plafond);
  if (b.length === 0) return a.length <= plafond ? a.length : plafond + 1;
  if (a.length - b.length > plafond) return plafond + 1;

  let lignePrec = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const ligne = [i + 1];
    let minimumLigne = ligne[0];

    for (let j = 0; j < b.length; j++) {
      const cout = a[i] === b[j] ? 0 : 1;
      const valeur = Math.min(ligne[j] + 1, lignePrec[j + 1] + 1, lignePrec[j] + cout);
      ligne.push(valeur);
      if (valeur < minimumLigne) minimumLigne = valeur;
    }

    if (minimumLigne > plafond) return plafond + 1;
    lignePrec = ligne;
  }
  return lignePrec[b.length];
}

export function similarite(a: string, b: string): number {
  if (!a || !b) return 0.0;
  if (a === b) return 1.0;
  const d = levenshtein(a, b);
  const maxLen = Math.max(a.length, b.length);
  return maxLen ? 1.0 - d / maxLen : 0.0;
}

export function estSalutationPure(m: string): boolean {
  return SALUTATIONS.includes(sansAccent(m.toLowerCase().trim()));
}

export function extraireIsA(definition: string): string | null {
  const d = sansAccent(definition.toLowerCase());
  const m = d.match(/((?:est\s+)?un(?:e)?\s+[a-z]+)/);
  if (m) {
    return m[1].replace(/^est\s+/, '').trim();
  }
  const m2 = d.match(/(?:est\s+)?un(?:e)?\s+([a-z]+)/);
  if (m2) {
    return m2[1].trim();
  }
  return null;
}

export function extraireMotsCles(texte: string): string[] {
  if (!texte) return [];
  const tNorm = sansAccent(texte.toLowerCase()).replace(/[^a-z0-9\s]/g, ' ');
  const words = tNorm
    .split(/\s+/)
    .map(w => w.trim())
    .filter(w => w.length >= 3 && !MOTS_INTERROGATIFS_ET_VIDES.has(w) && !PRONOMS_CONTEXTE.has(w));
  return Array.from(new Set(words));
}

export function normaliserQuestionCle(question: string): string {
  if (!question) return '';
  let q = sansAccent(question.toLowerCase().trim());
  q = q.replace(/[?!.,;:()"']+/g, ' ').replace(/\s+/g, ' ').trim();
  return q;
}

export function estRequeteDefinition(texte: string): { estDef: boolean; concept?: string } {
  if (!texte) return { estDef: false };
  const tClean = sansAccent(texte.toLowerCase().trim()).replace(/[?!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();

  // 1. Concept direct seul (1 ou 2 mots max, avec ou sans article, ex: "moineau", "le moineau", "trou noir")
  const mConceptSeul = tClean.match(/^(?:le |la |les |un |une |des |l |d )?([a-z0-9_-]+(?:\s+[a-z0-9_-]+)?)$/i);
  if (mConceptSeul && mConceptSeul[1]) {
    const cand = mConceptSeul[1].trim();
    if (!MOTS_INTERROGATIFS_ET_VIDES.has(cand) && cand.length >= 3) {
      return { estDef: true, concept: cand };
    }
  }

  // 2. Formulations explicites de demande de définition
  const defPrefixes = [
    "c'est quoi ", 'c quoi ', "qu'est ce que ", 'qu est ce que ', "qu'est-ce que ",
    'qui est ', 'qui sont ', "c'est qui ", 'definition de ', 'definition du ', 'definition d ',
    'parle moi de ', 'parle-moi de ', 'dis moi ce que ', 'dis-moi ce que ',
    'que sais tu sur ', 'que sais-tu sur ', 'tu sais quoi sur ',
    'explique moi ce que ', 'explique-moi ce que ', 'definir ', 'definis '
  ];

  for (const pref of defPrefixes) {
    const prefNorm = sansAccent(pref);
    if (tClean.startsWith(prefNorm)) {
      let rest = tClean.slice(prefNorm.length).trim();
      rest = rest.replace(/^(?:le |la |les |un |une |des |l |d )/i, '').trim();
      if (rest.length >= 2 && !MOTS_INTERROGATIFS_ET_VIDES.has(rest)) {
        return { estDef: true, concept: rest };
      }
    }
  }

  return { estDef: false };
}
