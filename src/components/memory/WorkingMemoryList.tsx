import React from 'react';
import { Trash2 } from 'lucide-react';
import type { WorkingMemoryRecord } from '../../types/memory';
import { formatMemoryDate } from './memoryDisplay';

interface WorkingMemoryListProps {
  items: WorkingMemoryRecord[];
  isLoading: boolean;
  onDelete: (id: string) => Promise<void>;
}

export const WorkingMemoryList: React.FC<WorkingMemoryListProps> = ({
  items,
  isLoading,
  onDelete,
}) => (
  <div className="space-y-2.5">
    {isLoading && items.length === 0 ? (
      <div className="p-8 text-center text-xs text-gray-500">Chargement…</div>
    ) : items.length === 0 ? (
      <div className="p-8 rounded-2xl bg-[#090B10] border border-gray-800/80 text-center text-xs text-gray-400">
        Aucune mémoire de travail active. Elle se remplit automatiquement dès qu’une discussion démarre.
      </div>
    ) : (
      items.map(item => (
        <div
          key={item.id}
          className="p-3.5 rounded-2xl bg-[#090B10] border border-gray-800/90 space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-cyan-300">
                {item.activeGoal || '(Objectif en attente)'}
              </div>
              <div className="text-[10px] text-gray-500 mt-0.5">
                Fil : {item.threadId} · {item.recentTurnsCount} message(s) · {formatMemoryDate(item.updatedAt)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onDelete(item.id)}
              className="p-1.5 rounded-lg bg-gray-900 hover:bg-red-950/60 border border-gray-800 text-gray-400 hover:text-red-300 transition"
              title="Effacer cette mémoire de travail"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
          {item.activeEntities.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {item.activeEntities.map(ent => (
                <span
                  key={ent}
                  className="px-2 py-0.5 rounded-md bg-cyan-950/40 border border-cyan-500/20 text-[10px] text-cyan-200"
                >
                  {ent}
                </span>
              ))}
            </div>
          )}
          {item.scratchpad.length > 0 && (
            <ul className="text-[11px] text-gray-300 space-y-0.5 list-disc list-inside">
              {item.scratchpad.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          )}
        </div>
      ))
    )}
  </div>
);
