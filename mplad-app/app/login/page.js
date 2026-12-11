'use client';
import { getSession, signIn, signOut, useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import {
  EmblemIcon,
  OfficerIcon,
  AuthorityIcon,
  AlertIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
} from '../components/Icons';

const ROLE_META = {
  OFFICER: {
    label: 'Officer',
    heading: 'District & Field Officer Sign In',
    portal: 'Officer Dashboard (/officer)',
    placeholder: 'officer@mplads.gov.in',
    dest: '/officer',
    icon: <OfficerIcon size={18} variant="nav" />,
  },
  ADMIN: {
    label: 'Admin Authority',
    heading: 'Admin Authority Sign In',
    portal: 'Authority Board (/authority)',
    placeholder: 'admin@mplads.gov.in',
    dest: '/authority',
    icon: <AuthorityIcon size={18} />,
  },
};

export default function LoginPage({ searchParams }) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const resolvedParams = searchParams ? use(searchParams) : {};
  const errorParam = resolvedParams?.error;
  const callbackUrl = resolvedParams?.callbackUrl || '';
  const initialRole = ['OFFICER', 'ADMIN'].includes((resolvedParams?.role || '').toUpperCase())
    ? resolvedParams.role.toUpperCase()
    : '';

  const [selectedRole, setSelectedRole] = useState(initialRole);
  const [email, setEmail]               = useState('');
  const [password, setPassword]         = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState('');

  useEffect(() => {
    setSelectedRole(initialRole);
    setError('');
  }, [initialRole]);

  const roleRoute = (role) => ROLE_META[role]?.dest || (role === 'MP' ? '/mp' : '/');

  // Auto-redirect only if already logged in with matching role (do not fight active form submission)
  useEffect(() => {
    if (status !== 'authenticated' || loading) return;
    const role = session?.user?.role;
    if (selectedRole && role !== selectedRole) {
      return;
    }
    if (callbackUrl && !callbackUrl.includes('/login')) {
      router.replace(callbackUrl);
      return;
    }
    router.replace(roleRoute(role));
  }, [status, session, callbackUrl, selectedRole, loading, router]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const res = await signIn('credentials', {
      email,
      password,
      redirect: false,
    });
    if (res?.error) {
      setLoading(false);
      const msgs = {
        USER_NOT_FOUND: 'No account was found matching this email address. Please verify your email or register an account.',
        WRONG_PASSWORD: 'The password entered does not match our records. Please verify your password and try again.',
        NO_PASSWORD: 'This account has no password established. Please reset your password.',
        MISSING_FIELDS: 'Please provide both your registered email address and password.',
      };
      setError(msgs[res.error] || 'Authentication unsuccessful. Please verify your email and password.');
      return;
    }

    const freshSession = await getSession();
    const actualRole = freshSession?.user?.role;
    if (!actualRole) {
      setLoading(false);
      setError('Session could not be verified. Please try again.');
      return;
    }

    if (selectedRole && actualRole !== selectedRole) {
      await signOut({ redirect: false });
      setLoading(false);
      setError(`This sign-in tab is for ${ROLE_META[selectedRole]?.label || selectedRole} accounts. Your account is registered as ${ROLE_META[actualRole]?.label || actualRole}. Select that option above to sign in.`);
      return;
    }

    setLoading(false);
    const target = callbackUrl && !callbackUrl.includes('/login') ? callbackUrl : roleRoute(actualRole);
    router.refresh();
    router.replace(target);
  };

  return (
    <main style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      minHeight: '80vh', padding: '24px',
    }}>
      <style>{`
        .login-input {
          width: 100%;
          padding: 12px 14px;
          border: 1.5px solid rgba(42, 58, 49, 0.16);
          border-radius: 10px;
          font-size: 0.94rem;
          outline: none;
          transition: border-color 0.2s, box-shadow 0.2s, background 0.2s;
          background: #FFFFFF;
          color: #1E2D24;
          box-sizing: border-box;
        }
        .login-input:focus {
          border-color: #D4AF37;
          box-shadow: 0 0 0 3px rgba(212, 175, 55, 0.22);
          background: #FFFFFF;
        }
        .login-role-btn { transition: all 0.15s ease; }
        .login-role-btn:hover { background: rgba(42, 58, 49, 0.08) !important; }
        .login-role-btn.is-active:hover { background: #1E2D24 !important; }
        .login-btn { transition: all 0.2s ease; }
        .login-btn:hover:not(:disabled) { background: #2A3A31 !important; color: #D4AF37 !important; transform: translateY(-1px); box-shadow: 0 6px 16px rgba(42, 58, 49, 0.22); }
        .login-btn:active:not(:disabled) { transform: scale(0.98); }
      `}</style>

      <div style={{
        width: '100%', maxWidth: 460,
        background: '#FDFBF7',
        borderRadius: 20,
        padding: 'clamp(22px, 5vw, 36px) clamp(16px, 4.5vw, 32px)',
        boxShadow: '0 16px 40px rgba(42, 58, 49, 0.12)',
        border: '1px solid rgba(42, 58, 49, 0.12)',
        borderTop: '4px solid #D4AF37',
      }}>
        {/* Emblem Icon */}
        <div style={{
          width: 72, height: 72, borderRadius: '50%',
          background: 'rgba(212, 175, 55, 0.12)', border: '2px solid rgba(212, 175, 55, 0.35)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 18px',
        }}><EmblemIcon size={44} /></div>

        <h1 style={{ fontSize: '1.7rem', fontWeight: 900, color: '#1E2D24', margin: '0 0 6px', textAlign: 'center', letterSpacing: '-0.3px' }}>
          MPLADS Portal
        </h1>
        <p style={{ color: '#5E7065', fontSize: '0.85rem', margin: '0 0 18px', lineHeight: 1.5, textAlign: 'center' }}>
          {selectedRole ? ROLE_META[selectedRole]?.heading : 'Select your role and sign in with your official credentials'}
        </p>

        {/* Two Role Options: Officer, Admin Authority */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: '8px',
          marginBottom: 18,
          padding: '6px',
          background: 'rgba(42, 58, 49, 0.06)',
          borderRadius: 12,
          border: '1px solid rgba(42, 58, 49, 0.12)',
        }}>
          {['OFFICER', 'ADMIN'].map((rKey) => {
            const active = selectedRole === rKey;
            const meta = ROLE_META[rKey];
            return (
              <button
                key={rKey}
                type="button"
                className={`login-role-btn${active ? ' is-active' : ''}`}
                onClick={() => { setSelectedRole(rKey); setError(''); }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  padding: '9px 4px',
                  fontSize: 'clamp(0.66rem, 2.5vw, 0.74rem)',
                  fontWeight: 700,
                  borderRadius: 9,
                  border: active ? '1px solid #D4AF37' : '1px solid transparent',
                  cursor: 'pointer',
                  background: active ? '#1E2D24' : 'transparent',
                  color: active ? '#D4AF37' : '#2A3A31',
                  textAlign: 'center',
                  lineHeight: 1.2,
                  minWidth: 0,
                }}
              >
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 28,
                  height: 24,
                  borderRadius: 6,
                  background: active ? '#2A3A31' : '#1E2D24',
                  border: '1px solid rgba(212, 175, 55, 0.35)',
                }}>
                  {meta.icon}
                </span>
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>

        {/* Error Notification */}
        {(error || errorParam === 'CredentialsSignin') && (
          <div style={{
            background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B',
            borderRadius: 10, padding: '12px 14px', marginBottom: 20, fontSize: '0.85rem', textAlign: 'left',
          }}>
            <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 8 }}>
              <AlertIcon size={16} color="#991B1B" />
              <span>{error || 'Invalid credentials provided. Please verify your email and password.'}</span>
            </span>
          </div>
        )}

        {status === 'authenticated' && !error ? (
          <div style={{ textAlign: 'center', padding: '12px 0' }}>
            <div style={{ color: '#15803D', fontWeight: 700, marginBottom: 12 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'center' }}>
                <CheckIcon size={16} color="#15803D" /> Authenticated as {session?.user?.name || session?.user?.email} ({session?.user?.role || 'User'})
              </span>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <Link
                href={session?.user?.role === 'MP' ? '/mp' : session?.user?.role === 'OFFICER' ? '/officer' : session?.user?.role === 'ADMIN' ? '/authority' : '/'}
                style={{
                  background: '#1E2D24', color: 'white', padding: '8px 18px',
                  borderRadius: 8, textDecoration: 'none', fontSize: '0.85rem', fontWeight: 600,
                }}
              >
                Go to Workspace
              </Link>
              <button
                onClick={() => import('next-auth/react').then(({ signOut }) => signOut())}
                style={{
                  background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B',
                  padding: '8px 16px', borderRadius: 8, cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600,
                }}
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#2A3A31', display: 'block', marginBottom: 6 }}>
                Official Email Address
              </label>
              <input
                id="login-email"
                type="email"
                className="login-input"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder={selectedRole ? ROLE_META[selectedRole]?.placeholder : 'user@mplads.gov.in'}
                required
                autoComplete="email"
              />
            </div>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#2A3A31', display: 'block', marginBottom: 6 }}>
                Password
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  className="login-input"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                  style={{ paddingRight: 42 }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(s => !s)}
                  style={{
                    position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                    background: 'none', border: 'none', cursor: 'pointer', padding: 4,
                    display: 'flex', alignItems: 'center', color: '#6B7280',
                  }}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOffIcon size={18} color="#6B7280" /> : <EyeIcon size={18} color="#6B7280" />}
                </button>
              </div>
              <div style={{ textAlign: 'right', marginTop: 8 }}>
                <Link href="/forgot-password" style={{ color: '#8C6410', fontSize: '0.78rem', fontWeight: 700, textDecoration: 'none' }}>
                  Forgot Password?
                </Link>
              </div>
            </div>
            <button
              id="login-submit"
              type="submit"
              disabled={loading}
              className="login-btn"
              style={{
                width: '100%', padding: '13px', marginTop: 4,
                background: loading ? '#5E7065' : '#1E2D24',
                color: '#FDFBF7', border: '1px solid rgba(212, 175, 55, 0.45)', borderRadius: 12,
                cursor: loading ? 'not-allowed' : 'pointer',
                fontWeight: 700, fontSize: '0.96rem', letterSpacing: '0.3px',
              }}
            >
              {loading ? 'Authenticating Credentials...' : selectedRole ? `Sign In as ${ROLE_META[selectedRole].label}` : 'Sign In'}
            </button>
          </form>
        )}
        
        {status !== 'authenticated' && (
          <div style={{ marginTop: 24, textAlign: 'center', fontSize: '0.85rem' }}>
            {selectedRole === 'MP' ? (
              <span style={{ color: '#5E7065', fontSize: '0.8rem' }}>
                MP credentials are pre-provisioned by Portal Administration.
              </span>
            ) : (
              <>
                <span style={{ color: '#5E7065' }}>Do not possess an active account? </span>
                <Link href="/signup" style={{ color: '#15803D', fontWeight: 700, textDecoration: 'none' }}>
                  Register Here
                </Link>
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
