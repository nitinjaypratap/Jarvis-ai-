import type {
  ArenaArchiveCategory,
  ArenaArchiveEntry,
  ArenaBattleRun,
  ArenaChatSession,
  ArenaCodeSnippet,
  ArenaImageAsset,
  ArenaPromptConstraintFormat,
  ArenaPromptStudioTemplate,
  ArenaQueuedSubmission,
  ArenaResearchCitationPolicy,
  ArenaResearchDepth,
  ArenaResearchSource,
  ArenaVideoShot,
} from '../types/arena';
import { isSafeHttpUrl } from './markdownBlocks';

export const PROMPT_TEMPLATES_STORAGE_KEY = 'jarvis_arena_prompt_templates_v1';
export const RESEARCH_SOURCES_STORAGE_KEY = 'jarvis_arena_research_sources_v1';

export const PROMPT_CONSTRAINT_FORMATS: Array<{
  id: ArenaPromptConstraintFormat;
  label: string;
  directive: string;
}> = [
  { id: 'markdown', label: 'Structured Markdown', directive: 'Format using crisp Markdown headings and tables where helpful.' },
  { id: 'json', label: 'Strict JSON', directive: 'Respond strictly with valid JSON matching the requested keys, no trailing commentary.' },
  { id: 'checklist', label: 'Action Checklist', directive: 'Output a prioritized numbered checklist with concrete verification criteria.' },
  { id: 'concise_bullets', label: 'Concise Bullets', directive: 'Keep response under 6 concise bullets with high information density.' },
];

export const BUILTIN_PROMPT_TEMPLATES: ArenaPromptStudioTemplate[] = [
  {
    id: 'pt_arch_critic',
    title: 'Architecture Trade-off Critic',
    category: 'architecture',
    outputFormat: 'markdown',
    pinned: true,
    isBuiltin: true,
    systemConstraint:
      'Analyze latency, failure modes, offline resilience, and security boundaries explicitly. Never invent benchmarks.',
    templateBody:
      'Evaluate {{system_name}} for {{target_scale}} users with constraints: {{constraints}}. Provide top 3 risks and concrete mitigations.',
    createdAt: 'Built-in',
  },
  {
    id: 'pt_code_audit',
    title: 'Security & Bug Auditor',
    category: 'coding',
    outputFormat: 'checklist',
    pinned: false,
    isBuiltin: true,
    systemConstraint:
      'Identify injection risks, leaked secrets, unhandled async rejections, and race conditions first.',
    templateBody:
      'Audit {{module_name}} written in {{language}} focusing on {{focus_area}}. List severity, root cause, and minimal patch.',
    createdAt: 'Built-in',
  },
  {
    id: 'pt_bilingual_brief',
    title: 'Hinglish Technical Explainer',
    category: 'multilingual',
    outputFormat: 'concise_bullets',
    pinned: false,
    isBuiltin: true,
    systemConstraint:
      'Explain clearly in natural English + Hindi (Hinglish) mix while preserving exact technical terms.',
    templateBody:
      'Explain {{concept}} for {{audience_level}} with 1 real-world analogy and 3 practical takeaways.',
    createdAt: 'Built-in',
  },
];

export const RESEARCH_STARTERS: Array<{
  id: string;
  label: string;
  depth: ArenaResearchDepth;
  policy: ArenaResearchCitationPolicy;
  prompt: string;
}> = [
  {
    id: 'res-edge-llm',
    label: 'On-Device LLM Quantization Trade-offs',
    depth: 'deep_synthesis',
    policy: 'open_with_flags',
    prompt:
      'Synthesize the memory bandwidth, perplexity, and mobile thermal trade-offs between 4-bit AWQ, GGUF Q4_K_M, and FP8 inference on consumer hardware.',
  },
  {
    id: 'res-rag-eval',
    label: 'Citation Verification in RAG Pipelines',
    depth: 'fact_check',
    policy: 'strict_sources',
    prompt:
      'Using only the verified sources attached below (or explicitly noting gaps if none are attached), compare sentence-level attribution vs chunk-level citation scoring.',
  },
  {
    id: 'res-voice-latency',
    label: 'Sub-500ms Voice Assistant Pipelines',
    depth: 'quick_brief',
    policy: 'open_with_flags',
    prompt:
      'Break down the latency budget across VAD, streaming ASR, first-token LLM time, and streaming TTS for a real-time mobile voice OS.',
  },
];

export function extractPromptVariables(templateBody: string): string[] {
  const matches = (templateBody || '').matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g);
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const m of matches) {
    const key = m[1];
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }
  return ordered;
}

export function renderTemplateWithVariables(
  templateBody: string,
  values: Record<string, string>,
): string {
  return (templateBody || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (full, key: string) => {
    const val = values[key]?.trim();
    return val ? val : full;
  });
}

