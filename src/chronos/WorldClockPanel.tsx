import { useEffect, useMemo, useState } from 'react';
import { Moon, Plus, Search, Sun, Trash2, X } from 'lucide-react';
import { getWorldCitySnapshot } from './chronosLogic';
import { soundEngine } from './soundEngine';
import { WORLD_CITY_DIRECTORY, type SuiteThemeDef, type WorldClockCity } from './types';

interface WorldClockPanelProps {
  theme: SuiteThemeDef;
  cities: WorldClockCity[];
  onAddCity: (city: WorldClockCity) => void;
  onRemoveCity: (id: string) => void;
}

export function WorldClockPanel({
  theme,
  cities,
  onAddCity,
  onRemoveCity,
}: WorldClockPanelProps) {
  const [now, setNow] = useState(() => new Date());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const available = useMemo(() => {
    const ids = new Set(cities.map((c) => c.id));
    const q = query.trim().toLowerCase();
    return WORLD_CITY_DIRECTORY.filter((entry) => {
      if (ids.has(entry.id)) return false;
      if (!q) return true;
      return (
        entry.city.toLowerCase().includes(q) ||
        entry.region.toLowerCase().includes(q) ||
        entry.timeZone.toLowerCase().includes(q)
      );
    });
  }, [cities, query]);

  return (
    <div className="cq-panel-enter space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">World Clock</h2>
          <p className="text-xs text-slate-400">
            {cities.length} active global {cities.length === 1 ? 'zone' : 'zones'} synced live
          </p>
        </div>
        <button
          type="button"
          data-testid="world-add-city-btn"
          onClick={() => {
            soundEngine.playClick();
            setPickerOpen((o) => !o);
          }}
          className="cq-accent-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer"
        >
          {pickerOpen ? <X className="w-3.5 h-3.5" aria-hidden="true" /> : <Plus className="w-3.5 h-3.5" aria-hidden="true" />}
          <span>{pickerOpen ? 'Close Picker' : 'Add City'}</span>
        </button>
      </div>

      {pickerOpen && (
        <div className="cq-glass-accent cq-panel-enter rounded-2xl p-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              data-testid="world-city-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search city, country, or timezone..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950/75 border border-slate-700/70 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
            />
          </div>
          {available.length === 0 ? (
            <p className="text-xs text-slate-400 py-3 text-center">No matching cities available to add.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
              {available.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playToggle(true);
                    onAddCity(item);
                    setQuery('');
                  }}
                  className="text-left px-3 py-2.5 rounded-xl bg-slate-900/70 hover:bg-slate-800/90 border border-slate-800 hover:border-slate-600 transition-colors cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-100 truncate">{item.city}</p>
                    <p className="text-[11px] text-slate-400 truncate">{item.timeZone}</p>
                  </div>
                  <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: theme.hex }} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {cities.length === 0 ? (
        <div className="cq-glass rounded-2xl p-8 text-center text-sm text-slate-400">
          No cities pinned. Click &ldquo;Add City&rdquo; to track global timezones.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {cities.map((entry) => {
            const snap = getWorldCitySnapshot(now, entry.timeZone);
            return (
              <article
                key={entry.id}
                data-testid={`world-city-card-${entry.id}`}
                className="cq-glass rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-slate-500/40 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-slate-100 truncate">{entry.city}</h3>
                    <p className="text-[11px] text-slate-400 truncate">{entry.timeZone}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                        snap.isDaytime ? 'text-amber-300' : 'text-indigo-300'
                      }`}
                    >
                      {snap.isDaytime ? (
                        <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {snap.isDaytime ? 'Day' : 'Night'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playToggle(false);
                        onRemoveCity(entry.id);
                      }}
                      aria-label={`Remove ${entry.city}`}
                      className="p-1.5 text-slate-500 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline gap-2">
                    <span
                      className="font-mono tabular-nums text-3xl sm:text-4xl font-bold text-slate-50"
                      style={{ textShadow: `0 0 18px rgba(${theme.rgb}, 0.28)` }}
                    >
                      {snap.time}
                    </span>
                    <span className="text-xs font-mono font-semibold" style={{ color: theme.hex }}>
                      {snap.period}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                    <span>{snap.dateLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{snap.offsetShort}</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
