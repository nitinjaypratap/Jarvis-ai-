import { AlertTriangle, Phone, Video } from 'lucide-react';
import type { ContactProfile, PendingConfirmation } from '../types/jarvis';
import { toContactProfile } from '../utils/jarvisCommands';
import { ContactProfileCard } from './ContactProfileCard';

interface ConfirmationDialogProps {
  confirmation: PendingConfirmation | null;
  onSelectContact?: (index: number) => void;
  onSelectPhone?: (index: number) => void;
  onDirectCall?: (phone: string, profile: ContactProfile) => void;
  onDirectWhatsAppCall?: (phone: string, profile: ContactProfile) => void;
  onDirectVideoCall?: (phone: string, profile: ContactProfile) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmationDialog({
  confirmation,
  onSelectContact,
  onSelectPhone,
  onDirectCall,
  onDirectWhatsAppCall,
  onDirectVideoCall,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps) {
  if (!confirmation) return null;

  const isCallConfirm =
    confirmation.actionType === 'CONFIRM_CALL' ||
    confirmation.actionType === 'CONFIRM_WHATSAPP_CALL' ||
    confirmation.actionType === 'CONFIRM_WHATSAPP_VIDEO_CALL';

  const contacts = confirmation.contacts ?? [];
  const selectedIndex = confirmation.selectedContactIndex ?? 0;
  const activeContact = contacts[selectedIndex];
  const activeProfile = activeContact ? toContactProfile(activeContact) : null;
  const activePhone =
    activeProfile?.phones[confirmation.selectedPhoneIndex ?? 0]?.number ||
    activeProfile?.phones[0]?.number ||
    confirmation.metadata?.phoneNumber ||
    '';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
    >
      <div className="glass-panel rounded-xl max-w-lg w-full p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`p-2 rounded-lg shrink-0 border ${
              isCallConfirm
                ? 'bg-sky-500/15 border-sky-400/30 text-sky-300'
                : 'bg-amber-500/15 border-amber-400/30 text-amber-300'
            }`}
          >
            {confirmation.actionType === 'CONFIRM_WHATSAPP_VIDEO_CALL' ? (
              <Video className="w-5 h-5" aria-hidden="true" />
            ) : isCallConfirm ? (
              <Phone className="w-5 h-5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
          <div className="space-y-1 min-w-0">
            <h2
              id="confirm-dialog-title"
              className="text-base font-semibold text-slate-100"
            >
              {isCallConfirm ? 'Confirm call?' : confirmation.title}
            </h2>
            <p
              id="confirm-dialog-desc"
              className="text-sm text-slate-300 leading-relaxed"
            >
              {confirmation.description}
            </p>
          </div>
        </div>

        {contacts.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {contacts.map((contact, idx) => (
              <button
                key={`${contact.name}-${contact.phone}-${idx}`}
                type="button"
                onClick={() => onSelectContact?.(idx)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  idx === selectedIndex
                    ? 'bg-sky-400 text-slate-950 border-sky-400'
                    : 'bg-slate-900 text-slate-200 border-slate-700 hover:border-slate-500'
                }`}
              >
                {contact.name}
              </button>
            ))}
          </div>
        )}

        {activeProfile && (
          <ContactProfileCard
            profile={activeProfile}
            selectedPhoneIndex={confirmation.selectedPhoneIndex ?? 0}
            onSelectPhone={onSelectPhone}
            onCall={onDirectCall}
            onWhatsAppCall={onDirectWhatsAppCall}
            onVideoCall={onDirectVideoCall}
          />
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium text-slate-200 bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cancel
          </button>

          {isCallConfirm && activeProfile && activePhone && (
            <>
              {onDirectCall && (
                <button
                  type="button"
                  onClick={() => onDirectCall(activePhone, activeProfile)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Call
                </button>
              )}
              {onDirectWhatsAppCall && (
                <button
                  type="button"
                  onClick={() => onDirectWhatsAppCall(activePhone, activeProfile)}
                  className="px-3.5 py-2 text-xs font-semibold text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  WhatsApp Call
                </button>
              )}
              {onDirectVideoCall && (
                <button
                  type="button"
                  onClick={() => onDirectVideoCall(activePhone, activeProfile)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Video Call
                </button>
              )}
            </>
          )}

          {!isCallConfirm && (
            <button
              type="button"
              onClick={onConfirm}
              className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Confirm
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
