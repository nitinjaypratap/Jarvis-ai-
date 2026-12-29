import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Database,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { MemoryCategory, MemoryEntry, MemoryLayer } from '../types/jarvis';
import {
  buildAiContextMemoryDigest,
  containsSensitiveMemoryContent,
  DEFAULT_MEMORY_LAYER_SETTINGS,
  isMemoryLayerEnabled,
  type MemoryLayerSettings,
} from '../utils/jarvisV2Engine';
import { VoiceDictationButton } from './VoiceDictationButton';

interface MemoryCenterViewProps {
  memories: MemoryEntry[];
  layerSettings?: MemoryLayerSettings;
  onToggleLayer?: (layer: MemoryLayer, enabled: boolean) => void;
  onClearLayer?: (layer: MemoryLayer) => void;
  onAddMemory: (input: { layer: MemoryLayer; category: MemoryCategory; key: string; value: string }) => void;
  onEditMemory?: (id: string, patch: { key: string; value: string; category: MemoryCategory }) => void;
  onPromoteToLongTerm: (id: string) => void;
  onDeleteMemory: (id: string) => void;
  onClearAllMemories?: () => void;
}

const LAYERS: Array<{ id: MemoryLayer; title: string; subtitle: string }> = [
  {
    id: 'short_term',
    title: 'Short-Term Memory',
    subtitle: 'Tracks recent session signals and immediate actions.',
  },
  {
    id: 'long_term',
    title: 'Long-Term Memory',
    subtitle: 'Stores saved user preferences, habits, and recurring commands.',
  },
  {
    id: 'ai_context',
    title: 'AI Context',
    subtitle: 'Injects relevant recent conversation history into active responses.',
  },
];

const CATEGORIES: Array<{ id: MemoryCategory; label: string }> = [
  { id: 'preference', label: 'User Preferences' },
  { id: 'important_info', label: 'Important Information' },
  { id: 'favorite_apps', label: 'Favorite Apps' },
  { id: 'custom_commands', label: 'Custom Commands' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'notes', label: 'Notes' },
  { id: 'conversation_summaries', label: 'Conversation Summaries' },
  { id: 'contact', label: 'Contact Role' },
  { id: 'favorite_song', label: 'Favorite Song / Playlist' },
  { id: 'workflow', label: 'Workflow' },
];

