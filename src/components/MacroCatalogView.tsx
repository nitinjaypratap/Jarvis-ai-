import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  Download,
  Plus,
  Play,
  Pencil,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { CustomMacroInput, IntentCategory, PredefinedMacro } from '../types/alto';
import { SLOT_DEFINITIONS } from '../data/macros/index';
import {
  buildPlanFromMacro,
  buildTrainingDatasetJson,
  extractPlaceholders,
} from '../utils/altoEngine';

interface MacroCatalogViewProps {
  builtinMacros: PredefinedMacro[];
  customMacros: PredefinedMacro[];
  isSignedIn: boolean;
  onLoadMacroInSimulator: (macro: PredefinedMacro) => void;
  onCreateCustomMacro: (input: CustomMacroInput) => Promise<void>;
  onUpdateCustomMacro: (docId: string, input: CustomMacroInput) => Promise<void>;
  onDeleteCustomMacro: (docId: string) => Promise<void>;
  onRequireSignIn: () => void;
}

const PAGE_SIZE = 25;

export function MacroCatalogView({
  builtinMacros,
  customMacros,
  isSignedIn,
  onLoadMacroInSimulator,
  onCreateCustomMacro,
  onUpdateCustomMacro,
  onDeleteCustomMacro,
  onRequireSignIn,
}: MacroCatalogViewProps) {
  const [slotFilter, setSlotFilter] = useState<'all' | 'custom' | number>('all');
  const [packageFilter, setPackageFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [inspectedMacro, setInspectedMacro] = useState<PredefinedMacro | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [formState, setFormState] = useState<CustomMacroInput>({
    predefinedId: 1001,
    slot: 11,
    commandTemplate: '',
    appPackage: 'com.altoai.agent',
    thoughtProcess: '',
    intentCategory: 'PREDEFINED_MACRO',
    spokenResponse: '',
    delayAfterMs: 150,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const combinedMacros = useMemo(
    () => [...builtinMacros, ...customMacros],
    [builtinMacros, customMacros],
  );

  const uniquePackages = useMemo(() => {
    const pkgs = new Set<string>();
    for (const m of combinedMacros) {
      pkgs.add(m.packageName);
    }
    return Array.from(pkgs).sort();
  }, [combinedMacros]);

  const filteredMacros = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combinedMacros.filter((m) => {
      if (slotFilter === 'custom' && !m.isCustom) return false;
      if (typeof slotFilter === 'number' && (m.isCustom || m.slot !== slotFilter)) return false;
      if (packageFilter !== 'all' && m.packageName !== packageFilter) return false;
      if (q) {
        const hay = `${m.id} ${m.command} ${m.group} ${m.packageName} ${m.thoughtProcess}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [combinedMacros, slotFilter, packageFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredMacros.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedMacros = filteredMacros.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleExportDataset = () => {
    const label =
      slotFilter === 'all'
        ? 'All Filtered Macros'
        : slotFilter === 'custom'
          ? 'Custom Macros'
          : `Slot ${slotFilter}`;
    const firstId = filteredMacros[0]?.id ?? 0;
    const lastId = filteredMacros[filteredMacros.length - 1]?.id ?? 0;
    const content = buildTrainingDatasetJson(filteredMacros, label, `${firstId}-${lastId}`);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `alto_ai_studio_${String(slotFilter)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openCreateModal = () => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    const nextId =
      customMacros.length > 0
        ? Math.max(...customMacros.map((m) => m.id)) + 1
        : 1001;
    setEditingDocId(null);
    setFormState({
      predefinedId: nextId,
      slot: 11,
      commandTemplate: '',
      appPackage: 'com.altoai.agent',
      thoughtProcess: '',
      intentCategory: 'PREDEFINED_MACRO',
      spokenResponse: '',
      delayAfterMs: 150,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (macro: PredefinedMacro) => {
    setEditingDocId(macro.firestoreDocId ?? null);
    setFormState({
      predefinedId: macro.id,
      slot: macro.slot,
      commandTemplate: macro.command,
      appPackage: macro.packageName,
      thoughtProcess: macro.thoughtProcess,
      intentCategory: macro.intentCategory,
      spokenResponse: macro.spokenResponse ?? '',
      delayAfterMs: macro.delayAfterMs,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmitMacro = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formState.commandTemplate.trim().length < 3) {
      setFormError('Command template must be at least 3 characters.');
      return;
    }
    if (formState.thoughtProcess.trim().length < 3) {
      setFormError('Thought process description must be at least 3 characters.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      if (editingDocId) {
        await onUpdateCustomMacro(editingDocId, formState);
      } else {
        await onCreateCustomMacro(formState);
      }
      setModalOpen(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save custom macro.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Predefined Macro Catalog
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Browse all 1,000 native offline Android macros across Slots 1–10 and manage custom cloud automations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleExportDataset}
            disabled={filteredMacros.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export JSON Dataset ({filteredMacros.length})
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Custom Macro
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => {
              setSlotFilter('all');
              setPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              slotFilter === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All ({builtinMacros.length})
          </button>
          {SLOT_DEFINITIONS.map((def) => (
            <button
              key={def.slot}
              type="button"
              onClick={() => {
                setSlotFilter(def.slot);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                slotFilter === def.slot
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {def.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSlotFilter('custom');
              setPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              slotFilter === 'custom'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Custom ({customMacros.length})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-8 relative">
            <label htmlFor="macro-search-input" className="sr-only">
              Search macros by ID, command, or package
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="macro-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search 1,000 macros by ID, command, group, or package..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="sm:col-span-4">
            <label htmlFor="package-filter-select" className="sr-only">
              Filter by Android package
            </label>
            <select
              id="package-filter-select"
              value={packageFilter}
              onChange={(e) => {
                setPackageFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All Packages ({uniquePackages.length})</option>
              {uniquePackages.map((pkg) => (
                <option key={pkg} value={pkg}>
                  {pkg}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Content Split: Table + Optional Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div
          className={`${
            inspectedMacro ? 'lg:col-span-7' : 'lg:col-span-12'
          } bg-white border border-slate-200 rounded-xl overflow-hidden`}
        >
          {pagedMacros.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700">
                {slotFilter === 'custom'
                  ? 'No custom macros created yet'
                  : 'No macros match your current filters'}
              </p>
              <p className="text-xs text-slate-500">
                {slotFilter === 'custom'
                  ? 'Create a custom macro (#1001+) to extend ALTO AI with your own Android workflows.'
                  : 'Adjust your search query or package filter to inspect macros.'}
              </p>
              {slotFilter === 'custom' && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Create Custom Macro
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4 w-20">ID</th>
                    <th className="py-2.5 px-4">Command Template</th>
                    <th className="py-2.5 px-4">Target Package</th>
                    <th className="py-2.5 px-4 text-right w-20">Delay</th>
                    <th className="py-2.5 px-4 text-right w-40">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {pagedMacros.map((macro) => {
                    const isSelected = inspectedMacro?.id === macro.id && inspectedMacro?.isCustom === macro.isCustom;
                    return (
                      <tr
                        key={`${macro.isCustom ? 'c' : 'b'}-${macro.id}`}
                        className={`transition-colors ${
                          isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono tabular-nums text-xs font-semibold text-slate-700">
                          #{String(macro.id).padStart(3, '0')}
                        </td>
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => setInspectedMacro(macro)}
                            className="text-left font-medium text-slate-900 hover:text-blue-600 transition-colors cursor-pointer"
                          >
                            {macro.command}
                          </button>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {macro.group} · {macro.intentCategory}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-600">
                          {macro.packageName}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-500 text-right">
                          {macro.delayAfterMs}ms
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onLoadMacroInSimulator(macro)}
                              aria-label={`Load macro #${macro.id} in simulator`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Play className="w-3 h-3" aria-hidden="true" />
                              Simulate
                            </button>
                            {macro.isCustom && macro.firestoreDocId && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(macro)}
                                  aria-label={`Edit custom macro #${macro.id}`}
                                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteCustomMacro(macro.firestoreDocId!)}
                                  aria-label={`Delete custom macro #${macro.id}`}
                                  className="p-1.5 text-slate-500 hover:text-red-600 rounded-md hover:bg-red-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Footer */}
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
            <span className="tabular-nums">
              Showing {filteredMacros.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filteredMacros.length)} of {filteredMacros.length} macros
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Prev
              </button>
              <span className="font-mono tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Macro Detail Inspector Panel */}
        {inspectedMacro && (
          <aside
            aria-label="Macro details"
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="text-xs font-mono text-slate-500">
                  Macro #{inspectedMacro.id} · {inspectedMacro.slotLabel}
                </div>
                <h2 className="text-base font-semibold text-slate-900 mt-1">
                  {inspectedMacro.command}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInspectedMacro(null)}
                aria-label="Close macro inspector"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <span className="font-semibold text-slate-700">Thought Process: </span>
                <span className="text-slate-600">{inspectedMacro.thoughtProcess}</span>
              </div>
              <div>
                <span className="font-semibold text-slate-700">Spoken HUD: </span>
                <span className="text-slate-600">
                  {inspectedMacro.spokenResponse ?? 'Silent (null)'}
                </span>
              </div>
              <div>
                <span className="font-semibold text-slate-700">Dynamic Placeholders: </span>
                <span className="font-mono text-slate-600">
                  {extractPlaceholders(inspectedMacro.command).length > 0
                    ? extractPlaceholders(inspectedMacro.command)
                        .map((p) => `{${p}}`)
                        .join(', ')
                    : 'None'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700">Deterministic Output JSON</div>
              <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg text-[11px] leading-relaxed max-w-full overflow-x-auto max-h-64">
                {JSON.stringify(buildPlanFromMacro(inspectedMacro), null, 2)}
              </pre>
            </div>

            <button
              type="button"
              onClick={() => onLoadMacroInSimulator(inspectedMacro)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Load Macro #{inspectedMacro.id} in Action Engine
            </button>
          </aside>
        )}
      </div>

      {/* Custom Macro Modal */}
      {modalOpen && (() => {
        const modalNode = (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="custom-macro-modal-title"
            className="jarvis-modal-backdrop z-50 bg-slate-900/40"
          >
            <div className="jarvis-modal-card bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 id="custom-macro-modal-title" className="text-lg font-semibold text-slate-900">
                {editingDocId ? `Edit Custom Macro #${formState.predefinedId}` : 'Create Custom Macro'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitMacro} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="custom-id-input" className="block text-xs font-medium text-slate-700">
                    Macro ID (1001–9999)
                  </label>
                  <input
                    id="custom-id-input"
                    type="number"
                    min={1001}
                    max={9999}
                    disabled={Boolean(editingDocId)}
                    value={formState.predefinedId}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        predefinedId: Number(e.target.value) || 1001,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="custom-delay-input" className="block text-xs font-medium text-slate-700">
                    Delay After (ms)
                  </label>
                  <input
                    id="custom-delay-input"
                    type="number"
                    min={0}
                    max={10000}
                    value={formState.delayAfterMs}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        delayAfterMs: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="custom-command-input" className="block text-xs font-medium text-slate-700">
                  Command Template
                </label>
                <input
                  id="custom-command-input"
                  type="text"
                  required
                  value={formState.commandTemplate}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, commandTemplate: e.target.value }))
                  }
                  placeholder="e.g., Open Termux and run {script_name}"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="custom-pkg-input" className="block text-xs font-medium text-slate-700">
                    Target Package
                  </label>
                  <input
                    id="custom-pkg-input"
                    type="text"
                    required
                    value={formState.appPackage}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, appPackage: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="custom-intent-select" className="block text-xs font-medium text-slate-700">
                    Intent Category
                  </label>
                  <select
                    id="custom-intent-select"
                    value={formState.intentCategory}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        intentCategory: e.target.value as IntentCategory,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  >
                    <option value="PREDEFINED_MACRO">PREDEFINED_MACRO</option>
                    <option value="UI_AUTOMATION">UI_AUTOMATION</option>
                    <option value="SYSTEM_CONTROL">SYSTEM_CONTROL</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="custom-thought-input" className="block text-xs font-medium text-slate-700">
                  Thought Process / Action Plan Description
                </label>
                <textarea
                  id="custom-thought-input"
                  rows={2}
                  required
                  value={formState.thoughtProcess}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, thoughtProcess: e.target.value }))
                  }
                  placeholder="Describe the deterministic Android automation sequence..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="custom-spoken-input" className="block text-xs font-medium text-slate-700">
                  Spoken HUD Response
                </label>
                <input
                  id="custom-spoken-input"
                  type="text"
                  value={formState.spokenResponse}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, spokenResponse: e.target.value }))
                  }
                  placeholder="e.g., Running script {script_name}."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              {formError && <p className="text-xs text-red-600">{formError}</p>}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Saving...' : editingDocId ? 'Save Changes' : 'Create Macro'}
                </button>
              </div>
            </form>
          </div>
        </div>
        );
        return typeof document !== 'undefined'
          ? createPortal(modalNode, document.body)
          : modalNode;
      })()}
    </div>
  );
}
