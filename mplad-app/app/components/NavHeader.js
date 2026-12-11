'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { buildAlertSummary, fmtInr, sanitizeAlertText } from '../../lib/modules/alertExplain';
import {
  EmblemIcon,
  HomeIcon,
  MpIcon,
  AuthorityIcon,
  OfficerIcon,
  AssetIcon,
  PublicIcon,
  MonitorIcon,
  InvestigatorIcon,
  PinIcon,
  StarIcon,
  CloseIcon,
  UserIcon,
  SignOutIcon,
  ChartIcon,
} from './Icons';

const NAV_LINKS = [
  { href: '/',          label: 'Home',               Icon: HomeIcon },
  { href: '/mp',        label: 'MP Workspace',       Icon: MpIcon },
  { href: '/authority', label: 'Authority Board',    Icon: AuthorityIcon },
  { href: '/officer',   label: 'Officer',            Icon: OfficerIcon },
  { href: '/assets',    label: 'Asset Register',     Icon: AssetIcon },
  { href: '/public',    label: 'Public Portal',      Icon: PublicIcon },
  { href: '/monitor',   label: 'AI Monitor',         Icon: MonitorIcon },
  { href: '/predict',   label: 'AI Predictor',       Icon: ChartIcon },
  { href: '/fraud',     label: 'Fraud Investigator', Icon: InvestigatorIcon },
];

