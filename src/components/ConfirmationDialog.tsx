import { AlertTriangle, Phone, User, Video } from 'lucide-react';
import type { PendingConfirmation } from '../types/jarvis';

interface ConfirmationDialogProps {
  confirmation: PendingConfirmation | null;
  onSelectContact?: (index: number) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmationDialog({
  confirmation,
  onSelectContact,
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

        {contacts.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-500">
              {contacts.length === 1 ? 'Found contact:' : 'Select matching contact:'}
            </p>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {contacts.map((contact, idx) => {
                const selected = idx === selectedIndex;
                return (
                  <button
                    key={`${contact.name}-${contact.phone}-${idx}`}
                    type="button"
                    onClick={() => onSelectContact?.(idx)}
                    className={`w-full p-3 rounded-lg border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-sky-50 border-sky-300'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {contact.photoUri ? (
                      <img
                        src={contact.photoUri}
                        alt={contact.name}
                        className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 shrink-0">
                        <User className="w-4 h-4" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {contact.name}
                      </p>
                      <p className="text-xs font-mono text-slate-600 truncate">
                        {contact.phone}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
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
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}