export function MemoryCenterView({
  memories,
  layerSettings = DEFAULT_MEMORY_LAYER_SETTINGS,
  onToggleLayer,
  onClearLayer,
  onAddMemory,
  onEditMemory,
  onPromoteToLongTerm,
  onDeleteMemory,
  onClearAllMemories,
}: MemoryCenterViewProps) {
  const [activeLayer, setActiveLayer] = useState<MemoryLayer>('long_term');
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [valueInput, setValueInput] = useState('');
  const [sensitiveWarning, setSensitiveWarning] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editKey, setEditKey] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('preference');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmClearLayer, setConfirmClearLayer] = useState<MemoryLayer | null>(null);

  const layerEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return memories.filter((m) => {
      if (m.layer !== activeLayer) return false;
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        m.key.toLowerCase().includes(q) ||
        m.value.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });
  }, [memories, activeLayer, categoryFilter, searchQuery]);

  const digest = useMemo(
    () => buildAiContextMemoryDigest(memories, 8, layerSettings),
    [memories, layerSettings],
  );
  const activeLayerEnabled = isMemoryLayerEnabled(activeLayer, layerSettings);

  const handleSubmit = (e: React.FormEvent, allowSensitiveOverride = false) => {
    e.preventDefault();
    const k = keyInput.trim();
    const v = valueInput.trim();
    if (!k || !v) return;

    const check = containsSensitiveMemoryContent(k, v);
    if (check.sensitive && !allowSensitiveOverride) {
      setSensitiveWarning(
        check.reason || 'Sensitive information detected. Confirm explicitly if you want JARVIS to store it.',
      );
      return;
    }

    onAddMemory({ layer: activeLayer, category, key: k, value: v });
    setKeyInput('');
    setValueInput('');
    setSensitiveWarning(null);
  };

  const startEdit = (entry: MemoryEntry) => {
    setEditingId(entry.id);
    setEditKey(entry.key);
    setEditValue(entry.value);
    setEditCategory(entry.category);
  };

  const commitEdit = (id: string) => {
    if (!editKey.trim() || !editValue.trim() || !onEditMemory) return;
    onEditMemory(id, {
      key: editKey.trim(),
      value: editValue.trim(),
      category: editCategory,
    });
    setEditingId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Personal Memory System</h1>
          <p className="text-sm text-slate-400">
            Manage preferences, favorite apps, important info, custom commands, tasks, notes, and conversation summaries locally.
          </p>
        </div>

        {onClearAllMemories && memories.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            {confirmClearAll ? (
              <>
                <span className="text-xs text-rose-300">Erase all {memories.length} memories?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearAllMemories();
                    setConfirmClearAll(false);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg cursor-pointer"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Clear All Memory
              </button>
            )}
          </div>
        )}
      </div>

      {/* Three-Layer Memory Settings Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4" aria-label="Three-Layer Memory settings">
        {LAYERS.map((layer) => {
          const count = memories.filter((m) => m.layer === layer.id).length;
          const active = activeLayer === layer.id;
          const enabled = isMemoryLayerEnabled(layer.id, layerSettings);
          const confirmingClear = confirmClearLayer === layer.id;
          return (
            <div
              key={layer.id}
              data-testid={`memory-layer-card-${layer.id}`}
              className={`p-4 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                active
                  ? 'glass-panel border-sky-400/55 bg-sky-500/10'
                  : 'glass-panel-muted hover:border-slate-700'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-slate-100">{layer.title}</h2>
                    <span className="font-mono text-[11px] text-sky-300 tabular-nums">
                      {count} {count === 1 ? 'item' : 'items'} · {enabled ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  {onToggleLayer && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Toggle ${layer.title}`}
                      data-testid={`memory-layer-toggle-${layer.id}`}
                      onClick={() => onToggleLayer(layer.id, !enabled)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer shrink-0 transition-colors ${
                        enabled
                          ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      {enabled ? 'ON' : 'OFF'}
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{layer.subtitle}</p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setActiveLayer(layer.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border ${
                    active
                      ? 'bg-sky-400 text-slate-950 border-sky-300'
                      : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:border-sky-400/40'
                  }`}
                >
                  {active ? 'Viewing' : 'View'}
                </button>

                {onClearLayer && count > 0 && (
                  confirmingClear ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`memory-layer-confirm-clear-${layer.id}`}
                        onClick={() => {
                          onClearLayer(layer.id);
                          setConfirmClearLayer(null);
                        }}
                        className="px-2 py-1 rounded-md text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-500 cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearLayer(null)}
                        className="px-2 py-1 rounded-md text-[11px] text-slate-300 bg-slate-800 hover:bg-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid={`memory-layer-clear-${layer.id}`}
                      onClick={() => setConfirmClearLayer(layer.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      Clear
                    </button>
                  )
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Memory Form */}
      <section className="glass-panel rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-100">
              Save Memory Entry in {LAYERS.find((l) => l.id === activeLayer)?.title}
            </h2>
          </div>
          {!activeLayerEnabled && (
            <span className="text-[11px] font-medium text-amber-300 bg-amber-500/10 border border-amber-400/35 px-2.5 py-1 rounded-lg">
              This layer is currently paused — turn it ON to resume recording &amp; injection.
            </span>
          )}
        </div>

        <form onSubmit={(e) => handleSubmit(e, false)} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label htmlFor="memory-category-select" className="sr-only">
              Category
            </label>
            <select
              id="memory-category-select"
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryCategory)}
              className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3 flex items-center gap-1.5">
            <label htmlFor="memory-key-input" className="sr-only">
              Memory key
            </label>
            <input
              id="memory-key-input"
              type="text"
              value={keyInput}
              onChange={(e) => {
                setKeyInput(e.target.value);
                setSensitiveWarning(null);
              }}
              placeholder='Key (e.g., "Favorite browser")'
              className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
            <VoiceDictationButton
              value={keyInput}
              onChangeValue={(next) => {
                setKeyInput(next);
                setSensitiveWarning(null);
              }}
              size="xs"
              label="Dictate memory key"
            />
          </div>
          <div className="md:col-span-4 flex items-center gap-1.5">
            <label htmlFor="memory-value-input" className="sr-only">
              Memory value
            </label>
            <input
              id="memory-value-input"
              type="text"
              value={valueInput}
              onChange={(e) => {
                setValueInput(e.target.value);
                setSensitiveWarning(null);
              }}
              placeholder='Value (e.g., "Chrome")'
              className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
            <VoiceDictationButton
              value={valueInput}
              onChangeValue={(next) => {
                setValueInput(next);
                setSensitiveWarning(null);
              }}
              size="xs"
              label="Dictate memory value"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={!keyInput.trim() || !valueInput.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Save
            </button>
          </div>
        </form>

        {sensitiveWarning && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" aria-hidden="true" />
              {sensitiveWarning}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={(e) => handleSubmit(e, true)}
                className="px-3 py-1.5 font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-md cursor-pointer"
              >
                Save Anyway
              </button>
              <button
                type="button"
                onClick={() => setSensitiveWarning(null)}
                className="px-3 py-1.5 text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-md cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Memory Entries + Live AI Context Digest */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 glass-panel rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-100">
              {LAYERS.find((l) => l.id === activeLayer)?.title} ({layerEntries.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search memory..."
                    aria-label="Search memory"
                    className="pl-8 pr-3 py-1.5 text-xs text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
                <VoiceDictationButton value={searchQuery} onChangeValue={setSearchQuery} size="xs" label="Search memory by voice" />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as MemoryCategory | 'all')}
                aria-label="Filter memory by category"
                className="px-2.5 py-1.5 text-xs text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                <option value="all">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {layerEntries.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">
              No matching entries. Say &ldquo;Jarvis yaad rakhna mera favorite browser Chrome hai&rdquo; or add one above.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800/80">
              {layerEntries.map((entry) => {
                const isEditing = editingId === entry.id;
                return (
                  <li
                    key={entry.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    {isEditing ? (
                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <select
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                          className="sm:col-span-3 px-2 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-md"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <div className="sm:col-span-3 flex items-center gap-1">
                          <input
                            type="text"
                            value={editKey}
                            onChange={(e) => setEditKey(e.target.value)}
                            aria-label="Edit memory key"
                            className="flex-1 min-w-0 px-2 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-md"
                          />
                          <VoiceDictationButton value={editKey} onChangeValue={setEditKey} size="xs" label="Dictate memory key" />
                        </div>
                        <div className="sm:col-span-4 flex items-center gap-1">
                          <input
                            type="text"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            aria-label="Edit memory value"
                            className="flex-1 min-w-0 px-2 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-md"
                          />
                          <VoiceDictationButton value={editValue} onChangeValue={setEditValue} size="xs" label="Dictate memory value" />
                        </div>
                        <div className="sm:col-span-2 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => commitEdit(entry.id)}
                            aria-label="Save edited memory"
                            className="p-1.5 text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 rounded-md cursor-pointer"
                          >
                            <Check className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel editing memory"
                            className="p-1.5 text-slate-400 hover:text-white rounded-md cursor-pointer"
                          >
                            <X className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-sm font-semibold text-slate-100">{entry.key}</span>
                            <span className="text-sky-300 capitalize">
                              · {entry.category.replace(/_/g, ' ')}
                            </span>
                            <span className="text-slate-400 font-mono tabular-nums">
                              · {entry.usageCount}x used
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 break-words">{entry.value}</p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {entry.layer === 'short_term' && (
                            <button
                              type="button"
                              onClick={() => onPromoteToLongTerm(entry.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-md cursor-pointer"
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                              Promote
                            </button>
                          )}
                          {onEditMemory && (
                            <button
                              type="button"
                              onClick={() => startEdit(entry)}
                              aria-label={`Edit memory ${entry.key}`}
                              className="p-1.5 text-slate-400 hover:text-sky-300 rounded-md hover:bg-slate-800 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteMemory(entry.id)}
                            aria-label={`Delete memory ${entry.key}`}
                            className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="lg:col-span-4 glass-panel rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Active AI Context Digest</h2>
          <p className="text-xs text-slate-400">
            Top-ranked memory entries injected into JARVIS AI context automatically (no secrets saved without permission):
          </p>
          <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800 text-xs font-mono text-sky-200 leading-relaxed break-words">
            {digest}
          </div>
        </section>
      </div>
    </div>
  );
}
