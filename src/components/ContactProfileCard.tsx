import { Mail, MessageSquare, Mic, Phone, Video } from 'lucide-react';
import type { ContactProfile } from '../types/jarvis';
import { getContactInitials } from '../utils/jarvisCommands';

interface ContactProfileCardProps {
  profile: ContactProfile;
  selectedPhoneIndex?: number;
  onSelectPhone?: (index: number) => void;
  onCall?: (phone: string, profile: ContactProfile) => void;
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

  return (
    <div
      data-testid="contact-profile-card"
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
    >
      {/* Header: Photo / Initial + Name + Label */}
      <div className="flex items-center gap-3.5">
        {profile.photoUri ? (
          <img
            src={profile.photoUri}
            alt={profile.name}
            className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
          />
        ) : (
          <div
            aria-hidden="true"
            className="w-12 h-12 rounded-full bg-sky-50 border border-sky-200 text-sky-800 flex items-center justify-center text-sm font-semibold shrink-0"
          >
            {initials}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 truncate">
              {profile.name}
            </h3>
            {profile.label && (
              <span className="px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-sky-800 bg-sky-50 border border-sky-200 rounded-md shrink-0">
                {profile.label}
              </span>
            )}
          </div>
          {profile.email && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600 truncate">
              <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{profile.email}</span>
            </p>
          )}
        </div>
      </div>

      {/* Phone numbers with inline Call, Video, and Message buttons */}
      {phones.length > 0 ? (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
          {phones.map((entry, idx) => {
            const isSelected = idx === selectedPhoneIndex;
            return (
              <li
                key={`${entry.number}-${idx}`}
                className={`px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                  isSelected && phones.length > 1 ? 'bg-sky-50/60' : 'bg-white'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {phones.length > 1 && onSelectPhone ? (
                    <button
                      type="button"
                      onClick={() => onSelectPhone(idx)}
                      className="text-left group cursor-pointer"
                    >
                      <p className="text-xs font-mono font-medium text-slate-900 group-hover:text-sky-700">
                        {entry.number}
                      </p>
                      {entry.label && (
                        <p className="text-[11px] text-slate-500">{entry.label}</p>
                      )}
                    </button>
                  ) : (
                    <div>
                      <p className="text-xs font-mono font-medium text-slate-900">
                        {entry.number}
                      </p>
                      {entry.label && (
                        <p className="text-[11px] text-slate-500">{entry.label}</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {onCall && (
                    <button
                      type="button"
                      onClick={() => onCall(entry.number, profile)}
                      aria-label={`Call ${profile.name} at ${entry.number}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      Call
                    </button>
                  )}
                  {onVideoCall && (
                    <button
                      type="button"
                      onClick={() => onVideoCall(entry.number, profile)}
                      aria-label={`Video call ${profile.name} at ${entry.number}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" aria-hidden="true" />
                      Video
                    </button>
                  )}
                  {onMessage && (
                    <button
                      type="button"
                      onClick={() => onMessage(entry.number, profile)}
                      aria-label={`Message ${profile.name} at ${entry.number}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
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
        <p className="text-xs text-slate-500">
          No phone number saved yet. Pick from Contacts or enter a number.
        </p>
      )}

      {/* Voice Confirmation Bar */}
      {(confirmationPrompt || voiceListeningStatus || onConfirmAction) && (
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
          {confirmationPrompt && (
            <p className="text-xs font-medium text-slate-800">{confirmationPrompt}</p>
          )}
          {voiceListeningStatus && (
            <p className="flex items-center gap-1.5 text-xs font-medium text-sky-700">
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
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              )}
              {onConfirmAction && (
                <button
                  type="button"
                  onClick={onConfirmAction}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer"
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
