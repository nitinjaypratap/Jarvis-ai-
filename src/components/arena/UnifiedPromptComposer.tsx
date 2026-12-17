import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Check,
  ChevronDown,
  Code2,
  Cpu,
  FileAudio,
  FileText,
  Film,
  Image as ImageIcon,
  Languages,
  LayoutTemplate,
  Mic,
  MicOff,
  Paperclip,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ArenaAttachment,
  ArenaLanguage,
  ArenaModeId,
  ArenaModelOption,
  ArenaOutputMode,
  ArenaPromptTemplate,
} from '../../types/arena';
import {
  ARENA_LANGUAGES,
  ARENA_OUTPUT_MODES,
  ARENA_PROMPT_TEMPLATES,
  MAX_COMPOSER_ATTACHMENTS,
  MAX_TEXT_PREVIEW_CHARS,
  applyPromptTemplate,
  classifyAttachmentKind,
  formatFileSize,
  isTextReadableFile,
  validateAttachmentBatch,
} from '../../utils/arenaComposer';
import { startNativeDraftVoiceTyping, stopNativeDraftVoiceTyping } from '../../lib/nativeBridge';

interface UnifiedPromptComposerProps {
  activeMode: ArenaModeId;
  prompt: string;
  onPromptChange: (next: string) => void;
  attachments: ArenaAttachment[];
  onAddAttachments: (next: ArenaAttachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  catalog: ArenaModelOption[];
  selectedModelIds: string[];
  onToggleModel: (modelId: string) => void;
  outputMode: ArenaOutputMode;
  onOutputModeChange: (next: ArenaOutputMode) => void;
  language: ArenaLanguage;
  onLanguageChange: (next: ArenaLanguage) => void;
  isGenerating: boolean;
  canRegenerate: boolean;
  onSubmit: () => void;
  onStop: () => void;
  onRegenerate: () => void;
  onClear: () => void;
  onTemplateModeHint?: (targetMode: ArenaModeId) => void;
}

type SpeechRecognitionCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function readBlobAsBase64(file: Blob): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : undefined);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

async function fileToAttachment(
  file: File,
  source: ArenaAttachment['source'],
): Promise<ArenaAttachment> {
  const kind = classifyAttachmentKind(file.name, file.type);
  let previewUrl: string | undefined;
  let textPreview: string | undefined;
  let base64Data: string | undefined;

  if (kind === 'image') {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      previewUrl = URL.createObjectURL(file);
    }
    if (file.size <= 1.5 * 1024 * 1024) {
      base64Data = await readBlobAsBase64(file);
    }
  } else if (isTextReadableFile(file.name, file.type)) {
    try {
      const content = await file.text();
      textPreview = content.slice(0, MAX_TEXT_PREVIEW_CHARS);
    } catch {
      textPreview = undefined;
    }
  }

  return {
    id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name || `capture-${Date.now()}.png`,
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    kind,
    previewUrl,
    textPreview,
    base64Data,
    source,
    addedAt: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
  };
}

