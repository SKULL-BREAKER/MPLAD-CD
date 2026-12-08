'use client';
import { signIn, useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { EmblemIcon, AlertIcon, CheckIcon, KeyIcon, EyeIcon, EyeOffIcon } from '../components/Icons';

export default function LoginPage({ searchParams }) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const resolvedParams = searchParams ? use(searchParams) : {};
  const errorParam = resolvedParams?.error;
  const callbackUrl = resolvedParams?.callbackUrl || '';

  const [email, setEmail]               = useState('');
  const [password, setPassword]         = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState('');

  // Auto-redirect if already logged in
  useEffect(() => {
    if (status !== 'authenticated') return;
    if (callbackUrl && !callbackUrl.includes('/login')) {
      router.replace(callbackUrl);
      return;
    }
    const role = session?.user?.role;
    if (role === 'MP') router.replace('/mp');
    else if (role === 'OFFICER') router.replace('/officer');
    else if (role === 'ADMIN') router.replace('/authority');
    else router.replace('/');
  }, [status, session, callbackUrl, router]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const res = await signIn('credentials', {
      email,
      password,
      redirect: false,
    });
    setLoading(false);
    if (res?.error) {
      const msgs = {
        USER_NOT_FOUND: 'No account was found matching this email address. Please register an account or select an official demo profile below.',
        WRONG_PASSWORD: 'The password entered does not match our records. Please verify your password or use a demo profile.',
        NO_PASSWORD: 'This account has no password established. Please reset your password.',
        MISSING_FIELDS: 'Please provide both your registered email address and password.',
      };
      setError(msgs[res.error] || 'Authentication unsuccessful. Please verify your email and password.');
    }
  };

  const handleFillDemo = (demoEmail, demoPassword) => {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError('');
  };

  return (
    <main style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      minHeight: '80vh', padding: '24px',
    }}>
      <style>{`
        .login-input {
          width: 100%; padding: 12px 14px; border: 1.5px solid #E5E7EB;
          borderRadius: 10px; fontSize: 0.95rem; outline: none;
          transition: border-color 0.2s; background: #FAFAFA; boxSizing: border-box;
        }
        .login-input:focus { border-color: #D4AF37; box-shadow: 0 0 0 3px rgba(212, 175, 55, 0.2); background: white; }
        .login-btn { transition: all 0.2s; }
        .login-btn:hover:not(:disabled) { opacity: 0.9; transform: translateY(-1px); box-shadow: 0 4px 14px rgba(42, 58, 49, 0.25); }
        .login-btn:active:not(:disabled) { transform: scale(0.98); }
        .demo-chip { transition: all 0.15s ease; }
        .demo-chip:hover { border-color: #D4AF37 !important; background: #FFFDF9 !important; transform: translateY(-1px); }
      `}</style>

      <div style={{
        width: '100%', maxWidth: 460,
        background: 'var(--surface-2, white)',
        borderRadius: 24, padding: '40px 32px',
        boxShadow: '0 16px 40px rgba(0,0,0,0.08)',
        border: '1px solid rgba(0,0,0,0.06)',
      }}>
        {/* Emblem Icon */}
        <div style={{
          width: 72, height: 72, borderRadius: '50%',
          background: 'rgba(212, 175, 55, 0.1)', border: '2px solid rgba(212, 175, 55, 0.3)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 20px',
        }}><EmblemIcon size={44} /></div>

        <h1 style={{ fontSize: '1.75rem', fontWeight: 900, color: 'var(--accent, #1E2D24)', margin: '0 0 6px', textAlign: 'center' }}>
          MPLADS Portal
        </h1>
        <p style={{ color: 'var(--text-muted, #666)', fontSize: '0.85rem', margin: '0 0 24px', lineHeight: 1.5, textAlign: 'center' }}>
          Authenticated governance gateway for Members of Parliament, District Officers and Central Administrators
        </p>

        {/* Quick Demo Profiles Auto-fill Banner */}
        <div style={{
          marginBottom: 20, padding: '12px 14px',
          background: '#F9FAFB', border: '1px solid #E5E7EB',
          borderRadius: 12,
        }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#374151', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
            <KeyIcon size={14} color="#D4AF37" />
            <span>Official Demonstration Profiles (Select to Auto-Fill):</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            <button
              type="button"
              className="demo-chip"
              onClick={() => handleFillDemo('officer@mplads.gov.in', 'officer123')}
              style={{
                padding: '8px 6px', fontSize: '0.74rem', fontWeight: 600,
                background: 'white', border: '1px solid #D1D5DB', borderRadius: 8,
                cursor: 'pointer', textAlign: 'center', color: '#1E2D24',
              }}
            >
              <div style={{ fontWeight: 700, color: '#15803D' }}>District Officer</div>
              <div style={{ fontSize: '0.68rem', color: '#6B7280' }}>Kaushambi</div>
            </button>
            <button
              type="button"
              className="demo-chip"
              onClick={() => handleFillDemo('mp@mplads.gov.in', 'mp123')}
              style={{
                padding: '8px 6px', fontSize: '0.74rem', fontWeight: 600,
                background: 'white', border: '1px solid #D1D5DB', borderRadius: 8,
                cursor: 'pointer', textAlign: 'center', color: '#1E2D24',
              }}
            >
              <div style={{ fontWeight: 700, color: '#1E40AF' }}>MP Profile</div>
              <div style={{ fontSize: '0.68rem', color: '#6B7280' }}>P. Saroj</div>
            </button>
            <button
              type="button"
              className="demo-chip"
              onClick={() => handleFillDemo('admin@mplads.gov.in', 'admin123')}
              style={{
                padding: '8px 6px', fontSize: '0.74rem', fontWeight: 600,
                background: 'white', border: '1px solid #D1D5DB', borderRadius: 8,
                cursor: 'pointer', textAlign: 'center', color: '#1E2D24',
              }}
            >
              <div style={{ fontWeight: 700, color: '#B45309' }}>Authority</div>
              <div style={{ fontSize: '0.68rem', color: '#6B7280' }}>MoSPI Central</div>
            </button>
          </div>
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

        {status === 'authenticated' ? (
          <div style={{ textAlign: 'center', padding: '12px 0' }}>
            <div style={{ color: '#10B981', fontWeight: 700, marginBottom: 12 }}>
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
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 6 }}>
                Official Email Address
              </label>
              <input
                id="login-email"
                type="email"
                className="login-input"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="officer@mplads.gov.in"
                required
                autoComplete="email"
              />
            </div>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 6 }}>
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
                <Link href="/forgot-password" style={{ color: '#D4AF37', fontSize: '0.78rem', fontWeight: 600, textDecoration: 'none' }}>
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
                width: '100%', padding: '14px', marginTop: 4,
                background: loading ? '#9CA3AF' : '#1E2D24',
                color: 'white', border: 'none', borderRadius: 12,
                cursor: loading ? 'not-allowed' : 'pointer',
                fontWeight: 700, fontSize: '1rem', letterSpacing: '0.3px',
              }}
            >
              {loading ? 'Authenticating Credentials…' : 'Sign In'}
            </button>
          </form>
        )}
        
        {status !== 'authenticated' && (
          <div style={{ marginTop: 24, textAlign: 'center', fontSize: '0.85rem' }}>
            <span style={{ color: 'var(--text-muted, #666)' }}>Do not possess an active account? </span>
            <Link href="/signup" style={{ color: 'var(--primary, #10B981)', fontWeight: 600, textDecoration: 'none' }}>
              Register Here
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}
