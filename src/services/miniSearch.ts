import MiniSearch from 'minisearch';

export interface SearchRecord {
  id: string;
  title: string;
  text: string;
  [key: string]: unknown;
}

export function normalizeSearchTerm(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function searchRecords<T extends SearchRecord>(
  records: T[],
  query: string,
  options: { fields?: string[]; limit?: number } = {}
): T[] {
  const cleanQuery = query.trim();
  if (!cleanQuery) return records;

  const fields = options.fields || ['title', 'text'];
  const index = new MiniSearch<T>({
    fields,
    storeFields: fields,
    processTerm: term => normalizeSearchTerm(term),
    searchOptions: {
      prefix: true,
      fuzzy: 0.2,
      boost: { title: 3 },
    },
  });
  index.addAll(records);

  const byId = new Map(records.map(record => [record.id, record]));
  const limit = options.limit ?? records.length;
  return index
    .search(cleanQuery, { prefix: true, fuzzy: 0.2 })
    .slice(0, limit)
    .map(result => byId.get(String(result.id)))
    .filter((record): record is T => Boolean(record));
}
