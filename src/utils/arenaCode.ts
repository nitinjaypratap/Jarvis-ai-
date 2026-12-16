import type {
  ArenaAttachment,
  ArenaCodeDiffLine,
  ArenaCodeDiffSummary,
  ArenaCodeLanguage,
  ArenaCodeSnippet,
  ArenaCodeTaskMode,
  ArenaCodeWorkspaceState,
} from '../types/arena';
import { parseMarkdownBlocks } from './markdownBlocks';

export const CODE_WORKSPACE_STORAGE_KEY = 'jarvis_arena_code_workspace_v1';

export const CODE_TASK_MODES: Array<{
  id: ArenaCodeTaskMode;
  label: string;
  hint: string;
}> = [
  { id: 'generate', label: 'Generate', hint: 'Write clean production code' },
  { id: 'debug', label: 'Debug', hint: 'Find root cause & minimal fix' },
  { id: 'refactor', label: 'Refactor', hint: 'Improve structure without behavior drift' },
  { id: 'review', label: 'Review', hint: 'Check bugs, security & edge cases' },
  { id: 'tests', label: 'Write Tests', hint: 'Generate deterministic unit tests' },
  { id: 'explain', label: 'Explain', hint: 'Step-by-step architecture walkthrough' },
];

export const CODE_LANGUAGES: Array<{
  id: ArenaCodeLanguage;
  label: string;
  extension: string;
}> = [
  { id: 'typescript', label: 'TypeScript', extension: 'ts' },
  { id: 'python', label: 'Python', extension: 'py' },
  { id: 'javascript', label: 'JavaScript', extension: 'js' },
  { id: 'kotlin', label: 'Kotlin', extension: 'kt' },
  { id: 'sql', label: 'SQL', extension: 'sql' },
  { id: 'bash', label: 'Bash / Shell', extension: 'sh' },
];

export const CODE_STUDIO_STARTERS: Array<{
  id: string;
  label: string;
  language: ArenaCodeLanguage;
  taskMode: ArenaCodeTaskMode;
  prompt: string;
  workingCode: string;
  proposedCode?: string;
}> = [
  {
    id: 'py-voice',
    label: 'Python Voice Assistant',
    language: 'python',
    taskMode: 'generate',
    prompt:
      'Jarvis Python mein offline wake-word aur confirmation-gated command router likho.',
    workingCode: `def route_command(text: str) -> dict:
    clean = text.strip().lower()
    if "timer" in clean:
        return {"action": "set_timer", "confirm": False}
    return {"action": "ask_ai", "confirm": False}
`,
    proposedCode: `RISKY_ACTIONS = ("shutdown", "delete", "call")

def route_command(text: str) -> dict:
    clean = text.strip().lower()
    if any(word in clean for word in RISKY_ACTIONS):
        return {"action": "confirm_required", "confirm": True, "raw": clean}
    if "timer" in clean:
        return {"action": "set_timer", "confirm": False}
    return {"action": "ask_ai", "confirm": False}
`,
  },
  {
    id: 'ts-debounce',
    label: 'TS Retry & Abort Helper',
    language: 'typescript',
    taskMode: 'refactor',
    prompt:
      'Refactor this fetch helper to support AbortSignal, bounded exponential backoff, and typed error codes.',
    workingCode: `export async function fetchJson(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Request failed');
  return res.json();
}
`,
  },
  {
    id: 'kt-bridge',
    label: 'Android Capacitor Bridge',
    language: 'kotlin',
    taskMode: 'review',
    prompt:
      'Review this Android WebView JS bridge method for thread safety, permission checks, and null handling.',
    workingCode: `@JavascriptInterface
fun launchPackage(packageName: String): Boolean {
    val intent = context.packageManager.getLaunchIntentForPackage(packageName) ?: return false
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
    return true
}
`,
  },
];

export const DEFAULT_CODE_WORKSPACE: ArenaCodeWorkspaceState = {
  language: 'typescript',
  taskMode: 'generate',
  workingCode: '',
  proposedCode: '',
  snippets: [],
};