export function buildPromptStudioInstruction(opts: {
  renderedBody: string;
  systemConstraint: string;
  outputFormat: ArenaPromptConstraintFormat;
}): string {
  const fmt =
    PROMPT_CONSTRAINT_FORMATS.find((f) => f.id === opts.outputFormat) ??
    PROMPT_CONSTRAINT_FORMATS[0];
  const sections = ['[JARVIS Prompt Studio]'];
  if (opts.systemConstraint.trim()) {
    sections.push(`System Constraints: ${opts.systemConstraint.trim()}`);
  }
  sections.push(`Output Format: ${fmt.label} — ${fmt.directive}`);
  sections.push(`Prompt:\n${opts.renderedBody.trim()}`);
  return sections.join('\n\n');
}

export function buildResearchInstructionPrompt(opts: {
  prompt: string;
  depth: ArenaResearchDepth;
  citationPolicy: ArenaResearchCitationPolicy;
  sources: ArenaResearchSource[];
}): string {
  const depthLabel =
    opts.depth === 'quick_brief'
      ? 'Quick Brief (executive summary + key findings)'
      : opts.depth === 'fact_check'
        ? 'Fact-Check Matrix (claim-by-claim support vs uncertainty)'
        : 'Deep Synthesis (structured breakdown + competing perspectives + open questions)';

  const honestyRule =
    opts.citationPolicy === 'strict_sources'
      ? 'STRICT CITATION HONESTY: Answer strictly using the Verified Sources provided below. If sources are missing or do not verify a claim, explicitly write "Unverified / Insufficient sources in context" rather than guessing.'
      : 'CITATION TRANSPARENCY: Cite provided source titles/URLs verbatim whenever referenced. Explicitly separate verified context from general model recall, and never fabricate URLs, paper titles, or live search results.';

  const lines = [
    '[JARVIS Research Mode]',
    `Depth: ${depthLabel}`,
    honestyRule,
  ];

  if (opts.sources.length > 0) {
    lines.push(
      'Verified Sources Provided by Operator:\n' +
        opts.sources
          .map((src, idx) => {
            const urlPart = src.url ? ` (${src.url})` : '';
            return `[S${idx + 1}] ${src.title}${urlPart}\nExcerpt: ${src.excerpt.slice(0, 1200)}`;
          })
          .join('\n\n'),
    );
  } else {
    lines.push(
      'Verified Sources Provided by Operator: NONE. Explicitly note in your response that no external web search or source documents were attached, and flag claims as unverified recall.',
    );
  }

  lines.push(`Research Query: ${opts.prompt.trim()}`);
  return lines.join('\n\n');
}

