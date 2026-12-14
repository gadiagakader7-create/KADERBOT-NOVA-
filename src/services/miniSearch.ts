import MiniSearch, { type Query, type SearchOptions } from 'minisearch';

export interface SearchRecord {
  id: string;
  title: string;
  text: string;
  [key: string]: unknown;
}

export interface SearchRecordsOptions {
  fields?: string[];
  storeFields?: string[];
  limit?: number;
  boost?: Record<string, number>;
  fuzzy?: SearchOptions['fuzzy'];
  prefix?: SearchOptions['prefix'];
  combineWith?: SearchOptions['combineWith'];
}

export interface ScoredSearchResult<T extends SearchRecord> {
  record: T;
  score: number;
  terms: string[];
}

export function normalizeSearchTerm(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .toLowerCase()
    .trim();
}

const FRENCH_SEARCH_STOP_WORDS = new Set([
  'a', 'à', 'au', 'aux', 'avec', 'ce', 'ceci', 'cela', 'cet', 'cette', 'comment',
  'dans', 'de', 'des', 'du', 'en', 'est', 'et', 'il', 'ils', 'je', 'la', 'le',
  'les', 'moi', 'mon', 'ne', 'nos', 'nous', 'on', 'ou', 'par', 'pour', 'que',
  'quel', 'quelle', 'quelles', 'quels', 'qui', 'quoi', 'se', 'son', 'sont',
  'sur', 'ta', 'te', 'tes', 'toi', 'ton', 'tu', 'un', 'une', 'vos', 'votre',
  'vous', 'y', 'c', 'est-ce', 'faire', 'donne', 'donner', 'explique', 'parle',
]);

/** Réduit une question naturelle à ses termes réellement discriminants. */
export function prepareSearchQuery(value: string): string {
  const terms = normalizeSearchTerm(value)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(term => term.length >= 2 && !FRENCH_SEARCH_STOP_WORDS.has(term));
  return Array.from(new Set(terms)).join(' ');
}

export function createMiniSearchIndex<T extends Record<string, any>>(
  records: T[],
  options: Omit<SearchRecordsOptions, 'limit'> = {}
): MiniSearch<T> {
  const fields = options.fields && options.fields.length > 0 ? options.fields : ['title', 'text'];
  const storeFields = options.storeFields && options.storeFields.length > 0 ? options.storeFields : fields;
  const boost = options.boost ?? { [fields[0]]: 3 };

  const index = new MiniSearch<T>({
    fields,
    storeFields,
    processTerm: term => {
      const normalized = normalizeSearchTerm(term);
      return normalized.length > 0 ? normalized : false;
    },
    searchOptions: {
      prefix: options.prefix ?? true,
      fuzzy: options.fuzzy ?? 0.2,
      combineWith: options.combineWith ?? 'OR',
      boost,
    },
  });

  if (records.length > 0) {
    index.addAll(records);
  }
  return index;
}

export class CachedMiniSearch<T extends Record<string, any>> {
  private index: MiniSearch<T> | null = null;
  private signature = '';
  private byId = new Map<string, T>();
  private readonly options: Omit<SearchRecordsOptions, 'limit'>;

  constructor(options: Omit<SearchRecordsOptions, 'limit'> = {}) {
    this.options = options;
  }

  getIndex(records: T[], signature: string): { index: MiniSearch<T>; byId: Map<string, T> } {
    if (this.index && this.signature === signature) {
      return { index: this.index, byId: this.byId };
    }

    const index = createMiniSearchIndex(records, this.options);
    const byId = new Map<string, T>();
    for (const record of records) {
      if (record && typeof record.id === 'string') {
        byId.set(record.id, record);
      }
    }

    this.index = index;
    this.signature = signature;
    this.byId = byId;
    return { index, byId };
  }

  searchWithScores(
    records: T[],
    signature: string,
    query: Query,
    overrides: SearchRecordsOptions & { limit?: number } = {}
  ): Array<{ record: T; score: number; terms: string[] }> {
    const cleanQuery = typeof query === 'string' ? prepareSearchQuery(query) : query;
    if (typeof cleanQuery === 'string' && !cleanQuery) return [];

    const { index, byId } = this.getIndex(records, signature);
    const fields = overrides.fields ?? this.options.fields ?? ['title', 'text'];
    const boost = overrides.boost ?? this.options.boost ?? { [fields[0]]: 3 };
    const limit = overrides.limit ?? records.length;

    return index
      .search(cleanQuery, {
        prefix: overrides.prefix ?? this.options.prefix ?? true,
        fuzzy: overrides.fuzzy ?? this.options.fuzzy ?? 0.2,
        combineWith: overrides.combineWith ?? this.options.combineWith ?? 'OR',
        boost,
      })
      .slice(0, limit)
      .map(result => {
        const record = byId.get(String(result.id));
        if (!record) return null;
        return {
          record,
          score: result.score,
          terms: result.terms,
        };
      })
      .filter((item): item is { record: T; score: number; terms: string[] } => Boolean(item));
  }
}

export function searchRecordsWithScores<T extends SearchRecord>(
  records: T[],
  query: string,
  options: SearchRecordsOptions = {}
): ScoredSearchResult<T>[] {
  if (!query.trim()) {
    return records
      .slice(0, options.limit ?? records.length)
      .map(record => ({ record, score: 1, terms: [] }));
  }
  const cleanQuery = prepareSearchQuery(query);
  if (!cleanQuery) {
    return [];
  }

  const fields = options.fields && options.fields.length > 0 ? options.fields : ['title', 'text'];
  const boost = options.boost ?? { [fields[0]]: 3 };
  const index = createMiniSearchIndex(records, { ...options, fields, boost });

  const byId = new Map(records.map(record => [record.id, record]));
  const limit = options.limit ?? records.length;
  return index
    .search(cleanQuery, {
      prefix: options.prefix ?? true,
      fuzzy: options.fuzzy ?? 0.2,
      combineWith: options.combineWith ?? 'OR',
      boost,
    })
    .slice(0, limit)
    .map(result => {
      const record = byId.get(String(result.id));
      if (!record) return null;
      return {
        record,
        score: result.score,
        terms: result.terms,
      };
    })
    .filter((item): item is ScoredSearchResult<T> => Boolean(item));
}

export function searchRecords<T extends SearchRecord>(
  records: T[],
  query: string,
  options: SearchRecordsOptions = {}
): T[] {
  if (!query.trim()) return records;
  const cleanQuery = prepareSearchQuery(query);
  if (!cleanQuery) return [];
  return searchRecordsWithScores(records, cleanQuery, options).map(item => item.record);
}
