import { useMemo, useState } from 'react';
import { ArrowUpRight, Database, Plus, Trash2 } from 'lucide-react';
import type { MemoryCategory, MemoryEntry, MemoryLayer } from '../types/jarvis';
import { buildAiContextMemoryDigest } from '../utils/jarvisV2Engine';

interface MemoryCenterViewProps {
  memories: MemoryEntry[];
  onAddMemory: (input: { layer: MemoryLayer; category: MemoryCategory; key: string; value: string }) => void;
  onPromoteToLongTerm: (id: string) => void;
  onDeleteMemory: (id: string) => void;
}

const LAYERS: Array<{ id: MemoryLayer; title: string; subtitle: string }> = [
  {
    id: 'short_term',
    title: 'Short Term Memory',
    subtitle: 'Active session signals, recent entities, and transient shortcuts (latest 12)',
  },
  {
    id: 'long_term',
    title: 'Long Term Memory',
    subtitle: 'Durable user facts: favorite browser, contacts, songs, and recurring workflows',
  },
  {
    id: 'ai_context',
    title: 'AI Context Memory',
    subtitle: 'Compressed prompt directives injected directly into JARVIS reasoning brains',
  },
];

const CATEGORIES: Array<{ id: MemoryCategory; label: string }> = [
  { id: 'preference', label: 'Preference' },
  { id: 'contact', label: 'Contact Role' },
  { id: 'frequent_command', label: 'Frequent Command' },
  { id: 'favorite_song', label: 'Favorite Song / Playlist' },
  { id: 'workflow', label: 'Workflow' },
  { id: 'shortcut', label: 'Custom Shortcut' },
  { id: 'context', label: 'AI Context Directive' },
];

export function MemoryCenterView({
  memories,
  onAddMemory,
  onPromoteToLongTerm,
  onDeleteMemory,
}: MemoryCenterViewProps) {
  const [activeLayer, setActiveLayer] = useState<MemoryLayer>('long_term');
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [keyInput, setKeyInput] = useState('');
  const [valueInput, setValueInput] = useState('');

  const layerEntries = useMemo(
    () => memories.filter((m) => m.layer === activeLayer),
    [memories, activeLayer],
  );
  const digest = useMemo(() => buildAiContextMemoryDigest(memories, 8), [memories]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim() || !valueInput.trim()) return;
    onAddMemory({
      layer: activeLayer,
      category,
      key: keyInput.trim(),
      value: valueInput.trim(),
    });
    setKeyInput('');
    setValueInput('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100">3-Layer Memory System</h1>
        <p className="text-sm text-slate-400">
          Store preferences, contacts, frequent commands, favorite songs, workflows, and custom shortcuts across Short Term, Long Term, and AI Context layers.
        </p>
      </div>

      {/* Layer Selector Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4" role="tablist" aria-label="Memory layers">
        {LAYERS.map((layer) => {
          const count = memories.filter((m) => m.layer === layer.id).length;
          const active = activeLayer === layer.id;
          return (
            <button
              key={layer.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveLayer(layer.id)}
              className={`p-4 text-left rounded-xl border transition-colors cursor-pointer ${
                active
                  ? 'glass-panel border-sky-400/50 bg-sky-500/10'
                  : 'glass-panel-muted hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-100">{layer.title}</span>
                <span className="font-mono text-xs text-sky-300 tabular-nums">{count}</span>
              </div>
              <p className="text-xs text-slate-400 mt-1">{layer.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Add Memory Form */}
      <section className="glass-panel rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-sky-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-100">
            Store Entry in {LAYERS.find((l) => l.id === activeLayer)?.title}
          </h2>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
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
          <div className="md:col-span-3">
            <label htmlFor="memory-key-input" className="sr-only">
              Memory key
            </label>
            <input
              id="memory-key-input"
              type="text"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder='Key (e.g., "Rahul")'
              className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="memory-value-input" className="sr-only">
              Memory value
            </label>
            <input
              id="memory-value-input"
              type="text"
              value={valueInput}
              onChange={(e) => setValueInput(e.target.value)}
              placeholder='Value (e.g., "My engineering manager")'
              className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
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
      </section>

      {/* Memory Entries + Live AI Context Digest */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 glass-panel rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              {LAYERS.find((l) => l.id === activeLayer)?.title} Entries
            </h2>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {layerEntries.length} stored
            </span>
          </div>

          {layerEntries.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">
              No entries in this memory layer yet. Say &ldquo;Jarvis remember my favorite browser is Chrome&rdquo; or add one above.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800/80">
              {layerEntries.map((entry) => (
                <li
                  key={entry.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-sm font-semibold text-slate-100">{entry.key}</span>
                      <span className="text-sky-300 capitalize">
                        · {entry.category.replace('_', ' ')}
                      </span>
                      <span className="text-slate-400 font-mono tabular-nums">
                        · {entry.usageCount}x used
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 break-words">{entry.value}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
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
                    <button
                      type="button"
                      onClick={() => onDeleteMemory(entry.id)}
                      aria-label={`Delete memory ${entry.key}`}
                      className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-4 glass-panel rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Active AI Context Digest</h2>
          <p className="text-xs text-slate-400">
            Top-ranked memory tokens automatically passed to the AI Brain Center:
          </p>
          <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800 text-xs font-mono text-sky-200 leading-relaxed break-words">
            {digest}
          </div>
        </section>
      </div>
    </div>
  );
}
