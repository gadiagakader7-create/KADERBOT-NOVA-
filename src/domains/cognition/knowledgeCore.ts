import { getDefaultLocalProviderBundle } from './localProviders';
import type { KnowledgeSnippet, LocalProviderBundle, MemorySnippet } from '../../types/providers';

export interface LocalSearchResult {
  knowledge: KnowledgeSnippet[];
  memory: MemorySnippet[];
}

/**
 * Point d'entrée de la recherche documentaire et mémoire en mode Local.
 * Les fournisseurs Cloud conservent leur propre recherche et génération API.
 */
export async function rechercherFournisseursLocaux(
  question: string,
  options: { limit?: number; providers?: LocalProviderBundle } = {}
): Promise<LocalSearchResult> {
  if (!question.trim()) return { knowledge: [], memory: [] };

  const providers = options.providers || getDefaultLocalProviderBundle();
  const limit = options.limit ?? 5;
  const [knowledgeResult, memoryResult] = await Promise.allSettled([
    providers.knowledge.search(question, { limit }),
    providers.memory.search(question, { limit }),
  ]);

  return {
    knowledge: knowledgeResult.status === 'fulfilled' ? knowledgeResult.value : [],
    memory: memoryResult.status === 'fulfilled' ? memoryResult.value : [],
  };
}

export function formaterResultatsLocaux(result: LocalSearchResult): string {
  const sections: string[] = [];

  if (result.knowledge.length > 0) {
    sections.push(
      `**Librairie locale**\n${result.knowledge
        .map(item => `**${item.title}**\n${item.text}`)
        .join('\n\n')}`
    );
  }

  if (result.memory.length > 0) {
    sections.push(
      `**Mémoire personnelle**\n${result.memory
        .map(item => `**${item.title}**\n${item.text}`)
        .join('\n\n')}`
    );
  }

  return sections.length > 0
    ? `J’ai trouvé ces éléments dans mes ressources locales :\n\n${sections.join('\n\n')}`
    : '';
}
