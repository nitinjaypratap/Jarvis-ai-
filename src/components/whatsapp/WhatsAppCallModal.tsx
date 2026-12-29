import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Lock,
  Mic,
  MicOff,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatDuration } from '../../utils/whatsappMode';

export interface ActiveWaCall {
  contactName: string;
  phone: string;
  initials: string;
  avatarBg: string;
  mode: 'voice' | 'video';
}

interface WhatsAppCallModalProps {
  call: ActiveWaCall | null;
  onEndCall: () => void;
}

/**
 * Realistic dark-theme WhatsApp voice / video calling modal (portaled to document.body).
 */
export function WhatsAppCallModal({ call, onEndCall }: WhatsAppCallModalProps) {
  const [phase, setPhase] = useState<'ringing' | 'connected'>('ringing');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(true);

  useEffect(() => {
    if (!call) return;
    setPhase('ringing');
    setElapsedSec(0);
    setMuted(false);
    setSpeaker(call.mode === 'video');
    setVideoEnabled(call.mode === 'video');

    const connectTimer = setTimeout(() => {
      setPhase('connected');
    }, 1800);

    return () => clearTimeout(connectTimer);
  }, [call]);

  useEffect(() => {
    if (!call || phase !== 'connected') return;
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [call, phase]);

  if (!call) return null;

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`WhatsApp ${call.mode === 'video' ? 'video' : 'voice'} call with ${call.contactName}`}
      data-testid="wa-call-modal"
      className="fixed inset-0 z-[99] w-full max-w-[100vw] h-[100dvh] bg-[#0b141a] flex flex-col justify-between px-6 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] overflow-hidden"
    >
      {/* Subtle radial glow for video/voice atmosphere */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            call.mode === 'video'
              ? 'radial-gradient(600px 500px at 50% 35%, rgba(0,168,132,0.18), transparent 70%)'
              : 'radial-gradient(500px 420px at 50% 42%, rgba(37,211,102,0.12), transparent 68%)',
        }}
        aria-hidden="true"
      />

      {/* Top Encrypted Header */}
      <div className="relative z-10 flex flex-col items-center gap-1.5 text-center">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#8696a0]">
          <Lock className="w-3 h-3" aria-hidden="true" />
          <span>End-to-end encrypted</span>
        </span>
        <p className="text-xs font-medium text-[#00a884]">
          {call.mode === 'video' ? 'WhatsApp Video Call' : 'WhatsApp Voice Call'}
        </p>
      </div>

      {/* Contact Identity & Call Status */}
      <div className="relative z-10 flex flex-col items-center text-center gap-4">
        <div
          className="w-28 h-28 rounded-full flex items-center justify-center text-3xl font-bold text-white shadow-2xl ring-4 ring-[#00a884]/35"
          style={{ backgroundColor: call.avatarBg }}
        >
          {call.initials}
        </div>
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold text-[#e9edef]">{call.contactName}</h2>
          {call.phone && (
            <p className="text-xs font-mono text-[#8696a0] tabular-nums">{call.phone}</p>
          )}
          <p
            data-testid="wa-call-status"
            className="text-sm font-medium text-[#e9edef]/90 tabular-nums pt-1"
          >
            {phase === 'ringing' ? 'Ringing…' : formatDuration(elapsedSec)}
          </p>
        </div>
      </div>

      {/* Bottom Call Controls Bar */}
      <div className="relative z-10 w-full max-w-sm mx-auto bg-[#202c33]/95 border border-[#2a3942] rounded-3xl px-5 py-4 flex items-center justify-around gap-3">
        <button
          type="button"
          onClick={() => setSpeaker((v) => !v)}
          aria-pressed={speaker}
          aria-label={speaker ? 'Turn speaker off' : 'Turn speaker on'}
          className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
            speaker ? 'bg-[#e9edef] text-[#0b141a]' : 'bg-[#111b21] text-[#e9edef] hover:bg-[#2a3942]'
          }`}
        >
          {speaker ? <Volume2 className="w-5 h-5" aria-hidden="true" /> : <VolumeX className="w-5 h-5" aria-hidden="true" />}
        </button>

        {call.mode === 'video' && (
          <button
            type="button"
            onClick={() => setVideoEnabled((v) => !v)}
            aria-pressed={!videoEnabled}
            aria-label={videoEnabled ? 'Turn camera off' : 'Turn camera on'}
            className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              !videoEnabled ? 'bg-[#e9edef] text-[#0b141a]' : 'bg-[#111b21] text-[#e9edef] hover:bg-[#2a3942]'
            }`}
          >
            {videoEnabled ? <Video className="w-5 h-5" aria-hidden="true" /> : <VideoOff className="w-5 h-5" aria-hidden="true" />}
          </button>
        )}

        <button
          type="button"
          onClick={() => setMuted((v) => !v)}
          aria-pressed={muted}
          aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
          className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
            muted ? 'bg-[#e9edef] text-[#0b141a]' : 'bg-[#111b21] text-[#e9edef] hover:bg-[#2a3942]'
          }`}
        >
          {muted ? <MicOff className="w-5 h-5" aria-hidden="true" /> : <Mic className="w-5 h-5" aria-hidden="true" />}
        </button>

        <button
          type="button"
          data-testid="wa-call-end-btn"
          onClick={onEndCall}
          aria-label="End call"
          className="w-14 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer transition-colors"
        >
          <PhoneOff className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
