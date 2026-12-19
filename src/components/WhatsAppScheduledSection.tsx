import { useEffect, useRef, useState } from 'react';
import { CalendarClock, CheckCircle2, Edit3, Send, Trash2, X } from 'lucide-react';
import type { JarvisContact } from '../types/jarvis';
import {
  type ScheduledWhatsAppMessage,
  buildWaMeUrl,
  formatScheduledCountdown,
} from '../utils/appCentre';
import { normalizeInternationalPhone } from '../utils/jarvisCommands';
import { openExternalUrl } from '../lib/nativeBridge';
import { VoiceDictationButton } from './VoiceDictationButton';

interface WhatsAppScheduledSectionProps {
  contacts: JarvisContact[];
  scheduledMessages: ScheduledWhatsAppMessage[];
  onSaveScheduled: (msg: ScheduledWhatsAppMessage) => void;
  onCancelScheduled: (id: string) => void;
  onSendNow: (msg: ScheduledWhatsAppMessage) => void;
}

function getDefaultFutureDateTime(): { date: string; time: string } {
  const future = new Date(Date.now() + 60 * 60_000);
  const y = future.getFullYear();
  const m = String(future.getMonth() + 1).padStart(2, '0');
  const d = String(future.getDate()).padStart(2, '0');
  const hh = String(future.getHours()).padStart(2, '0');
  const mm = String(future.getMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

export function WhatsAppScheduledSection({
  contacts,
  scheduledMessages,
  onSaveScheduled,
  onCancelScheduled,
  onSendNow,
}: WhatsAppScheduledSectionProps) {
  const defaultFuture = getDefaultFutureDateTime();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [contactInput, setContactInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [messageText, setMessageText] = useState('');
  const [dateStr, setDateStr] = useState(defaultFuture.date);
  const [timeStr, setTimeStr] = useState(defaultFuture.time);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const nameRef = useRef<HTMLInputElement | null>(null);
  const phoneRef = useRef<HTMLInputElement | null>(null);
  const msgRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);

  const handlePickContact = (contactId: string) => {
    const found = contacts.find((c) => c.id === contactId);
    if (!found) return;
    setContactInput(found.name);
    setPhoneInput(found.phone);
    setFormError(null);
  };

  const resetForm = () => {
    const nextFuture = getDefaultFutureDateTime();
    setEditingId(null);
    setContactInput('');
    setPhoneInput('');
    setMessageText('');
    setDateStr(nextFuture.date);
    setTimeStr(nextFuture.time);
    setFormError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const cleanName = contactInput.trim() || phoneInput.trim();
    const cleanMsg = messageText.trim();
    if (!cleanName) {
      setFormError('Pick a contact or enter a recipient name.');
      return;
    }
    if (!cleanMsg) {
      setFormError('Write the WhatsApp message to schedule.');
      return;
    }
    if (!dateStr || !timeStr) {
      setFormError('Select a future date and time.');
      return;
    }

    const scheduledDate = new Date(`${dateStr}T${timeStr}:00`);
    if (Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now()) {
      setFormError('Please pick a future date and time.');
      return;
    }

    const normalizedPhone = phoneInput.trim()
      ? normalizeInternationalPhone(phoneInput.trim())
      : contacts.find((c) => c.name.toLowerCase() === cleanName.toLowerCase())?.phone || '';

    const record: ScheduledWhatsAppMessage = {
      id: editingId || `sched_wa_${Date.now()}`,
      contactName: cleanName,
      phone: normalizedPhone,
      message: cleanMsg,
      scheduledAtIso: scheduledDate.toISOString(),
      status: 'scheduled',
      createdAtIso: new Date().toISOString(),
    };

    onSaveScheduled(record);
    setFormSuccess(
      editingId
        ? `Updated scheduled message for ${cleanName}.`
        : `Scheduled message to ${cleanName} (${formatScheduledCountdown(record.scheduledAtIso)}).`,
    );
    resetForm();
  };

  const handleStartEdit = (item: ScheduledWhatsAppMessage) => {
    const dt = new Date(item.scheduledAtIso);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    setEditingId(item.id);
    setContactInput(item.contactName);
    setPhoneInput(item.phone);
    setMessageText(item.message);
    setDateStr(`${y}-${m}-${d}`);
    setTimeStr(`${hh}:${mm}`);
    setFormError(null);
    setFormSuccess(null);
  };

  const pendingItems = scheduledMessages
    .filter((m) => m.status === 'scheduled')
    .sort((a, b) => new Date(a.scheduledAtIso).getTime() - new Date(b.scheduledAtIso).getTime());

  const sentItems = scheduledMessages
    .filter((m) => m.status === 'sent')
    .sort((a, b) => new Date(b.sentAtIso || b.scheduledAtIso).getTime() - new Date(a.sentAtIso || a.scheduledAtIso).getTime());

  return (
    <section
      id="whatsapp-schedule-section"
      aria-label="Schedule WhatsApp Message"
      className="glass-panel rounded-xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-100">Schedule Message</h2>
        </div>
        <span className="text-xs text-slate-400">
          Auto-checked every 30s · Saved locally
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <label htmlFor="sched-wa-contact-select" className="block text-xs font-medium text-slate-300 mb-1">
              Pick Contact
            </label>
            <select
              id="sched-wa-contact-select"
              defaultValue=""
              onChange={(e) => handlePickContact(e.target.value)}
              className="w-full px-3 py-2 text-xs text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            >
              <option value="">Choose saved contact…</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.phone})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label htmlFor="sched-wa-name" className="block text-xs font-medium text-slate-300 mb-1">
              Recipient Name
            </label>
            <div className="flex items-center gap-1.5">
              <input
                ref={nameRef}
                id="sched-wa-name"
                type="text"
                value={contactInput}
                onChange={(e) => setContactInput(e.target.value)}
                placeholder="e.g. Mom"
                className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
              <VoiceDictationButton
                value={contactInput}
                onChangeValue={setContactInput}
                inputRef={nameRef}
                size="xs"
                label="Dictate recipient name"
              />
            </div>
          </div>
          <div className="md:col-span-4">
            <label htmlFor="sched-wa-phone" className="block text-xs font-medium text-slate-300 mb-1">
              Phone Number
            </label>
            <div className="flex items-center gap-1.5">
              <input
                ref={phoneRef}
                id="sched-wa-phone"
                type="text"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+919876543210"
                className="flex-1 min-w-0 px-3 py-2 text-sm font-mono text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
              <VoiceDictationButton
                value={phoneInput}
                onChangeValue={setPhoneInput}
                inputRef={phoneRef}
                size="xs"
                label="Dictate phone number"
              />
            </div>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label htmlFor="sched-wa-message" className="block text-xs font-medium text-slate-300">
              Message
            </label>
            <VoiceDictationButton
              value={messageText}
              onChangeValue={setMessageText}
              inputRef={msgRef}
              size="xs"
              label="Dictate scheduled message"
            />
          </div>
          <textarea
            ref={msgRef}
            id="sched-wa-message"
            rows={2}
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            placeholder="Write your future WhatsApp message…"
            className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-4">
            <label htmlFor="sched-wa-date" className="block text-xs font-medium text-slate-300 mb-1">
              Date
            </label>
            <input
              id="sched-wa-date"
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="sched-wa-time" className="block text-xs font-medium text-slate-300 mb-1">
              Time
            </label>
            <input
              id="sched-wa-time"
              type="time"
              value={timeStr}
              onChange={(e) => setTimeStr(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
          </div>
          <div className="sm:col-span-4 flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
              {editingId ? 'Update Schedule' : 'Schedule Message'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                aria-label="Cancel edit"
                className="p-2 text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </form>

      {formError && (
        <p role="alert" className="text-xs font-medium text-rose-300">
          {formError}
        </p>
      )}
      {formSuccess && (
        <p role="status" className="text-xs font-medium text-emerald-300">
          {formSuccess}
        </p>
      )}

      {/* Scheduled Messages List */}
      <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-300">Scheduled Messages</h3>
          <span className="text-xs font-mono text-sky-300 tabular-nums">{pendingItems.length}</span>
        </div>
        {pendingItems.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">No future WhatsApp messages scheduled yet.</p>
        ) : (
          <ul className="divide-y divide-slate-800/80">
            {pendingItems.map((item) => (
              <li key={item.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-100">{item.contactName}</span>
                    {item.phone && (
                      <span className="text-xs font-mono text-slate-400">{item.phone}</span>
                    )}
                    <span className="text-xs font-medium text-emerald-300">
                      · {formatScheduledCountdown(item.scheduledAtIso, now)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 break-words">{item.message}</p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {new Date(item.scheduledAtIso).toLocaleString('en-US', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSendNow(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-lg cursor-pointer"
                  >
                    <Send className="w-3 h-3" aria-hidden="true" />
                    Send Now
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartEdit(item)}
                    aria-label={`Edit scheduled message to ${item.contactName}`}
                    className="p-1.5 text-slate-300 hover:text-sky-300 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onCancelScheduled(item.id)}
                    aria-label={`Cancel scheduled message to ${item.contactName}`}
                    className="p-1.5 text-slate-400 hover:text-rose-400 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Sent History */}
      {sentItems.length > 0 && (
        <div className="space-y-2 pt-3 border-t border-slate-800/80">
          <h3 className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            Sent History ({sentItems.length})
          </h3>
          <ul className="divide-y divide-slate-800/60">
            {sentItems.slice(0, 10).map((item) => (
              <li key={item.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <span className="font-medium text-slate-200">{item.contactName}:</span>{' '}
                  <span className="text-slate-400 truncate">{item.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => openExternalUrl(buildWaMeUrl(item.phone, item.message))}
                  className="text-sky-300 hover:underline shrink-0 cursor-pointer"
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