export function createCodeSnippetId(): string {
  return `snip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function deriveCodeSnippetTitle(
  code: string,
  language: ArenaCodeLanguage,
): string {
  const lines = (code || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstMeaningful = lines.find((l) => !l.startsWith('//') && !l.startsWith('#')) || lines[0];
  if (!firstMeaningful) {
    return `${language}-snippet`;
  }
  const clean = firstMeaningful.replace(/\s+/g, ' ').trim();
  return clean.length > 44 ? `${clean.slice(0, 41)}...` : clean;
}

export function inferLanguageFromFilename(fileName: string): ArenaCodeLanguage | null {
  const ext = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() || '' : '';
  if (['ts', 'tsx'].includes(ext)) return 'typescript';
  if (['py'].includes(ext)) return 'python';
  if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return 'javascript';
  if (['kt', 'kts', 'java'].includes(ext)) return 'kotlin';
  if (['sql'].includes(ext)) return 'sql';
  if (['sh', 'bash', 'zsh'].includes(ext)) return 'bash';
  return null;
}

export function getExtensionForLanguage(language: ArenaCodeLanguage): string {
  return CODE_LANGUAGES.find((l) => l.id === language)?.extension || 'txt';
}

export function extractPrimaryCodeBlock(
  markdown: string,
): { language: string; code: string } | null {
  const blocks = parseMarkdownBlocks(markdown || '');
  const codeBlock = blocks.find((b) => b.type === 'code' && b.code.trim().length > 0);
  if (!codeBlock || codeBlock.type !== 'code') return null;
  return {
    language: codeBlock.language || 'text',
    code: codeBlock.code,
  };
}

export function buildCodeStudioInstructionPrompt(opts: {
  prompt: string;
  taskMode: ArenaCodeTaskMode;
  language: ArenaCodeLanguage;
  workingCode: string;
  proposedCode?: string;
}): string {
  const modeMeta = CODE_TASK_MODES.find((m) => m.id === opts.taskMode) ?? CODE_TASK_MODES[0];
  const langMeta = CODE_LANGUAGES.find((l) => l.id === opts.language) ?? CODE_LANGUAGES[0];

  const sections = [
    `[JARVIS Code Studio]`,
    `Task: ${modeMeta.label} (${modeMeta.hint})`,
    `Target Language: ${langMeta.label}`,
    `Instruction: Respond with a concise engineering explanation and put the complete updated or generated ${langMeta.label} code inside a single fenced \`\`\`${langMeta.extension} code block so the operator can review the line diff and confirm applying the patch.`,
    `User Request: ${opts.prompt.trim()}`,
  ];

  const trimmedWorking = opts.workingCode.trim();
  if (trimmedWorking) {
    sections.push(
      `Current Working Buffer:\n\`\`\`${langMeta.extension}\n${opts.workingCode.slice(0, 8000)}\n\`\`\``,
    );
  }

  const trimmedProposed = (opts.proposedCode || '').trim();
  if (trimmedProposed && trimmedProposed !== trimmedWorking) {
    sections.push(
      `Staged Patch Buffer:\n\`\`\`${langMeta.extension}\n${(opts.proposedCode || '').slice(0, 6000)}\n\`\`\``,
    );
  }

  return sections.join('\n\n');
}

/**
 * Deterministic LCS-based line diff bounded for interactive browser responsiveness.
 */
