import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  EyeOff,
  GitBranch,
  History,
  MessageSquarePlus,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ArenaChatMessage,
  ArenaChatSession,
  ArenaProviderId,
} from '../../types/arena';
import {
  ADMIN_AI_STARTERS,
  ARENA_LANGUAGES,
  ARENA_OUTPUT_MODES,
  formatFileSize,
} from '../../utils/arenaComposer';
import {
  getActiveBranchThread,
  getSiblingBranchInfo,
} from '../../utils/arenaChat';
import { MarkdownMessage } from './MarkdownMessage';

interface AiChatWorkspaceProps {
  sessions: ArenaChatSession[];
  activeSession: ArenaChatSession;
  adminMode: boolean;
  isGenerating: boolean;
  onSelectSession: (sessionId: string) => void;
  onNewChat: (isTemporary?: boolean) => void;
  onToggleTemporaryChat: () => void;
  onDeleteSession: (sessionId: string) => void;
  onSwitchBranch: (targetMessageId: string) => void;
  onRegenerateBranch: (assistantMessageId: string) => void;
  onEditAndBranchPrompt: (userMessageId: string, updatedPrompt: string) => void;
  onRetryWithProvider: (assistantMessageId: string, providerModelId: string) => void;
  onFillPrompt: (text: string) => void;
}

