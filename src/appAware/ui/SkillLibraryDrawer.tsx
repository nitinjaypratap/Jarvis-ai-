import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  KeyRound,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AppContextEntry } from '../automation/types';
import {
  clearSkillAiKey,
  getDefaultModelForProvider,
  loadSkillAiConfig,
  saveSkillAiConfig,
  type SkillAiConfig,
  type SkillAiProvider,
} from '../skills/skillAiClient';
import {
  buildTemplateSkillCard,
  convertDocToSkillCard,
  enforceSafetyDefaults,
  extractReadableTextFromPdfBytes,
  generateSkillFromApp,
  type SafetyUpgradeNote,
} from '../skills/skillGenerator';
import {
  formatSkillStepPreview,
  parseJsonSkillCard,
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

type DrawerTab = 'library' | 'import' | 'ai_generate';
type AiSourceMode = 'describe' | 'doc';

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
  const [activeTab, setActiveTab] = useState<DrawerTab>('library');
  const [filterScope, setFilterScope] = useState<'active' | 'all'>('active');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [importText, setImportText] = useState('');
  const [formatHint, setFormatHint] = useState<SkillFormatHint>('AUTO');
  const [importErrors, setImportErrors] = useState<readonly string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Phase 04 BYOK AI Generate state
  const [aiConfig, setAiConfig] = useState<SkillAiConfig>(() => loadSkillAiConfig());
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [aiSourceMode, setAiSourceMode] = useState<AiSourceMode>('describe');
  const [genAppId, setGenAppId] = useState<string>(
    activeApp.packageName || (activeApp.appId !== 'general' ? activeApp.appId : ''),
  );
  const [genDisplayName, setGenDisplayName] = useState<string>(
    activeApp.appId !== 'general' ? activeApp.label : '',
  );
  const [genPackageName, setGenPackageName] = useState<string>(activeApp.packageName || '');
  const [genDescription, setGenDescription] = useState('');
  const [genDocText, setGenDocText] = useState('');
  const [genDocName, setGenDocName] = useState('');
  const [genLoading, setGenLoading] = useState(false);
  const [genErrors, setGenErrors] = useState<readonly string[]>([]);
  const [previewCard, setPreviewCard] = useState<SkillCard | null>(null);
  const [previewJson, setPreviewJson] = useState('');
  const [previewShowJson, setPreviewShowJson] = useState(false);
  const [safetyUpgrades, setSafetyUpgrades] = useState<readonly SafetyUpgradeNote[]>([]);
  const docFileInputRef = useRef<HTMLInputElement | null>(null);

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
      setActiveTab('import');
      setNotice(`Clipboard unavailable — loaded "${card.displayName}" JSON into Import tab.`);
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
    setActiveTab('library');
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
      setNotice(`Loaded "${file.name}" — review and tap Import Skill.`);
    } catch {
      setImportErrors([`Could not read file "${file.name}".`]);
    }
  };

  // Phase 04 handlers
  const handleSaveAiConfig = () => {
    saveSkillAiConfig(aiConfig);
    setNotice(`Saved BYOK AI settings (${aiConfig.provider}).`);
    setAiSettingsOpen(false);
  };

  const handleClearAiKey = () => {
    const cleared = clearSkillAiKey();
    setAiConfig(cleared);
    setNotice('API key cleared from localStorage.');
  };

  const handleDocFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setGenErrors([]);
    setGenDocName(file.name);

    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.pdf')) {
        const buffer = await file.arrayBuffer();
        const extracted = extractReadableTextFromPdfBytes(new Uint8Array(buffer));
        if (!extracted.ok) {
          setGenErrors([extracted.error]);
          return;
        }
        setGenDocText(extracted.text);
        setNotice(`Extracted text from "${file.name}". Review and tap Generate Draft.`);
      } else {
        const text = await file.text();
        if (!text.trim()) {
          setGenErrors([`File "${file.name}" is empty.`]);
          return;
        }
        setGenDocText(text);
        setNotice(`Loaded "${file.name}" (${text.trim().length} chars).`);
      }

      if (!genDisplayName.trim()) {
        const inferred = file.name.replace(/\.(pdf|md|markdown|txt)$/i, '').replace(/[_-]+/g, ' ').trim();
        if (inferred) setGenDisplayName(inferred);
      }
    } catch {
      setGenErrors([`Could not read file "${file.name}". Try pasting the guide text below.`]);
    }
  };

  const applyDraftPreview = (card: SkillCard, upgrades: readonly SafetyUpgradeNote[]) => {
    setPreviewCard(card);
    setPreviewJson(JSON.stringify(card, null, 2));
    setSafetyUpgrades(upgrades);
    setPreviewShowJson(false);
    setGenErrors([]);
  };

  const handleUseOfflineTemplate = () => {
    const appId = genAppId.trim() || activeApp.packageName || 'com.example.custom';
    const displayName = genDisplayName.trim() || (activeApp.appId !== 'general' ? activeApp.label : 'Custom App');
    const pkg = genPackageName.trim() || (appId.includes('.') ? appId : null);
    const rawTemplate = buildTemplateSkillCard({ appId, displayName, packageName: pkg });
    const enforced = enforceSafetyDefaults(rawTemplate);
    applyDraftPreview(enforced.card, enforced.upgrades);
    setNotice(`Generated offline template for "${displayName}" — preview before saving.`);
  };

  const handleGenerateDraft = async () => {
    setGenErrors([]);
    setNotice(null);
    setGenLoading(true);
    try {
      const targetAppId = genAppId.trim() || genPackageName.trim();
      const targetPkg = genPackageName.trim() || (targetAppId.includes('.') ? targetAppId : null);

      const res =
        aiSourceMode === 'describe'
          ? await generateSkillFromApp(
              {
                appId: targetAppId,
                displayName: genDisplayName,
                packageName: targetPkg,
                description: genDescription,
              },
              aiConfig,
            )
          : await convertDocToSkillCard(
              {
                appId: targetAppId,
                displayName: genDisplayName,
                packageName: targetPkg,
                sourceText: genDocText,
                sourceName: genDocName || undefined,
              },
              aiConfig,
            );

      if (!res.ok) {
        setGenErrors(res.errors);
        return;
      }

      applyDraftPreview(res.card, res.safetyUpgrades);
      setNotice(
        res.safetyUpgrades.length > 0
          ? `Draft ready — ${res.safetyUpgrades.length} safety rule(s) auto-upgraded.`
          : 'Draft ready — review actions and tap Save to Library.',
      );
    } finally {
      setGenLoading(false);
    }
  };

  const handleSavePreviewToLibrary = () => {
    setGenErrors([]);
    const parsed = parseJsonSkillCard(previewJson);
    if (!parsed.ok) {
      setGenErrors(parsed.errors);
      return;
    }
    // Always re-run deterministic safety post-processor even after manual JSON edits
    const enforced = enforceSafetyDefaults(parsed.card);
    const saved = skillStore.upsertSkill({
      ...enforced.card,
      isStarter: false,
      updatedAt: Date.now(),
    });
    if (!saved.ok) {
      setGenErrors(saved.errors);
      return;
    }
    setNotice(
      enforced.upgrades.length > 0
        ? `Saved "${saved.card.displayName}" (${enforced.upgrades.length} safety upgrade(s) applied).`
        : `Saved "${saved.card.displayName}" to Skill Library.`,
    );
    setPreviewCard(null);
    setPreviewJson('');
    setSafetyUpgrades([]);
    setActiveTab('library');
    setFilterScope('all');
    setExpandedIds((prev) => ({ ...prev, [saved.card.id]: true }));
    onSkillsChanged();
  };

  const hasSavedKey = aiConfig.apiKey.trim().length > 0;

  const drawerNode = (
    <div
      data-testid="skill-library-drawer"
      className="fixed inset-0 z-50 w-full max-w-[100vw] h-[100dvh] flex justify-end bg-slate-950/75 backdrop-blur-sm overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="JARVIS Skill Card Library"
    >
      <button
        type="button"
        aria-label="Close skill library backdrop"
        onClick={onClose}
        className="flex-1 min-w-0 cursor-pointer"
      />

      <aside className="jarvis-drawer bg-[#050c1d] border-l border-cyan-500/30 flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="shrink-0 px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">Skill Library</h2>
              <p className="text-[10px] font-mono text-slate-400 truncate">
                JSON / Markdown / BYOK AI generator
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

        {/* Phase 04 Drawer Tabs: Library | Import | AI Generate */}
        <div className="shrink-0 px-4 pt-2.5 pb-2 border-b border-slate-800/80">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-900 border border-slate-700/80 p-0.5">
            {(
              [
                { id: 'library', label: 'Library' },
                { id: 'import', label: 'Import' },
                { id: 'ai_generate', label: 'AI Generate' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`skill-tab-${tab.id}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setImportErrors([]);
                  setGenErrors([]);
                }}
                className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                  activeTab === tab.id
                    ? 'bg-cyan-400 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tab.id === 'ai_generate' && <Sparkles className="w-3 h-3" aria-hidden="true" />}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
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

          {/* TAB 1: LIBRARY */}
          {activeTab === 'library' && (
            <>
              <div className="flex items-center justify-between gap-2">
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
              </div>

              {visibleSkills.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 text-center space-y-2">
                  <p className="text-xs font-medium text-slate-300">
                    No Skill Cards bound to {activeApp.label}.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Switch to All ({totalCount}), import a .json / .md card, or use AI Generate.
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

                                <p className="text-[10px] text-slate-400 break-words">{action.description}</p>
                                <p className="text-[10px] font-mono text-slate-500 break-words">
                                  Triggers: {action.triggers.join(', ')}
                                </p>

                                <ul className="space-y-0.5 pt-1 max-w-full overflow-x-auto">
                                  {action.steps.map((step, idx) => (
                                    <li
                                      key={idx}
                                      className="text-[10px] font-mono text-cyan-200/85 leading-snug break-words"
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
            </>
          )}

          {/* TAB 2: IMPORT */}
          {activeTab === 'import' && (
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
                rows={9}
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
                    setImportText('');
                    setImportErrors([]);
                  }}
                  className="px-3 py-1.5 rounded-lg text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Clear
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

          {/* TAB 3: AI GENERATE (PHASE 04 BYOK) */}
          {activeTab === 'ai_generate' && (
            <div data-testid="skill-ai-panel" className="space-y-3">
              {/* Collapsible BYOK Provider Settings */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/85 overflow-hidden">
                <button
                  type="button"
                  data-testid="skill-ai-settings-toggle"
                  onClick={() => setAiSettingsOpen((v) => !v)}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-900/70 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-200 min-w-0">
                    <KeyRound className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
                    <span className="truncate">AI Provider Settings (BYOK)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                        hasSavedKey
                          ? 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                      }`}
                    >
                      {hasSavedKey ? 'Key saved' : 'No key'}
                    </span>
                    {aiSettingsOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    )}
                  </span>
                </button>

                {aiSettingsOpen && (
                  <div className="px-3 pb-3 pt-1 border-t border-slate-800/80 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-[10px] font-mono text-slate-400">Provider</span>
                        <select
                          aria-label="AI provider"
                          value={aiConfig.provider}
                          onChange={(e) => {
                            const nextProvider = e.target.value as SkillAiProvider;
                            setAiConfig((prev) => ({
                              ...prev,
                              provider: nextProvider,
                              model: getDefaultModelForProvider(nextProvider),
                            }));
                          }}
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-[11px] text-slate-100"
                        >
                          <option value="gemini">Gemini</option>
                          <option value="openai_compatible">OpenAI-Compatible</option>
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="text-[10px] font-mono text-slate-400">Model</span>
                        <input
                          type="text"
                          value={aiConfig.model}
                          onChange={(e) => setAiConfig((prev) => ({ ...prev, model: e.target.value }))}
                          placeholder={getDefaultModelForProvider(aiConfig.provider)}
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-[11px] font-mono text-slate-100"
                        />
                      </label>
                    </div>

                    {aiConfig.provider === 'openai_compatible' && (
                      <label className="block space-y-1">
                        <span className="text-[10px] font-mono text-slate-400">
                          Base URL (e.g., https://openrouter.ai/api/v1 or Ollama)
                        </span>
                        <input
                          type="url"
                          value={aiConfig.baseUrl ?? ''}
                          onChange={(e) =>
                            setAiConfig((prev) => ({ ...prev, baseUrl: e.target.value }))
                          }
                          placeholder="https://api.openai.com/v1"
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-[11px] font-mono text-slate-100"
                        />
                      </label>
                    )}

                    <label className="block space-y-1">
                      <span className="text-[10px] font-mono text-slate-400">
                        API Key (stored strictly in localStorage)
                      </span>
                      <input
                        type="password"
                        value={aiConfig.apiKey}
                        onChange={(e) => setAiConfig((prev) => ({ ...prev, apiKey: e.target.value }))}
                        placeholder="Paste your own API key..."
                        autoComplete="off"
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-[11px] font-mono text-slate-100"
                      />
                    </label>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        data-testid="skill-ai-clear-key-btn"
                        onClick={handleClearAiKey}
                        className="px-2.5 py-1 rounded-lg border border-rose-400/35 bg-rose-500/10 hover:bg-rose-500/20 text-[10px] font-medium text-rose-300 cursor-pointer"
                      >
                        Clear Key
                      </button>
                      <button
                        type="button"
                        data-testid="skill-ai-save-config-btn"
                        onClick={handleSaveAiConfig}
                        className="px-3 py-1 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-[10px] font-semibold cursor-pointer"
                      >
                        Save Settings
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Input Mode Toggle */}
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-900 border border-slate-700/80 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setAiSourceMode('describe');
                    setGenErrors([]);
                  }}
                  className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                    aiSourceMode === 'describe'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  <span>Describe App</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAiSourceMode('doc');
                    setGenErrors([]);
                  }}
                  className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                    aiSourceMode === 'doc'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <FileText className="w-3 h-3" aria-hidden="true" />
                  <span>From Doc / PDF</span>
                </button>
              </div>

              {/* App Metadata Fields */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] font-mono text-slate-400">Display Name *</span>
                    <input
                      type="text"
                      value={genDisplayName}
                      onChange={(e) => setGenDisplayName(e.target.value)}
                      placeholder="e.g., Spotify"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] font-mono text-slate-400">App ID *</span>
                    <input
                      type="text"
                      value={genAppId}
                      onChange={(e) => setGenAppId(e.target.value)}
                      placeholder="com.spotify.music"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] font-mono text-slate-100"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] font-mono text-slate-400">
                    Package Name (optional)
                  </span>
                  <input
                    type="text"
                    value={genPackageName}
                    onChange={(e) => setGenPackageName(e.target.value)}
                    placeholder="Defaults to App ID if dotted"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] font-mono text-slate-100"
                  />
                </label>

                {aiSourceMode === 'describe' ? (
                  <label className="block space-y-1">
                    <span className="text-[10px] font-mono text-slate-400">
                      Describe actions to generate *
                    </span>
                    <textarea
                      rows={4}
                      value={genDescription}
                      onChange={(e) => setGenDescription(e.target.value)}
                      placeholder="Example: Spotify — play/pause music, search songs, skip track, add song to playlist, delete playlist"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none p-2.5 text-[11px] text-slate-100 placeholder:text-slate-500"
                    />
                  </label>
                ) : (
                  <div className="space-y-2">
                    <input
                      ref={docFileInputRef}
                      type="file"
                      accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown"
                      onChange={(e) => void handleDocFileSelected(e)}
                      className="hidden"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => docFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:border-cyan-400/50 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                        <span>Choose .pdf / .txt / .md</span>
                      </button>
                      {genDocName && (
                        <span className="text-[10px] font-mono text-cyan-300 truncate">
                          {genDocName}
                        </span>
                      )}
                    </div>
                    <textarea
                      rows={5}
                      value={genDocText}
                      onChange={(e) => setGenDocText(e.target.value)}
                      placeholder="Extracted text appears here, or paste your app guide instructions directly (scanned PDFs require pasting text)..."
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none p-2.5 text-[11px] font-mono text-slate-100 placeholder:text-slate-500"
                    />
                  </div>
                )}

                {genErrors.length > 0 && (
                  <div
                    role="alert"
                    data-testid="skill-ai-errors"
                    className="rounded-lg border border-rose-400/45 bg-rose-500/12 p-2.5 space-y-1"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-300">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Unable to generate Skill Card</span>
                    </div>
                    <ul className="list-disc list-inside text-[11px] text-rose-200 space-y-0.5">
                      {genErrors.map((err, idx) => (
                        <li key={idx}>{err}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="skill-ai-offline-template-btn"
                    onClick={handleUseOfflineTemplate}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:border-cyan-400/45 text-[11px] text-slate-200 cursor-pointer"
                  >
                    Use Offline Template
                  </button>

                  <button
                    type="button"
                    data-testid="skill-ai-generate-btn"
                    disabled={genLoading}
                    onClick={() => void handleGenerateDraft()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-[11px] font-semibold cursor-pointer"
                  >
                    {genLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{genLoading ? 'Generating...' : 'Generate Draft'}</span>
                  </button>
                </div>
              </div>

              {/* Preview-Before-Save Panel (never auto-saves AI output silently) */}
              {previewCard && (
                <div
                  data-testid="skill-ai-preview-panel"
                  className="rounded-xl border border-cyan-400/45 bg-slate-900/90 p-3 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        Preview: {previewCard.displayName}
                      </p>
                      <p className="text-[10px] font-mono text-slate-400 truncate">
                        {previewCard.appId} · {previewCard.sourceFormat} · {previewCard.actions.length}{' '}
                        actions
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewShowJson((v) => !v)}
                      className="text-[10px] font-mono px-2 py-0.5 rounded border border-slate-700 bg-slate-950 text-cyan-200 cursor-pointer shrink-0"
                    >
                      {previewShowJson ? 'Summary' : 'Edit JSON'}
                    </button>
                  </div>

                  {safetyUpgrades.length > 0 && (
                    <div
                      data-testid="skill-ai-safety-upgrades"
                      className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-2 space-y-1"
                    >
                      <p className="text-[10px] font-semibold text-amber-200">
                        Safety rules auto-upgraded ({safetyUpgrades.length}):
                      </p>
                      <ul className="space-y-0.5 text-[10px] text-amber-100/90">
                        {safetyUpgrades.map((u, idx) => (
                          <li key={idx}>
                            • <strong>{u.actionName}</strong>: {u.from} → {u.to} ({u.reason})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {previewShowJson ? (
                    <textarea
                      data-testid="skill-ai-preview-json"
                      rows={10}
                      value={previewJson}
                      onChange={(e) => setPreviewJson(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-cyan-400 focus:outline-none p-2 text-[10px] font-mono text-cyan-100"
                    />
                  ) : (
                    <div className="space-y-2">
                      {previewCard.actions.map((action) => (
                        <div
                          key={action.id}
                          className="rounded-lg bg-slate-950/85 border border-slate-800 p-2 space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="text-[11px] font-semibold text-slate-100">
                              {action.name}
                            </span>
                            <span
                              className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${getSafetyBadgeClasses(
                                action.safetyLevel,
                              )}`}
                            >
                              {action.safetyLevel}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {action.triggers.map((t, i) => (
                              <span
                                key={i}
                                className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      data-testid="skill-ai-discard-btn"
                      onClick={() => {
                        setPreviewCard(null);
                        setPreviewJson('');
                        setSafetyUpgrades([]);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      data-testid="skill-ai-save-btn"
                      onClick={handleSavePreviewToLibrary}
                      className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-[11px] font-semibold cursor-pointer"
                    >
                      Save to Library
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(drawerNode, document.body);
  }
  return drawerNode;
}