export function computeLineDiff(
  originalText: string,
  proposedText: string,
): ArenaCodeDiffSummary {
  const normOrig = (originalText || '').replace(/\r\n/g, '\n');
  const normProp = (proposedText || '').replace(/\r\n/g, '\n');

  const oldLines = normOrig === '' ? [] : normOrig.split('\n');
  const newLines = normProp === '' ? [] : normProp.split('\n');

  const n = oldLines.length;
  const m = newLines.length;

  // Guard against huge O(N*M) matrices for multi-thousand-line pastes
  if (n * m > 180_000) {
    const fallbackLines: ArenaCodeDiffLine[] = [
      ...oldLines.map((text, idx) => ({
        type: 'removed' as const,
        oldLineNo: idx + 1,
        newLineNo: null,
        text,
      })),
      ...newLines.map((text, idx) => ({
        type: 'added' as const,
        oldLineNo: null,
        newLineNo: idx + 1,
        text,
      })),
    ];
    return {
      added: newLines.length,
      removed: oldLines.length,
      unchanged: 0,
      lines: fallbackLines,
    };
  }

  // LCS DP table
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: ArenaCodeDiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      lines.push({
        type: 'unchanged',
        oldLineNo: i + 1,
        newLineNo: j + 1,
        text: oldLines[i],
      });
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({
        type: 'removed',
        oldLineNo: i + 1,
        newLineNo: null,
        text: oldLines[i],
      });
      removed += 1;
      i += 1;
    } else {
      lines.push({
        type: 'added',
        oldLineNo: null,
        newLineNo: j + 1,
        text: newLines[j],
      });
      added += 1;
      j += 1;
    }
  }

  while (i < n) {
    lines.push({
      type: 'removed',
      oldLineNo: i + 1,
      newLineNo: null,
      text: oldLines[i],
    });
    removed += 1;
    i += 1;
  }

  while (j < m) {
    lines.push({
      type: 'added',
      oldLineNo: null,
      newLineNo: j + 1,
      text: newLines[j],
    });
    added += 1;
    j += 1;
  }

  return { added, removed, unchanged, lines };
}

export function codeSnippetToAttachment(snippet: ArenaCodeSnippet): ArenaAttachment {
  const ext = getExtensionForLanguage(snippet.language);
  const safeBase = snippet.title.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'snippet';
  return {
    id: `att_code_${snippet.id}`,
    name: `${safeBase}.${ext}`,
    mimeType: 'text/plain',
    sizeBytes: snippet.code.length,
    kind: 'code',
    textPreview: snippet.code.slice(0, 6000),
    source: 'picker',
    addedAt: new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  };
}

export function loadPersistedCodeWorkspace(): ArenaCodeWorkspaceState {
  if (typeof localStorage === 'undefined') return DEFAULT_CODE_WORKSPACE;
  try {
    const raw = localStorage.getItem(CODE_WORKSPACE_STORAGE_KEY);
    if (!raw) return DEFAULT_CODE_WORKSPACE;
    const parsed = JSON.parse(raw) as Partial<ArenaCodeWorkspaceState>;
    const validLang = CODE_LANGUAGES.some((l) => l.id === parsed.language)
      ? (parsed.language as ArenaCodeLanguage)
      : 'typescript';
    const validTask = CODE_TASK_MODES.some((t) => t.id === parsed.taskMode)
      ? (parsed.taskMode as ArenaCodeTaskMode)
      : 'generate';
    return {
      language: validLang,
      taskMode: validTask,
      workingCode: typeof parsed.workingCode === 'string' ? parsed.workingCode : '',
      proposedCode: typeof parsed.proposedCode === 'string' ? parsed.proposedCode : '',
      snippets: Array.isArray(parsed.snippets)
        ? parsed.snippets.filter((s) => s && typeof s.id === 'string' && typeof s.code === 'string').slice(0, 30)
        : [],
    };
  } catch {
    return DEFAULT_CODE_WORKSPACE;
  }
}

export function savePersistedCodeWorkspace(state: ArenaCodeWorkspaceState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const capped: ArenaCodeWorkspaceState = {
      ...state,
      workingCode: state.workingCode.slice(0, 40_000),
      proposedCode: state.proposedCode.slice(0, 40_000),
      snippets: state.snippets.slice(0, 30),
    };
    localStorage.setItem(CODE_WORKSPACE_STORAGE_KEY, JSON.stringify(capped));
  } catch {
    // Ignore storage quota overflow
  }
}
