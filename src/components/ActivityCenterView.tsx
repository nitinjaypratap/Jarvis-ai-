import { useMemo, useState } from 'react';
import { Activity, Trash2 } from 'lucide-react';
import type { ActivityLogEntry } from '../types/jarvis';
import { type ActivityFilter, filterActivityEntries } from '../utils/jarvisV2Engine';

interface ActivityCenterViewProps {
  activities: ActivityLogEntry[];
  onClearActivities: () => void;
}

const FILTERS: Array<{ id: ActivityFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'system', label: 'System' },
  { id: 'voice', label: 'Voice' },
  { id: 'automation', label: 'Automation' },
];

export function ActivityCenterView({
  activities,
  onClearActivities,
}: ActivityCenterViewProps) {
  const [filter, setFilter] = useState<ActivityFilter>('all');

  const filtered = useMemo(
    () => filterActivityEntries(activities, filter),
    [activities, filter],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Activity Center</h1>
          <p className="text-sm text-slate-400">
            Chronological audit stream of voice actions, system controls, alarms, connectivity, and automation runs.
          </p>
        </div>
        {activities.length > 0 && (
          <button
            type="button"
            onClick={onClearActivities}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 rounded-lg self-start sm:self-auto cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Clear Log
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div
        role="tablist"
        aria-label="Activity log filters"
        className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-900/90 border border-slate-800 rounded-lg"
      >
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === f.id
                ? 'bg-sky-400 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <section className="glass-panel rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-100">Execution History</h2>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {filtered.length === 0 ? (
          <p className="text-sm text-slate-400 py-8 text-center">
            No activity entries match this filter.
          </p>
        ) : (
          <ul className="divide-y divide-slate-800/80">
            {filtered.map((item) => (
              <li
                key={item.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-baseline gap-3 min-w-0">
                  <span className="font-mono text-xs font-semibold text-sky-300 tabular-nums shrink-0">
                    {item.timeLabel}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100">{item.title}</p>
                    <p className="text-xs text-slate-400 break-words">{item.detail}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs shrink-0">
                  <span className="text-slate-400 capitalize">{item.category}</span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span
                    className={`capitalize font-medium ${
                      item.status === 'error'
                        ? 'text-rose-300'
                        : item.status === 'warning'
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
