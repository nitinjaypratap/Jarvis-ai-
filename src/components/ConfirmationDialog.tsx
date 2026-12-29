import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Lock, Phone, Video } from 'lucide-react';
import type { ContactProfile, PendingConfirmation } from '../types/jarvis';
import { toContactProfile } from '../utils/jarvisCommands';
import {
  loadOwnerAuthConfig,
  verifyOwnerAuthorization,
} from '../utils/voicePersona';
import { ContactProfileCard } from './ContactProfileCard';
import { VoiceDictationButton } from './VoiceDictationButton';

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
  const [authAttempt, setAuthAttempt] = useState('');
  const [authUnlocked, setAuthUnlocked] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const authInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setAuthAttempt('');
    setAuthUnlocked(false);
    setAuthError(null);
  }, [confirmation?.id]);

  if (!confirmation) return null;

  const ownerAuth = loadOwnerAuthConfig();
  const needsOwnerAuth =
    ownerAuth.enabled &&
    ownerAuth.requireForSensitive &&
    Boolean(ownerAuth.passphrase.trim() || ownerAuth.pin.trim()) &&
    !authUnlocked;

  const tryUnlock = (candidate?: string) => {
    const val = typeof candidate === 'string' ? candidate : authAttempt;
    const res = verifyOwnerAuthorization(val, ownerAuth);
    if (res.ok) {
      setAuthUnlocked(true);
      setAuthError(null);
      return true;
    }
    setAuthError('Passphrase or PIN did not match.');
    return false;
  };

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

  const guardAction = (fn: () => void) => {
    if (needsOwnerAuth && !tryUnlock()) return;
    fn();
  };

  const dialogContent = (
    <div
      className="jarvis-modal-backdrop z-50 bg-slate-950/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
    >
      <div className="jarvis-modal-card glass-panel rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex items-start gap-3 min-w-0">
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
          <div className="space-y-1 min-w-0 flex-1">
            <h2
              id="confirm-dialog-title"
              className="text-base font-semibold text-slate-100 break-words"
            >
              {isCallConfirm ? 'Confirm call?' : confirmation.title}
            </h2>
            <p
              id="confirm-dialog-desc"
              className="text-sm text-slate-300 leading-relaxed break-words"
            >
              {confirmation.description}
            </p>
          </div>
        </div>

        {needsOwnerAuth && (
          <div className="p-3.5 rounded-xl bg-slate-950/80 border border-cyan-400/40 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Owner Authorization Required
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={authInputRef}
                type="password"
                value={authAttempt}
                onChange={(e) => {
                  setAuthAttempt(e.target.value);
                  setAuthError(null);
                }}
                placeholder="Enter passphrase or PIN"
                className="flex-1 min-w-0 px-3 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              />
              <VoiceDictationButton
                value={authAttempt}
                onChangeValue={(next) => {
                  setAuthAttempt(next);
                  setAuthError(null);
                }}
                inputRef={authInputRef}
                size="xs"
                label="Speak passphrase"
              />
              <button
                type="button"
                onClick={() => tryUnlock()}
                className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg cursor-pointer shrink-0"
              >
                Unlock
              </button>
            </div>
            {authError && <p className="text-[11px] text-rose-300">{authError}</p>}
            <p className="text-[10px] text-slate-400">
              Local passphrase/PIN convenience gate (not biometric speaker authentication).
            </p>
          </div>
        )}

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
            onCall={onDirectCall ? (ph, pr) => guardAction(() => onDirectCall(ph, pr)) : undefined}
            onWhatsAppCall={
              onDirectWhatsAppCall
                ? (ph, pr) => guardAction(() => onDirectWhatsAppCall(ph, pr))
                : undefined
            }
            onVideoCall={
              onDirectVideoCall
                ? (ph, pr) => guardAction(() => onDirectVideoCall(ph, pr))
                : undefined
            }
          />
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded-lg transition-colors max-w-full cursor-pointer"
          >
            Cancel
          </button>

          {isCallConfirm && activeProfile && activePhone && (
            <>
              {onDirectCall && (
                <button
                  type="button"
                  disabled={needsOwnerAuth}
                  onClick={() => guardAction(() => onDirectCall(activePhone, activeProfile))}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-40 rounded-lg transition-colors max-w-full cursor-pointer"
                >
                  Call
                </button>
              )}
              {onDirectWhatsAppCall && (
                <button
                  type="button"
                  disabled={needsOwnerAuth}
                  onClick={() =>
                    guardAction(() => onDirectWhatsAppCall(activePhone, activeProfile))
                  }
                  className="px-3.5 py-2 text-xs font-semibold text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-400/30 rounded-lg transition-colors max-w-full cursor-pointer"
                >
                  WhatsApp Call
                </button>
              )}
              {onDirectVideoCall && (
                <button
                  type="button"
                  disabled={needsOwnerAuth}
                  onClick={() =>
                    guardAction(() => onDirectVideoCall(activePhone, activeProfile))
                  }
                  className="px-3.5 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-600 rounded-lg transition-colors max-w-full cursor-pointer"
                >
                  Video Call
                </button>
              )}
            </>
          )}

          {!isCallConfirm && (
            <button
              type="button"
              disabled={needsOwnerAuth}
              onClick={() => guardAction(onConfirm)}
              className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-40 rounded-lg transition-colors max-w-full cursor-pointer"
            >
              Confirm
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(dialogContent, document.body);
  }
  return dialogContent;
}
