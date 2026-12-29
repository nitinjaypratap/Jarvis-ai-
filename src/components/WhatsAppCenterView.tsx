import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  Contact,
  ExternalLink,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  Search,
  Send,
  Sparkles,
  Video,
  Volume2,
} from 'lucide-react';
import type {
  ContactPhoneEntry,
  ContactProfile,
  JarvisContact,
  JarvisNotification,
  RewriteTone,
  WhatsAppChatThread,
} from '../types/jarvis';
import {
  QUICK_DRAFT_CHIPS,
  WEBSITES,
  detectVoiceSendCommand,
  extractSpokenPhoneNumber,
  normalizeInternationalPhone,
  parseVoiceConfirmationCommand,
} from '../utils/jarvisCommands';
import { rewriteMessageOffline } from '../utils/jarvisV2Engine';
import { resolveApiUrl } from '../lib/api';
import {
  findNativeContactByName,
  hasNativeContactsPermission,
  isNativeAndroid,
  isNativeNotificationAccessEnabled,
  openExternalUrl,
  openNativeNotificationAccessSettings,
  pickNativeContact,
  requestNativeContactsPermission,
  speakNativeOrWeb,
  startNativeContactVoiceInput,
  startNativeDraftVoiceTyping,
  stopNativeDraftVoiceTyping,
} from '../lib/nativeBridge';
import { ContactProfileCard } from './ContactProfileCard';
import { VoiceDictationButton } from './VoiceDictationButton';
import { getActivePersonaPayload } from '../utils/voicePersona';

export type VoiceFlowState =
  | 'idle'
  | 'listening_contact'
  | 'invalid_name'
  | 'listening_message'
  | 'waiting_send';

const VOICE_STATUS_LABELS: Record<VoiceFlowState, string> = {
  idle: '',
  listening_contact: 'Listening for contact…',
  invalid_name: 'Invalid name',
  listening_message: 'Listening for message…',
  waiting_send: 'Waiting for send command',
};

