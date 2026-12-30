import { createPortal } from 'react-dom';
import { ExternalLink, Lock, PhoneOff } from 'lucide-react';

export interface ActiveWaCall {
  contactName: string;
  phone: string;
  initials: string;
  avatarBg: string;
  mode: 'voice' | 'video';
  statusMessage?: string;
}

interface WhatsAppCallModalProps {
  call: ActiveWaCall | null;
  onEndCall: () => void;
}

/**
 * Honest WhatsApp Call Handoff Dialog (portaled to document.body).
 * Never fakes a ringing or connected timer — displays actual Android / chat handoff status only.
 */
export function WhatsAppCallModal({ call, onEndCall }: WhatsAppCallModalProps) {
  if (!call) return null;

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`WhatsApp ${call.mode === 'video' ? 'video' : 'voice'} call handoff for ${call.contactName}`}
      data-testid="wa-call-modal"
      className="fixed inset-0 z-[99] w-full max-w-[100vw] h-[100dvh] bg-[#0b141a]/95 flex flex-col justify-between px-6 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] overflow-hidden"
    >
      <div className="relative z-10 flex flex-col items-center gap-1.5 text-center">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#8696a0]">
          <Lock className="w-3 h-3" aria-hidden="true" />
          <span>WhatsApp Native Handoff</span>
        </span>
        <p className="text-xs font-medium text-[#00a884]">
          {call.mode === 'video' ? 'WhatsApp Video Call' : 'WhatsApp Voice Call'}
        </p>
      </div>

      <div className="relative z-10 flex flex-col items-center text-center gap-4">
        <div
          className="w-24 h-24 rounded-full flex items-center justify-center text-2xl font-bold text-white shadow-2xl ring-4 ring-[#00a884]/35"
          style={{ backgroundColor: call.avatarBg }}
        >
          {call.initials}
        </div>
        <div className="space-y-1.5 max-w-sm">
          <h2 className="text-2xl font-semibold text-[#e9edef]">{call.contactName}</h2>
          {call.phone && (
            <p className="text-xs font-mono text-[#8696a0] tabular-nums">{call.phone}</p>
          )}
          <p
            data-testid="wa-call-status"
            className="text-xs font-medium text-[#22d3ee] pt-1 leading-relaxed inline-flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {call.statusMessage || 'Handed off to WhatsApp on your device.'}
            </span>
          </p>
        </div>
      </div>

      <div className="relative z-10 w-full max-w-sm mx-auto flex justify-center">
        <button
          type="button"
          data-testid="wa-call-end-btn"
          onClick={onEndCall}
          aria-label="Close call handoff status"
          className="px-6 py-3 rounded-full bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-[#e9edef] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <PhoneOff className="w-4 h-4 text-rose-400" aria-hidden="true" />
          <span>Dismiss</span>
        </button>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
