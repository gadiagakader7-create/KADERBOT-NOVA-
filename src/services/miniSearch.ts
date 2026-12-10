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
    const cleanQuery = typeof query === 'string' ? query.trim() : query;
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
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return records
      .slice(0, options.limit ?? records.length)
      .map(record => ({ record, score: 1, terms: [] }));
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
  const cleanQuery = query.trim();
  if (!cleanQuery) return records;
  return searchRecordsWithScores(records, cleanQuery, options).map(item => item.record);
}