interface WhatsAppCenterViewProps {
  contacts: JarvisContact[];
  threads: WhatsAppChatThread[];
  notifications: JarvisNotification[];
  offlineModeForced: boolean;
  initialSelectedContact?: JarvisContact | null;
  onSelectThread: (threadId: string) => void;
  onMarkNotificationRead: (id: string) => void;
  onReadNotificationsAloud: () => void;
  onOpenWhatsAppDirect: (
    label: string,
    url: string,
    profile?: ContactProfile | null,
    messageBody?: string,
  ) => void;
  onRequestExternalLaunch: (
    label: string,
    url: string,
    profile?: ContactProfile | null,
    messageBody?: string,
  ) => void;
  onPlacePhoneCall: (phone: string, profile?: ContactProfile | null) => void;
  onOpenWhatsAppCall: (phone: string, profile?: ContactProfile | null) => void;
  onOpenWhatsAppVideo: (phone: string, profile?: ContactProfile | null) => void;
  embedded?: boolean;
  scheduledSection?: React.ReactNode;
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

const REWRITE_TONES: Array<{ id: RewriteTone; label: string }> = [
  { id: 'formal', label: 'Formal' },
  { id: 'friendly', label: 'Friendly' },
  { id: 'short', label: 'Short' },
  { id: 'professional', label: 'Professional' },
];

export function WhatsAppCenterView({
  contacts,
  threads,
  notifications,
  offlineModeForced,
  initialSelectedContact,
  onSelectThread,
  onMarkNotificationRead,
  onReadNotificationsAloud,
  onOpenWhatsAppDirect,
  onRequestExternalLaunch,
  onPlacePhoneCall,
  onOpenWhatsAppCall,
  onOpenWhatsAppVideo,
  embedded = false,
  scheduledSection,
}: WhatsAppCenterViewProps) {
  const [platform, setPlatform] = useState<'whatsapp' | 'telegram' | 'email'>('whatsapp');
  const [recipient, setRecipient] = useState(initialSelectedContact?.phone || '');
  const [selectedProfile, setSelectedProfile] = useState<ContactProfile | null>(() =>
    initialSelectedContact
      ? {
          name: initialSelectedContact.name,
          label: initialSelectedContact.label,
          phones: [{ number: initialSelectedContact.phone, label: initialSelectedContact.label || 'Mobile' }],
          email: initialSelectedContact.email,
          photoUri: initialSelectedContact.photoUri,
          whatsappAvailable: initialSelectedContact.whatsappAvailable,
          telegramHandle: initialSelectedContact.telegramHandle,
        }
      : null,
  );
  const [selectedPhoneIndex, setSelectedPhoneIndex] = useState(0);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [rewritingTone, setRewritingTone] = useState<RewriteTone | null>(null);
  const [rewriteNote, setRewriteNote] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [isVoiceTyping, setIsVoiceTyping] = useState(false);
  const [voiceFlowState, setVoiceFlowState] = useState<VoiceFlowState>('idle');
  const [composerHint, setComposerHint] = useState<string | null>(null);
  const [notifAccessEnabled, setNotifAccessEnabled] = useState(() =>
    isNativeNotificationAccessEnabled(),
  );

  const webRecognitionRef = useRef<DraftSpeechRecognitionInstance | null>(null);
  const voiceBaseDraftRef = useRef<string>('');
  const voiceFlowRef = useRef<VoiceFlowState>('idle');
  const recipientRef = useRef<string>('');
  const messageRef = useRef<string>('');
  const profileRef = useRef<ContactProfile | null>(null);
  const flowRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  voiceFlowRef.current = voiceFlowState;
  recipientRef.current = recipient;
  messageRef.current = message;
  profileRef.current = selectedProfile;

  const nativeAndroid = isNativeAndroid();
  const webSpeechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    if (initialSelectedContact) {
      setPlatform('whatsapp');
      setRecipient(initialSelectedContact.phone);
      setSelectedProfile({
        name: initialSelectedContact.name,
        label: initialSelectedContact.label,
        phones: [{ number: initialSelectedContact.phone, label: initialSelectedContact.label || 'Mobile' }],
        email: initialSelectedContact.email,
        photoUri: initialSelectedContact.photoUri,
        whatsappAvailable: initialSelectedContact.whatsappAvailable,
        telegramHandle: initialSelectedContact.telegramHandle,
      });
      setSelectedPhoneIndex(0);
    }
  }, [initialSelectedContact]);

  const buildWhatsAppUrl = useCallback((phoneValue: string, bodyText: string) => {
    const encodedBody = encodeURIComponent(bodyText.trim());
    const normalized = normalizeInternationalPhone(phoneValue);
    const digits = normalized.replace(/[^\d]/g, '');
    return digits
      ? `https://wa.me/${digits}?text=${encodedBody}`
      : `https://wa.me/?text=${encodedBody}`;
  }, []);

  const stopAllVoiceListening = useCallback(() => {
    if (flowRetryTimerRef.current) {
      clearTimeout(flowRetryTimerRef.current);
      flowRetryTimerRef.current = null;
    }
    setIsVoiceTyping(false);
    setVoiceFlowState('idle');
    voiceFlowRef.current = 'idle';
    webRecognitionRef.current?.stop();
    webRecognitionRef.current = null;
    if (nativeAndroid) {
      stopNativeDraftVoiceTyping();
    }
  }, [nativeAndroid]);

  const handleVoiceSpokenWhileReady = useCallback(
    (spoken: string, isFinal: boolean) => {
      const confirmCmd = isFinal ? parseVoiceConfirmationCommand(spoken) : null;
      const currentDraft = voiceBaseDraftRef.current.trim();

      if (confirmCmd === 'cancel') {
        stopAllVoiceListening();
        setComposerHint('Voice command cancelled.');
        speakNativeOrWeb('Cancelled.', true);
        return;
      }

      if (confirmCmd === 'confirm' && (!currentDraft || /^\s*(call|call now|call karo|place call)\s*$/i.test(spoken.trim()))) {
        if (/call/i.test(spoken) && recipientRef.current.trim()) {
          const phoneToCall = recipientRef.current.trim();
          const profile = profileRef.current;
          stopAllVoiceListening();
          speakNativeOrWeb(`Placing call to ${profile?.name || phoneToCall}.`, true);
          onPlacePhoneCall(phoneToCall, profile);
          return;
        }
        if (currentDraft) {
          const url = buildWhatsAppUrl(recipientRef.current, currentDraft);
          const profile = profileRef.current;
          stopAllVoiceListening();
          speakNativeOrWeb('Opening WhatsApp now.', true);
          onOpenWhatsAppDirect('Open WhatsApp', url, profile, currentDraft);
          return;
        }
      }

      const parsed = detectVoiceSendCommand(spoken);
      const prefix = voiceBaseDraftRef.current.trim();
      const combined = parsed.messageBeforeCommand
        ? (prefix ? `${prefix} ${parsed.messageBeforeCommand}` : parsed.messageBeforeCommand)
        : prefix;

      setMessage(combined);
      if (isFinal) {
        voiceBaseDraftRef.current = combined;
        if (parsed.isSendCommand || confirmCmd === 'confirm') {
          if (combined.trim()) {
            const url = buildWhatsAppUrl(recipientRef.current, combined);
            const profile = profileRef.current;
            stopAllVoiceListening();
            speakNativeOrWeb('Opening WhatsApp now.', true);
            onOpenWhatsAppDirect('Open WhatsApp', url, profile, combined);
          } else {
            speakNativeOrWeb('Please speak a message first, or say Call.', true);
          }
        } else if (combined.trim()) {
          setVoiceFlowState('waiting_send');
          voiceFlowRef.current = 'waiting_send';
        }
      }
    },
    [buildWhatsAppUrl, onOpenWhatsAppDirect, onPlacePhoneCall, stopAllVoiceListening],
  );

  const startBrowserRecognizer = useCallback(
    (mode: 'contact' | 'message', onChunk: (text: string, isFinal: boolean) => void) => {
      const SpeechCtor =
        typeof window !== 'undefined'
          ? (window.SpeechRecognition || window.webkitSpeechRecognition)
          : undefined;
      if (!SpeechCtor) {
        setComposerHint('Speech recognition requires Android SpeechRecognizer or a supported browser.');
        stopAllVoiceListening();
        return;
      }

      webRecognitionRef.current?.stop();
      const recognition = new SpeechCtor() as DraftSpeechRecognitionInstance;
      recognition.continuous = mode === 'message';
      recognition.interimResults = true;
      recognition.lang = 'en-IN';

      recognition.onresult = (event) => {
        let fullText = '';
        let hasFinal = false;
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const part = res?.[0]?.transcript?.trim() ?? '';
          if (part) {
            fullText += (fullText ? ' ' : '') + part;
          }
          if (res?.isFinal) hasFinal = true;
        }
        if (fullText) {
          onChunk(fullText, hasFinal);
        }
      };

      recognition.onerror = (event) => {
        if (event.error !== 'aborted') {
          setComposerHint(`Speech recognition notice: ${event.error}`);
        }
        if (voiceFlowRef.current === 'idle') {
          setIsVoiceTyping(false);
        }
      };

      recognition.onend = () => {
        if (voiceFlowRef.current === 'idle') {
          setIsVoiceTyping(false);
        } else if (voiceFlowRef.current === 'listening_message' || voiceFlowRef.current === 'waiting_send') {
          flowRetryTimerRef.current = setTimeout(() => {
            if (voiceFlowRef.current === 'listening_message' || voiceFlowRef.current === 'waiting_send') {
              voiceBaseDraftRef.current = messageRef.current;
              startBrowserRecognizer('message', onChunk);
            }
          }, 300);
        }
      };

      webRecognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        setComposerHint('Could not access microphone. Check microphone permissions.');
        stopAllVoiceListening();
      }
    },
    [stopAllVoiceListening],
  );

  const beginMessageListeningStep = useCallback(() => {
    setVoiceFlowState('listening_message');
    voiceFlowRef.current = 'listening_message';
    setIsVoiceTyping(true);
    voiceBaseDraftRef.current = messageRef.current;

    if (nativeAndroid) {
      startNativeDraftVoiceTyping();
      return;
    }

    startBrowserRecognizer('message', (spoken, isFinal) => {
      handleVoiceSpokenWhileReady(spoken, isFinal);
    });
  }, [handleVoiceSpokenWhileReady, nativeAndroid, startBrowserRecognizer]);

  const handleContactSpeechResult = useCallback(
    (spokenText: string) => {
      const cleanSpoken = spokenText.trim();
      if (!cleanSpoken) {
        setVoiceFlowState('invalid_name');
        voiceFlowRef.current = 'invalid_name';
        speakNativeOrWeb('Invalid name', true);
        return;
      }

      const spokenPhone = extractSpokenPhoneNumber(cleanSpoken);
      if (spokenPhone) {
        const profile: ContactProfile = {
          name: spokenPhone,
          label: 'Direct Number',
          phones: [{ number: spokenPhone, label: 'Mobile' }],
          whatsappAvailable: true,
        };
        setRecipient(spokenPhone);
        recipientRef.current = spokenPhone;
        setSelectedProfile(profile);
        setSelectedPhoneIndex(0);
        profileRef.current = profile;
        setComposerHint(null);
        speakNativeOrWeb('Number confirmed. Dictate your message and say Send.', true);
        flowRetryTimerRef.current = setTimeout(() => beginMessageListeningStep(), 1800);
        return;
      }

      const localContact = contacts.find((c) =>
        c.name.toLowerCase().includes(cleanSpoken.toLowerCase()),
      );
      if (localContact) {
        const profile: ContactProfile = {
          name: localContact.name,
          label: localContact.label,
          phones: [{ number: localContact.phone, label: localContact.label || 'Mobile' }],
          email: localContact.email,
          photoUri: localContact.photoUri,
          whatsappAvailable: localContact.whatsappAvailable,
        };
        setRecipient(localContact.phone);
        recipientRef.current = localContact.phone;
        setSelectedProfile(profile);
        setSelectedPhoneIndex(0);
        profileRef.current = profile;
        setComposerHint(null);
        speakNativeOrWeb(`Found ${localContact.name}. Dictate your message and say Send.`, true);
        flowRetryTimerRef.current = setTimeout(() => beginMessageListeningStep(), 1800);
        return;
      }

      if (nativeAndroid) {
        const match = findNativeContactByName(cleanSpoken);
        if (match.found && match.phone) {
          const formatted = normalizeInternationalPhone(match.phone);
          const profile: ContactProfile = {
            name: match.name || cleanSpoken,
            label: match.label,
            phones: match.phones?.length ? match.phones : [{ number: formatted, label: match.label }],
            email: match.email,
            photoUri: match.photoUri,
            whatsappAvailable: true,
          };
          setRecipient(formatted);
          recipientRef.current = formatted;
          setSelectedProfile(profile);
          setSelectedPhoneIndex(0);
          profileRef.current = profile;
          setComposerHint(null);
          speakNativeOrWeb(`Found ${profile.name}. Dictate your message and say Send.`, true);
          flowRetryTimerRef.current = setTimeout(() => beginMessageListeningStep(), 1800);
          return;
        }
      }

      setVoiceFlowState('invalid_name');
      voiceFlowRef.current = 'invalid_name';
      setComposerHint(`"${cleanSpoken}" was not found in Contacts.`);
      speakNativeOrWeb('Invalid name', true);
    },
    [beginMessageListeningStep, contacts, nativeAndroid],
  );

  const beginContactListeningStep = useCallback(() => {
    setPlatform('whatsapp');
    setComposerHint(null);
    setVoiceFlowState('listening_contact');
    voiceFlowRef.current = 'listening_contact';

    if (nativeAndroid) {
      if (!hasNativeContactsPermission()) {
        requestNativeContactsPermission();
        return;
      }
      startNativeContactVoiceInput();
      return;
    }

    startBrowserRecognizer('contact', (spoken, isFinal) => {
      if (isFinal) {
        handleContactSpeechResult(spoken);
      }
    });
  }, [handleContactSpeechResult, nativeAndroid, startBrowserRecognizer]);

  useEffect(() => {
    const refreshNotificationAccess = () => {
      setNotifAccessEnabled(isNativeNotificationAccessEnabled());
    };
    refreshNotificationAccess();
    window.addEventListener('focus', refreshNotificationAccess);
    return () => window.removeEventListener('focus', refreshNotificationAccess);
  }, []);

  useEffect(() => {
    const handleContactPicked = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          phone?: string | null;
          name?: string | null;
          label?: string | null;
          phones?: ContactPhoneEntry[] | null;
          email?: string | null;
          photoUri?: string | null;
          error?: string | null;
        }>
      ).detail;
      if (detail?.phone) {
        const formatted = normalizeInternationalPhone(detail.phone);
        const phones: ContactPhoneEntry[] =
          Array.isArray(detail.phones) && detail.phones.length > 0
            ? detail.phones.map((p) => ({
                number: normalizeInternationalPhone(p.number) || p.number,
                label: p.label,
              }))
            : [{ number: formatted, label: detail.label || 'Mobile' }];
        setRecipient(formatted);
        setSelectedProfile({
          name: detail.name || formatted,
          label: detail.label || phones[0]?.label,
          phones,
          email: detail.email || undefined,
          photoUri: detail.photoUri || undefined,
          whatsappAvailable: true,
        });
        setSelectedPhoneIndex(0);
        setComposerHint(null);
      }
    };

    const handleContactSpeech = (event: Event) => {
      const detail = (
        event as CustomEvent<{ text?: string | null; isFinal?: boolean }>
      ).detail;
      if (
        (voiceFlowRef.current === 'listening_contact' || voiceFlowRef.current === 'invalid_name') &&
        detail?.isFinal &&
        detail.text
      ) {
        handleContactSpeechResult(detail.text);
      }
    };

    const handleNativeDraftSpeech = (event: Event) => {
      const detail = (
        event as CustomEvent<{ text?: string | null; isFinal?: boolean }>
      ).detail;
      if (detail?.text) {
        handleVoiceSpokenWhileReady(detail.text, Boolean(detail.isFinal));
      }
    };

    window.addEventListener('jarvis-contact-picked', handleContactPicked);
    window.addEventListener('jarvis-contact-speech', handleContactSpeech);
    window.addEventListener('jarvis-draft-speech', handleNativeDraftSpeech);
    return () => {
      window.removeEventListener('jarvis-contact-picked', handleContactPicked);
      window.removeEventListener('jarvis-contact-speech', handleContactSpeech);
      window.removeEventListener('jarvis-draft-speech', handleNativeDraftSpeech);
    };
  }, [handleContactSpeechResult, handleVoiceSpokenWhileReady]);

  useEffect(() => {
    return () => stopAllVoiceListening();
  }, [stopAllVoiceListening]);

  const handleSelectSavedContact = (contact: JarvisContact) => {
    setPlatform('whatsapp');
    setRecipient(contact.phone);
    setSelectedProfile({
      name: contact.name,
      label: contact.label,
      phones: [{ number: contact.phone, label: contact.label || 'Mobile' }],
      email: contact.email,
      photoUri: contact.photoUri,
      whatsappAvailable: contact.whatsappAvailable,
      telegramHandle: contact.telegramHandle,
    });
    setSelectedPhoneIndex(0);
    setComposerHint(null);
  };

  const handleLookupTypedContact = () => {
    const query = recipient.trim();
    if (!query) return;
    setComposerHint(null);
    const digitsCount = query.replace(/[^\d]/g, '').length;
    if (digitsCount >= 10) {
      const normalized = normalizeInternationalPhone(query);
      setRecipient(normalized);
      setSelectedProfile({
        name: normalized,
        label: 'Direct Number',
        phones: [{ number: normalized, label: 'Mobile' }],
        whatsappAvailable: true,
      });
      return;
    }

    const dbMatch = contacts.find((c) => c.name.toLowerCase().includes(query.toLowerCase()));
    if (dbMatch) {
      handleSelectSavedContact(dbMatch);
      return;
    }

    if (nativeAndroid) {
      const match = findNativeContactByName(query);
      if (match.found && match.phone) {
        const formatted = normalizeInternationalPhone(match.phone);
        setRecipient(formatted);
        setSelectedProfile({
          name: match.name || query,
          label: match.label,
          phones: match.phones?.length ? match.phones : [{ number: formatted, label: match.label }],
          email: match.email,
          photoUri: match.photoUri,
          whatsappAvailable: true,
        });
        return;
      }
    }
    setComposerHint(`No contact matched "${query}".`);
  };

  const handlePickFromContacts = async () => {
    setComposerHint(null);
    if (nativeAndroid && pickNativeContact()) return;
    const nav = navigator as Navigator & {
      contacts?: {
        select: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ name?: string[]; tel?: string[]; email?: string[] }>>;
      };
    };
    if (nav.contacts && typeof nav.contacts.select === 'function') {
      try {
        const picked = await nav.contacts.select(['name', 'tel', 'email'], { multiple: false });
        const rawPhone = picked[0]?.tel?.[0];
        if (rawPhone) {
          const formatted = normalizeInternationalPhone(rawPhone);
          setRecipient(formatted);
          setSelectedProfile({
            name: picked[0]?.name?.[0] || formatted,
            label: 'Contact',
            phones: [{ number: formatted, label: 'Mobile' }],
            email: picked[0]?.email?.[0],
            whatsappAvailable: true,
          });
        }
      } catch {
        // dismissed
      }
      return;
    }
    setComposerHint('Select a contact from the WhatsApp Contact List on the left or enter a phone number.');
  };

  const handleToggleVoiceTyping = () => {
    if (isVoiceTyping) {
      stopAllVoiceListening();
      return;
    }
    setComposerHint(null);
    voiceBaseDraftRef.current = message;
    setVoiceFlowState('listening_message');
    voiceFlowRef.current = 'listening_message';
    setIsVoiceTyping(true);
    if (nativeAndroid) {
      startNativeDraftVoiceTyping();
      return;
    }
    if (!webSpeechSupported) {
      stopAllVoiceListening();
      setComposerHint('Voice typing requires Android SpeechRecognizer or a supported browser.');
      return;
    }
    startBrowserRecognizer('message', (spoken, isFinal) => {
      handleVoiceSpokenWhileReady(spoken, isFinal);
    });
  };

  const handleRewriteTone = async (tone: RewriteTone) => {
    if (!message.trim()) {
      setDraftError('Enter a draft or pick a quick chip before applying AI Rewrite.');
      return;
    }
    setRewritingTone(tone);
    setDraftError(null);
    setRewriteNote(null);

    if (offlineModeForced) {
      const offlineRes = rewriteMessageOffline(message, tone, selectedProfile?.name);
      setMessage(offlineRes.rewritten);
      voiceBaseDraftRef.current = offlineRes.rewritten;
      setRewriteNote(offlineRes.toneNote);
      setRewritingTone(null);
      return;
    }

    try {
      const res = await fetch(resolveApiUrl('/api/jarvis/rewrite'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft: message,
          tone,
          recipientName: selectedProfile?.name || recipient,
          ...getActivePersonaPayload(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Rewrite failed.');
      if (data.rewritten) {
        setMessage(data.rewritten);
        voiceBaseDraftRef.current = data.rewritten;
        setRewriteNote(data.toneNote || `AI ${tone} rewrite applied.`);
      }
    } catch {
      const offlineRes = rewriteMessageOffline(message, tone, selectedProfile?.name);
      setMessage(offlineRes.rewritten);
      voiceBaseDraftRef.current = offlineRes.rewritten;
      setRewriteNote(`${offlineRes.toneNote} (Offline fallback)`);
    } finally {
      setRewritingTone(null);
    }
  };

  const handleDraftWithAi = async () => {
    if (!message.trim() && !recipient.trim()) return;
    setDrafting(true);
    setDraftError(null);
    try {
      const prompt = `Draft a concise, polite ${platform} message to ${selectedProfile?.name || recipient || 'the recipient'}${subject ? ` regarding "${subject}"` : ''}. Context/notes: ${message || 'Follow up professionally.'}`;
      const res = await fetch(resolveApiUrl('/api/jarvis/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: prompt, ...getActivePersonaPayload() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not draft message.');
      const drafted = data.plan?.payload?.messageBody || data.plan?.resultText || '';
      if (drafted) {
        setMessage(drafted);
        voiceBaseDraftRef.current = drafted;
      }
    } catch {
      const offlineRes = rewriteMessageOffline(
        message || 'Checking in regarding our schedule',
        'professional',
        selectedProfile?.name,
      );
      setMessage(offlineRes.rewritten);
    } finally {
      setDrafting(false);
    }
  };

  const buildLaunchUrl = () => {
    const encodedBody = encodeURIComponent(message.trim());
    if (platform === 'whatsapp') return buildWhatsAppUrl(recipient, message);
    if (platform === 'telegram') return `https://t.me/share/url?url=&text=${encodedBody}`;
    const encodedSubject = encodeURIComponent(subject.trim() || 'Message from JARVIS');
    return `mailto:${encodeURIComponent(selectedProfile?.email || recipient.trim())}?subject=${encodedSubject}&body=${encodedBody}`;
  };

  const handlePreviewLaunch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    if (isVoiceTyping || voiceFlowState !== 'idle') stopAllVoiceListening();
    onRequestExternalLaunch(
      `Open ${platform === 'email' ? 'Email Client' : platform === 'whatsapp' ? 'WhatsApp' : 'Telegram'}`,
      buildLaunchUrl(),
      selectedProfile,
      message.trim(),
    );
  };

  const unreadCount = notifications.filter((n) => n.unread).length;
  const totalUnreadChats = threads.reduce((acc, t) => acc + t.unreadCount, 0);
  const statusText = VOICE_STATUS_LABELS[voiceFlowState];

  return (
    <div className="space-y-6">
      {!embedded && (
        <div>
          <h1 className="text-xl font-bold text-slate-100">WhatsApp Center &amp; Comms</h1>
          <p className="text-sm text-slate-400">
            Recent WhatsApp threads with unread tracking, AI tone rewriting, voice dictation, WhatsApp voice/video calls, and live notifications.
          </p>
        </div>
      )}
      {scheduledSection}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Recent Chats & Contact Quick Picker */}
        <section className="lg:col-span-4 glass-panel rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Recent Chats</h2>
            <span className="text-xs font-mono text-sky-300 tabular-nums">
              {totalUnreadChats} unread
            </span>
          </div>

          <ul className="divide-y divide-slate-800/80">
            {threads.map((thread) => (
              <li key={thread.id} className="py-3 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => {
                    onSelectThread(thread.id);
                    const matched = contacts.find(
                      (c) => c.id === thread.contactId || c.phone === thread.phone,
                    );
                    if (matched) {
                      handleSelectSavedContact(matched);
                    } else {
                      setPlatform('whatsapp');
                      setRecipient(thread.phone);
                      setSelectedProfile({
                        name: thread.contactName,
                        phones: [{ number: thread.phone, label: 'WhatsApp' }],
                        whatsappAvailable: true,
                      });
                    }
                  }}
                  className="w-full text-left flex items-start justify-between gap-3 hover:bg-slate-800/40 p-2 -mx-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {thread.contactName}
                      </span>
                      <span className="text-xs text-slate-400 tabular-nums shrink-0">
                        · {thread.timeLabel}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 truncate">{thread.lastMessage}</p>
                  </div>
                  {thread.unreadCount > 0 && (
                    <span className="px-2 py-0.5 text-xs font-mono font-semibold text-slate-950 bg-sky-400 rounded-md tabular-nums shrink-0">
                      {thread.unreadCount}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>

          <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
            <h3 className="text-xs font-medium text-slate-400">WhatsApp Contact List</h3>
            <ul className="divide-y divide-slate-800/70">
              {contacts
                .filter((c) => c.whatsappAvailable)
                .map((c) => (
                  <li key={c.id} className="py-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectSavedContact(c)}
                      className="text-left min-w-0 cursor-pointer group"
                    >
                      <p className="text-xs font-semibold text-slate-200 group-hover:text-sky-300 truncate">
                        {c.name}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400 tabular-nums">{c.phone}</p>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenWhatsAppCall(c.phone, {
                            name: c.name,
                            label: c.label,
                            phones: [{ number: c.phone }],
                            whatsappAvailable: true,
                          })
                        }
                        aria-label={`WhatsApp call ${c.name}`}
                        className="p-1.5 text-emerald-300 hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenWhatsAppVideo(c.phone, {
                            name: c.name,
                            label: c.label,
                            phones: [{ number: c.phone }],
                            whatsappAvailable: true,
                          })
                        }
                        aria-label={`WhatsApp video call ${c.name}`}
                        className="p-1.5 text-sky-300 hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
            </ul>
          </div>
        </section>

        {/* Center/Right Column: Composer + AI Message Rewrite + Notifications */}
        <div className="lg:col-span-8 space-y-6">
          <section className="glass-panel rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Message Composer &amp; AI Rewrite
                </h2>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-900/90 border border-slate-800 rounded-lg">
                {(['whatsapp', 'telegram', 'email'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPlatform(p)}
                    className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                      platform === p
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {platform === 'whatsapp' && (
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-200">
                    Voice-First Call &amp; WhatsApp Flow
                  </p>
                  <p
                    data-testid="voice-flow-status"
                    role="status"
                    className={`text-xs ${
                      voiceFlowState === 'invalid_name'
                        ? 'font-medium text-rose-300'
                        : voiceFlowState !== 'idle'
                          ? 'font-medium text-sky-300'
                          : 'text-slate-400'
                    }`}
                  >
                    {statusText || 'Say contact name or number, then dictate message & say "Send".'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    voiceFlowState === 'idle' ? beginContactListeningStep() : stopAllVoiceListening()
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    voiceFlowState !== 'idle'
                      ? 'bg-rose-500 text-white hover:bg-rose-400'
                      : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                  }`}
                >
                  {voiceFlowState !== 'idle' ? (
                    <>
                      <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                      Stop Voice
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                      Voice Send
                    </>
                  )}
                </button>
              </div>
            )}

            <form onSubmit={handlePreviewLaunch} className="space-y-4">
              <div>
                <label htmlFor="comm-recipient" className="block text-xs font-medium text-slate-300 mb-1.5">
                  {platform === 'email'
                    ? 'Recipient Email'
                    : platform === 'whatsapp'
                      ? 'Recipient Phone or Contact Name'
                      : 'Recipient / Channel'}
                </label>
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <input
                    id="comm-recipient"
                    type="text"
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    placeholder={
                      platform === 'email'
                        ? 'colleague@company.com'
                        : platform === 'whatsapp'
                          ? '+919876543210 or contact name'
                          : '@username'
                    }
                    className="flex-1 min-w-0 w-full sm:w-auto px-3.5 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                  <VoiceDictationButton
                    value={recipient}
                    onChangeValue={setRecipient}
                    size="xs"
                    label="Dictate recipient"
                  />
                  {platform === 'whatsapp' && (
                    <>
                      <button
                        type="button"
                        onClick={handleLookupTypedContact}
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5" aria-hidden="true" />
                        Find
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePickFromContacts()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Contact className="w-3.5 h-3.5" aria-hidden="true" />
                        Pick from Contacts
                      </button>
                    </>
                  )}
                </div>
              </div>

              {selectedProfile && platform === 'whatsapp' && (
                <ContactProfileCard
                  profile={selectedProfile}
                  selectedPhoneIndex={selectedPhoneIndex}
                  onSelectPhone={(idx) => {
                    setSelectedPhoneIndex(idx);
                    const chosen = selectedProfile.phones[idx];
                    if (chosen?.number) setRecipient(chosen.number);
                  }}
                  onCall={(phone, profile) => onPlacePhoneCall(phone, profile)}
                  onVideoCall={(phone, profile) => onOpenWhatsAppVideo(phone, profile)}
                  onMessage={(phone, profile) => {
                    setRecipient(phone);
                    if (message.trim()) {
                      const url = buildWhatsAppUrl(phone, message);
                      onOpenWhatsAppDirect('Open WhatsApp', url, profile, message.trim());
                    }
                  }}
                />
              )}

              {platform === 'email' && (
                <div>
                  <label htmlFor="comm-subject" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Subject
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="comm-subject"
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Project status update"
                      className="flex-1 min-w-0 px-3.5 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    />
                    <VoiceDictationButton
                      value={subject}
                      onChangeValue={setSubject}
                      size="xs"
                      label="Dictate email subject"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="comm-message" className="block text-xs font-medium text-slate-300">
                    Message Draft
                  </label>
                  <button
                    type="button"
                    onClick={handleToggleVoiceTyping}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isVoiceTyping
                        ? 'bg-rose-500 text-white border-rose-500'
                        : 'bg-sky-500/15 text-sky-300 border-sky-400/30 hover:bg-sky-500/25'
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
                        Voice Dictation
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
                      className="px-2.5 py-1 text-xs font-medium text-slate-300 bg-slate-900/80 hover:bg-sky-500/15 hover:text-sky-300 border border-slate-700 hover:border-sky-400/40 rounded-lg transition-colors cursor-pointer"
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                <textarea
                  id="comm-message"
                  rows={4}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    voiceBaseDraftRef.current = e.target.value;
                  }}
                  placeholder="Write your draft, tap a quick chip, or use Voice Dictation..."
                  className="w-full px-3.5 py-2.5 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />

                {/* AI Message Rewrite Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="AI Message Rewrite tones">
                    <span className="text-xs text-slate-400 mr-1">AI Rewrite:</span>
                    {REWRITE_TONES.map((tone) => (
                      <button
                        key={tone.id}
                        type="button"
                        disabled={rewritingTone !== null || !message.trim()}
                        onClick={() => void handleRewriteTone(tone.id)}
                        className="px-2.5 py-1 text-xs font-medium text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 disabled:opacity-45 border border-sky-400/30 rounded-lg transition-colors cursor-pointer"
                      >
                        {rewritingTone === tone.id ? 'Rewriting...' : tone.label}
                      </button>
                    ))}
                  </div>
                  {rewriteNote && <span className="text-xs text-emerald-300">{rewriteNote}</span>}
                </div>
              </div>

              {composerHint && <p className="text-xs text-slate-300">{composerHint}</p>}
              {draftError && (
                <p role="alert" className="text-xs text-rose-300">
                  {draftError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={drafting || (!message.trim() && !recipient.trim())}
                  onClick={() => void handleDraftWithAi()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                  {drafting ? 'Drafting...' : 'Polish with JARVIS'}
                </button>

                <button
                  type="submit"
                  disabled={!message.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {platform === 'email' ? (
                    <Mail className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Send className="w-4 h-4" aria-hidden="true" />
                  )}
                  Review &amp; Open
                </button>
              </div>
            </form>
          </section>

          {/* Notifications + App Launcher */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            <section className="glass-panel rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BellRing className="w-4 h-4 text-sky-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-100">Notifications</h2>
                  <span className="text-xs text-slate-400 tabular-nums">· {unreadCount} unread</span>
                </div>
                <button
                  type="button"
                  onClick={onReadNotificationsAloud}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Read Aloud
                </button>
              </div>

              {nativeAndroid && !notifAccessEnabled && (
                <div className="p-3 rounded-lg bg-sky-500/10 border border-sky-400/30 flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-200">
                    Allow Notification Access for real-time WhatsApp alerts.
                  </p>
                  <button
                    type="button"
                    onClick={() => openNativeNotificationAccessSettings()}
                    className="px-2.5 py-1 text-xs font-semibold text-slate-950 bg-sky-400 rounded-md cursor-pointer"
                  >
                    Enable
                  </button>
                </div>
              )}

              {notifications.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">No notifications right now.</p>
              ) : (
                <ul className="divide-y divide-slate-800/80">
                  {notifications.map((notif) => (
                    <li key={notif.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs text-slate-400">
                          <span className="font-medium text-slate-200">{notif.app}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{notif.sender}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">{notif.timeLabel}</span>
                        </p>
                        <p className="text-xs text-slate-300 leading-relaxed">{notif.preview}</p>
                      </div>
                      {notif.unread && (
                        <button
                          type="button"
                          onClick={() => onMarkNotificationRead(notif.id)}
                          aria-label={`Mark notification from ${notif.sender} as read`}
                          className="p-1.5 text-slate-400 hover:text-emerald-300 shrink-0 cursor-pointer"
                        >
                          <Check className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="glass-panel rounded-xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-100">Quick App Launcher</h2>
              <div className="grid grid-cols-2 gap-2.5">
                {Object.entries(WEBSITES).slice(0, 6).map(([key, site]) => (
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
                    className="p-3 bg-slate-900/70 border border-slate-800 hover:border-sky-400/40 rounded-lg flex items-center justify-between gap-2 transition-colors"
                  >
                    <span className="text-xs font-medium text-slate-200 truncate">{site.label}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
