import type { AgentProgressEvent } from './agent';

export type ProviderMode = 'local' | 'cloud';
export type ProviderAvailability = 'available' | 'unavailable' | 'degraded';

export interface ProviderHealth {
  id: string;
  mode: ProviderMode;
  availability: ProviderAvailability;
  reason?: string;
  checkedAt: string;
}

export interface KnowledgeSnippet {
  id: string;
  title: string;
  text: string;
  source: string;
  score: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface MemorySnippet {
  id: string;
  title: string;
  text: string;
  source: 'personal_memory' | 'conversation' | 'note';
  score: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface KnowledgeSearchOptions {
  limit?: number;
  maxSnippetChars?: number;
  signal?: AbortSignal;
}

export interface MemorySearchOptions {
  limit?: number;
  maxSnippetChars?: number;
  signal?: AbortSignal;
}

export interface SynthesisContext {
  question?: string;
  knowledge: KnowledgeSnippet[];
  memory: MemorySnippet[];
  language?: string;
  maxOutputChars?: number;
}

export interface ProviderProgress {
  onProgress?: (event: AgentProgressEvent) => void;
}

/** Contrat commun d'une source documentaire locale ou distante. */
export interface KnowledgeProvider {
  readonly id: string;
  readonly mode: ProviderMode;
  health(): Promise<ProviderHealth>;
  search(query: string, options?: KnowledgeSearchOptions): Promise<KnowledgeSnippet[]>;
}

/** Contrat commun d'une mémoire utilisateur locale ou distante. */
export interface MemoryProvider {
  readonly id: string;
  readonly mode: ProviderMode;
  health(): Promise<ProviderHealth>;
  search(query: string, options?: MemorySearchOptions): Promise<MemorySnippet[]>;
}

/** Contrat commun du reformulateur local ou cloud. */
export interface SynthesizerProvider extends ProviderProgress {
  readonly id: string;
  readonly mode: ProviderMode;
  health(): Promise<ProviderHealth>;
  rewrite(input: string, context: SynthesisContext): Promise<string>;
}

export interface LocalProviderBundle {
  knowledge: KnowledgeProvider;
  memory: MemoryProvider;
  synthesizer: SynthesizerProvider;
}
