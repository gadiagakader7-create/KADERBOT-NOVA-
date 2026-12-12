import type { LongTermMemoryCategory } from '../../types/memory';

export const CATEGORY_LABELS: Record<LongTermMemoryCategory, string> = {
  profil: 'Profil',
  preference: 'Préférence',
  projet: 'Projet',
  connaissance: 'Connaissance',
  regle: 'Règle',
  relation: 'Relation',
};

export const CATEGORY_STYLES: Record<LongTermMemoryCategory, string> = {
  profil: 'bg-emerald-950/60 border-emerald-500/30 text-emerald-300',
  preference: 'bg-cyan-950/60 border-cyan-500/30 text-cyan-300',
  projet: 'bg-violet-950/60 border-violet-500/30 text-violet-300',
  connaissance: 'bg-sky-950/60 border-sky-500/30 text-sky-300',
  regle: 'bg-amber-950/60 border-amber-500/30 text-amber-300',
  relation: 'bg-pink-950/60 border-pink-500/30 text-pink-300',
};

export function mergeLayerItems<T extends { id: string; updatedAt: string }>(
  localItems: T[],
  remoteItems: T[]
): T[] {
  const map = new Map<string, T>();
  for (const r of remoteItems) map.set(r.id, r);
  for (const l of localItems) {
    const r = map.get(l.id);
    if (!r) {
      map.set(l.id, l);
      continue;
    }
    if (Date.parse(l.updatedAt || '') > Date.parse(r.updatedAt || '')) {
      map.set(l.id, l);
    }
  }
  return Array.from(map.values());
}

export function formatMemoryDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
