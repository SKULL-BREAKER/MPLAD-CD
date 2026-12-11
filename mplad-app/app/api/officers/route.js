import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import db from '../../../lib/db';
import { verifyRequest } from '../../../lib/auth';
import { authOptions } from '../../../lib/authOptions';

export const dynamic = 'force-dynamic';

async function resolveAuthPayload(request) {
  const session = await getServerSession(authOptions).catch(() => null);
  if (session?.user?.role) {
    return {
      id: session.user.id || null,
      officer_id: session.user.id || null,
      email: session.user.email || null,
      role: session.user.role,
      district_id: session.user.district_id || null,
    };
  }
  return await verifyRequest(request);
}

// GET /api/officers - get current officer/admin profile
export async function GET(request) {
  const payload = await resolveAuthPayload(request);
  if (!payload) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const userId = payload.officer_id || payload.user_id || payload.id || payload.sub || null;
  let officer = userId
    ? await db.user.findUnique({
        where: { id: String(userId) },
        select: { id: true, name: true, email: true, district_id: true, role: true },
      })
    : null;

  if (!officer && payload.email) {
    officer = await db.user.findUnique({
      where: { email: String(payload.email).toLowerCase().trim() },
      select: { id: true, name: true, email: true, district_id: true, role: true },
    });
  }

  if (!officer) {
    return NextResponse.json({ error: 'Officer not found' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, officer });
}

/**
 * POST /api/officers - create officer account (ADMIN role only)
 */
export async function POST(request) {
  const payload = await resolveAuthPayload(request);
  if (!payload) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (payload.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden - admin role required' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { username, email, password, display_name, constituency_id } = body;

    if (!username || !password || !display_name || !constituency_id) {
      return NextResponse.json(
        { error: 'All fields required: username, password, display_name, constituency_id' },
        { status: 400 }
      );
    }

    if (String(password).length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 });
    }

    const cleanId = String(username).trim().toLowerCase();
    const normalizedEmail = email ? String(email).trim().toLowerCase() : null;

    const existing = await db.user.findUnique({ where: { id: cleanId } });
    if (existing) {
      return NextResponse.json({ error: 'Username already exists' }, { status: 409 });
    }
    if (normalizedEmail) {
      const existingEmail = await db.user.findUnique({ where: { email: normalizedEmail } });
      if (existingEmail) {
        return NextResponse.json({ error: 'Email already registered' }, { status: 409 });
      }
    }

    const hash = await bcrypt.hash(String(password), 12);
    const officer = await db.user.create({
      data: {
        id: cleanId || `OFF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        email: normalizedEmail,
        password_hash: hash,
        name: String(display_name).trim().slice(0, 100),
        district_id: String(constituency_id).trim().toUpperCase(),
        role: 'OFFICER',
        created_at: new Date().toISOString(),
      },
      select: { id: true, name: true, email: true, district_id: true, role: true },
    });

    return NextResponse.json({ ok: true, officer }, { status: 201 });
  } catch (err) {
    console.error('[officers POST]', err.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
