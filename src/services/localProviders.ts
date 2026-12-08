import { listDocs } from './libraryService';
import { listNotes } from './personalMemory';
import MiniSearch from 'minisearch';
import type { LibraryDoc, PersonalNote } from '../types/kaderbot';
import type {
  KnowledgeProvider,
  KnowledgeSearchOptions,
  KnowledgeSnippet,
  LocalProviderBundle,
  MemoryProvider,
  MemorySearchOptions,
  MemorySnippet,
  ProviderHealth,
  SynthesizerProvider,
  SynthesisContext,
} from '../types/providers';

const DEFAULT_LIMIT = 5;
const DEFAULT_SNIPPET_CHARS = 800;

function now(): string {
  return new Date().toISOString();
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function queryTerms(query: string): string[] {
  return Array.from(new Set(
    normalize(query)
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(term => term.length >= 2)
  ));
}

function makeSnippet(text: string, query: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;

  const terms = queryTerms(query);
  const normalized = normalize(clean);
  const firstMatch = terms
    .map(term => normalized.indexOf(term))
    .filter(index => index >= 0)
    .sort((a, b) => a - b)[0];
  const start = Math.max(0, (firstMatch ?? 0) - Math.floor(maxChars / 3));
  const end = Math.min(clean.length, start + maxChars);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

function availableHealth(id: string): ProviderHealth {
  return {
    id,
    mode: 'local',
    availability: 'available',
    checkedAt: now(),
  };
}

export class LocalLibraryProvider implements KnowledgeProvider {
  readonly id = 'local-library';
  readonly mode = 'local' as const;
  private index: MiniSearch<LibraryDoc> | null = null;
  private indexSignature = '';

  private async getIndex(docs: LibraryDoc[]): Promise<MiniSearch<LibraryDoc>> {
    const signature = docs
      .map(doc => `${doc.id}:${doc.addedAt}:${doc.size}:${doc.text.length}`)
      .sort()
      .join('|');

    if (this.index && this.indexSignature === signature) {
      return this.index;
    }

    const index = new MiniSearch<LibraryDoc>({
      fields: ['name', 'text'],
      storeFields: ['name', 'text', 'type', 'addedAt', 'size'],
      processTerm: term => normalize(term),
      searchOptions: {
        prefix: true,
        fuzzy: 0.2,
        boost: { name: 3 },
      },
    });
    index.addAll(docs);
    this.index = index;
    this.indexSignature = signature;
    return index;
  }

  async health(): Promise<ProviderHealth> {
    try {
      await listDocs();
      return availableHealth(this.id);
    } catch (error) {
      return {
        id: this.id,
        mode: 'local',
        availability: 'unavailable',
        reason: error instanceof Error ? error.message : 'Librairie locale indisponible.',
        checkedAt: now(),
      };
    }
  }

  async search(query: string, options: KnowledgeSearchOptions = {}): Promise<KnowledgeSnippet[]> {
    if (!query.trim()) return [];
    const docs = await listDocs();
    const index = await this.getIndex(docs);
    const maxChars = options.maxSnippetChars ?? DEFAULT_SNIPPET_CHARS;
    const limit = options.limit ?? DEFAULT_LIMIT;

    return index.search(query, { prefix: true, fuzzy: 0.2 }).slice(0, limit).map(result => ({
      id: String(result.id),
      title: result.name,
      text: makeSnippet(result.text, query, maxChars),
      source: 'local_library',
      score: result.score,
      metadata: {
        type: result.type,
        addedAt: result.addedAt,
      },
    }));
  }
}

export class LocalMemoryProvider implements MemoryProvider {
  readonly id = 'local-memory';
  readonly mode = 'local' as const;
  private index: MiniSearch<PersonalNote> | null = null;
  private indexSignature = '';

  private async getIndex(notes: PersonalNote[]): Promise<MiniSearch<PersonalNote>> {
    const signature = notes
      .map(note => `${note.id}:${note.createdAt}:${note.title.length}:${note.body.length}`)
      .sort()
      .join('|');

    if (this.index && this.indexSignature === signature) {
      return this.index;
    }

    const index = new MiniSearch<PersonalNote>({
      fields: ['title', 'body'],
      storeFields: ['title', 'body', 'source', 'createdAt'],
      processTerm: term => normalize(term),
      searchOptions: {
        prefix: true,
        fuzzy: 0.2,
        boost: { title: 3 },
      },
    });
    index.addAll(notes);
    this.index = index;
    this.indexSignature = signature;
    return index;
  }

  async health(): Promise<ProviderHealth> {
    try {
      await listNotes();
      return availableHealth(this.id);
    } catch (error) {
      return {
        id: this.id,
        mode: 'local',
        availability: 'unavailable',
        reason: error instanceof Error ? error.message : 'Mémoire personnelle indisponible.',
        checkedAt: now(),
      };
    }
  }

  async search(query: string, options: MemorySearchOptions = {}): Promise<MemorySnippet[]> {
    if (!query.trim()) return [];
    const notes = await listNotes();
    const index = await this.getIndex(notes);
    const maxChars = options.maxSnippetChars ?? DEFAULT_SNIPPET_CHARS;
    const limit = options.limit ?? DEFAULT_LIMIT;

    return index.search(query, { prefix: true, fuzzy: 0.2 }).slice(0, limit).map(result => ({
      id: String(result.id),
      title: result.title,
      text: makeSnippet(result.body, query, maxChars),
      source: 'note',
      score: result.score,
      metadata: {
        sourceType: result.source,
        createdAt: result.createdAt,
      },
    }));
  }
}

/**
 * Fallback sans modèle. Il ne prétend pas raisonner : il transmet le contenu
 * préparé par le moteur tant qu'aucun Synthétiseur local n'est installé.
 */
export class PassthroughLocalSynthesizer implements SynthesizerProvider {
  readonly id = 'local-synthesizer-fallback';
  readonly mode = 'local' as const;

  async health(): Promise<ProviderHealth> {
    return {
      id: this.id,
      mode: 'local',
      availability: 'degraded',
      reason: 'Aucun modèle local installé ; le fallback transmet le texte sans reformulation.',
      checkedAt: now(),
    };
  }

  async rewrite(input: string, context: SynthesisContext): Promise<string> {
    const maxChars = context.maxOutputChars;
    return typeof maxChars === 'number' && maxChars > 0 ? input.slice(0, maxChars) : input;
  }
}

export function createLocalProviderBundle(): LocalProviderBundle {
  return {
    knowledge: new LocalLibraryProvider(),
    memory: new LocalMemoryProvider(),
    synthesizer: new PassthroughLocalSynthesizer(),
  };
}
