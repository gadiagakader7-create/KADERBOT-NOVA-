/**
 * Routeur d'intention rapide (CHAT vs AGENT)
 * Utilise openai/gpt-oss-20b sur Groq avec fallback transparent vers AGENT en cas de doute ou d'échec.
 */
export async function classifyIntentWithRouter(
  userPrompt: string,
  _history: Array<{ role: string; content: string }> = [],
  customGroqApiKey?: string
): Promise<'CHAT' | 'AGENT'> {
  const clean = userPrompt.trim().toLowerCase();
  // Si l'utilisateur demande de continuer ou poursuivre, c'est immédiatement une tâche AGENT
  if (['continue', 'continuer', 'poursuis', 'vas-y', 'go on', 'suite'].includes(clean)) {
    return 'AGENT';
  }

  // Détection directe des requêtes mémoire, préférences, notes, outils, patches et code
  if (
    clean.includes('mémoire') ||
    clean.includes('memoire') ||
    clean.includes('retiens') ||
    clean.includes('mémorise') ||
    clean.includes('memorise') ||
    clean.includes('rappelle') ||
    clean.includes('note') ||
    clean.includes('agenda') ||
    clean.includes('événement') ||
    clean.includes('evenement') ||
    clean.includes('fruits') ||
    clean.includes("j'aime") ||
    clean.includes('jaime') ||
    clean.includes('préfère') ||
    clean.includes('prefere') ||
    clean.includes('qui suis-je') ||
    clean.includes('de moi') ||
    clean.includes('sur moi') ||
    clean.includes('me concerne') ||
    clean.includes('me connais') ||
    clean.includes('sais-tu de moi') ||
    clean.includes('sais tu de moi') ||
    clean.includes('patch') ||
    clean.includes('self_modify') ||
    clean.includes('self-modify') ||
    clean.includes('code_workspace') ||
    clean.includes('execute_code') ||
    clean.includes('/workspace') ||
    clean.includes('src/') ||
    /\bsrc\b/.test(clean) ||
    clean.includes('code source') ||
    clean.includes('ton code') ||
    clean.includes('qui es-tu') ||
    clean.includes('qui es tu') ||
    clean.includes('tu es qui') ||
    clean.includes('ton nom') ||
    clean.includes('comment t\'appelles') ||
    clean.includes('comment tu t\'appelles') ||
    clean.includes('ton créateur') ||
    clean.includes('ton createur') ||
    clean.includes('qui t\'a créé') ||
    clean.includes('qui t\'a cree') ||
    clean.includes('qui ta cree') ||
    clean.includes('tes capacités') ||
    clean.includes('tes capacites') ||
    clean.includes('tes limites') ||
    clean.includes('ton rôle') ||
    clean.includes('ton role') ||
    clean.includes('présente-toi') ||
    clean.includes('presente-toi') ||
    clean.includes('presente toi') ||
    clean.includes('parle-moi de toi') ||
    clean.includes('parle moi de toi') ||
    clean.includes('xhybris') ||
    clean.includes('kaderbot') ||
    clean.includes('identité') ||
    clean.includes('identite') ||
    clean.includes('ta version') ||
    clean.includes('ton histoire') ||
    clean.includes('ta mission') ||
    clean.includes('ta personnalit') ||
    clean.includes('ton architecture') ||
    clean.includes('ta devise') ||
    clean.includes('ton surnom') ||
    clean.includes('tes règles') ||
    clean.includes('tes regles') ||
    clean.includes('tes valeurs') ||
    clean.includes('tes crédits') ||
    clean.includes('tes credits') ||
    clean.includes('update_identity') ||
    clean.includes('voix haute') ||
    clean.includes('en vocal') ||
    clean.includes('en audio') ||
    clean.includes('sortie audio') ||
    clean.includes('synthèse vocale') ||
    clean.includes('synthese vocale') ||
    clean.includes('parle-moi') ||
    clean.includes('parle moi') ||
    clean.includes('lis-moi') ||
    clean.includes('lis moi') ||
    clean.includes('prononce') ||
    clean.includes('speak_aloud') ||
    /\btts\b/.test(clean)
  ) {
    return 'AGENT';
  }

  const groqKey = (customGroqApiKey || process.env.GROQ_API_KEY || '').trim();
  if (!groqKey) {
    // Si pas de clé Groq, basculer par défaut sur AGENT pour préserver la cascade
    return 'AGENT';
  }

  try {
    const classificationPrompt = `Réponds uniquement CHAT ou AGENT.
AGENT si le message demande une information en mémoire ou personnelle (ex: "Quels fruits j'aime ?"), une recherche web, une actualité, d'apprendre/noter un fait, de générer/exécuter du code, ou de lire/modifier/patcher un fichier.
CHAT uniquement pour les salutations simples ("bonjour", "coucou") ou de la pure discussion informelle.

Message: "${userPrompt.replace(/"/g, '\\"')}"
Classification:`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        messages: [{ role: 'user', content: classificationPrompt }],
        max_tokens: 150,
        temperature: 0,
        reasoning_format: 'parsed',
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      console.warn(`[ROUTER AGENT] Classification HTTP ${response.status}, défaut = AGENT`);
      return 'AGENT';
    }

    const data: any = await response.json();
    const msgObj = data.choices?.[0]?.message;
    const content = (msgObj?.content || '').trim().toUpperCase();
    const reasoning = (msgObj?.reasoning || '').trim().toUpperCase();

    if (content.includes('CHAT') || (!content && reasoning.slice(-80).includes('CHAT'))) {
      return 'CHAT';
    }
    return 'AGENT';
  } catch (err: any) {
    console.warn(`[ROUTER AGENT] Erreur classification (${err.message}), défaut = AGENT`);
    return 'AGENT';
  }
}
