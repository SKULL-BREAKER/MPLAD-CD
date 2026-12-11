'use client';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { EmblemIcon, MailIcon, AlertIcon, CheckIcon, EyeIcon, EyeOffIcon } from '../components/Icons';

export default function SignupPage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  const [name, setName]         = useState('');
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole]         = useState('OFFICER');
  const [districtId, setDistrictId] = useState('KAUSHAMBI');
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');
  const [success, setSuccess]   = useState(false);
  const [alreadyExists, setAlreadyExists] = useState(false);

  // Auto-redirect if already logged in
  useEffect(() => {
    if (status !== 'authenticated') return;
    const userRole = session?.user?.role;
    if (userRole === 'MP') router.replace('/mp');
    else if (userRole === 'OFFICER') router.replace('/officer');
    else if (userRole === 'ADMIN') router.replace('/authority');
    else router.replace('/');
  }, [status, session]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess(false);
    setAlreadyExists(false);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name, email, password, role, district_id: districtId }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setAlreadyExists(true);
        } else {
          setError(data.error || 'Failed to sign up');
        }
      } else {
        setSuccess(true);
        setTimeout(() => {
          router.push('/login');
        }, 2000);
      }
    } catch (err) {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      minHeight: '80vh', padding: '24px',
    }}>
      <style>{`
        .login-input {
          width: 100%; padding: 12px 14px; border: 1.5px solid rgba(42, 58, 49, 0.16);
          border-radius: 10px; font-size: 0.94rem; outline: none;
          transition: border-color 0.2s, box-shadow 0.2s; background: #FFFFFF; color: #1E2D24; box-sizing: border-box;
        }
        .login-input:focus { border-color: #D4AF37; box-shadow: 0 0 0 3px rgba(212, 175, 55, 0.22); background: white; }
        .login-btn { transition: all 0.2s; }
        .login-btn:hover:not(:disabled) { background: #2A3A31 !important; color: #D4AF37 !important; transform: translateY(-1px); box-shadow: 0 6px 16px rgba(42, 58, 49, 0.22); }
        .login-btn:active:not(:disabled) { transform: scale(0.98); }
      `}</style>

      <div style={{
        width: '100%', maxWidth: 440,
        background: '#FDFBF7',
        borderRadius: 20, padding: 'clamp(22px, 5vw, 40px) clamp(16px, 4.5vw, 32px)',
        boxShadow: '0 16px 40px rgba(42, 58, 49, 0.12)',
        border: '1px solid rgba(42, 58, 49, 0.12)',
        borderTop: '4px solid #D4AF37',
      }}>
        {/* Icon */}
        <div style={{
          width: 72, height: 72, borderRadius: '50%',
          background: 'rgba(212, 175, 55, 0.1)', border: '2px solid rgba(212, 175, 55, 0.3)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 24px',
        }}><EmblemIcon size={44} /></div>

        <h1 style={{ fontSize: '1.8rem', fontWeight: 900, color: 'var(--accent, #1E2D24)', margin: '0 0 6px', textAlign: 'center' }}>
          Create Account
        </h1>
        <p style={{ color: 'var(--text-muted, #666)', fontSize: '0.85rem', margin: '0 0 32px', lineHeight: 1.5, textAlign: 'center' }}>
          Register to access the MPLADS Portal
        </p>

        {/* Already exists notice */}
        {alreadyExists && (
          <div style={{
            background: 'rgba(212, 175, 55, 0.12)', border: '1px solid rgba(212, 175, 55, 0.35)', color: '#1E2D24',
            borderRadius: 10, padding: '14px', marginBottom: 20, fontSize: '0.85rem', textAlign: 'center', lineHeight: 1.6,
          }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'center' }}><MailIcon size={16} color="#8C6410" /> This email address is already registered.</span><br />
            <Link href="/login" style={{ color: '#8C6410', fontWeight: 700, textDecoration: 'underline' }}>
              Sign in to your existing account →
            </Link>
          </div>
        )}

        {/* Error */}
        {error && (
          <div style={{
            background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B',
            borderRadius: 10, padding: '12px', marginBottom: 20, fontSize: '0.85rem', textAlign: 'center',
          }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'center' }}><AlertIcon size={16} color="#991B1B" /> {error}</span>
          </div>
        )}
        
        {/* Success */}
        {success && (
          <div style={{
            background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46',
            borderRadius: 10, padding: '12px', marginBottom: 20, fontSize: '0.85rem', textAlign: 'center',
          }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'center' }}><CheckIcon size={16} color="#15803D" /> Account created successfully! Redirecting to login...</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#2A3A31', display: 'block', marginBottom: 6 }}>
              Full Name
            </label>
            <input
              id="signup-name"
              type="text"
              className="login-input"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Your Name"
              required
            />
          </div>
          <div>
            <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#2A3A31', display: 'block', marginBottom: 6 }}>
              Email Address
            </label>
            <input
              id="signup-email"
              type="email"
              className="login-input"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="your@email.gov.in"
              required
            />
          </div>
          <div>
            <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#2A3A31', display: 'block', marginBottom: 6 }}>
              Role
            </label>
            <select
              id="signup-role"
              className="login-input"
              value={role}
              onChange={e => setRole(e.target.value)}
              required
            >
              <option value="OFFICER">District Planning Officer</option>
              <option value="ADMIN">Central Administrator</option>
            </select>
          </div>

          {role === 'OFFICER' && (
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#2A3A31', display: 'block', marginBottom: 6 }}>
                Assigned District Jurisdiction
              </label>
              <select
                id="signup-district"
                className="login-input"
                value={districtId}
                onChange={e => setDistrictId(e.target.value)}
                required
              >
                <option value="KAUSHAMBI">KAUSHAMBI (Uttar Pradesh - Benchmark: 2,584 Works)</option>
                <option value="VARANASI">VARANASI (Uttar Pradesh - 216 Works)</option>
                <option value="MACHHLISHAHR">MACHHLISHAHR (Uttar Pradesh - 1,396 Works)</option>
                <option value="SHRAWASTI">SHRAWASTI (Uttar Pradesh - 1,357 Works)</option>
                <option value="NIZAMABAD">NIZAMABAD (Telangana - 916 Works)</option>
                <option value="PURI">PURI (Odisha - 730 Works)</option>
                <option value="CHITTOOR">CHITTOOR (Andhra Pradesh)</option>
                <option value="KADAPA">KADAPA (Andhra Pradesh)</option>
                <option value="GHAZIABAD">GHAZIABAD (Uttar Pradesh)</option>
                <option value="PATNA">PATNA (Bihar)</option>
              </select>
            </div>
          )}

          <div>
            <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#2A3A31', display: 'block', marginBottom: 6 }}>
              Password
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="signup-password"
                type={showPassword ? 'text' : 'password'}
                className="login-input"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                required
                minLength={6}
                style={{ paddingRight: 42 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(s => !s)}
                style={{
                  position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                  background: 'none', border: 'none', cursor: 'pointer', padding: 4,
                  display: 'flex', alignItems: 'center', color: '#6B7280'
                }}
                title={showPassword ? 'Hide password' : 'Show password'}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOffIcon size={18} color="#6B7280" /> : <EyeIcon size={18} color="#6B7280" />}
              </button>
            </div>
          </div>
          
          <button
            id="signup-submit"
            type="submit"
            disabled={loading || success}
            className="login-btn"
            style={{
              width: '100%', padding: '13px', marginTop: 4,
              background: (loading || success) ? '#5E7065' : '#1E2D24',
              color: '#FDFBF7', border: '1px solid rgba(212, 175, 55, 0.45)', borderRadius: 12,
              cursor: (loading || success) ? 'not-allowed' : 'pointer',
              fontWeight: 700, fontSize: '0.96rem', letterSpacing: '0.3px',
            }}
          >
            {loading ? 'Creating Account...' : 'Sign Up'}
          </button>
        </form>
        
        <div style={{ marginTop: 24, textAlign: 'center', fontSize: '0.85rem' }}>
          <span style={{ color: 'var(--text-muted, #5E7065)' }}>Already have an account? </span>
          <Link href="/login" style={{ color: '#8C6410', fontWeight: 700, textDecoration: 'none' }}>
            Sign In
          </Link>
        </div>
      </div>
    </main>
  );
}
