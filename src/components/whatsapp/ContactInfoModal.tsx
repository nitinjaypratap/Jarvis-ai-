import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BellOff,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Phone,
  Shield,
  Star,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { AutoPilotTone } from '../../utils/whatsappAutoPilot';
import {
  extractThreadMediaLinksDocs,
  isThreadMuted,
  type WaThreadRecord,
} from '../../utils/whatsappMode';

interface ContactInfoModalProps {
  open: boolean;
  thread: WaThreadRecord | null;
  isShielded: boolean;
  currentTone: AutoPilotTone;
  onClose: () => void;
  onStartCall: (mode: 'voice' | 'video') => void;
  onToggleFavorite: () => void;
  onToggleShield: () => void;
  onOpenMutePicker: () => void;
  onChangeTone: (tone: AutoPilotTone) => void;
  onExportChat: () => void;
  onClearChat: () => void;
}

type InfoTab = 'members' | 'media' | 'settings';

/**
 * Phase 13.6 — Contact / Group Info Modal.
 * Features quick actions, "Media, links and docs" preview strip,
 * Members | Media | Settings tabs, Digital Twin tone override, Export (.txt), and inline Clear Chat confirm.
 */
export function ContactInfoModal({
  open,
  thread,
  isShielded,
  currentTone,
  onClose,
  onStartCall,
  onToggleFavorite,
  onToggleShield,
  onOpenMutePicker,
  onChangeTone,
  onExportChat,
  onClearChat,
}: ContactInfoModalProps) {
  const [activeTab, setActiveTab] = useState<InfoTab>('members');
  const [confirmClear, setConfirmClear] = useState(false);

  const bundle = useMemo(
    () => (thread ? extractThreadMediaLinksDocs(thread) : { media: [], links: [], docs: [] }),
    [thread],
  );

  if (!open || !thread || typeof document === 'undefined') return null;

  const isGroup = thread.kind === 'group';
  const muted = isThreadMuted(thread);
  const memberList = isGroup
    ? Array.from(
        new Set([
          'You',
          ...thread.messages
            .map((m) => m.senderName?.trim())
            .filter((n): n is string => Boolean(n)),
        ]),
      )
    : [thread.contactName, 'You'];

  const totalSharedCount = bundle.media.length + bundle.links.length + bundle.docs.length;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${thread.contactName} info`}
      data-testid="wa-contact-info-modal"
      className="fixed inset-0 z-[130] bg-black/75 flex items-center justify-center p-3"
      onClick={() => {
        setConfirmClear(false);
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[min(28rem,calc(100vw-1.5rem))] max-h-[88dvh] flex flex-col rounded-2xl bg-[#111b21] border border-[#2a3942] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#202c33] border-b border-[#2a3942] shrink-0">
          <h2 className="text-sm font-semibold text-[#e9edef] truncate">
            {isGroup ? 'Group Info' : 'Contact Info'}
          </h2>
          <button
            type="button"
            onClick={() => {
              setConfirmClear(false);
              onClose();
            }}
            aria-label="Close info"
            className="w-8 h-8 rounded-full hover:bg-[#2a3942] text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Identity Card */}
          <div className="flex flex-col items-center text-center gap-2">
            <div
              className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-bold text-white shadow-md"
              style={{ backgroundColor: thread.avatarBg }}
            >
              {isGroup ? <Users className="w-8 h-8" aria-hidden="true" /> : thread.initials}
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-[#e9edef] truncate">
                {thread.contactName}
              </h3>
              <p className="text-xs text-[#8696a0]">
                {isGroup
                  ? `Group · ${memberList.length} visible participant(s)`
                  : thread.phone || 'Saved contact'}
              </p>
            </div>

            {/* Quick Actions */}
            <div className="grid grid-cols-4 gap-2 w-full pt-1">
              <button
                type="button"
                onClick={() => onStartCall('voice')}
                className="flex flex-col items-center gap-1 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-[#00a884] text-[10px] font-medium cursor-pointer"
              >
                <Phone className="w-4 h-4" aria-hidden="true" />
                <span>Voice</span>
              </button>
              <button
                type="button"
                onClick={() => onStartCall('video')}
                className="flex flex-col items-center gap-1 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-[#00a884] text-[10px] font-medium cursor-pointer"
              >
                <Video className="w-4 h-4" aria-hidden="true" />
                <span>Video</span>
              </button>
              <button
                type="button"
                data-testid="wa-info-favorite-btn"
                onClick={onToggleFavorite}
                className={`flex flex-col items-center gap-1 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-[10px] font-medium cursor-pointer ${
                  thread.favorite ? 'text-amber-400' : 'text-[#e9edef]'
                }`}
              >
                <Star
                  className={`w-4 h-4 ${thread.favorite ? 'fill-amber-400' : ''}`}
                  aria-hidden="true"
                />
                <span>{thread.favorite ? 'Favorited' : 'Favorite'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleShield}
                className={`flex flex-col items-center gap-1 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-[10px] font-medium cursor-pointer ${
                  isShielded ? 'text-[#25d366]' : 'text-[#22d3ee]'
                }`}
              >
                <Shield className="w-4 h-4" aria-hidden="true" />
                <span>{isShielded ? 'Shielded' : 'Shield'}</span>
              </button>
            </div>
          </div>

          {/* Media, links and docs preview strip */}
          <button
            type="button"
            onClick={() => setActiveTab('media')}
            className="w-full rounded-xl bg-[#202c33] hover:bg-[#2a3942] p-3 text-left space-y-2 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#e9edef]">Media, links and docs</span>
              <span className="text-[11px] text-[#25d366] tabular-nums">{totalSharedCount}</span>
            </div>
            {bundle.media.length > 0 ? (
              <div className="grid grid-cols-4 gap-1.5">
                {bundle.media.slice(0, 4).map((m) => (
                  <img
                    key={m.id}
                    src={m.url}
                    alt={m.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-12 rounded-lg object-cover bg-black/40"
                  />
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[#8696a0]">
                {bundle.docs.length} doc(s) · {bundle.links.length} link(s)
              </p>
            )}
          </button>

          {/* Tabs: Members | Media | Settings */}
          <div
            role="tablist"
            aria-label="Contact info sections"
            className="grid grid-cols-3 gap-1 bg-[#202c33] p-1 rounded-xl"
          >
            {(
              [
                { id: 'members', label: 'Members' },
                { id: 'media', label: 'Media' },
                { id: 'settings', label: 'Settings' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                data-testid={`wa-info-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  activeTab === tab.id
                    ? 'bg-[#00a884] text-[#0b141a]'
                    : 'text-[#8696a0] hover:text-[#e9edef]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'members' && (
            <ul className="space-y-1.5">
              {memberList.map((member) => (
                <li
                  key={member}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#202c33] text-xs text-[#e9edef]"
                >
                  <span className="truncate font-medium">{member}</span>
                  <span className="text-[10px] text-[#8696a0]">
                    {member === 'You' ? 'This device' : isGroup ? 'Participant' : 'Contact'}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {activeTab === 'media' && (
            <div className="space-y-3">
              {bundle.media.length === 0 && bundle.docs.length === 0 && bundle.links.length === 0 ? (
                <p className="text-xs text-[#8696a0] text-center py-6">
                  No shared media, links, or documents in this local thread yet.
                </p>
              ) : (
                <>
                  {bundle.media.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-[#8696a0] inline-flex items-center gap-1">
                        <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        Photos ({bundle.media.length})
                      </p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {bundle.media.map((m) => (
                          <img
                            key={m.id}
                            src={m.url}
                            alt={m.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-20 rounded-lg object-cover bg-black/30"
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {bundle.docs.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-[#8696a0] inline-flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        Documents ({bundle.docs.length})
                      </p>
                      <ul className="space-y-1.5">
                        {bundle.docs.map((doc, idx) => (
                          <li
                            key={`${doc.name}-${idx}`}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#202c33]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="px-1.5 py-0.5 rounded bg-[#00a884]/20 text-[#25d366] text-[10px] font-bold shrink-0">
                                {doc.ext}
                              </span>
                              <span className="text-xs text-[#e9edef] truncate">{doc.name}</span>
                            </div>
                            <span className="text-[10px] text-[#8696a0] shrink-0">
                              {doc.sizeLabel}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {bundle.links.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-[#8696a0] inline-flex items-center gap-1">
                        <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Links ({bundle.links.length})
                      </p>
                      <ul className="space-y-1.5">
                        {bundle.links.map((link, idx) => (
                          <li key={`${link.url}-${idx}`}>
                            <a
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-xs"
                            >
                              <div className="min-w-0">
                                <p className="text-[#22d3ee] font-medium truncate">{link.domain}</p>
                                <p className="text-[10px] text-[#8696a0] truncate">{link.url}</p>
                              </div>
                              <ExternalLink className="w-3.5 h-3.5 text-[#8696a0] shrink-0" aria-hidden="true" />
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#202c33]">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#e9edef]">Digital Twin Tone</p>
                  <p className="text-[10px] text-[#8696a0]">Auto-Pilot reply style for this chat</p>
                </div>
                <select
                  aria-label="Digital Twin tone for chat"
                  value={currentTone}
                  onChange={(e) => onChangeTone(e.target.value as AutoPilotTone)}
                  className="px-2 py-1 rounded bg-[#111b21] border border-[#2a3942] text-[11px] text-[#22d3ee]"
                >
                  <option value="formal">Formal</option>
                  <option value="casual">Casual</option>
                  <option value="playful_banter">Playful Banter</option>
                </select>
              </div>

              <button
                type="button"
                onClick={onOpenMutePicker}
                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-xs text-[#e9edef] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <BellOff className="w-4 h-4 text-[#8696a0]" aria-hidden="true" />
                  <span>Notifications</span>
                </span>
                <span className="text-[11px] text-[#25d366]">{muted ? 'Muted' : 'Active'}</span>
              </button>

              <button
                type="button"
                data-testid="wa-info-export-btn"
                onClick={onExportChat}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-xs text-[#e9edef] cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#22d3ee]" aria-hidden="true" />
                <span>Export chat (.txt)</span>
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  data-testid="wa-info-clear-btn"
                  onClick={() => setConfirmClear(true)}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[#202c33] hover:bg-rose-950/60 text-xs text-rose-300 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  <span>Clear chat messages (local)</span>
                </button>
              ) : (
                <div className="rounded-xl bg-rose-950/40 border border-rose-500/40 p-3 space-y-2">
                  <p className="text-xs text-rose-200">
                    Clear all local messages in this thread? WhatsApp server history is untouched.
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="px-2.5 py-1 rounded-lg bg-[#202c33] text-[11px] text-[#e9edef] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="wa-info-clear-confirm-btn"
                      onClick={() => {
                        onClearChat();
                        setConfirmClear(false);
                        onClose();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Clear Local Chat
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
