import { useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  Contact,
  ExternalLink,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { JarvisNotification } from '../types/jarvis';
import {
  QUICK_DRAFT_CHIPS,
  WEBSITES,
  filterInternalNotifications,
  normalizeInternationalPhone,
} from '../utils/jarvisCommands';
import { resolveApiUrl } from '../lib/api';
import {
  isNativeAndroid,
  openExternalUrl,
  pickNativeContact,
  startNativeDraftVoiceTyping,
  stopNativeDraftVoiceTyping,
} from '../lib/nativeBridge';

interface CommsViewProps {
  notifications: JarvisNotification[];
  onMarkNotificationRead: (id: string) => void;
  onReadNotificationsAloud: () => void;
  onRequestExternalLaunch: (label: string, url: string) => void;
}

interface DraftSpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function CommsView({
  notifications,
  onMarkNotificationRead,
  onReadNotificationsAloud,
  onRequestExternalLaunch,
}: CommsViewProps) {
  const [platform, setPlatform] = useState<'whatsapp' | 'telegram' | 'email'>('whatsapp');
  const [recipient, setRecipient] = useState('');
  const [pickedContactLabel, setPickedContactLabel] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [isVoiceTyping, setIsVoiceTyping] = useState(false);
  const [composerHint, setComposerHint] = useState<string | null>(null);

  const webRecognitionRef = useRef<DraftSpeechRecognitionInstance | null>(null);
  const voiceBaseDraftRef = useRef<string>('');

  const nativeAndroid = isNativeAndroid();
  const webSpeechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    const handleContactPicked = (event: Event) => {
      const detail = (
        event as CustomEvent<{ phone?: string | null; name?: string | null; error?: string | null }>
      ).detail;
      if (detail?.phone) {
        const formatted = normalizeInternationalPhone(detail.phone);
        setRecipient(formatted);
        setPickedContactLabel(detail.name ? `${detail.name} (${formatted})` : formatted);
        setComposerHint(null);
      } else if (detail?.error && detail.error !== 'cancelled') {
        setComposerHint('No valid phone number was found on the selected contact.');
      }
    };

    const handleNativeDraftSpeech = (event: Event) => {
      const detail = (
        event as CustomEvent<{ text?: string | null; isFinal?: boolean; error?: string | null }>
      ).detail;
      if (detail?.text) {
        const prefix = voiceBaseDraftRef.current.trim();
        const combined = prefix ? `${prefix} ${detail.text}` : detail.text;
        setMessage(combined);
        if (detail.isFinal) {
          voiceBaseDraftRef.current = combined;
          setIsVoiceTyping(false);
        }
        setComposerHint(null);
      } else if (detail?.isFinal) {
        setIsVoiceTyping(false);
        if (detail?.error === 'permission-denied') {
          setComposerHint('Microphone permission is required for Android voice typing.');
        } else if (detail?.error === 'not-available') {
          setComposerHint('Android SpeechRecognizer is unavailable on this device.');
        }
      }
    };

    window.addEventListener('jarvis-contact-picked', handleContactPicked);
    window.addEventListener('jarvis-draft-speech', handleNativeDraftSpeech);
    return () => {
      window.removeEventListener('jarvis-contact-picked', handleContactPicked);
      window.removeEventListener('jarvis-draft-speech', handleNativeDraftSpeech);
    };
  }, []);

  useEffect(() => {
    return () => {
      webRecognitionRef.current?.stop();
      stopNativeDraftVoiceTyping();
    };
  }, []);

  const handlePickFromContacts = async () => {
    setComposerHint(null);
    if (nativeAndroid && pickNativeContact()) {
      return;
    }

    const nav = navigator as Navigator & {
      contacts?: {
        select: (
          properties: string[],
          options?: { multiple?: boolean },
        ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
      };
    };

    if (nav.contacts && typeof nav.contacts.select === 'function') {
      try {
        const contacts = await nav.contacts.select(['name', 'tel'], { multiple: false });
        const rawPhone = contacts[0]?.tel?.[0];
        if (rawPhone) {
          const formatted = normalizeInternationalPhone(rawPhone);
          setRecipient(formatted);
          const contactName = contacts[0]?.name?.[0];
          setPickedContactLabel(contactName ? `${contactName} (${formatted})` : formatted);
        } else {
          setComposerHint('Selected contact does not have a phone number.');
        }
      } catch {
        // User dismissed contact picker or browser blocked picker
      }
      return;
    }

    setComposerHint('Contacts picker opens natively on Android APK; enter number manually on desktop.');
  };

  const stopDraftVoiceTyping = () => {
    setIsVoiceTyping(false);
    webRecognitionRef.current?.stop();
    webRecognitionRef.current = null;
    if (nativeAndroid) {
      stopNativeDraftVoiceTyping();
    }
  };

  const handleToggleVoiceTyping = () => {
    if (isVoiceTyping) {
      stopDraftVoiceTyping();
      return;
    }

    setComposerHint(null);
    voiceBaseDraftRef.current = message;

    if (nativeAndroid && !webSpeechSupported) {
      setIsVoiceTyping(true);
      const started = startNativeDraftVoiceTyping();
      if (!started) {
        setIsVoiceTyping(false);
        setComposerHint('Android SpeechRecognizer could not start.');
      }
      return;
    }

    const SpeechCtor =
      typeof window !== 'undefined'
        ? (window.SpeechRecognition || window.webkitSpeechRecognition)
        : undefined;

    if (!SpeechCtor) {
      if (nativeAndroid && startNativeDraftVoiceTyping()) {
        setIsVoiceTyping(true);
        return;
      }
      setComposerHint('Voice typing requires Android SpeechRecognizer or a supported browser.');
      return;
    }

    const recognition = new SpeechCtor() as DraftSpeechRecognitionInstance;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-IN';

    recognition.onresult = (event) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        const part = event.results[i]?.[0]?.transcript ?? '';
        if (part) {
          transcript += (transcript ? ' ' : '') + part.trim();
        }
      }
      const prefix = voiceBaseDraftRef.current.trim();
      setMessage(prefix ? `${prefix} ${transcript}`.trim() : transcript);
    };

    recognition.onerror = (event) => {
      setIsVoiceTyping(false);
      if (event.error !== 'aborted') {
        setComposerHint(`Voice typing stopped: ${event.error}`);
      }
    };

    recognition.onend = () => {
      setIsVoiceTyping(false);
    };

    webRecognitionRef.current = recognition;
    setIsVoiceTyping(true);
    try {
      recognition.start();
    } catch {
      setIsVoiceTyping(false);
      setComposerHint('Could not access microphone. Check microphone permissions.');
    }
  };

  const handleDraftWithAi = async () => {
    if (!message.trim() && !recipient.trim()) return;
    setDrafting(true);
    setDraftError(null);
    try {
      const prompt = `Draft a concise, polite ${platform} message to ${recipient || 'the recipient'}${subject ? ` regarding "${subject}"` : ''}. Context/notes: ${message || 'Follow up professionally.'}`;
      const res = await fetch(resolveApiUrl('/api/jarvis/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: prompt }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not draft message.');
      }
      const drafted =
        data.plan?.payload?.messageBody ||
        data.plan?.resultText ||
        '';
      if (drafted) {
        setMessage(drafted);
      }
    } catch (err: unknown) {
      setDraftError(err instanceof Error ? err.message : 'Failed to draft message.');
    } finally {
      setDrafting(false);
    }
  };

  const buildLaunchUrl = () => {
    const encodedBody = encodeURIComponent(message.trim());
    if (platform === 'whatsapp') {
      const normalized = normalizeInternationalPhone(recipient);
      const digits = normalized.replace(/[^\d]/g, '');
      return digits
        ? `https://wa.me/${digits}?text=${encodedBody}`
        : `https://wa.me/?text=${encodedBody}`;
    }
    if (platform === 'telegram') {
      return `https://t.me/share/url?url=&text=${encodedBody}`;
    }
    const encodedSubject = encodeURIComponent(subject.trim() || 'Message from JARVIS');
    return `mailto:${encodeURIComponent(recipient.trim())}?subject=${encodedSubject}&body=${encodedBody}`;
  };

  const handlePreviewLaunch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    if (isVoiceTyping) {
      stopDraftVoiceTyping();
    }
    onRequestExternalLaunch(
      `Open ${platform === 'email' ? 'Email Client' : platform === 'whatsapp' ? 'WhatsApp' : 'Telegram'}`,
      buildLaunchUrl(),
    );
  };

  const internalNotifications = filterInternalNotifications(notifications);
  const unreadCount = internalNotifications.filter((n) => n.unread).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Communications & App Launcher
        </h1>
        <p className="text-sm text-slate-600">
          Launch connected tools, compose messages with contacts and voice typing, and review JARVIS alerts.
        </p>
      </div>

      {/* Quick Launch Grid */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">
          Web Application Launcher
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {Object.entries(WEBSITES).map(([key, site]) => (
            <a
              key={key}
              href={site.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (nativeAndroid) {
                  e.preventDefault();
                  openExternalUrl(site.url);
                }
              }}
              className="group p-4 border border-slate-200 hover:border-sky-300 rounded-xl flex items-start justify-between gap-3 transition-colors"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-xs text-slate-500">{site.category}</p>
                <p className="text-sm font-semibold text-slate-900 group-hover:text-sky-800">
                  {site.label}
                </p>
                <p className="text-xs text-slate-600 truncate">
                  {site.description}
                </p>
              </div>
              <ExternalLink
                className="w-4 h-4 text-slate-400 group-hover:text-sky-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
            </a>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Message Composer */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Message & Email Composer
              </h2>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['whatsapp', 'telegram', 'email'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                    platform === p
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handlePreviewLaunch} className="space-y-4">
            {/* Phone / Recipient Field */}
            <div>
              <label htmlFor="comm-recipient" className="block text-xs font-medium text-slate-600 mb-1.5">
                {platform === 'email'
                  ? 'Recipient Email'
                  : platform === 'whatsapp'
                    ? 'Recipient Phone (optional, with country code)'
                    : 'Recipient / Channel'}
              </label>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  id="comm-recipient"
                  type="text"
                  value={recipient}
                  onChange={(e) => {
                    setRecipient(e.target.value);
                    setPickedContactLabel(null);
                  }}
                  placeholder={
                    platform === 'email'
                      ? 'colleague@company.com'
                      : platform === 'whatsapp'
                        ? '+919876543210'
                        : '@username'
                  }
                  className="flex-1 min-w-[180px] px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
                {platform === 'whatsapp' && (
                  <button
                    type="button"
                    onClick={() => void handlePickFromContacts()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Contact className="w-3.5 h-3.5" aria-hidden="true" />
                    Pick from Contacts
                  </button>
                )}
              </div>
              {pickedContactLabel && platform === 'whatsapp' && (
                <p className="mt-1 text-xs text-sky-700">
                  Selected: {pickedContactLabel}
                </p>
              )}
            </div>

            {platform === 'email' && (
              <div>
                <label htmlFor="comm-subject" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Subject
                </label>
                <input
                  id="comm-subject"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Project status update"
                  className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
            )}

            {/* Quick Message Chips + Message Draft with Voice Typing */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="comm-message" className="block text-xs font-medium text-slate-600">
                  Message Draft
                </label>
                <button
                  type="button"
                  onClick={handleToggleVoiceTyping}
                  aria-label={isVoiceTyping ? 'Stop voice typing' : 'Start voice typing'}
                  aria-pressed={isVoiceTyping}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isVoiceTyping
                      ? 'bg-red-600 text-white border-red-600 hover:bg-red-700'
                      : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
                  }`}
                >
                  {isVoiceTyping ? (
                    <>
                      <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                      Listening...
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                      Voice Typing
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick message templates">
                {QUICK_DRAFT_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setMessage(chip);
                      voiceBaseDraftRef.current = chip;
                    }}
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-sky-50 hover:text-sky-800 border border-slate-200 hover:border-sky-300 rounded-lg transition-colors cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <textarea
                id="comm-message"
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write a rough idea, pick a quick chip, or tap Voice Typing..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>

            {composerHint && (
              <p className="text-xs text-slate-600">{composerHint}</p>
            )}

            {draftError && (
              <p role="alert" className="text-xs text-red-700">
                {draftError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={drafting || (!message.trim() && !recipient.trim())}
                onClick={() => void handleDraftWithAi()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                {drafting ? 'Drafting...' : 'Polish with JARVIS'}
              </button>

              <button
                type="submit"
                disabled={!message.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {platform === 'email' ? (
                  <Mail className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Send className="w-4 h-4" aria-hidden="true" />
                )}
                Review & Open
              </button>
            </div>
          </form>
        </section>

        {/* JARVIS-Internal Notifications Reader (no real WhatsApp chats) */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                JARVIS Notifications
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                · {unreadCount} unread
              </span>
            </div>
            <button
              type="button"
              onClick={onReadNotificationsAloud}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              Read Aloud
            </button>
          </div>

          {internalNotifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              All caught up. No JARVIS system alerts right now.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {internalNotifications.map((notif) => (
                <li
                  key={notif.id}
                  className="py-3.5 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs text-slate-500">
                      <span className="font-medium text-slate-700">{notif.app}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{notif.sender}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">{notif.timeLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{notif.unread ? 'Unread' : 'Read'}</span>
                    </p>
                    <p className="text-sm text-slate-800">{notif.preview}</p>
                  </div>
                  {notif.unread && (
                    <button
                      type="button"
                      onClick={() => onMarkNotificationRead(notif.id)}
                      aria-label={`Mark notification from ${notif.sender} as read`}
                      className="p-1.5 text-slate-400 hover:text-emerald-600 transition-colors shrink-0 cursor-pointer"
                    >
                      <Check className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
