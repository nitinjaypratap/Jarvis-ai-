import { useMemo, useState } from 'react';
import {
  Mail,
  MessageSquare,
  Mic,
  Phone,
  Plus,
  Search,
  Star,
  Trash2,
  UserPlus,
  Video,
} from 'lucide-react';
import type { ContactProfile, JarvisContact } from '../types/jarvis';
import { getContactInitials, normalizeInternationalPhone } from '../utils/jarvisCommands';
import { searchJarvisContacts } from '../utils/jarvisV2Engine';

interface ContactsCenterViewProps {
  contacts: JarvisContact[];
  onAddContact: (input: {
    name: string;
    phone: string;
    label?: string;
    email?: string;
    telegramHandle?: string;
    whatsappAvailable: boolean;
  }) => void;
  onToggleFavorite: (id: string) => void;
  onDeleteContact: (id: string) => void;
  onRequestCall: (profile: ContactProfile, channel: 'phone' | 'whatsapp_voice' | 'whatsapp_video') => void;
  onOpenWhatsAppChat: (contact: JarvisContact) => void;
}

export function ContactsCenterView({
  contacts,
  onAddContact,
  onToggleFavorite,
  onDeleteContact,
  onRequestCall,
  onOpenWhatsAppChat,
}: ContactsCenterViewProps) {
  const [query, setQuery] = useState('');
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [label, setLabel] = useState('Colleague');
  const [email, setEmail] = useState('');
  const [telegramHandle, setTelegramHandle] = useState('');
  const [whatsappAvailable, setWhatsappAvailable] = useState(true);

  const filteredContacts = useMemo(() => searchJarvisContacts(contacts, query), [contacts, query]);

  const handleVoiceSearch = () => {
    const SpeechCtor =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;
    if (!SpeechCtor) {
      setVoiceStatus('Voice contact search requires Web Speech or Android APK.');
      return;
    }
    const recognition = new SpeechCtor();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    setVoiceStatus('Listening for contact name or phone number...');
    recognition.onresult = (ev) => {
      const spoken = ev.results[ev.results.length - 1]?.[0]?.transcript?.trim() ?? '';
      if (spoken) {
        setQuery(spoken);
        setVoiceStatus(`Filtered contacts by "${spoken}".`);
      } else {
        setVoiceStatus(null);
      }
    };
    recognition.onerror = () => setVoiceStatus('Could not capture voice query.');
    recognition.onend = () => {
      setTimeout(() => setVoiceStatus(null), 2500);
    };
    try {
      recognition.start();
    } catch {
      setVoiceStatus('Microphone permission blocked.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;
    const normalizedPhone = normalizeInternationalPhone(phone.trim()) || phone.trim();
    onAddContact({
      name: name.trim(),
      phone: normalizedPhone,
      label: label.trim() || undefined,
      email: email.trim() || undefined,
      telegramHandle: telegramHandle.trim() || undefined,
      whatsappAvailable,
    });
    setName('');
    setPhone('');
    setEmail('');
    setTelegramHandle('');
    setShowAddForm(false);
  };

  const toProfile = (c: JarvisContact): ContactProfile => ({
    name: c.name,
    label: c.label,
    phones: [{ number: c.phone, label: c.label || 'Mobile' }],
    email: c.email,
    photoUri: c.photoUri,
    whatsappAvailable: c.whatsappAvailable,
    telegramHandle: c.telegramHandle,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Contacts Database</h1>
          <p className="text-sm text-slate-400">
            Search by name, phone, or voice, toggle favorites, and launch confirmed calls, video calls, or WhatsApp chats.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" aria-hidden="true" />
          {showAddForm ? 'Close Form' : 'Add Contact'}
        </button>
      </div>

      {/* Add Contact Drawer */}
      {showAddForm && (
        <form
          onSubmit={handleSubmit}
          className="glass-panel rounded-xl p-6 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-100">New Contact Record</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="contact-name-input" className="block text-xs text-slate-300 mb-1">
                Full Name
              </label>
              <input
                id="contact-name-input"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Rahul Sharma"
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div>
              <label htmlFor="contact-phone-input" className="block text-xs text-slate-300 mb-1">
                Phone Number
              </label>
              <input
                id="contact-phone-input"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
                className="w-full px-3 py-2 text-sm font-mono text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div>
              <label htmlFor="contact-label-input" className="block text-xs text-slate-300 mb-1">
                Role / Label
              </label>
              <input
                id="contact-label-input"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Manager"
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div>
              <label htmlFor="contact-email-input" className="block text-xs text-slate-300 mb-1">
                Email (optional)
              </label>
              <input
                id="contact-email-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="rahul@company.com"
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div>
              <label htmlFor="contact-telegram-input" className="block text-xs text-slate-300 mb-1">
                Telegram Handle (optional)
              </label>
              <input
                id="contact-telegram-input"
                type="text"
                value={telegramHandle}
                onChange={(e) => setTelegramHandle(e.target.value)}
                placeholder="@rahul_dev"
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div className="flex items-end">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer pb-2">
                <input
                  type="checkbox"
                  checked={whatsappAvailable}
                  onChange={(e) => setWhatsappAvailable(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-900 text-sky-400 focus:ring-sky-400"
                />
                <span>WhatsApp Available</span>
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || !phone.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Save Contact
            </button>
          </div>
        </form>
      )}

      {/* Search Bar */}
      <section className="glass-panel rounded-xl p-4 space-y-2">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="contacts-search-input" className="sr-only">
              Search contacts by name, phone, or label
            </label>
            <input
              id="contacts-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search contacts by name, phone, label, or email..."
              className="w-full pl-9 pr-3.5 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
          </div>
          <button
            type="button"
            onClick={handleVoiceSearch}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Mic className="w-3.5 h-3.5" aria-hidden="true" />
            Search by Voice
          </button>
        </div>
        {voiceStatus && <p className="text-xs text-sky-300">{voiceStatus}</p>}
      </section>

      {/* Contact Directory */}
      {filteredContacts.length === 0 ? (
        <div className="glass-panel rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-300">No contacts matched your search.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setShowAddForm(true);
            }}
            className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
          >
            Add First Contact
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredContacts.map((contact) => {
            const profile = toProfile(contact);
            return (
              <article
                key={contact.id}
                className="glass-panel rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {contact.photoUri ? (
                      <img
                        src={contact.photoUri}
                        alt={contact.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover border border-sky-400/40 shrink-0"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="w-12 h-12 rounded-full bg-sky-500/15 border border-sky-400/40 text-sky-300 flex items-center justify-center text-sm font-semibold shrink-0"
                      >
                        {getContactInitials(contact.name)}
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold text-slate-100 truncate">
                          {contact.name}
                        </h2>
                        {contact.label && (
                          <span className="text-xs text-sky-300">· {contact.label}</span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-300 tabular-nums">
                        {contact.phone}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span>{contact.whatsappAvailable ? 'WhatsApp Available' : 'Phone Only'}</span>
                        {contact.telegramHandle && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{contact.telegramHandle}</span>
                          </>
                        )}
                        {contact.lastContacted && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Last: {contact.lastContacted}</span>
                          </>
                        )}
                      </div>
                      {contact.email && (
                        <p className="text-xs text-slate-400 flex items-center gap-1.5 truncate">
                          <Mail className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{contact.email}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(contact.id)}
                      aria-label={
                        contact.favorite
                          ? `Remove ${contact.name} from favorites`
                          : `Star ${contact.name} as favorite`
                      }
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                        contact.favorite
                          ? 'text-amber-300 hover:bg-slate-800'
                          : 'text-slate-500 hover:text-amber-300 hover:bg-slate-800'
                      }`}
                    >
                      <Star
                        className="w-4 h-4"
                        fill={contact.favorite ? 'currentColor' : 'none'}
                        aria-hidden="true"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteContact(contact.id)}
                      aria-label={`Delete contact ${contact.name}`}
                      className="p-1.5 text-slate-500 hover:text-rose-400 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => onRequestCall(profile, 'phone')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-lg cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                    Call
                  </button>
                  {contact.whatsappAvailable && (
                    <>
                      <button
                        type="button"
                        onClick={() => onRequestCall(profile, 'whatsapp_voice')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-lg cursor-pointer"
                      >
                        <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                        WhatsApp Call
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestCall(profile, 'whatsapp_video')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" aria-hidden="true" />
                        Video Call
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenWhatsAppChat(contact)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        WhatsApp
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
