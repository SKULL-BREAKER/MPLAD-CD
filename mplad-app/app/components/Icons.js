import React from 'react';

// Common stroke/fill styling to maintain strict UI coherence
const DEFAULT_SIZE = 20;

export function EmblemIcon({ size = 28, variant = 'card', className = '' }) {
  const img = (
    <img
      src="/web-logo.png"
      alt="MPLADS Portal"
      width={size}
      height={size}
      className={className}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );

  if (variant === 'nav') return img;

  const pad = Math.max(4, Math.round(size * 0.16));
  return (
    <span
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1E2D24',
        borderRadius: '50%',
        padding: pad,
        border: '1.5px solid rgba(212, 175, 55, 0.55)',
        flexShrink: 0,
      }}
    >
      {img}
    </span>
  );
}

export function AiIcon({ size = 32, variant = 'nav' }) {
  const img = (
    <img
      src="/ai-logo.png"
      alt="PRAHARI AI"
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );

  if (variant === 'nav') return img;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1E2D24',
        borderRadius: '10px',
        padding: '4px',
        border: '1px solid rgba(212, 175, 55, 0.35)',
        flexShrink: 0,
      }}
    >
      {img}
    </span>
  );
}

export function HomeIcon({ size = DEFAULT_SIZE }) {
  return (
    <img
      src="/home-logo.png"
      alt="Home"
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );
}

export function MpIcon({ size = DEFAULT_SIZE, variant = 'card' }) {
  const width = Math.round(size * (512 / 354));
  const img = (
    <img
      src="/workspace-logo.png"
      alt="MP Workspace"
      width={width}
      height={size}
      style={{
        width,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );
  if (variant === 'nav') {
    return img;
  }
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A3A31',
        borderRadius: '10px',
        padding: '4px 6px',
        border: '1px solid rgba(212, 175, 55, 0.35)',
        flexShrink: 0,
      }}
    >
      {img}
    </span>
  );
}

export function AuthorityIcon({ size = DEFAULT_SIZE }) {
  return (
    <img
      src="/authority-logo.png"
      alt="Authority Board"
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        borderRadius: '50%',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );
}

export function OfficerIcon({ size = DEFAULT_SIZE, variant = 'card' }) {
  const img = (
    <img
      src="/officer-logo.png"
      alt="Officers"
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );

  if (variant === 'nav') return img;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A3A31',
        borderRadius: '10px',
        padding: '4px',
        border: '1px solid rgba(212, 175, 55, 0.35)',
        flexShrink: 0,
      }}
    >
      {img}
    </span>
  );
}

export function AssetIcon({ size = DEFAULT_SIZE, variant = 'card' }) {
  const width = Math.round(size * (512 / 361));
  const img = (
    <img
      src="/asset-logo.png"
      alt="Asset Register"
      width={width}
      height={size}
      style={{
        width,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );

  if (variant === 'nav') return img;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A3A31',
        borderRadius: '10px',
        padding: '4px 6px',
        border: '1px solid rgba(212, 175, 55, 0.35)',
        flexShrink: 0,
      }}
    >
      {img}
    </span>
  );
}

export function PublicIcon({ size = DEFAULT_SIZE, variant = 'card' }) {
  const width = Math.round(size * (512 / 330));
  const img = (
    <img
      src="/public-logo.png"
      alt="Public Portal"
      width={width}
      height={size}
      style={{
        width,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );

  if (variant === 'nav') return img;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A3A31',
        borderRadius: '10px',
        padding: '4px 6px',
        border: '1px solid rgba(212, 175, 55, 0.35)',
        flexShrink: 0,
      }}
    >
      {img}
    </span>
  );
}

export function MonitorIcon({ size = DEFAULT_SIZE, variant = 'card' }) {
  const img = (
    <img
      src="/monitor-logo.png"
      alt="AI Monitor"
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );

  if (variant === 'nav') return img;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A3A31',
        borderRadius: '10px',
        padding: '4px',
        border: '1px solid rgba(212, 175, 55, 0.35)',
        flexShrink: 0,
      }}
    >
      {img}
    </span>
  );
}