function NavContent({ pathname, open, onClose }) {
  const { data: session } = useSession();
  const isMpUser = session?.user?.role === 'MP';
  const visibleLinks = NAV_LINKS.filter((item) => item.href !== '/mp' || isMpUser);

  return (
    <ul className={`nav-links${open ? ' nav-open' : ''}`}>
      {visibleLinks.map(({ href, label, Icon }) => {
        const isActive = pathname === href;
        const isLogoTab = href === '/' || href === '/mp' || href === '/officer';
        const isStackedTab = href === '/authority' || href === '/assets' || href === '/public' || href === '/monitor' || href === '/predict' || href === '/fraud';
        return (
          <li key={href}>
            <Link
              href={href}
              className={isActive ? 'nav-active' : ''}
              onClick={onClose}
              aria-label={label}
              title={label}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                ...(isStackedTab
                  ? { flexDirection: 'column', gap: '2px', padding: '3px 10px', lineHeight: 1.05 }
                  : { gap: '8px', ...(isLogoTab ? { padding: '4px 10px' } : {}) }),
              }}
            >
              <Icon
                size={href === '/officer' ? 44 : href === '/' ? 42 : href === '/mp' ? 40 : href === '/authority' ? 34 : isStackedTab ? 28 : 16}
                variant={href === '/officer' || href === '/mp' || href === '/assets' || href === '/public' || href === '/monitor' || href === '/predict' || href === '/fraud' ? 'nav' : undefined}
                color={isActive ? '#D4AF37' : 'rgba(253, 251, 247, 0.75)'}
              />
              {!isLogoTab ? (
                <span className="nav-label-mobile" style={isStackedTab ? { fontSize: '0.58rem', fontWeight: 700, letterSpacing: '0.2px', lineHeight: 1 } : undefined}>
                  {label}
                </span>
              ) : (
                <span className="nav-label-mobile" style={{ display: 'none' }}>
                  {label}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function NotificationsDropdown() {
  const pathname = usePathname();
  const { status } = useSession();
  const [alerts, setAlerts] = useState([]);
  const [open, setOpen] = useState(false);
  const [viewedIds, setViewedIds] = useState(new Set());
  const [pinnedIds, setPinnedIds] = useState(new Set());
  const [isClient, setIsClient] = useState(false);
  const dropRef = useRef(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (dropRef.current && !dropRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  useEffect(() => {
    setIsClient(true);
    try {
      const storedViewed = localStorage.getItem('mplads_viewed_alerts');
      const storedPinned = localStorage.getItem('mplads_pinned_alerts');
      if (storedViewed) setViewedIds(new Set(JSON.parse(storedViewed)));
      if (storedPinned) setPinnedIds(new Set(JSON.parse(storedPinned)));
    } catch (e) {
      console.error(e);
    }

    if (status === 'authenticated') {
      fetch('/api/alerts')
        .then(r => r.json())
        .then(d => {
          if (d.ok) setAlerts(d.alerts || []);
        })
        .catch(e => console.error('Failed to fetch alerts:', e));
    }
  }, [status]);

  const handleOpen = () => {
    const newOpen = !open;
    setOpen(newOpen);
    if (newOpen) {
      const newViewed = new Set(viewedIds);
      alerts.forEach(a => newViewed.add(a.id));
      setViewedIds(newViewed);
      localStorage.setItem('mplads_viewed_alerts', JSON.stringify([...newViewed]));
    }
  };

  const togglePin = (id) => {
    const newPinned = new Set(pinnedIds);
    if (newPinned.has(id)) newPinned.delete(id);
    else newPinned.add(id);
    setPinnedIds(newPinned);
    localStorage.setItem('mplads_pinned_alerts', JSON.stringify([...newPinned]));
  };

  const dismiss = async (id) => {
    setAlerts(alerts.filter(a => a.id !== id));
    fetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
      .catch(e => console.error('Failed to dismiss alert:', e));
  };

  const sortedAlerts = [...alerts].sort((a, b) => {
    const aPinned = pinnedIds.has(a.id);
    const bPinned = pinnedIds.has(b.id);
    if (aPinned && !bPinned) return -1;
    if (!aPinned && bPinned) return 1;
    return 0;
  });

  const unreadCount = alerts.filter(a => !viewedIds.has(a.id)).length;

  return (
    <div ref={dropRef} className="nav-notif-wrap" style={{ position: 'relative', marginRight: 16 }}>
      <button
        onClick={handleOpen}
        aria-label="System Notifications"
        style={{
          background: 'rgba(255,255,255,0.06)',
          border: '1px solid rgba(255,255,255,0.12)',
          cursor: 'pointer',
          position: 'relative',
          width: '38px',
          height: '38px',
          borderRadius: '10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#FDFBF7',
          transition: 'background 0.2s, border-color 0.2s',
        }}
      >
        <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
        </svg>
        {isClient && unreadCount > 0 && (
          <span
            style={{
              position: 'absolute',
              top: '-3px',
              right: '-3px',
              background: '#B91C1C',
              color: 'white',
              borderRadius: '99px',
              padding: '0 5px',
              height: '16px',
              fontSize: '0.65rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              border: '2px solid #2A3A31',
            }}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="notifications-dropdown-menu"
          style={{
            width: '390px',
            maxWidth: 'calc(100vw - 24px)',
            background: '#FDFBF7',
            border: '1px solid rgba(212, 175, 55, 0.35)',
            boxShadow: '0 14px 36px rgba(30, 45, 36, 0.22)',
          }}
        >
          <div
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid rgba(42, 58, 49, 0.12)',
              background: '#1E2D24',
              borderTopLeftRadius: '11px',
              borderTopRightRadius: '11px',
              fontWeight: 700,
              fontSize: '0.88rem',
              color: '#FDFBF7',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>Audit Notifications ({sortedAlerts.length})</span>
            <button
              onClick={() => setOpen(false)}
              style={{ background: 'none', border: 'none', color: '#D4AF37', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center' }}
              aria-label="Close notification panel"
            >
              <CloseIcon size={14} color="#D4AF37" />
            </button>
          </div>
          <div style={{ maxHeight: 380, overflowY: 'auto' }}>
            {sortedAlerts.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                All systems verified clear. No pending alerts.
              </div>
            ) : (
              sortedAlerts.map(a => {
                const fallbackSummary = !a.reason_summary ? buildAlertSummary(a) : null;
                const primaryLabel = a.primary_label || fallbackSummary?.primaryLabel || (a.type || 'Compliance Alert');
                const headline = a.headline || sanitizeAlertText(a.display_title || a.title);
                const reasonText = a.reason_summary || fallbackSummary?.reasonSummary || '';
                const workHref = a.href || (a.work_id ? `/work/${a.work_id}?alert=${encodeURIComponent(a.id)}` : '/monitor');
                const isCrit = a.severity === 'CRITICAL';

                return (
                  <div
                    key={a.id}
                    style={{
                      padding: '12px 14px',
                      borderBottom: '1px solid rgba(42, 58, 49, 0.10)',
                      borderLeft: `3px solid ${isCrit ? '#B91C1C' : '#B45309'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      background: pinnedIds.has(a.id) ? 'rgba(212, 175, 55, 0.09)' : 'transparent',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {pinnedIds.has(a.id) && <PinIcon size={12} color="#D4AF37" />}
                        <span
                          style={{
                            fontSize: '0.66rem',
                            fontWeight: 800,
                            letterSpacing: '0.4px',
                            padding: '2px 7px',
                            borderRadius: '99px',
                            background: isCrit ? 'rgba(185, 28, 28, 0.10)' : 'rgba(180, 83, 9, 0.10)',
                            color: isCrit ? '#B91C1C' : '#B45309',
                            border: `1px solid ${isCrit ? 'rgba(185, 28, 28, 0.25)' : 'rgba(180, 83, 9, 0.25)'}`,
                          }}
                        >
                          {a.severity || 'HIGH'} · {a.primary_code || (a.type || 'ALERT').replace('VIOLATION_', '')}
                        </span>
                        <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#1E2D24' }}>
                          {primaryLabel}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); togglePin(a.id); }}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', display: 'flex', alignItems: 'center' }}
                          title={pinnedIds.has(a.id) ? 'Unpin Notice' : 'Pin Notice'}
                          aria-label="Pin Notice"
                        >
                          <StarIcon size={13} filled={pinnedIds.has(a.id)} color={pinnedIds.has(a.id) ? '#D4AF37' : '#5E7065'} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); dismiss(a.id); }}
                          style={{ background: 'none', border: 'none', color: '#5E7065', cursor: 'pointer', padding: '2px', display: 'flex', alignItems: 'center' }}
                          title="Dismiss Notice"
                          aria-label="Dismiss Notice"
                        >
                          <CloseIcon size={12} />
                        </button>
                      </div>
                    </div>

                    <Link
                      href={workHref}
                      onClick={() => setOpen(false)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                        textDecoration: 'none',
                        color: 'inherit',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        background: 'rgba(42, 58, 49, 0.04)',
                        border: '1px solid rgba(42, 58, 49, 0.10)',
                        transition: 'background 0.15s, border-color 0.15s',
                      }}
                    >
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#1E2D24', lineHeight: 1.35 }}>
                        {a.work_id ? `Work #${a.work_id}` : 'System Alert'}
                        {a.district_id ? ` · ${a.district_id}` : ''}
                        {a.work_amount !== null && a.work_amount !== undefined ? ` · ${fmtInr(a.work_amount)}` : ''}
                      </div>
                      {a.work_title && (
                        <div style={{ fontSize: '0.74rem', color: '#2A3A31', fontWeight: 600, lineHeight: 1.35 }}>
                          {a.work_title.length > 95 ? `${a.work_title.slice(0, 95)}...` : a.work_title}
                        </div>
                      )}
                      <div style={{ fontSize: '0.73rem', color: isCrit ? '#B91C1C' : '#8C6410', fontWeight: 700, lineHeight: 1.35 }}>
                        {headline}
                      </div>
                      {reasonText && (
                        <div style={{ fontSize: '0.72rem', color: '#5E7065', lineHeight: 1.4 }}>
                          {reasonText.length > 155 ? `${reasonText.slice(0, 155)}...` : reasonText}
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                        <span style={{ fontSize: '0.67rem', color: '#5E7065' }}>
                          {a.other_flags?.length ? `+${a.other_flags.length} more signal(s): ${a.other_flags.join(', ')}` : `Alert ID: ${a.id}`}
                        </span>
                        <span style={{ fontSize: '0.71rem', fontWeight: 800, color: '#15803D' }}>
                          Open Work &amp; Alert Reason ›
                        </span>
                      </div>
                    </Link>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SignInDropdown() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const roleOptions = [
    { href: '/login?role=OFFICER', label: 'Officer', sub: 'District & Field Officer', icon: <OfficerIcon size={20} variant="nav" /> },
    { href: '/login?role=ADMIN', label: 'Admin Authority', sub: 'Central & District Authority', icon: <AuthorityIcon size={20} /> },
  ];

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <style>{`
        .signin-trigger:hover { background: #E3BF4B !important; transform: translateY(-1px); box-shadow: 0 4px 12px rgba(212, 175, 55, 0.25); }
        .signin-menu-item { transition: background 0.15s ease, border-color 0.15s ease, transform 0.12s ease; }
        .signin-menu-item:hover { background: rgba(212, 175, 55, 0.16) !important; border-color: rgba(212, 175, 55, 0.55) !important; transform: translateX(2px); }
      `}</style>
      <button
        type="button"
        className="signin-trigger"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '7px 14px',
          background: '#D4AF37',
          color: '#1E2D24',
          border: '1px solid #C49B2A',
          borderRadius: '8px',
          fontWeight: 700,
          fontSize: '0.82rem',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          transition: 'all 0.2s ease',
        }}
      >
        <UserIcon size={14} color="#1E2D24" />
        <span>Sign In</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#1E2D24" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          className="signin-dropdown-menu"
          style={{
            position: 'absolute',
            top: '46px',
            right: 0,
            width: '248px',
            background: '#1E2D24',
            border: '1.5px solid #D4AF37',
            borderRadius: '14px',
            boxShadow: '0 16px 36px rgba(15, 23, 18, 0.35)',
            padding: '8px',
            zIndex: 1200,
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{
            fontSize: '0.64rem',
            fontWeight: 800,
            letterSpacing: '0.9px',
            textTransform: 'uppercase',
            color: 'rgba(253, 251, 247, 0.6)',
            padding: '2px 8px 6px',
            borderBottom: '1px solid rgba(212, 175, 55, 0.2)',
          }}>
            Select Sign In Portal
          </div>
          {roleOptions.map((opt) => (
            <Link
              key={opt.href}
              href={opt.href}
              role="menuitem"
              className="signin-menu-item"
              onClick={() => setOpen(false)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '9px 10px',
                borderRadius: '10px',
                textDecoration: 'none',
                color: '#FDFBF7',
                background: 'rgba(253, 251, 247, 0.04)',
                border: '1px solid rgba(212, 175, 55, 0.16)',
              }}
            >
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '34px',
                height: '28px',
                borderRadius: '8px',
                background: '#2A3A31',
                border: '1px solid rgba(212, 175, 55, 0.28)',
                flexShrink: 0,
              }}>
                {opt.icon}
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25 }}>
                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#D4AF37' }}>{opt.label}</span>
                <span style={{ fontSize: '0.68rem', color: 'rgba(253, 251, 247, 0.72)' }}>{opt.sub}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function UserSessionButton() {
  const { data: session, status } = useSession();

  if (status === 'loading') {
    return null;
  }

  if (status === 'authenticated') {
    const role = session?.user?.role || 'User';
    const name = session?.user?.name || session?.user?.email || 'User';
    const firstName = name.split(' ')[0] || name;
    const roleColor = role === 'OFFICER' ? '#15803D' : role === 'MP' ? '#1E40AF' : '#B45309';

    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '4px 10px',
          background: 'rgba(255, 255, 255, 0.08)',
          borderRadius: '20px',
          border: '1px solid rgba(255, 255, 255, 0.15)',
        }}
      >
        <span
          style={{
            fontSize: '0.68rem',
            fontWeight: 700,
            padding: '2px 6px',
            borderRadius: '10px',
            background: roleColor,
            color: 'white',
            letterSpacing: '0.5px',
          }}
        >
          {role}
        </span>
        <span
          className="nav-user-name"
          style={{
            fontSize: '0.8rem',
            fontWeight: 600,
            color: '#FDFBF7',
            maxWidth: '120px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {firstName}
        </span>
        <button
          onClick={() => import('next-auth/react').then(({ signOut }) => signOut({ callbackUrl: '/login' }))}
          style={{
            background: 'none',
            border: 'none',
            color: 'rgba(253, 251, 247, 0.7)',
            cursor: 'pointer',
            padding: '2px',
            display: 'flex',
            alignItems: 'center',
          }}
          title="Sign Out"
          aria-label="Sign Out"
        >
          <SignOutIcon size={14} color="#FDFBF7" />
        </button>
      </div>
    );
  }

  return <SignInDropdown />;
}

export default function NavHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <nav className="nav-header">
      <div className="nav-left" style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
        {/* Mobile left-side toggle button */}
        <button
          className={`nav-toggle ${open ? 'is-active' : ''}`}
          onClick={() => setOpen(o => !o)}
          aria-label="Toggle navigation menu"
          aria-expanded={open}
        >
          <span className="bar" />
          <span className="bar" />
          <span className="bar" />
        </button>

        <Link href="/" className="nav-brand" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <EmblemIcon size={34} variant="nav" />
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1 }}>
            <span className="nav-brand-title" style={{ fontSize: '1.15rem', fontWeight: 800, letterSpacing: '-0.3px' }}>MPLADS Portal</span>
            <span className="nav-brand-sub" style={{ fontSize: '0.62rem', letterSpacing: '1.2px', textTransform: 'uppercase', color: 'var(--primary)', fontWeight: 600 }}>PRAHARI Sentinel</span>
          </div>
        </Link>
      </div>

      {open && (
        <div
          className="nav-mobile-backdrop"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}

      <NavContent pathname={pathname} open={open} onClose={() => setOpen(false)} />

      <div className="nav-actions">
        <NotificationsDropdown />
        <UserSessionButton />
      </div>
    </nav>
  );
}
