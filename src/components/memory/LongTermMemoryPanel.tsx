import React, { useState } from 'react';
import { Pencil, Pin, Save, Trash2 } from 'lucide-react';
import type { LongTermMemoryCategory, LongTermMemoryRecord } from '../../types/memory';
import { CATEGORY_LABELS, CATEGORY_STYLES, formatMemoryDate } from './memoryDisplay';

interface LongTermMemoryPanelProps {
  items: LongTermMemoryRecord[];
  isLoading: boolean;
  isAddOpen: boolean;
  onCloseAdd: () => void;
  categoryFilter: 'all' | LongTermMemoryCategory;
  onChangeCategoryFilter: (cat: 'all' | LongTermMemoryCategory) => void;
  onAdd: (payload: {
    category: LongTermMemoryCategory;
    subject: string;
    content: string;
    importance: number;
  }) => Promise<boolean>;
  onSaveEdit: (
    item: LongTermMemoryRecord,
    updates: {
      category: LongTermMemoryCategory;
      subject: string;
      content: string;
      importance: number;
    }
  ) => Promise<boolean>;
  onTogglePin: (item: LongTermMemoryRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export const LongTermMemoryPanel: React.FC<LongTermMemoryPanelProps> = ({
  items,
  isLoading,
  isAddOpen,
  onCloseAdd,
  categoryFilter,
  onChangeCategoryFilter,
  onAdd,
  onSaveEdit,
  onTogglePin,
  onDelete,
}) => {
  const [newCategory, setNewCategory] = useState<LongTermMemoryCategory>('profil');
  const [newSubject, setNewSubject] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newImportance, setNewImportance] = useState(4);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<LongTermMemoryCategory>('connaissance');
  const [editImportance, setEditImportance] = useState(3);

  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubject.trim() || !newContent.trim()) return;
    const ok = await onAdd({
      category: newCategory,
      subject: newSubject.trim(),
      content: newContent.trim(),
      importance: newImportance,
    });
    if (ok) {
      setNewSubject('');
      setNewContent('');
      setNewImportance(4);
      onCloseAdd();
    }
  };

  const handleSubmitEdit = async (item: LongTermMemoryRecord) => {
    if (!editSubject.trim() || !editContent.trim()) return;
    const ok = await onSaveEdit(item, {
      category: editCategory,
      subject: editSubject.trim(),
      content: editContent.trim(),
      importance: editImportance,
    });
    if (ok) {
      setEditingId(null);
    }
  };

  return (
    <>
      {isAddOpen && (
        <form
          onSubmit={handleSubmitAdd}
          className="p-4 rounded-2xl bg-[#090B10] border border-emerald-500/30 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={newCategory}
              onChange={e => setNewCategory(e.target.value as LongTermMemoryCategory)}
              className="px-3 py-2 rounded-xl bg-[#050508] border border-gray-800 text-xs text-gray-100"
            >
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newSubject}
              onChange={e => setNewSubject(e.target.value)}
              placeholder="Sujet (ex: Base de données)"
              required
              className="px-3 py-2 rounded-xl bg-[#050508] border border-gray-800 text-xs text-gray-100"
            />
            <select
              value={newImportance}
              onChange={e => setNewImportance(Number(e.target.value))}
              className="px-3 py-2 rounded-xl bg-[#050508] border border-gray-800 text-xs text-gray-100"
            >
              {[5, 4, 3, 2, 1].map(lvl => (
                <option key={lvl} value={lvl}>
                  Importance {lvl}/5
                </option>
              ))}
            </select>
          </div>
          <textarea
            value={newContent}
            onChange={e => setNewContent(e.target.value)}
            placeholder="Fait durable à retenir sur le long terme..."
            rows={2}
            required
            className="w-full px-3 py-2 rounded-xl bg-[#050508] border border-gray-800 text-xs text-gray-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onCloseAdd}
              className="px-3 py-1.5 rounded-xl bg-gray-900 border border-gray-800 text-xs text-gray-300"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
            >
              <Save className="w-3.5 h-3.5" />
              Enregistrer
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap gap-1.5">
        {(['all', 'profil', 'preference', 'projet', 'connaissance', 'regle', 'relation'] as const).map(
          cat => (
            <button
              key={cat}
              type="button"
              onClick={() => onChangeCategoryFilter(cat)}
              className={`px-2.5 py-1 rounded-lg text-[11px] border transition ${
                categoryFilter === cat
                  ? 'bg-emerald-600/25 border-emerald-500/50 text-emerald-200'
                  : 'bg-[#090B10] border-gray-800 text-gray-400 hover:text-gray-200'
              }`}
            >
              {cat === 'all' ? 'Toutes catégories' : CATEGORY_LABELS[cat]}
            </button>
          )
        )}
      </div>

      <div className="space-y-2.5">
        {isLoading && items.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-500">Chargement…</div>
        ) : items.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#090B10] border border-gray-800/80 text-center text-xs text-gray-400">
            Aucun souvenir long terme pour ce filtre. XHYBRIS Nova apprend automatiquement au fil des échanges ou via le bouton « Ajouter ».
          </div>
        ) : (
          items.map(item => {
            const isEditing = editingId === item.id;
            return (
              <div
                key={item.id}
                className="p-3.5 rounded-2xl bg-[#090B10] border border-gray-800/90 space-y-2"
              >
                {isEditing ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={editCategory}
                        onChange={e => setEditCategory(e.target.value as LongTermMemoryCategory)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#050508] border border-gray-800 text-xs text-gray-100"
                      >
                        {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={editSubject}
                        onChange={e => setEditSubject(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#050508] border border-gray-800 text-xs text-gray-100"
                      />
                      <select
                        value={editImportance}
                        onChange={e => setEditImportance(Number(e.target.value))}
                        className="px-2.5 py-1.5 rounded-lg bg-[#050508] border border-gray-800 text-xs text-gray-100"
                      >
                        {[5, 4, 3, 2, 1].map(lvl => (
                          <option key={lvl} value={lvl}>
                            Importance {lvl}/5
                          </option>
                        ))}
                      </select>
                    </div>
                    <textarea
                      value={editContent}
                      onChange={e => setEditContent(e.target.value)}
                      rows={2}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#050508] border border-gray-800 text-xs text-gray-100"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2.5 py-1 rounded-lg bg-gray-900 text-xs text-gray-300"
                      >
                        Annuler
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSubmitEdit(item)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-xs text-white"
                      >
                        Sauvegarder
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] border ${
                              CATEGORY_STYLES[item.category] || CATEGORY_STYLES.connaissance
                            }`}
                          >
                            {CATEGORY_LABELS[item.category] || item.category}
                          </span>
                          <span className="text-xs font-bold text-white">{item.subject}</span>
                          <span className="text-[10px] text-gray-400">
                            Imp. {item.importance}/5 · {item.reinforcements}×
                          </span>
                          <span className="text-[10px] text-gray-500">
                            {item.source} · {item.syncStatus || 'synced'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void onTogglePin(item)}
                          className={`p-1.5 rounded-lg border transition ${
                            item.pinned
                              ? 'bg-amber-950/50 border-amber-500/40 text-amber-300'
                              : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                          }`}
                          title={item.pinned ? 'Désépingler' : 'Épingler'}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id);
                            setEditSubject(item.subject);
                            setEditContent(item.content);
                            setEditCategory(item.category);
                            setEditImportance(item.importance);
                          }}
                          className="p-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-800 text-gray-400 hover:text-white transition"
                          title="Modifier"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDelete(item.id)}
                          className="p-1.5 rounded-lg bg-gray-900 hover:bg-red-950/60 border border-gray-800 text-gray-400 hover:text-red-300 transition"
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-gray-200 leading-relaxed">{item.content}</p>
                    <div className="text-[10px] text-gray-500">
                      Mis à jour : {formatMemoryDate(item.updatedAt)} · Confiance : {Math.round(item.confidence * 100)}%
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );
};