export function extractCitedUrls(markdown: string): string[] {
  const found = new Set<string>();
  const matches = (markdown || '').matchAll(/https?:\/\/[^\s)>\]]+/g);
  for (const m of matches) {
    const clean = m[0].replace(/[.,;:'"]+$/, '');
    if (isSafeHttpUrl(clean)) {
      found.add(clean);
    }
  }
  return Array.from(found);
}

export function assessResearchGrounding(
  markdown: string,
  providedSourcesCount: number,
): {
  citedUrls: string[];
  hasExplicitUncertaintyNotice: boolean;
  label: string;
} {
  const citedUrls = extractCitedUrls(markdown);
  const lower = (markdown || '').toLowerCase();
  const hasExplicitUncertaintyNotice =
    lower.includes('unverified') ||
    lower.includes('no external') ||
    lower.includes('insufficient sources') ||
    lower.includes('without live web');

  if (providedSourcesCount > 0 && citedUrls.length > 0) {
    return {
      citedUrls,
      hasExplicitUncertaintyNotice,
      label: `Grounded with ${providedSourcesCount} source context(s) · ${citedUrls.length} URL(s) cited`,
    };
  }
  if (providedSourcesCount > 0) {
    return {
      citedUrls,
      hasExplicitUncertaintyNotice,
      label: `Referenced ${providedSourcesCount} operator source context(s)`,
    };
  }
  return {
    citedUrls,
    hasExplicitUncertaintyNotice,
    label:
      citedUrls.length > 0
        ? `No operator sources attached · ${citedUrls.length} URL(s) mentioned by model (verify externally)`
        : 'No external citations in context — treat as unverified model synthesis',
  };
}

export function buildUnifiedArchiveEntries(opts: {
  chatSessions: ArenaChatSession[];
  battleRuns: ArenaBattleRun[];
  imageAssets: ArenaImageAsset[];
  codeSnippets: ArenaCodeSnippet[];
  videoShots: ArenaVideoShot[];
  promptTemplates: ArenaPromptStudioTemplate[];
  submissions: ArenaQueuedSubmission[];
  category?: ArenaArchiveCategory;
  searchQuery?: string;
}): ArenaArchiveEntry[] {
  const entries: ArenaArchiveEntry[] = [];

  for (const chat of opts.chatSessions) {
    if (chat.isTemporary && chat.messages.length === 0) continue;
    const lastMsg = chat.messages[chat.messages.length - 1];
    entries.push({
      id: `arch_chat_${chat.id}`,
      category: 'chat',
      title: chat.title || 'AI Chat Session',
      subtitle: `${chat.messages.length} msg${chat.messages.length === 1 ? '' : 's'}${chat.isTemporary ? ' · Temporary' : ''}`,
      timestamp: chat.updatedAt,
      previewText: lastMsg?.content.slice(0, 180) || 'Empty conversation',
      sourceId: chat.id,
    });
  }

  for (const run of opts.battleRuns) {
    entries.push({
      id: `arch_battle_${run.id}`,
      category: 'battle',
      title: run.prompt.slice(0, 80) || 'AI Battle Run',
      subtitle: `${run.contenders.length} models · ${run.vote ? `Voted: ${run.vote}` : 'Unvoted'}${run.blindMode ? ' · Blind' : ''}`,
      timestamp: run.createdAt,
      previewText: run.contenders.map((c) => c.modelName).join(' vs '),
      sourceId: run.id,
    });
  }

  for (const asset of opts.imageAssets) {
    entries.push({
      id: `arch_image_${asset.id}`,
      category: 'image',
      title: asset.title,
      subtitle: `${asset.source === 'generated' ? asset.modelUsed : 'Reference Upload'} · ${asset.aspectRatio} · ${asset.resolution}`,
      timestamp: asset.createdAt,
      previewText: asset.prompt,
      thumbnailUrl: asset.dataUrl,
      sourceId: asset.id,
    });
  }

  for (const snip of opts.codeSnippets) {
    entries.push({
      id: `arch_code_${snip.id}`,
      category: 'code',
      title: snip.title,
      subtitle: `${snip.language.toUpperCase()} · ${snip.taskMode}`,
      timestamp: snip.createdAt,
      previewText: snip.code.slice(0, 180),
      sourceId: snip.id,
    });
  }

  for (const shot of opts.videoShots) {
    entries.push({
      id: `arch_video_${shot.id}`,
      category: 'video',
      title: shot.title,
      subtitle: `Storyboard Shot · ${shot.durationSec}s · ${shot.cameraMove}`,
      timestamp: 'Timeline',
      previewText: shot.visualPrompt,
      sourceId: shot.id,
    });
  }

  for (const tpl of opts.promptTemplates) {
    entries.push({
      id: `arch_prompt_${tpl.id}`,
      category: 'prompt',
      title: tpl.title,
      subtitle: `Prompt Template · ${tpl.category} · ${tpl.outputFormat}`,
      timestamp: tpl.createdAt,
      previewText: tpl.templateBody,
      sourceId: tpl.id,
    });
  }

  for (const sub of opts.submissions) {
    entries.push({
      id: `arch_sub_${sub.id}`,
      category:
        sub.mode === 'image'
          ? 'image'
          : sub.mode === 'code'
            ? 'code'
            : sub.mode === 'video'
              ? 'video'
              : 'prompt',
      title: sub.prompt.slice(0, 72) || `${sub.mode} run`,
      subtitle: `${sub.mode.toUpperCase()} Run · ${sub.modelUsed || sub.selectedModels[0] || 'model'} · ${sub.status}`,
      timestamp: sub.createdAt,
      previewText: (sub.responseText || sub.errorMessage || '').slice(0, 180),
      sourceId: sub.id,
    });
  }

  const cat = opts.category ?? 'all';
  const q = (opts.searchQuery || '').trim().toLowerCase();

  return entries.filter((item) => {
    if (cat !== 'all' && item.category !== cat) return false;
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.subtitle.toLowerCase().includes(q) ||
      (item.previewText || '').toLowerCase().includes(q)
    );
  });
}

export function loadPersistedPromptTemplates(): ArenaPromptStudioTemplate[] {
  if (typeof localStorage === 'undefined') return BUILTIN_PROMPT_TEMPLATES;
  try {
    const raw = localStorage.getItem(PROMPT_TEMPLATES_STORAGE_KEY);
    if (!raw) return BUILTIN_PROMPT_TEMPLATES;
    const parsed = JSON.parse(raw) as ArenaPromptStudioTemplate[];
    if (!Array.isArray(parsed) || parsed.length === 0) return BUILTIN_PROMPT_TEMPLATES;
    return parsed.slice(0, 40);
  } catch {
    return BUILTIN_PROMPT_TEMPLATES;
  }
}

export function savePersistedPromptTemplates(templates: ArenaPromptStudioTemplate[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PROMPT_TEMPLATES_STORAGE_KEY, JSON.stringify(templates.slice(0, 40)));
  } catch {
    // Ignore quota errors
  }
}

export function loadPersistedResearchSources(): ArenaResearchSource[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(RESEARCH_SOURCES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ArenaResearchSource[];
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

export function savePersistedResearchSources(sources: ArenaResearchSource[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(RESEARCH_SOURCES_STORAGE_KEY, JSON.stringify(sources.slice(0, 20)));
  } catch {
    // Ignore quota errors
  }
}