export function InvestigatorIcon({ size = DEFAULT_SIZE, variant = 'card' }) {
  const width = Math.round(size * (512 / 429));
  const img = (
    <img
      src="/fraud-logo.png"
      alt="Fraud Investigator"
      width={width}
      height={size}
      style={{
        width,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );

  if (variant === 'nav') return img;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A3A31',
        borderRadius: '10px',
        padding: '4px 6px',
        border: '1px solid rgba(212, 175, 55, 0.35)',
        flexShrink: 0,
      }}
    >
      {img}
    </span>
  );
}

export function CameraIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19C23 19.55 22.55 20 22 20H2C1.45 20 1 19.55 1 19V8C1 7.45 1.45 7 2 7H6L8 4H16L18 7H22C22.55 7 23 7.45 23 8V19Z" />
      <circle cx="12" cy="13" r="4" />
      <circle cx="12" cy="13" r="1.5" fill={color} />
    </svg>
  );
}

export function CheckIcon({ size = DEFAULT_SIZE, color = '#15803D' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6L9 17L4 12" />
    </svg>
  );
}

export function AlertIcon({ size = DEFAULT_SIZE, color = '#B91C1C' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86L1.82 18A2 2 0 0 0 3.55 21H20.45A2 2 0 0 0 22.18 18L13.71 3.86A2 2 0 0 0 10.29 3.86Z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

export function InfoIcon({ size = DEFAULT_SIZE, color = '#0369A1' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

export function LockIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7C7 4.24 9.24 2 12 2C14.76 2 17 4.24 17 7V11" />
      <circle cx="12" cy="16" r="1.5" fill={color} />
    </svg>
  );
}

export function KeyIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="M10.7 12.3L20 3H23V6H20V9H17V12L14.7 14.3" />
    </svg>
  );
}

export function MailIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="M22 6L12 13L2 6" />
    </svg>
  );
}

export function LocationIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21C16 16.8 19 13.5 19 9.5C19 5.6 15.9 2.5 12 2.5C8.1 2.5 5 5.6 5 9.5C5 13.5 8 16.8 12 21Z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

export function UserIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21V19C20 16.8 18.2 15 16 15H8C5.8 15 4 16.8 4 19V21" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

export function CloseIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

export function PinIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 3L21 8L17 12L18 20L12 16L6 22L7 14L3 10L8 5L16 3Z" />
    </svg>
  );
}

export function StarIcon({ size = DEFAULT_SIZE, filled = false, color = '#D4AF37' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? color : 'none'} stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

export function SendIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" fill="currentColor" fillOpacity="0.1" />
    </svg>
  );
}

// ── 12 Statutory Priority Sector Icons ──────────────────────────────────────────
export function WaterIcon({ size = 18, color = '#0284C7' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2.69L6.5 8.19C4 10.69 4 14.69 6.5 17.19C9 19.69 13 19.69 15.5 17.19C18 14.69 18 10.69 15.5 8.19L12 2.69Z" />
    </svg>
  );
}

export function EducationIcon({ size = 18, color = '#6D28D9' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 10L12 5L2 10L12 15L22 10Z" />
      <path d="M6 12.5V17C6 19 9 20 12 20C15 20 18 19 18 17V12.5" />
    </svg>
  );
}

export function HealthIcon({ size = 18, color = '#B91C1C' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <line x1="12" y1="8" x2="12" y2="16" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </svg>
  );
}

