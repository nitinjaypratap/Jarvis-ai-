import { AlertTriangle, Phone, Video } from 'lucide-react';
import type { PendingConfirmation } from '../types/jarvis';
import { toContactProfile } from '../utils/jarvisCommands';
import { ContactProfileCard } from './ContactProfileCard';

interface ConfirmationDialogProps {
  confirmation: PendingConfirmation | null;
  onSelectContact?: (index: number) => void;
  onSelectPhone?: (index: number) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmationDialog({
  confirmation,
  onSelectContact,
  onSelectPhone,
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

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`p-2 rounded-lg shrink-0 border ${
              isCallConfirm
                ? 'bg-sky-50 border-sky-200 text-sky-700'
                : 'bg-amber-50 border-amber-200 text-amber-700'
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
              className="text-base font-semibold text-slate-900"
            >
              {confirmation.title}
            </h2>
            <p
              id="confirm-dialog-desc"
              className="text-sm text-slate-600 leading-relaxed"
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
                    ? 'bg-sky-50 text-sky-800 border-sky-300'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {contact.name}
              </button>
            ))}
          </div>
        )}

        {activeContact && (
          <ContactProfileCard
            profile={toContactProfile(activeContact)}
            selectedPhoneIndex={confirmation.selectedPhoneIndex ?? 0}
            onSelectPhone={onSelectPhone}
          />
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}
