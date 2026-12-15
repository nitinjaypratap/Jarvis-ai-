import { Mail, MessageSquare, Mic, Phone, Video } from 'lucide-react';
import type { ContactProfile } from '../types/jarvis';
import { getContactInitials } from '../utils/jarvisCommands';

interface ContactProfileCardProps {
  profile: ContactProfile;
  selectedPhoneIndex?: number;
  onSelectPhone?: (index: number) => void;
  onCall?: (phone: string, profile: ContactProfile) => void;
  onWhatsAppCall?: (phone: string, profile: ContactProfile) => void;
  onVideoCall?: (phone: string, profile: ContactProfile) => void;
  onMessage?: (phone: string, profile: ContactProfile) => void;
  confirmationPrompt?: string;
  voiceListeningStatus?: string;
  confirmButtonLabel?: string;
  onConfirmAction?: () => void;
  onCancelAction?: () => void;
}

export function ContactProfileCard({
  profile,
  selectedPhoneIndex = 0,
  onSelectPhone,
  onCall,
  onWhatsAppCall,
  onVideoCall,
  onMessage,
  confirmationPrompt,
  voiceListeningStatus,
  confirmButtonLabel = 'Confirm',
  onConfirmAction,
  onCancelAction,
}: ContactProfileCardProps) {
  const initials = getContactInitials(profile.name);
  const phones = profile.phones ?? [];
  const activePhone = phones[selectedPhoneIndex]?.number || phones[0]?.number || '';

  return (
    <div
      data-testid="contact-profile-card"
      className="bg-slate-900/85 border border-sky-400/25 rounded-xl p-4 space-y-3"
    >
      {/* Header: Photo / Initial + Name + Label + WhatsApp availability */}
      <div className="flex items-center gap-3.5">
        {profile.photoUri ? (
          <img
            src={profile.photoUri}
            alt={profile.name}
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-full object-cover border border-sky-400/40 shrink-0"
          />
        ) : (
          <div
            aria-hidden="true"
            className="w-12 h-12 rounded-full bg-sky-500/15 border border-sky-400/40 text-sky-300 flex items-center justify-center text-sm font-semibold shrink-0"
          >
            {initials}
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-100 truncate">
              {profile.name}
            </h3>
            {profile.label && (
              <span className="text-xs font-medium text-sky-300 shrink-0">
                · {profile.label}
              </span>
            )}
            <span className="text-xs text-emerald-300 shrink-0">
              · {profile.whatsappAvailable !== false ? 'WhatsApp Available' : 'Phone Only'}
            </span>
          </div>
          {profile.email && (
            <p className="flex items-center gap-1.5 text-xs text-slate-400 truncate">
              <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
              <span className="truncate">{profile.email}</span>
            </p>
          )}
        </div>
      </div>

      {/* Phone numbers with Call, WhatsApp Call, Video Call, and Message buttons */}
      {phones.length > 0 ? (
        <ul className="divide-y divide-slate-800 border border-slate-800 rounded-lg overflow-hidden">
          {phones.map((entry, idx) => {
            const isSelected = idx === selectedPhoneIndex;
            return (
              <li
                key={`${entry.number}-${idx}`}
                className={`px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                  isSelected && phones.length > 1 ? 'bg-sky-500/10' : 'bg-slate-950/60'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {phones.length > 1 && onSelectPhone ? (
                    <button
                      type="button"
                      onClick={() => onSelectPhone(idx)}
                      className="text-left group cursor-pointer"
                    >
                      <p className="text-xs font-mono font-medium text-slate-100 group-hover:text-sky-300 tabular-nums">
                        {entry.number}
                      </p>
                      {entry.label && (
                        <p className="text-[11px] text-slate-400">{entry.label}</p>
                      )}
                    </button>
                  ) : (
                    <div>
                      <p className="text-xs font-mono font-medium text-slate-100 tabular-nums">
                        {entry.number}
                      </p>
                      {entry.label && (
                        <p className="text-[11px] text-slate-400">{entry.label}</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {onCall && (
                    <button
                      type="button"
                      onClick={() => onCall(entry.number, profile)}
                      aria-label={`Call ${profile.name} at ${entry.number}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      Call
                    </button>
                  )}
                  {onWhatsAppCall && (
                    <button
                      type="button"
                      onClick={() => onWhatsAppCall(entry.number, profile)}
                      aria-label={`WhatsApp call ${profile.name} at ${entry.number}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-lg transition-colors cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      WhatsApp Call
                    </button>
                  )}
                  {onVideoCall && (
                    <button
                      type="button"
                      onClick={() => onVideoCall(entry.number, profile)}
                      aria-label={`Video call ${profile.name} at ${entry.number}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" aria-hidden="true" />
                      Video Call
                    </button>
                  )}
                  {onMessage && (
                    <button
                      type="button"
                      onClick={() => onMessage(entry.number, profile)}
                      aria-label={`Message ${profile.name} at ${entry.number}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                      Message
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-slate-400">
          No phone number saved yet. Pick from Contacts or enter a number.
        </p>
      )}

      {/* Confirmation Bar */}
      {(confirmationPrompt || voiceListeningStatus || onConfirmAction) && (
        <div className="p-3 rounded-lg bg-slate-950/75 border border-slate-800 space-y-2.5">
          {confirmationPrompt && (
            <p className="text-xs font-medium text-slate-200">{confirmationPrompt}</p>
          )}
          {voiceListeningStatus && (
            <p className="flex items-center gap-1.5 text-xs font-medium text-sky-300">
              <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{voiceListeningStatus}</span>
            </p>
          )}
          {(onConfirmAction || onCancelAction) && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {onCancelAction && (
                <button
                  type="button"
                  onClick={onCancelAction}
                  className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              )}
              {onWhatsAppCall && activePhone && !phones.length && (
                <button
                  type="button"
                  onClick={() => onWhatsAppCall(activePhone, profile)}
                  className="px-3 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 rounded-lg cursor-pointer"
                >
                  WhatsApp Call
                </button>
              )}
              {onConfirmAction && (
                <button
                  type="button"
                  onClick={onConfirmAction}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer"
                >
                  {confirmButtonLabel}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