export function UnifiedPromptComposer({
  activeMode,
  prompt,
  onPromptChange,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  catalog,
  selectedModelIds,
  onToggleModel,
  outputMode,
  onOutputModeChange,
  language,
  onLanguageChange,
  isGenerating,
  canRegenerate,
  onSubmit,
  onStop,
  onRegenerate,
  onClear,
  onTemplateModeHint,
}: UnifiedPromptComposerProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);

  // Webcam / Camera modal state for desktop & browser fallback
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const speechRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);

  const isBattleMode = activeMode === 'battle';

  const selectedModelObjects = useMemo(
    () => catalog.filter((m) => selectedModelIds.includes(m.id)),
    [catalog, selectedModelIds],
  );

  // Auto-resize textarea smoothly within reasonable bounds
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, Math.max(56, el.scrollHeight))}px`;
  }, [prompt]);

  const stopCameraStream = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopCameraStream();
      try {
        speechRef.current?.stop();
      } catch {
        // Ignore cleanup stop errors
      }
    };
  }, [stopCameraStream]);

  // Listen for native Android draft voice typing transcripts when inside APK WebView
  useEffect(() => {
    const onNativeDraftSpeech = (event: Event) => {
      if (!isVoiceListening) return;
      const detail = (event as CustomEvent<{ text?: string; isFinal?: boolean }>).detail;
      if (detail?.text) {
        onPromptChange(prompt ? `${prompt.trimEnd()} ${detail.text}` : detail.text);
        if (detail.isFinal) {
          setIsVoiceListening(false);
          setVoiceStatus('Voice captured.');
        }
      }
    };
    window.addEventListener('jarvis-draft-voice-result', onNativeDraftSpeech);
    return () => window.removeEventListener('jarvis-draft-voice-result', onNativeDraftSpeech);
  }, [isVoiceListening, onPromptChange, prompt]);

  const ingestFiles = useCallback(
    async (files: FileList | File[], source: ArenaAttachment['source']) => {
      const fileArray = Array.from(files);
      if (fileArray.length === 0) return;

      const { acceptedCount, errors } = validateAttachmentBatch(
        attachments.length,
        fileArray.map((f) => ({ name: f.name, sizeBytes: f.size })),
      );
      setAttachmentNotice(errors.length > 0 ? errors[0] : null);

      if (acceptedCount <= 0) return;
      const validFiles = fileArray
        .filter((f) => f.size <= 25 * 1024 * 1024)
        .slice(0, acceptedCount);

      const converted = await Promise.all(validFiles.map((f) => fileToAttachment(f, source)));
      onAddAttachments(converted);
    },
    [attachments.length, onAddAttachments],
  );

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void ingestFiles(e.dataTransfer.files, 'drop');
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    const pastedFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) pastedFiles.push(file);
      }
    }

    if (pastedFiles.length > 0) {
      e.preventDefault();
      void ingestFiles(pastedFiles, 'paste');
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') {
      if (showTemplates || showModelPicker) {
        e.preventDefault();
        setShowTemplates(false);
        setShowModelPicker(false);
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isGenerating && (prompt.trim().length > 0 || attachments.length > 0)) {
        onSubmit();
      }
    }
  };

  const handleToggleVoice = () => {
    if (isVoiceListening) {
      try {
        speechRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      stopNativeDraftVoiceTyping();
      setIsVoiceListening(false);
      setVoiceStatus(null);
      return;
    }

    const langConfig = ARENA_LANGUAGES.find((l) => l.id === language) ?? ARENA_LANGUAGES[0];
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = langConfig.speechLocale;
        rec.continuous = false;
        rec.interimResults = true;
        const baseText = prompt.trimEnd();
        rec.onresult = (evt) => {
          let combined = '';
          for (let i = 0; i < evt.results.length; i += 1) {
            combined += evt.results[i][0]?.transcript || '';
          }
          const clean = combined.trim();
          if (clean) {
            onPromptChange(baseText ? `${baseText} ${clean}` : clean);
          }
        };
        rec.onerror = (evt) => {
          setIsVoiceListening(false);
          setVoiceStatus(
            evt.error === 'not-allowed'
              ? 'Microphone permission denied.'
              : 'Speech recognition unavailable right now.',
          );
        };
        rec.onend = () => {
          setIsVoiceListening(false);
        };
        speechRef.current = rec;
        rec.start();
        setIsVoiceListening(true);
        setVoiceStatus(`Listening (${langConfig.label})...`);
        return;
      } catch {
        // Fall through to native bridge
      }
    }

    if (startNativeDraftVoiceTyping()) {
      setIsVoiceListening(true);
      setVoiceStatus(`Native voice listening (${langConfig.label})...`);
      return;
    }

    setVoiceStatus('Voice dictation is unavailable in this browser.');
  };

  const handleOpenCamera = async () => {
    setCameraError(null);
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        cameraStreamRef.current = stream;
        setCameraModalOpen(true);
        requestAnimationFrame(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            void videoRef.current.play().catch(() => undefined);
          }
        });
        return;
      } catch {
        // Fall back to mobile native camera input capture if webcam permission/device unavailable
      }
    }

    cameraInputRef.current?.click();
  };

  const handleCaptureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera stream is not ready yet.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `camera-capture-${Date.now()}.png`, { type: 'image/png' });
      void ingestFiles([file], 'camera');
      stopCameraStream();
      setCameraModalOpen(false);
    }, 'image/png');
  };

  const handlePickTemplate = (tpl: ArenaPromptTemplate) => {
    onPromptChange(applyPromptTemplate(prompt, tpl));
    if (tpl.recommendedOutputMode) {
      onOutputModeChange(tpl.recommendedOutputMode);
    }
    if (tpl.language) {
      onLanguageChange(tpl.language);
    }
    if (tpl.targetMode && tpl.targetMode !== activeMode) {
      onTemplateModeHint?.(tpl.targetMode);
    }
    setShowTemplates(false);
    textareaRef.current?.focus();
  };

  const canSubmit = !isGenerating && (prompt.trim().length > 0 || attachments.length > 0);
  const modelButtonSummary =
    selectedModelObjects.length === 0
      ? 'Select Model'
      : selectedModelObjects.length === 1
        ? selectedModelObjects[0].modelName
        : `${selectedModelObjects.length} Models Selected`;

  return (
    <section
      aria-label="Unified Prompt Composer"
      data-testid="unified-prompt-composer"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative rounded-xl border transition-colors bg-slate-900/85 backdrop-blur-md p-3.5 sm:p-4 space-y-3 ${
        isDragOver
          ? 'border-sky-400 ring-2 ring-sky-400/30 bg-slate-900'
          : 'border-slate-800'
      }`}
    >
      {/* Hidden native inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        data-testid="composer-file-input"
        aria-label="Attach files"
        accept="image/*,audio/*,video/*,.pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.java,.kt,.go,.rs,.cpp,.c,.css,.html,.xml,.yaml,.yml,.sql,.sh"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void ingestFiles(e.target.files, 'picker');
            e.target.value = '';
          }
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Capture photo from camera"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void ingestFiles(e.target.files, 'camera');
            e.target.value = '';
          }
        }}
      />

      {/* Drag & drop visual prompt */}
      {isDragOver && (
        <div className="absolute inset-0 z-20 rounded-xl bg-slate-950/90 border-2 border-dashed border-sky-400 flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Upload className="w-6 h-6 text-sky-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-100">
            Drop images, code files, documents, audio or video
          </p>
          <p className="text-xs text-slate-400 tabular-nums">
            Up to {MAX_COMPOSER_ATTACHMENTS} attachments · 25 MB max per file
          </p>
        </div>
      )}

      {/* Top Configuration Strip: Model Selector, Output Mode, Language, Templates */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Model selector popover trigger */}
          <div className="relative">
            <button
              type="button"
              data-testid="composer-model-selector-btn"
              onClick={() => {
                setShowModelPicker((prev) => !prev);
                setShowTemplates(false);
              }}
              aria-expanded={showModelPicker}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-100 bg-slate-950 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[170px] sm:max-w-[220px]">{modelButtonSummary}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            </button>

            {showModelPicker && (
              <div
                role="dialog"
                aria-label={isBattleMode ? 'Select 2 or more models for Battle' : 'Select AI Model'}
                className="absolute left-0 bottom-full mb-2 w-72 sm:w-80 z-30 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl p-2 space-y-1 max-h-72 overflow-y-auto"
              >
                <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-400 border-b border-slate-800">
                  <span>
                    {isBattleMode
                      ? 'Select models to compare (2+)'
                      : 'Choose active model'}
                  </span>
                  <button
                    type="button"
                    aria-label="Close model picker"
                    onClick={() => setShowModelPicker(false)}
                    className="p-1 text-slate-400 hover:text-slate-100 rounded cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                {(() => {
                  const seenProviders = new Set<string>();
                  return catalog.map((model) => {
                    const selected = selectedModelIds.includes(model.id);
                    const isFirstForProvider = !seenProviders.has(model.providerId);
                    seenProviders.add(model.providerId);
                    return (
                      <button
                        key={model.id}
                        type="button"
                        data-testid={
                          isFirstForProvider
                            ? `model-option-${model.providerId}`
                            : `model-option-${model.id}`
                        }
                        onClick={() => {
                          onToggleModel(model.id);
                          if (!isBattleMode) setShowModelPicker(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                          selected
                            ? 'bg-sky-500/15 text-slate-100 border border-sky-400/35'
                            : 'text-slate-300 hover:bg-slate-900 border border-transparent'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{model.providerLabel}</div>
                          <div className="text-[11px] text-slate-400 truncate font-mono">
                            {model.modelName} · {model.isLocal ? 'Local' : 'Cloud'}
                            {typeof model.configured === 'boolean'
                              ? model.configured
                                ? ' · Ready'
                                : ' · Unconfigured'
                              : ''}
                          </div>
                        </div>
                        {selected && <Check className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  });
                })()}
              </div>
            )}
          </div>

          {/* Output mode select */}
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 bg-slate-950 border border-slate-700 rounded-lg px-2.5 min-h-[36px]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span className="sr-only">Output Mode</span>
            <select
              aria-label="Output Mode"
              data-testid="composer-output-mode"
              value={outputMode}
              onChange={(e) => onOutputModeChange(e.target.value as ArenaOutputMode)}
              className="bg-transparent text-xs font-medium text-slate-100 focus:outline-none py-1 cursor-pointer"
            >
              {ARENA_OUTPUT_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          {/* Language selector */}
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 bg-slate-950 border border-slate-700 rounded-lg px-2.5 min-h-[36px]">
            <Languages className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span className="sr-only">Prompt Language</span>
            <select
              aria-label="Prompt Language"
              data-testid="composer-language-select"
              value={language}
              onChange={(e) => onLanguageChange(e.target.value as ArenaLanguage)}
              className="bg-transparent text-xs font-medium text-slate-100 focus:outline-none py-1 cursor-pointer"
            >
              {ARENA_LANGUAGES.map((lang) => (
                <option key={lang.id} value={lang.id}>
                  {lang.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Templates button */}
        <div className="relative">
          <button
            type="button"
            data-testid="composer-templates-btn"
            onClick={() => {
              setShowTemplates((prev) => !prev);
              setShowModelPicker(false);
            }}
            aria-expanded={showTemplates}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
            <span>Templates</span>
          </button>

          {showTemplates && (
            <div
              role="dialog"
              aria-label="Prompt templates"
              className="absolute right-0 bottom-full mb-2 w-72 sm:w-80 z-30 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl p-2 space-y-1 max-h-72 overflow-y-auto"
            >
              <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-400 border-b border-slate-800">
                <span>Insert Prompt Template</span>
                <button
                  type="button"
                  aria-label="Close templates"
                  onClick={() => setShowTemplates(false)}
                  className="p-1 text-slate-400 hover:text-slate-100 rounded cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              {ARENA_PROMPT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`template-item-${tpl.id}`}
                  onClick={() => handlePickTemplate(tpl)}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-900 transition-colors space-y-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{tpl.title}</span>
                    <span className="text-[11px] text-slate-500 uppercase">{tpl.category}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-2">{tpl.prompt}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Attachment Preview List */}
      {attachments.length > 0 && (
        <div
          aria-label="Attached files"
          className="flex flex-wrap items-center gap-2 pt-1"
        >
          {attachments.map((att) => (
            <div
              key={att.id}
              data-testid={`attachment-chip-${att.name}`}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs max-w-[230px]"
            >
              {att.kind === 'image' && att.previewUrl ? (
                <img
                  src={att.previewUrl}
                  alt={att.name}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded object-cover shrink-0 border border-slate-700"
                />
              ) : att.kind === 'image' ? (
                <ImageIcon className="w-4 h-4 text-cyan-300 shrink-0" aria-hidden="true" />
              ) : att.kind === 'code' ? (
                <Code2 className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
              ) : att.kind === 'audio' ? (
                <FileAudio className="w-4 h-4 text-violet-300 shrink-0" aria-hidden="true" />
              ) : att.kind === 'video' ? (
                <Film className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
              ) : (
                <FileText className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
              )}

              <div className="min-w-0 flex-1">
                <div className="font-medium text-slate-200 truncate">{att.name}</div>
                <div className="text-[11px] text-slate-400 tabular-nums">
                  {formatFileSize(att.sizeBytes)} · {att.source}
                </div>
              </div>

              <button
                type="button"
                aria-label={`Remove attachment ${att.name}`}
                onClick={() => onRemoveAttachment(att.id)}
                className="p-1 text-slate-400 hover:text-rose-300 rounded cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      {(attachmentNotice || voiceStatus) && (
        <p className="text-xs text-sky-300" role="status">
          {attachmentNotice || voiceStatus}
        </p>
      )}

      {/* Main Prompt Input */}
      <textarea
        ref={textareaRef}
        data-testid="arena-prompt-textarea"
        aria-label="AI Arena prompt input"
        value={prompt}
        onChange={(e) => onPromptChange(e.target.value)}
        onPaste={handlePaste}
        onKeyDown={handleKeyDown}
        rows={2}
        placeholder={
          isBattleMode
            ? 'Ask once to compare selected models side-by-side (supports English, हिन्दी, Hinglish, paste & drag-drop)...'
            : 'Type a prompt, paste an image, drop code/docs, or tap Voice...'
        }
        className="w-full resize-none bg-slate-950/90 border border-slate-800 focus:border-sky-400 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 leading-relaxed"
      />

      {/* Bottom Action Bar: Media Inputs + Execution Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="composer-attach-btn"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[40px] text-xs font-medium text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Paperclip className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Attach</span>
          </button>

          <button
            type="button"
            data-testid="composer-camera-btn"
            onClick={() => void handleOpenCamera()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[40px] text-xs font-medium text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            <span className="hidden sm:inline">Camera</span>
          </button>

          <button
            type="button"
            data-testid="composer-voice-btn"
            onClick={handleToggleVoice}
            aria-pressed={isVoiceListening}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[40px] text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isVoiceListening
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-200'
            }`}
          >
            {isVoiceListening ? (
              <MicOff className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
            ) : (
              <Mic className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            )}
            <span>{isVoiceListening ? 'Listening' : 'Voice'}</span>
          </button>

          <span className="hidden md:inline text-[11px] text-slate-500 ml-1 tabular-nums">
            {prompt.length} chars · {attachments.length}/{MAX_COMPOSER_ATTACHMENTS} files
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {(prompt.length > 0 || attachments.length > 0) && (
            <button
              type="button"
              data-testid="composer-clear-btn"
              onClick={() => {
                setAttachmentNotice(null);
                onClear();
              }}
              aria-label="Clear prompt and attachments"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[40px] text-xs font-medium text-slate-300 hover:text-rose-200 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          )}

          {canRegenerate && !isGenerating && (
            <button
              type="button"
              data-testid="composer-regenerate-btn"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] text-xs font-medium text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Regenerate</span>
            </button>
          )}

          {isGenerating ? (
            <button
              type="button"
              data-testid="composer-stop-btn"
              onClick={onStop}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 min-h-[40px] text-xs font-semibold text-rose-100 bg-rose-600 hover:bg-rose-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="composer-send-btn"
              disabled={!canSubmit}
              onClick={onSubmit}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 min-h-[40px] text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isBattleMode ? 'Queue Battle' : 'Submit'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Camera Snapshot Modal */}
      {cameraModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Camera snapshot capture"
            className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">Capture Image for Prompt</h3>
                <button
                  type="button"
                  aria-label="Close camera capture"
                  onClick={() => {
                    stopCameraStream();
                    setCameraModalOpen(false);
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <video
                ref={videoRef}
                muted
                playsInline
                className="w-full aspect-video rounded-lg bg-slate-950 object-cover border border-slate-800"
              />
              {cameraError && <p className="text-xs text-rose-300">{cameraError}</p>}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stopCameraStream();
                    setCameraModalOpen(false);
                  }}
                  className="px-3 py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCaptureCameraFrame}
                  className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                >
                  Capture Photo
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}
