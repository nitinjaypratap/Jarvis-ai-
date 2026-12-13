import { useEffect, useState } from 'react';
import {
  BellRing,
  Check,
  ExternalLink,
  Mail,
  MessageSquare,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { JarvisNotification } from '../types/jarvis';
import { WEBSITES } from '../utils/jarvisCommands';
import { resolveApiUrl } from '../lib/api';
import {
  isAccessibilityAutoSendEnabled,
  isNativeAndroid,
  openAccessibilitySettings,
  openExternalUrl,
} from '../lib/nativeBridge';

interface CommsViewProps {
  notifications: JarvisNotification[];
  onMarkNotificationRead: (id: string) => void;
  onReadNotificationsAloud: () => void;
  onRequestExternalLaunch: (label: string, url: string) => void;
}

export function CommsView({
  notifications,
  onMarkNotificationRead,
  onReadNotificationsAloud,
  onRequestExternalLaunch,
}: CommsViewProps) {
  const [platform, setPlatform] = useState<'whatsapp' | 'telegram' | 'email'>('whatsapp');
  const [recipient, setRecipient] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [autoSendEnabled, setAutoSendEnabled] = useState(() => isAccessibilityAutoSendEnabled());

  useEffect(() => {
    const refreshStatus = () => {
      setAutoSendEnabled(isAccessibilityAutoSendEnabled());
    };
    refreshStatus();
    window.addEventListener('focus', refreshStatus);
    document.addEventListener('visibilitychange', refreshStatus);
    return () => {
      window.removeEventListener('focus', refreshStatus);
      document.removeEventListener('visibilitychange', refreshStatus);
    };
  }, [platform]);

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
      const digits = recipient.replace(/[^\d]/g, '');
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
    onRequestExternalLaunch(
      `Open ${platform === 'email' ? 'Email Client' : platform === 'whatsapp' ? 'WhatsApp' : 'Telegram'}`,
      buildLaunchUrl(),
    );
  };

  const unreadCount = notifications.filter((n) => n.unread).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Communications & App Launcher
        </h1>
        <p className="text-sm text-slate-600">
          Launch connected communication tools, compose messages with confirmation, and review notifications.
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
                if (isNativeAndroid()) {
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

          <form onSubmit={handlePreviewLaunch} className="space-y-3">
            <div>
              <label htmlFor="comm-recipient" className="block text-xs font-medium text-slate-600 mb-1">
                {platform === 'email'
                  ? 'Recipient Email'
                  : platform === 'whatsapp'
                    ? 'Recipient Phone (optional, with country code)'
                    : 'Recipient / Channel'}
              </label>
              <input
                id="comm-recipient"
                type="text"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder={
                  platform === 'email'
                    ? 'colleague@company.com'
                    : platform === 'whatsapp'
                      ? '+919876543210'
                      : '@username'
                }
                className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>

            {platform === 'email' && (
              <div>
                <label htmlFor="comm-subject" className="block text-xs font-medium text-slate-600 mb-1">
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

            <div>
              <label htmlFor="comm-message" className="block text-xs font-medium text-slate-600 mb-1">
                Message Draft
              </label>
              <textarea
                id="comm-message"
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write a rough idea or complete message..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>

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
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {platform === 'email' ? (
                  <Mail className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Send className="w-4 h-4" aria-hidden="true" />
                )}
                Review & Open
              </button>
            </div>
            {platform === 'whatsapp' && isNativeAndroid() && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                <p className="text-xs text-slate-600">
                  {autoSendEnabled
                    ? 'Hands-free WhatsApp Auto-Send is active.'
                    : 'WhatsApp opens pre-filled. Tap Enable Auto-Send and turn ON "JARVIS Auto-Send Assistant" to press Send automatically.'}
                </p>
                {!autoSendEnabled && (
                  <button
                    type="button"
                    onClick={() => openAccessibilitySettings()}
                    className="px-2.5 py-1 text-xs font-medium text-sky-700 bg-white border border-sky-200 hover:bg-sky-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Enable Auto-Send
                  </button>
                )}
              </div>
            )}
          </form>
        </section>

        {/* Notifications Reader */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Notifications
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

          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              All caught up. No notifications right now.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {notifications.map((notif) => (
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
