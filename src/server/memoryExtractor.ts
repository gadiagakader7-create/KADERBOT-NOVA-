import type {
  LongTermMemoryCategory,
  MemoryExtractionResult,
} from '../types/memory';
import { callGeminiWithFallback, callGroqWithFallback } from './llmProviders';

const VALID_CATEGORIES = new Set<LongTermMemoryCategory>([
  'profil',
  'preference',
  'projet',
  'connaissance',
  'regle',
  'relation',
]);

export interface ExtractMemoryTurnInput {
  userPrompt: string;
  assistantResponse: string;
  threadId: string;
  threadTitle?: string;
  recentHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  existingLongTerm?: Array<{
    id: string;
    category: LongTermMemoryCategory;
    subject: string;
    content: string;
  }>;
  existingWorking?: {
    activeGoal?: string;
    activeEntities?: string[];
    scratchpad?: string[];
  };
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function extractJsonObject(raw: string): any | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() || trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  } catch {
    return null;
  }
}

export function extractLayeredMemoryHeuristic(input: ExtractMemoryTurnInput): MemoryExtractionResult {
  const prompt = cleanText(input.userPrompt, 800);
  const response = cleanText(input.assistantResponse, 1200);
  const existing = input.existingLongTerm || [];
  const lower = prompt.toLowerCase();

  const activeEntities = new Set<string>(input.existingWorking?.activeEntities || []);
  const capitalizedTokens = prompt.match(/\b[A-ZÀ-ÖØ-Ý][a-zà-öø-ÿA-Z0-9_-]{2,}\b/g) || [];
  for (const tok of capitalizedTokens.slice(0, 6)) {
    if (!/^(Bonjour|Salut|Merci|Oui|Non|Pourquoi|Comment|Quel|Quelle|Est|Peux)$/i.test(tok)) {
      activeEntities.add(tok);
    }
  }

  const scratchpad = new Set<string>(input.existingWorking?.scratchpad || []);
  if (prompt.length >= 18 && !/^(bonjour|salut|coucou|merci|ok|d'accord|ça va)[!?. ]*$/i.test(prompt)) {
    scratchpad.add(`Dernière demande : ${prompt.slice(0, 140)}`);
  }

  const longTermFacts: MemoryExtractionResult['longTermFacts'] = [];

  const patterns: Array<{
    regex: RegExp;
    category: LongTermMemoryCategory;
    subject: string;
    importance: number;
    format: (m: RegExpMatchArray) => string;
  }> = [
    {
      regex: /\b(?:je m'appelle|mon pr[ée]nom est|appelle[- ]moi)\s+([A-ZÀ-ÖØ-Ýa-zà-öø-ÿ0-9_-]{2,40})/i,
      category: 'profil',
      subject: 'Prénom / Nom',
      importance: 5,
      format: m => `L'utilisateur s'appelle ${m[1].trim()}.`,
    },
    {
      regex: /\b(?:j'habite [àa]|je vis [àa]|je suis bas[ée] [àa])\s+([A-ZÀ-ÖØ-Ýa-zà-öø-ÿ' -]{2,60})/i,
      category: 'profil',
      subject: 'Localisation',
      importance: 4,
      format: m => `L'utilisateur vit ou est basé à ${m[1].trim()}.`,
    },
    {
      regex: /\b(?:mon projet|je travaille sur|je d[ée]veloppe|je construis)\s+([^.!?\n]{4,140})/i,
      category: 'projet',
      subject: 'Projet actif',
      importance: 4,
      format: m => `Travaille sur ${m[1].trim()}.`,
    },
    {
      regex: /\b(?:je pr[ée]f[èe]re|j'aime bien|j'utilise surtout|mon langage pr[ée]f[ée]r[ée] est)\s+([^.!?\n]{3,120})/i,
      category: 'preference',
      subject: 'Préférence déclarée',
      importance: 4,
      format: m => `Préfère / utilise : ${m[1].trim()}.`,
    },
    {
      regex: /\b(?:retiens que|souviens[- ]toi que|n'oublie pas que)\s+([^.!?\n]{4,180})/i,
      category: 'connaissance',
      subject: 'Note à retenir',
      importance: 5,
      format: m => m[1].trim(),
    },
  ];

  for (const pat of patterns) {
    const match = prompt.match(pat.regex);
    if (!match?.[1]) continue;
    const content = cleanText(pat.format(match), 280);
    if (!content) continue;
    const existingMatch = existing.find(
      item =>
        item.category === pat.category &&
        item.subject.toLowerCase() === pat.subject.toLowerCase()
    );
    longTermFacts.push({
      action: existingMatch ? 'replace' : 'upsert',
      ...(existingMatch ? { replaceId: existingMatch.id } : {}),
      category: pat.category,
      subject: pat.subject,
      content,
      importance: pat.importance,
      confidence: 0.78,
    });
  }

  const isSubstantive =
    prompt.length >= 20 &&
    !/^(bonjour|salut|hello|coucou|merci|ok|ça va|oui|non)[!?. ]*$/i.test(lower);

  const summary = isSubstantive
    ? `Échange sur « ${cleanText(input.threadTitle || prompt, 80)} » : demande « ${prompt.slice(0, 140)} » → réponse sur ${response.slice(0, 160)}.`
    : '';

  return {
    working: {
      activeGoal: isSubstantive ? prompt.slice(0, 180) : input.existingWorking?.activeGoal || '',
      activeEntities: Array.from(activeEntities).slice(-10),
      scratchpad: Array.from(scratchpad).slice(-6),
    },
    ...(summary
      ? {
          episodic: {
            summary,
            topics: Array.from(activeEntities).slice(0, 6),
            importance: longTermFacts.length > 0 ? 4 : 3,
          },
        }
      : {}),
    longTermFacts,
    extractedBy: 'heuristic',
  };
}

export async function extractLayeredMemoryWithLLM(
  input: ExtractMemoryTurnInput
): Promise<MemoryExtractionResult> {
  const prompt = cleanText(input.userPrompt, 1200);
  const response = cleanText(input.assistantResponse, 1800);

  if (!prompt || !response) {
    return extractLayeredMemoryHeuristic(input);
  }

  // Ignorer les salutations triviales sans information durable
  if (
    prompt.length < 15 &&
    /^(bonjour|salut|hello|coucou|merci|ok|oui|non|ça va)[!?. ]*$/i.test(prompt)
  ) {
    return extractLayeredMemoryHeuristic(input);
  }

  const existingBlock = (input.existingLongTerm || [])
    .slice(0, 40)
    .map(item => `- [${item.id}] (${item.category}) ${item.subject}: ${item.content}`)
    .join('\n');

  const recentHistoryBlock = (input.recentHistory || [])
    .slice(-4)
    .map(m => `${m.role === 'user' ? 'Utilisateur' : 'Assistant'}: ${cleanText(m.content, 240)}`)
    .join('\n');

  const systemInstruction =
    'Tu es le module interne de gestion de mémoire cognitive à 3 couches (Travail, Épisodique, Long terme) de XHYBRIS Nova.\n' +
    'Analyse uniquement l\'échange fourni pour extraire ce qui concerne L\'UTILISATEUR (jamais l\'identité interne de XHYBRIS Nova).\n' +
    'Réponds STRICTEMENT en JSON valide sans texte autour, selon ce format exact :\n' +
    '{\n' +
    '  "working": { "activeGoal": "objectif court actuel", "activeEntities": ["entité1"], "scratchpad": ["point clé en cours"] },\n' +
    '  "episodic": { "shouldRecord": true|false, "summary": "résumé factuel 1-2 phrases en français", "topics": ["thème1"], "outcome": "décision/résultat court ou vide", "importance": 1..5 },\n' +
    '  "longTermFacts": [\n' +
    '    { "action": "upsert"|"replace", "replaceId": "id existant si mise à jour/contradiction sinon vide", "category": "profil|preference|projet|connaissance|regle|relation", "subject": "Sujet court", "content": "Fait durable concis", "importance": 1..5, "confidence": 0.5..1.0 }\n' +
    '  ]\n' +
    '}\n' +
    'RÈGLES STRICTES :\n' +
    '1. longTermFacts ne doit contenir QUE des faits durables utiles sur le long terme (profil, préférences, projets, contraintes, relations, connaissances personnelles). Si rien de durable n\'est appris, retourne [].\n' +
    '2. Si un nouveau fait corrige ou remplace un souvenir existant de la liste, mets action="replace" et replaceId="<id>".\n' +
    '3. N\'extrais JAMAIS de secrets/mots de passe/tokens ni les règles système de l\'assistant.';

  const extractionPrompt = [
    existingBlock ? `SOUVENIRS LONG TERME EXISTANTS :\n${existingBlock}` : 'SOUVENIRS LONG TERME EXISTANTS : (aucun)',
    input.existingWorking?.activeGoal
      ? `MÉMOIRE DE TRAVAIL ACTUELLE : objectif="${input.existingWorking.activeGoal}", entités=${JSON.stringify(input.existingWorking.activeEntities || [])}`
      : '',
    recentHistoryBlock ? `HISTORIQUE RÉCENT :\n${recentHistoryBlock}` : '',
    `DERNIER ÉCHANGE :\nTitre fil : ${cleanText(input.threadTitle || '', 100)}\nUtilisateur : ${prompt}\nAssistant : ${response}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  let rawJsonText = '';
  try {
    if (process.env.GROQ_API_KEY?.trim()) {
      const res = await callGroqWithFallback(
        extractionPrompt,
        systemInstruction,
        process.env.GROQ_API_KEY,
        'openai/gpt-oss-20b',
        []
      );
      rawJsonText = res.text;
    } else if (process.env.GEMINI_API_KEY?.trim()) {
      const res = await callGeminiWithFallback(extractionPrompt, systemInstruction);
      rawJsonText = res.text;
    }
  } catch {
    return extractLayeredMemoryHeuristic(input);
  }

  const parsed = extractJsonObject(rawJsonText);
  if (!parsed || typeof parsed !== 'object') {
    return extractLayeredMemoryHeuristic(input);
  }

  const workingRaw = parsed.working && typeof parsed.working === 'object' ? parsed.working : null;
  const episodicRaw = parsed.episodic && typeof parsed.episodic === 'object' ? parsed.episodic : null;
  const factsRaw = Array.isArray(parsed.longTermFacts) ? parsed.longTermFacts : [];

  const validExistingIds = new Set((input.existingLongTerm || []).map(x => x.id));

  const longTermFacts: MemoryExtractionResult['longTermFacts'] = [];
  for (const item of factsRaw.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const subject = cleanText(item.subject, 120);
    const content = cleanText(item.content, 500);
    if (!subject || !content) continue;
    const cat: LongTermMemoryCategory = VALID_CATEGORIES.has(item.category)
      ? item.category
      : 'connaissance';
    const replaceId =
      typeof item.replaceId === 'string' && validExistingIds.has(item.replaceId.trim())
        ? item.replaceId.trim()
        : undefined;
    const importance = Math.max(1, Math.min(5, Math.round(Number(item.importance) || 3)));
    const confidence = Math.max(0.5, Math.min(1, Number(item.confidence) || 0.85));
    longTermFacts.push({
      action: replaceId && item.action === 'replace' ? 'replace' : 'upsert',
      ...(replaceId ? { replaceId } : {}),
      category: cat,
      subject,
      content,
      importance,
      confidence,
    });
  }

  const heuristic = extractLayeredMemoryHeuristic(input);
  const episodicSummary =
    episodicRaw?.shouldRecord !== false ? cleanText(episodicRaw?.summary, 600) : '';

  return {
    working: workingRaw
      ? {
          activeGoal: cleanText(workingRaw.activeGoal, 240) || heuristic.working?.activeGoal || '',
          activeEntities: Array.isArray(workingRaw.activeEntities)
            ? workingRaw.activeEntities.map((x: unknown) => cleanText(x, 60)).filter(Boolean).slice(0, 10)
            : heuristic.working?.activeEntities || [],
          scratchpad: Array.isArray(workingRaw.scratchpad)
            ? workingRaw.scratchpad.map((x: unknown) => cleanText(x, 180)).filter(Boolean).slice(0, 8)
            : heuristic.working?.scratchpad || [],
        }
      : heuristic.working,
    ...(episodicSummary
      ? {
          episodic: {
            summary: episodicSummary,
            topics: Array.isArray(episodicRaw?.topics)
              ? episodicRaw.topics.map((x: unknown) => cleanText(x, 50)).filter(Boolean).slice(0, 8)
              : [],
            outcome: cleanText(episodicRaw?.outcome, 240) || undefined,
            importance: Math.max(1, Math.min(5, Math.round(Number(episodicRaw?.importance) || 3))),
          },
        }
      : {}),
    longTermFacts,
    extractedBy: 'llm',
  };
}