export function ElectricityIcon({ size = 18, color = '#B45309' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}

export function RenewableIcon({ size = 18, color = '#15803D' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2V4M12 20V22M4.93 4.93L6.34 6.34M17.66 17.66L19.07 19.07M2 12H4M20 12H22M4.93 19.07L6.34 17.66M17.66 6.34L19.07 4.93" />
    </svg>
  );
}

export function IrrigationIcon({ size = 18, color = '#0F766E' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12C5 9 7 9 10 12C13 15 15 15 18 12C19.5 10.5 21 10.5 22 11" />
      <path d="M2 17C5 14 7 14 10 17C13 20 15 20 18 17C19.5 15.5 21 15.5 22 16" />
      <path d="M2 7C5 4 7 4 10 7C13 10 15 10 18 7C19.5 5.5 21 5.5 22 6" />
    </svg>
  );
}

export function RoadsIcon({ size = 18, color = '#475569' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 22L8 2H16L20 22" />
      <line x1="12" y1="5" x2="12" y2="8" strokeDasharray="2 2" />
      <line x1="12" y1="13" x2="12" y2="17" strokeDasharray="2 2" />
    </svg>
  );
}

export function SportsIcon({ size = 18, color = '#C2410C' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9H4C2.9 9 2 9.9 2 11V12C2 14.2 3.8 16 6 16H8" />
      <path d="M18 9H20C21.1 9 22 9.9 22 11V12C22 14.2 20.2 16 18 16H16" />
      <path d="M6 4H18V12C18 15.3 15.3 18 12 18C8.7 18 6 15.3 6 12V4Z" />
      <path d="M12 18V21M8 21H16" />
    </svg>
  );
}

export function AgriIcon({ size = 18, color = '#4D7C0F' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22V10" />
      <path d="M12 10C12 5 7 4 7 4C7 9 12 10 12 10Z" />
      <path d="M12 14C12 10 17 9 17 9C17 13 12 14 12 14Z" />
    </svg>
  );
}

export function ShgIcon({ size = 18, color = '#BE185D' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 15H6L2 11L6 7H10L14 11L18 7H22L18 11L13 16L11 15Z" />
      <circle cx="12" cy="4" r="2" />
    </svg>
  );
}

export function UrbanIcon({ size = 18, color = '#0E7490' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="9" width="7" height="13" />
      <rect x="14" y="3" width="7" height="19" />
      <line x1="6.5" y1="12" x2="6.51" y2="12" strokeWidth="2" />
      <line x1="6.5" y1="16" x2="6.51" y2="16" strokeWidth="2" />
      <line x1="17.5" y1="6" x2="17.51" y2="6" strokeWidth="2" />
      <line x1="17.5" y1="10" x2="17.51" y2="10" strokeWidth="2" />
      <line x1="17.5" y1="14" x2="17.51" y2="14" strokeWidth="2" />
    </svg>
  );
}

export function ProhibitedIcon({ size = 18, color = '#B91C1C' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
    </svg>
  );
}

export function SearchIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

export function DocIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6C4.9 2 4 2.9 4 4V20C4 21.1 4.9 22 6 22H18C19.1 22 20 21.1 20 20V8L14 2Z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
      <polyline points="10 9 9 9 8 9" />
    </svg>
  );
}

export function UploadIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15V19C21 20.1 20.1 21 19 21H5C3.9 21 3 20.1 3 19V15" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

export function BuildingIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 21H21" />
      <path d="M5 21V7L13 3V21" />
      <path d="M19 21V11L13 7" />
      <line x1="9" y1="9" x2="9" y2="9.01" strokeWidth="2" />
      <line x1="9" y1="13" x2="9" y2="13.01" strokeWidth="2" />
      <line x1="9" y1="17" x2="9" y2="17.01" strokeWidth="2" />
    </svg>
  );
}

export function WrenchIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.7 6.3A1 1 0 0 0 14.7 7.7L16.3 9.3A1 1 0 0 0 17.7 9.3L21.47 5.53A6 6 0 0 1 13.53 13.47L6.62 20.38A2.12 2.12 0 0 1 3.62 17.38L10.53 10.47A6 6 0 0 1 18.47 2.53L14.7 6.3Z" />
    </svg>
  );
}

export function ChartIcon({ size = DEFAULT_SIZE, variant = 'card' }) {
  const width = Math.round(size * (512 / 442));
  const img = (
    <img
      src="/predict-logo.png"
      alt="AI Predictor"
      width={width}
      height={size}
      style={{
        width,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );

  if (variant === 'nav') return img;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A3A31',
        borderRadius: '10px',
        padding: '4px 6px',
        border: '1px solid rgba(212, 175, 55, 0.35)',
        flexShrink: 0,
      }}
    >
      {img}
    </span>
  );
}

export function EyeIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function EyeOffIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

export function SignOutIcon({ size = DEFAULT_SIZE, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}


