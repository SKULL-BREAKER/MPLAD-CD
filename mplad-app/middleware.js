import { NextResponse } from 'next/server';
import { verifyToken } from './lib/auth';

// Routes that require a valid JWT (officer/authority)
const PROTECTED = [
  '/api/fraud',
  '/api/monitor',
  '/api/alerts',
  '/api/investigator',
  '/api/officer',
  '/api/officers',
  '/api/ingest',
];

// Routes that are always public
const PUBLIC_PREFIXES = [
  '/api/auth',
  '/api/send-otp',
  '/api/verify-otp',
  '/api/public',
  '/api/chat',
  '/api/predict',
  '/_next',
  '/favicon',
  '/ludo_logo',
];

import { getToken } from 'next-auth/jwt';

export async function middleware(request) {
  const { pathname } = request.nextUrl;

  // Enforce strict MP-only access on /mp workspace routes
  if (pathname === '/mp' || pathname.startsWith('/mp/')) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET || process.env.JWT_SECRET || 'mplads-dev-only-secret-do-not-use-in-production-2026',
    });
    if (!token || token.role !== 'MP') {
      const loginUrl = new URL('/login', request.url);
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  // Allow public routes
  if (PUBLIC_PREFIXES.some(p => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // Enforce auth on protected API routes
  if (PROTECTED.some(p => pathname.startsWith(p))) {
    // 1. Try NextAuth cookie token first (for browser requests)
    let payload = await getToken({ 
      req: request, 
      secret: process.env.NEXTAUTH_SECRET || process.env.JWT_SECRET || 'mplads-dev-only-secret-do-not-use-in-production-2026'
    });

    // 2. Fallback to old Bearer token logic (for scripts/Postman)
    if (!payload) {
      const authHeader = request.headers.get('Authorization');
      const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
      if (token) {
        const { verifyToken } = await import('./lib/auth');
        payload = await verifyToken(token).catch(() => null);
      }
    }

    if (!payload) {
      return NextResponse.json(
        { error: 'Unauthorized — valid session or Bearer token required' },
        { status: 401 }
      );
    }

    // Inject verified identity into request headers for downstream handlers
    const headers = new Headers(request.headers);
    const resolvedUserId = payload.mp_id || payload.officer_id || payload.user_id || payload.id || payload.sub || '';
    headers.set('x-user-id', String(resolvedUserId));
    headers.set('x-user-role', String(payload.role || ''));
    headers.set('x-district-id', String(payload.district_id || ''));

    return NextResponse.next({ request: { headers } });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/api/:path*', '/mp', '/mp/:path*'],
};
