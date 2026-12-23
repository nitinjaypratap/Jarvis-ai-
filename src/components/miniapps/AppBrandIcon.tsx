import React from 'react';

interface AppBrandIconProps {
  iconKey: string;
  className?: string;
}

export function AppBrandIcon({ iconKey, className = 'w-7 h-7' }: AppBrandIconProps) {
  switch (iconKey) {
    case 'whatsapp':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="22" fill="#25D366" />
          <path
            fill="#FFFFFF"
            d="M34.2 13.7A14.3 14.3 0 0 0 11.7 31L9.5 38.8l8-2.1a14.3 14.3 0 0 0 6.8 1.7h.01A14.3 14.3 0 0 0 34.2 13.7Zm-9.9 22.3h-.01a11.9 11.9 0 0 1-6.1-1.7l-.4-.3-4.7 1.2 1.3-4.6-.3-.5a11.9 11.9 0 1 1 10.2 5.9Zm6.5-8.9c-.4-.2-2.1-1-2.4-1.2-.3-.1-.6-.2-.8.2-.2.4-.9 1.2-1.1 1.4-.2.2-.4.3-.8.1a9.8 9.8 0 0 1-2.9-1.8 10.8 10.8 0 0 1-2-2.5c-.2-.4 0-.6.2-.7l.5-.6c.2-.2.2-.4.3-.6.1-.2 0-.4 0-.6l-1.1-2.6c-.3-.7-.6-.6-.8-.6h-.7c-.2 0-.6.1-.9.4-.3.4-1.2 1.2-1.2 2.9 0 1.7 1.2 3.4 1.4 3.6.2.2 2.4 3.7 5.8 5.1 2.2.9 3 1 4.1.8.6-.1 2.1-.8 2.4-1.7.3-.8.3-1.5.2-1.7-.1-.1-.3-.2-.7-.4Z"
          />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <rect x="4" y="10" width="40" height="28" rx="8" fill="#FF0000" />
          <polygon points="20,17 32,24 20,31" fill="#FFFFFF" />
        </svg>
      );
    case 'chrome':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="20" fill="#4285F4" />
          <path d="M24 4a20 20 0 0 1 17.3 10H24a10 10 0 0 0-8.7 5L6.7 14A20 20 0 0 1 24 4Z" fill="#EA4335" />
          <path d="M6.7 14 15.3 19a10 10 0 0 0 0 10l8.7 15A20 20 0 0 1 6.7 14Z" fill="#34A853" />
          <path d="M24 14h17.3a20 20 0 0 1-17.3 30l-8.7-15A10 10 0 0 0 24 14Z" fill="#FBBC05" />
          <circle cx="24" cy="24" r="9.5" fill="#FFFFFF" />
          <circle cx="24" cy="24" r="7" fill="#4285F4" />
        </svg>
      );
    case 'gmail':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <rect x="5" y="11" width="38" height="26" rx="4" fill="#FFFFFF" />
          <path d="M5 15a4 4 0 0 1 4-4l15 11.5L39 11a4 4 0 0 1 4 4v2L24 31 5 17v-2Z" fill="#EA4335" />
          <path d="M5 17v16a4 4 0 0 0 4 4h4V23L5 17Z" fill="#4285F4" />
          <path d="M43 17v16a4 4 0 0 1-4 4h-4V23l8-6Z" fill="#34A853" />
          <path d="M35 13.8V23l8-6v-2a4 4 0 0 0-4-4l-4 2.8Z" fill="#FBBC05" />
        </svg>
      );
    case 'maps':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <path d="M24 4C15.7 4 9 10.7 9 19c0 11 15 25 15 25s15-14 15-25C39 10.7 32.3 4 24 4Z" fill="#34A853" />
          <path d="M24 4C15.7 4 9 10.7 9 19c0 3.7 1.3 7.4 3.4 10.7L24 19V4Z" fill="#EA4335" />
          <path d="M24 4v15l11.6 10.7C37.7 26.4 39 22.7 39 19 39 10.7 32.3 4 24 4Z" fill="#4285F4" />
          <circle cx="24" cy="19" r="6" fill="#FFFFFF" />
        </svg>
      );
    case 'phone':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <rect x="4" y="4" width="40" height="40" rx="12" fill="#0EA5E9" />
          <path
            fill="#FFFFFF"
            d="M32.6 28.4c-1.3-.6-3-1.4-3.6-.7l-1.9 2a1.6 1.6 0 0 1-2 .3 20.6 20.6 0 0 1-7-7 1.6 1.6 0 0 1 .3-2l2-1.9c.7-.6-.1-2.3-.7-3.6-.7-1.6-1.4-2.8-2.4-2.8-.9 0-3.3 1.4-3.9 2.6-.7 1.5-.3 5.2 4.1 11.4 4.4 6.2 9.4 8.3 11.3 8.3 1.6 0 3.6-2.4 3.9-3.6.3-1-.5-2.3-2.1-3Z"
          />
        </svg>
      );
    case 'camera':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <rect x="5" y="13" width="38" height="26" rx="6" fill="#334155" stroke="#94A3B8" strokeWidth="2" />
          <path d="M16 13l3-5h10l3 5" fill="#475569" />
          <circle cx="24" cy="26" r="8.5" fill="#0F172A" stroke="#38BDF8" strokeWidth="2.5" />
          <circle cx="24" cy="26" r="4" fill="#38BDF8" />
          <circle cx="36" cy="19" r="2" fill="#F8FAFC" />
        </svg>
      );
    case 'settings':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <rect x="4" y="4" width="40" height="40" rx="12" fill="#475569" />
          <circle cx="24" cy="24" r="10" fill="none" stroke="#E2E8F0" strokeWidth="4" strokeDasharray="5 3.8" />
          <circle cx="24" cy="24" r="5" fill="#38BDF8" />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="igGrad" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="45%" stopColor="#DD2A7B" />
              <stop offset="100%" stopColor="#8134AF" />
            </linearGradient>
          </defs>
          <rect x="5" y="5" width="38" height="38" rx="11" fill="url(#igGrad)" />
          <rect x="13" y="13" width="22" height="22" rx="6.5" fill="none" stroke="#FFFFFF" strokeWidth="3" />
          <circle cx="24" cy="24" r="5.5" fill="none" stroke="#FFFFFF" strokeWidth="3" />
          <circle cx="31.5" cy="16.5" r="1.8" fill="#FFFFFF" />
        </svg>
      );
    case 'telegram':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="21" fill="#229ED9" />
          <path d="M11 23.8 34.8 14.6c1-.4 1.9.3 1.6 1.7l-4 19c-.3 1.3-1.1 1.6-2.2 1l-6.1-4.5-2.9 2.8c-.3.3-.6.6-1.2.6l.4-6.2 11.2-10.1c.5-.4-.1-.7-.8-.2L17 27.4l-6-1.9c-1.3-.4-1.3-1.3 0-1.7Z" fill="#FFFFFF" />
        </svg>
      );
    case 'spotify':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="21" fill="#1DB954" />
          <path d="M13 18.5c7.5-2.2 16.5-1.8 22.8 1.9" fill="none" stroke="#0B1220" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M14.5 25c6.2-1.8 13.7-1.4 19.2 1.7" fill="none" stroke="#0B1220" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M16 31c4.9-1.4 10.9-1.1 15.2 1.4" fill="none" stroke="#0B1220" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'gpay':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <rect x="4" y="8" width="40" height="32" rx="8" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
          <path d="M19 20a6 6 0 1 0 4.2 10.2" fill="none" stroke="#4285F4" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M19 24h5" stroke="#34A853" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M29 29V19h4a3.2 3.2 0 1 1 0 6.4h-4" fill="none" stroke="#FBBC05" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="33" cy="29" r="2" fill="#EA4335" />
        </svg>
      );
    case 'phonepe':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="21" fill="#5F259F" />
          <path d="M19 14h11v4H23v5h6.5a4.5 4.5 0 0 1 0 9H23v4h-4V14Zm4 13v3h6a1.5 1.5 0 0 0 0-3h-6Z" fill="#FFFFFF" />
        </svg>
      );
    case 'files':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <path d="M6 14a4 4 0 0 1 4-4h10l4 5h14a4 4 0 0 1 4 4v17a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V14Z" fill="#F59E0B" />
          <rect x="6" y="18" width="36" height="20" rx="4" fill="#FBBF24" />
        </svg>
      );
    case 'playstore':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <polygon points="10,7 39,24 10,41" fill="#34A853" />
          <polygon points="10,7 27,24 10,41" fill="#4285F4" />
          <polygon points="27,24 39,24 10,7" fill="#FBBC05" />
          <polygon points="27,24 39,24 10,41" fill="#EA4335" />
        </svg>
      );
    case 'chronos':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="chronosRing" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFB703" />
              <stop offset="100%" stopColor="#FB923C" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="12" fill="#060D1A" stroke="url(#chronosRing)" strokeWidth="2.4" />
          <circle cx="24" cy="24" r="13.5" fill="none" stroke="#FFB703" strokeWidth="1.6" strokeDasharray="3 3" opacity="0.65" />
          <circle cx="24" cy="24" r="10" fill="none" stroke="url(#chronosRing)" strokeWidth="2.6" />
          <line x1="24" y1="24" x2="24" y2="16.5" stroke="#F8FAFC" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="24" y1="24" x2="30.5" y2="27.5" stroke="#FFB703" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="24" cy="24" r="2.2" fill="#FFB703" />
          <circle cx="24" cy="10.5" r="1.8" fill="#F8FAFC" />
        </svg>
      );
    case 'quantum':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="quantumRing" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#00F0FF" />
              <stop offset="100%" stopColor="#E040FB" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="12" fill="#060D1A" stroke="url(#quantumRing)" strokeWidth="2.4" />
          <rect x="13" y="10.5" width="22" height="7.5" rx="2.2" fill="#0B2239" stroke="#00F0FF" strokeWidth="1.5" />
          <circle cx="16.5" cy="24.5" r="2.3" fill="#E2E8F0" />
          <circle cx="24" cy="24.5" r="2.3" fill="#E2E8F0" />
          <circle cx="31.5" cy="24.5" r="2.3" fill="#00F0FF" />
          <circle cx="16.5" cy="32" r="2.3" fill="#E2E8F0" />
          <circle cx="24" cy="32" r="2.3" fill="#E2E8F0" />
          <rect x="28.5" y="29.7" width="6" height="4.8" rx="1.6" fill="#00F0FF" />
        </svg>
      );
    case 'clock':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="20" fill="#0F172A" stroke="#38BDF8" strokeWidth="3" />
          <line x1="24" y1="24" x2="24" y2="12" stroke="#F8FAFC" strokeWidth="3.2" strokeLinecap="round" />
          <line x1="24" y1="24" x2="33" y2="29" stroke="#38BDF8" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="24" cy="24" r="2.5" fill="#38BDF8" />
        </svg>
      );
    case 'calculator':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <rect x="8" y="5" width="32" height="38" rx="6" fill="#0F172A" stroke="#22D3EE" strokeWidth="2.5" />
          <rect x="13" y="10" width="22" height="8" rx="2" fill="#164E63" />
          <circle cx="16.5" cy="25" r="2.4" fill="#E2E8F0" />
          <circle cx="24" cy="25" r="2.4" fill="#E2E8F0" />
          <circle cx="31.5" cy="25" r="2.4" fill="#38BDF8" />
          <circle cx="16.5" cy="33" r="2.4" fill="#E2E8F0" />
          <circle cx="24" cy="33" r="2.4" fill="#E2E8F0" />
          <rect x="29" y="30.5" width="5" height="6" rx="1.5" fill="#22D3EE" />
        </svg>
      );
    case 'photos':
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <path d="M24 24c0-9 6-16 10-16s6 6 0 16H24Z" fill="#FBBC05" />
          <path d="M24 24c9 0 16 6 16 10s-6 6-16 0V24Z" fill="#34A853" />
          <path d="M24 24c0 9-6 16-10 16s-6-6 0-16h10Z" fill="#4285F4" />
          <path d="M24 24c-9 0-16-6-16-10s6-6 16 0v10Z" fill="#EA4335" />
          <circle cx="24" cy="24" r="3" fill="#FFFFFF" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
          <rect x="6" y="6" width="36" height="36" rx="10" fill="#1E293B" stroke="#38BDF8" strokeWidth="2.5" />
          <circle cx="24" cy="24" r="6" fill="#38BDF8" />
        </svg>
      );
  }
}