export function AiChatWorkspace({
  sessions,
  activeSession,
  adminMode,
  isGenerating,
  onSelectSession,
  onNewChat,
  onToggleTemporaryChat,
  onDeleteSession,
  onSwitchBranch,
  onRegenerateBranch,
  onEditAndBranchPrompt,
  onRetryWithProvider,
  onFillPrompt,
}: AiChatWorkspaceProps) {
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);

  const thread = useMemo(
    () => getActiveBranchThread(activeSession.messages, activeSession.activeLeafId),
    [activeSession.messages, activeSession.activeLeafId],
  );

  const savedSessions = useMemo(
    () => sessions.filter((s) => !s.isTemporary && s.messages.length > 0),
    [sessions],
  );

  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [thread.length]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSpeakToggle = (id: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.slice(0, 1800));
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(utterance);
  };

  const renderBranchSwitcher = (msg: ArenaChatMessage) => {
    const info = getSiblingBranchInfo(activeSession.messages, msg.id);
    if (info.total <= 1) return null;

    const prevMsg = info.siblings[info.index - 1];
    const nextMsg = info.siblings[info.index + 1];

    return (
      <div
        className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-300 tabular-nums"
        data-testid={`chat-branch-nav-${msg.id}`}
      >
        <GitBranch className="w-3 h-3 text-sky-400" aria-hidden="true" />
        <button
          type="button"
          data-testid="chat-branch-prev"
          disabled={!prevMsg}
          aria-label="Previous conversation branch"
          onClick={() => prevMsg && onSwitchBranch(prevMsg.id)}
          className="p-0.5 hover:text-sky-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <span>
          {info.index + 1}/{info.total}
        </span>
        <button
          type="button"
          data-testid="chat-branch-next"
          disabled={!nextMsg}
          aria-label="Next conversation branch"
          onClick={() => nextMsg && onSwitchBranch(nextMsg.id)}
          className="p-0.5 hover:text-sky-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  };

  const getFallbackTarget = (failedProvider?: ArenaProviderId): { modelId: string; label: string } => {
    if (failedProvider === 'gemini') {
      return { modelId: 'grok:grok-2-latest', label: 'Retry with Grok (grok-2-latest)' };
    }
    return { modelId: 'gemini:gemini-1.5-flash', label: 'Retry with Gemini (gemini-1.5-flash)' };
  };

  return (
    <div className="space-y-4" data-testid="ai-chat-workspace">
      {/* Chat Session Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
        <div className="flex items-center gap-2 min-w-0">
          <h2
            data-testid="chat-active-title"
            className="text-sm font-semibold text-slate-100 truncate max-w-[260px] sm:max-w-sm"
          >
            {activeSession.title}
          </h2>
          {activeSession.isTemporary && (
            <span
              data-testid="chat-temp-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-400/40 bg-amber-950/30 text-[11px] font-medium text-amber-200 whitespace-nowrap"
            >
              <EyeOff className="w-3 h-3" aria-hidden="true" />
              Temporary (Not Saved)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="chat-sessions-toggle"
            aria-expanded={sessionsOpen}
            onClick={() => setSessionsOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Chats ({savedSessions.length})</span>
          </button>

          <button
            type="button"
            data-testid="chat-temp-toggle"
            aria-pressed={activeSession.isTemporary}
            onClick={onToggleTemporaryChat}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium border rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeSession.isTemporary
                ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Temporary Chat</span>
          </button>

          <button
            type="button"
            data-testid="chat-new-btn"
            onClick={() => onNewChat(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Chat</span>
          </button>
        </div>
      </div>

      {/* Saved Sessions Switcher Panel */}
      {sessionsOpen && (
        <div
          data-testid="chat-sessions-drawer"
          className="rounded-lg border border-slate-800 bg-slate-950/90 p-3 space-y-2"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-slate-200">
              Saved Conversations ({savedSessions.length})
            </span>
            <span>Temporary chats are excluded</span>
          </div>

          {savedSessions.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">
              No saved chats yet. Start a conversation below to save it automatically.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800/70 max-h-52 overflow-y-auto">
              {savedSessions.map((sess) => {
                const isCurrent = sess.id === activeSession.id;
                return (
                  <li
                    key={sess.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      data-testid={`chat-session-item-${sess.id}`}
                      onClick={() => {
                        onSelectSession(sess.id);
                        setSessionsOpen(false);
                      }}
                      className={`flex-1 min-w-0 text-left px-2 py-1 rounded-md transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-sky-500/15 text-sky-200 font-semibold'
                          : 'text-slate-300 hover:bg-slate-900'
                      }`}
                    >
                      <span className="block truncate">{sess.title}</span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {sess.messages.length} msg{sess.messages.length === 1 ? '' : 's'}
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid={`chat-session-delete-${sess.id}`}
                      aria-label={`Delete chat ${sess.title}`}
                      onClick={() => onDeleteSession(sess.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-300 rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Conversation Feed or Empty State */}
      {thread.length === 0 ? (
        <div className="min-h-[210px] flex flex-col items-center justify-center text-center px-3 py-6 space-y-4">
          <div className="space-y-1.5">
            <h3 className="text-sm sm:text-base font-semibold text-slate-100">
              {adminMode
                ? 'Admin AI Workspace — Ask anything about AI'
                : activeSession.isTemporary
                  ? 'Temporary AI Chat — Zero local persistence'
                  : 'AI Chat — Multi-turn Streaming & Branching'}
            </h3>
            <p className="text-xs text-slate-400 max-w-lg leading-relaxed">
              {activeSession.isTemporary
                ? 'Messages in this temporary session will never be written to local browser storage.'
                : 'Ask multi-turn questions, render formatted Markdown & code blocks, edit prompts to fork branches, or regenerate alternate replies.'}
            </p>
          </div>

          {adminMode && (
            <div className="flex flex-wrap items-center justify-center gap-2 max-w-2xl">
              {ADMIN_AI_STARTERS.map((starter) => (
                <button
                  key={starter.id}
                  type="button"
                  data-testid={`admin-starter-${starter.id}`}
                  onClick={() => onFillPrompt(starter.prompt)}
                  className="px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-700/80 bg-slate-950/80 hover:border-sky-400/50 hover:text-sky-200 text-xs text-slate-300 transition-colors cursor-pointer"
                >
                  {starter.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3" data-testid="chat-thread-list">
          {thread.map((msg) => {
            if (msg.role === 'user') {
              const isEditing = editingId === msg.id;
              return (
                <article
                  key={msg.id}
                  data-testid="chat-message-user"
                  className="rounded-lg border border-slate-800 bg-slate-900/75 p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sky-300">You</span>
                      <span className="tabular-nums">{msg.createdAt}</span>
                      {renderBranchSwitcher(msg)}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`chat-edit-branch-btn-${msg.id}`}
                        disabled={isGenerating}
                        onClick={() => {
                          setEditingId(msg.id);
                          setEditingText(msg.content);
                        }}
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" aria-hidden="true" />
                        <span>Edit &amp; Branch</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onFillPrompt(msg.content)}
                        className="text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        Load
                      </button>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        aria-label="Edit prompt to create a new branch"
                        data-testid="chat-edit-branch-textarea"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2.5 py-1 text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-md cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          data-testid="chat-edit-branch-save"
                          disabled={!editingText.trim()}
                          onClick={() => {
                            const updated = editingText.trim();
                            if (!updated) return;
                            setEditingId(null);
                            onEditAndBranchPrompt(msg.id, updated);
                          }}
                          className="px-3 py-1 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md cursor-pointer disabled:opacity-50"
                        >
                          Save &amp; Run Branch
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                      {msg.content}
                    </p>
                  )}

                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums pt-1">
                      {msg.attachments.map((att, idx) => (
                        <span key={att.id}>
                          {idx > 0 ? '· ' : ''}
                          {att.name} ({formatFileSize(att.sizeBytes)})
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              );
            }

            const outLabel =
              ARENA_OUTPUT_MODES.find((o) => o.id === msg.outputMode)?.label ?? msg.outputMode ?? 'Balanced';
            const langLabel =
              ARENA_LANGUAGES.find((l) => l.id === msg.language)?.label ?? msg.language ?? 'English';
            const fallback = getFallbackTarget(msg.providerId);

            return (
              <article
                key={msg.id}
                data-testid="chat-message-assistant"
                className="rounded-lg border border-slate-800 bg-slate-950/85 p-4 space-y-3 min-w-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-semibold text-slate-200 break-words">
                      {(msg.providerId || 'AI').toUpperCase()} · {msg.modelUsed || 'model'}
                      {msg.adminMode ? ' · Admin AI' : ''}
                    </span>
                    {renderBranchSwitcher(msg)}
                  </div>
                  <span>
                    {msg.status === 'streaming'
                      ? 'Streaming live...'
                      : msg.status === 'stopped'
                        ? 'Stopped by user'
                        : msg.status === 'error'
                          ? 'Provider error'
                          : `Completed${msg.latencyMs ? ` · ${msg.latencyMs} ms` : ''}`}
                    {' · '}
                    {msg.createdAt}
                  </span>
                </div>

                {msg.content ? (
                  <div className="space-y-2">
                    <MarkdownMessage content={msg.content} testId="arena-response-text" />
                    {msg.status === 'streaming' && (
                      <div
                        data-testid="arena-streaming-indicator"
                        role="status"
                        aria-live="polite"
                        className="inline-flex items-center gap-2 text-xs text-sky-300 tabular-nums"
                      >
                        <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" aria-hidden="true" />
                        <span>Streaming tokens live... · {msg.content.length} chars</span>
                      </div>
                    )}
                  </div>
                ) : msg.status === 'streaming' ? (
                  <div
                    data-testid="arena-streaming-indicator"
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-2 text-xs text-sky-300"
                  >
                    <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" aria-hidden="true" />
                    <span>Streaming live... Waiting for response...</span>
                  </div>
                ) : null}

                {msg.status === 'error' && msg.errorMessage && (
                  <div
                    data-testid="arena-response-error"
                    className="rounded-md border border-rose-500/35 bg-rose-950/30 p-3 text-xs text-rose-200 space-y-2 min-w-0"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <span className="min-w-0 flex-1 break-words">{msg.errorMessage}</span>
                    </div>
                    {msg.fallbackSuggestionProviderId && (
                      <button
                        type="button"
                        data-testid="arena-explicit-fallback-btn"
                        onClick={() => onRetryWithProvider(msg.id, fallback.modelId)}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md cursor-pointer max-w-full break-words text-left"
                      >
                        {fallback.label}
                      </button>
                    )}
                  </div>
                )}

                <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-900 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                  <span>
                    {outLabel} · {langLabel}
                    {msg.usageTokens ? ` · ~${msg.usageTokens} tokens` : ''}
                  </span>

                  <div className="flex flex-wrap items-center gap-3">
                    {msg.content && (
                      <>
                        <button
                          type="button"
                          data-testid={`chat-copy-msg-btn-${msg.id}`}
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                              <span className="text-emerald-300">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          data-testid={`chat-speak-msg-btn-${msg.id}`}
                          onClick={() => handleSpeakToggle(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 cursor-pointer"
                        >
                          {speakingId === msg.id ? (
                            <>
                              <VolumeX className="w-3 h-3 text-amber-300" aria-hidden="true" />
                              <span className="text-amber-200">Stop</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3 h-3" aria-hidden="true" />
                              <span>Speak</span>
                            </>
                          )}
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      data-testid={`chat-regen-branch-btn-${msg.id}`}
                      disabled={isGenerating}
                      onClick={() => onRegenerateBranch(msg.id)}
                      className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium disabled:opacity-40 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      <span>Regenerate Branch</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
          <div ref={bottomAnchorRef} />
        </div>
      )}
    </div>
  );
}
