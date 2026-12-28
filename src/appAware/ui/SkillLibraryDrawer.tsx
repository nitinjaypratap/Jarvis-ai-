import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AppContextEntry } from '../automation/types';
import {
  formatSkillStepPreview,
  type SkillCard,
  type SkillSafetyLevel,
} from '../skills/skillSchema';
import type { SkillFormatHint, SkillLibraryStore } from '../skills/skillStore';

export interface SkillLibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  activeApp: AppContextEntry;
  skillStore: SkillLibraryStore;
  skillsVersion: number;
  onSkillsChanged: () => void;
}

function getSafetyBadgeClasses(level: SkillSafetyLevel): string {
  switch (level) {
    case 'SAFE':
      return 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300';
    case 'CONFIRM':
      return 'border-amber-400/40 bg-amber-500/10 text-amber-300';
    case 'BLOCKED':
      return 'border-rose-400/45 bg-rose-500/12 text-rose-300';
  }
}

export function SkillLibraryDrawer({
  open,
  onClose,
  activeApp,
  skillStore,
  skillsVersion,
  onSkillsChanged,
}: SkillLibraryDrawerProps) {
  const [filterScope, setFilterScope] = useState<'active' | 'all'>('active');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [formatHint, setFormatHint] = useState<SkillFormatHint>('AUTO');
  const [importErrors, setImportErrors] = useState<readonly string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visibleSkills = useMemo<SkillCard[]>(() => {
    void skillsVersion;
    if (filterScope === 'all') {
      return skillStore.listSkills();
    }
    return skillStore.listSkills().filter((card) => {
      if (card.appId === activeApp.appId) return true;
      if (
        activeApp.packageName &&
        (card.packageName === activeApp.packageName || card.appId === activeApp.packageName)
      ) {
        return true;
      }
      return false;
    });
  }, [activeApp.appId, activeApp.packageName, filterScope, skillStore, skillsVersion]);

  const totalCount = useMemo(() => {
    void skillsVersion;
    return skillStore.listSkills().length;
  }, [skillStore, skillsVersion]);

  if (!open) return null;

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleEnabled = (card: SkillCard) => {
    skillStore.toggleSkill(card.id, !card.enabled);
    setNotice(`${card.displayName} ${card.enabled ? 'disabled' : 'enabled'}.`);
    onSkillsChanged();
  };

  const handleDelete = (card: SkillCard) => {
    if (skillStore.deleteSkill(card.id)) {
      setNotice(`Deleted "${card.displayName}".`);
      onSkillsChanged();
    }
  };

  const handleExportJson = (card: SkillCard) => {
    const json = skillStore.exportSkillJson(card.id);
    if (!json) return;

    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${card.id}.skill.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setNotice(`Exported ${card.id}.skill.json.`);
    } catch {
      setNotice(`Unable to download JSON for ${card.displayName}.`);
    }
  };

  const handleCopyJson = async (card: SkillCard) => {
    const json = skillStore.exportSkillJson(card.id);
    if (!json) return;
    try {
      await navigator.clipboard.writeText(json);
      setNotice(`Copied JSON for "${card.displayName}".`);
    } catch {
      setImportText(json);
      setFormatHint('JSON');
      setImportOpen(true);
      setNotice(`Clipboard unavailable — loaded "${card.displayName}" JSON into editor.`);
    }
  };

  const handleImportSubmit = () => {
    setImportErrors([]);
    setNotice(null);
    const result = skillStore.importSkillText(importText, formatHint);
    if (!result.ok) {
      setImportErrors(result.errors);
      return;
    }
    setNotice(`Imported "${result.card.displayName}" (${result.card.sourceFormat}).`);
    setImportText('');
    setImportErrors([]);
    setImportOpen(false);
    setExpandedIds((prev) => ({ ...prev, [result.card.id]: true }));
    onSkillsChanged();
  };

  const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const content = await file.text();
      const lowerName = file.name.toLowerCase();
      const inferredHint: SkillFormatHint = lowerName.endsWith('.json')
        ? 'JSON'
        : lowerName.endsWith('.md') || lowerName.endsWith('.markdown')
          ? 'MARKDOWN'
          : 'AUTO';
      setFormatHint(inferredHint);
      setImportText(content);
      setImportErrors([]);
      setImportOpen(true);
      setNotice(`Loaded "${file.name}" — review and tap Import Skill.`);
    } catch {
      setImportErrors([`Could not read file "${file.name}".`]);
    }
  };

  return (
    <div
      data-testid="skill-library-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="JARVIS Skill Card Library"
    >
      <button
        type="button"
        aria-label="Close skill library backdrop"
        onClick={onClose}
        className="flex-1 cursor-pointer"
      />

      <aside className="w-full max-w-md h-full bg-[#050c1d] border-l border-cyan-500/30 flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="shrink-0 px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">Skill Library</h2>
              <p className="text-[10px] font-mono text-slate-400 truncate">
                Dynamic JSON / Markdown cards (Phase 02 dry-run)
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="skill-drawer-close-btn"
            onClick={onClose}
            aria-label="Close skill library"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Filter & Import Toolbar */}
        <div className="shrink-0 px-4 py-2.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
          <div className="inline-flex rounded-lg bg-slate-900 border border-slate-700/80 p-0.5">
            <button
              type="button"
              data-testid="skill-filter-active"
              onClick={() => setFilterScope('active')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                filterScope === 'active'
                  ? 'bg-cyan-400 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {activeApp.label}
            </button>
            <button
              type="button"
              data-testid="skill-filter-all"
              onClick={() => setFilterScope('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                filterScope === 'all'
                  ? 'bg-cyan-400 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              All ({totalCount})
            </button>
          </div>

          <button
            type="button"
            data-testid="skill-import-toggle-btn"
            onClick={() => {
              setImportOpen((v) => !v);
              setImportErrors([]);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {notice && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-400/35 text-[11px] text-emerald-200">
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{notice}</span>
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="text-emerald-300/80 hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Import Panel */}
          {importOpen && (
            <div
              data-testid="skill-import-panel"
              className="rounded-xl border border-cyan-500/35 bg-slate-950/90 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-cyan-200">
                  Import JSON or Markdown Skill Card
                </span>
                <select
                  aria-label="Skill format hint"
                  value={formatHint}
                  onChange={(e) => setFormatHint(e.target.value as SkillFormatHint)}
                  className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-[10px] font-mono text-slate-200"
                >
                  <option value="AUTO">Auto</option>
                  <option value="JSON">JSON</option>
                  <option value="MARKDOWN">Markdown</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.md,.markdown,.txt,application/json,text/markdown"
                  onChange={(e) => void handleFileSelected(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:border-cyan-400/50 text-[11px] text-slate-200 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                  <span>Choose .json / .md file</span>
                </button>
              </div>

              <textarea
                data-testid="skill-import-textarea"
                rows={7}
                value={importText}
                onChange={(e) => {
                  setImportText(e.target.value);
                  if (importErrors.length > 0) setImportErrors([]);
                }}
                placeholder={`Paste JSON or Markdown skill card...\n\n# My App Skill\n- appId: com.whatsapp\n- version: 1.0.0\n\n## Status Check\n- triggers: check status, unread count\n- route: SKILL_DOC\n- safety: SAFE\n- step: SCREEN_CHECK | Status tab`}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none p-2.5 text-[11px] font-mono text-slate-100 placeholder:text-slate-500"
              />

              {importErrors.length > 0 && (
                <div
                  role="alert"
                  data-testid="skill-import-errors"
                  className="rounded-lg border border-rose-400/45 bg-rose-500/12 p-2.5 space-y-1"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-300">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Validation failed</span>
                  </div>
                  <ul className="list-disc list-inside text-[11px] text-rose-200 space-y-0.5">
                    {importErrors.map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setImportOpen(false);
                    setImportErrors([]);
                  }}
                  className="px-3 py-1.5 rounded-lg text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="skill-import-submit-btn"
                  onClick={handleImportSubmit}
                  className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer"
                >
                  Import Skill
                </button>
              </div>
            </div>
          )}

          {/* Skill Card List */}
          {visibleSkills.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 text-center space-y-2">
              <p className="text-xs font-medium text-slate-300">
                No Skill Cards bound to {activeApp.label}.
              </p>
              <p className="text-[11px] text-slate-500">
                Switch to All ({totalCount}) to inspect starter skills or import a custom .json / .md card.
              </p>
            </div>
          ) : (
            visibleSkills.map((card) => {
              const expanded = Boolean(expandedIds[card.id]);
              return (
                <article
                  key={card.id}
                  data-testid={`skill-card-${card.id}`}
                  className={`rounded-xl border transition-colors ${
                    card.enabled
                      ? 'border-cyan-500/30 bg-slate-900/75'
                      : 'border-slate-800 bg-slate-950/60 opacity-75'
                  }`}
                >
                  <div className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleExpand(card.id)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-white truncate">
                            {card.displayName}
                          </span>
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">
                            v{card.version}
                          </span>
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-400/25 text-cyan-200">
                            {card.sourceFormat}
                          </span>
                          {card.isStarter && (
                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-600/60 text-slate-300">
                              STARTER
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                          {card.packageName || card.appId} · {card.actions.length} action
                          {card.actions.length === 1 ? '' : 's'}
                        </p>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={card.enabled}
                          data-testid={`skill-toggle-${card.id}`}
                          onClick={() => handleToggleEnabled(card)}
                          className={`px-2 py-1 rounded-full text-[10px] font-mono border cursor-pointer transition-colors ${
                            card.enabled
                              ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-700 bg-slate-900 text-slate-400'
                          }`}
                        >
                          {card.enabled ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleExpand(card.id)}
                          aria-label={expanded ? 'Collapse skill card' : 'Expand skill card'}
                          className="p-1 rounded-md text-slate-400 hover:text-white cursor-pointer"
                        >
                          {expanded ? (
                            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="pt-2 border-t border-slate-800/90 space-y-2">
                        {card.actions.map((action) => (
                          <div
                            key={action.id}
                            className="rounded-lg bg-slate-950/80 border border-slate-800 p-2.5 space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="text-[11px] font-semibold text-slate-100">
                                {action.name}
                              </span>
                              <div className="flex items-center gap-1">
                                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded border border-sky-400/35 bg-sky-500/10 text-sky-300">
                                  {action.routeHint}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded border ${getSafetyBadgeClasses(
                                    action.safetyLevel,
                                  )}`}
                                >
                                  {action.safetyLevel === 'SAFE' ? (
                                    <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" />
                                  ) : action.safetyLevel === 'CONFIRM' ? (
                                    <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
                                  ) : (
                                    <ShieldAlert className="w-2.5 h-2.5" aria-hidden="true" />
                                  )}
                                  {action.safetyLevel}
                                </span>
                              </div>
                            </div>

                            <p className="text-[10px] text-slate-400">{action.description}</p>
                            <p className="text-[10px] font-mono text-slate-500">
                              Triggers: {action.triggers.join(', ')}
                            </p>

                            <ul className="space-y-0.5 pt-1">
                              {action.steps.map((step, idx) => (
                                <li
                                  key={idx}
                                  className="text-[10px] font-mono text-cyan-200/85 leading-snug"
                                >
                                  {idx + 1}. {formatSkillStepPreview(step)}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleExportJson(card)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-slate-900 hover:border-cyan-400/40 text-[10px] text-slate-200 cursor-pointer"
                            >
                              <Download className="w-3 h-3" aria-hidden="true" />
                              <span>Export JSON</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCopyJson(card)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-slate-900 hover:border-cyan-400/40 text-[10px] text-slate-200 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>Copy</span>
                            </button>
                          </div>

                          {!card.isStarter && (
                            <button
                              type="button"
                              data-testid={`skill-delete-${card.id}`}
                              onClick={() => handleDelete(card)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-400/35 bg-rose-500/10 hover:bg-rose-500/20 text-[10px] text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
