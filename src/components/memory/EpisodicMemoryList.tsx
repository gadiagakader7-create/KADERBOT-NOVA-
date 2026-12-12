import React from 'react';
import { ArrowUpRight, Pin, Trash2 } from 'lucide-react';
import type { EpisodicMemoryRecord } from '../../types/memory';
import { formatMemoryDate } from './memoryDisplay';

interface EpisodicMemoryListProps {
  items: EpisodicMemoryRecord[];
  isLoading: boolean;
  onPromote: (ep: EpisodicMemoryRecord) => Promise<void>;
  onTogglePin: (ep: EpisodicMemoryRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export const EpisodicMemoryList: React.FC<EpisodicMemoryListProps> = ({
  items,
  isLoading,
  onPromote,
  onTogglePin,
  onDelete,
}) => (
  <div className="space-y-2.5">
    {isLoading && items.length === 0 ? (
      <div className="p-8 text-center text-xs text-gray-500">Chargement…</div>
    ) : items.length === 0 ? (
      <div className="p-8 rounded-2xl bg-[#090B10] border border-gray-800/80 text-center text-xs text-gray-400">
        Aucun épisode enregistré. Chaque échange substantiel génère un souvenir daté.
      </div>
    ) : (
      items.map(ep => (
        <div
          key={ep.id}
          className="p-3.5 rounded-2xl bg-[#090B10] border border-gray-800/90 space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-violet-300 truncate">
                  {ep.threadTitle || 'Épisode de discussion'}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-900 border border-gray-800 text-gray-400">
                  Imp. {ep.importance}/5
                </span>
                {ep.syncStatus && (
                  <span className="text-[10px] text-gray-500">{ep.syncStatus}</span>
                )}
              </div>
              <div className="text-[10px] text-gray-500 mt-0.5">
                {formatMemoryDate(ep.occurredAt)} · {ep.messageCount} message(s)
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void onPromote(ep)}
                className="p-1.5 rounded-lg bg-emerald-950/40 hover:bg-emerald-900/50 border border-emerald-500/30 text-emerald-300 transition"
                title="Promouvoir vers la mémoire long terme"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void onTogglePin(ep)}
                className={`p-1.5 rounded-lg border transition ${
                  ep.pinned
                    ? 'bg-amber-950/50 border-amber-500/40 text-amber-300'
                    : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                }`}
                title={ep.pinned ? 'Désépingler' : 'Épingler'}
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void onDelete(ep.id)}
                className="p-1.5 rounded-lg bg-gray-900 hover:bg-red-950/60 border border-gray-800 text-gray-400 hover:text-red-300 transition"
                title="Supprimer cet épisode"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <p className="text-xs text-gray-200 leading-relaxed">{ep.summary}</p>
          {ep.outcome && (
            <p className="text-[11px] text-emerald-300/90">
              Résultat : {ep.outcome}
            </p>
          )}
          {ep.topics.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {ep.topics.map(topic => (
                <span
                  key={topic}
                  className="px-2 py-0.5 rounded-md bg-violet-950/40 border border-violet-500/20 text-[10px] text-violet-200"
                >
                  #{topic}
                </span>
              ))}
            </div>
          )}
        </div>
      ))
    )}
  </div>
);
