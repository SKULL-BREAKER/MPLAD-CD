import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import db from '../../../lib/db';
import { signToken } from '../../../lib/auth';

// POST /api/auth - API token login via { email/username, password } or { officerId }
export async function POST(request) {
  try {
    const body = await request.json();
    const { officerId, email, username, password } = body;

    let user = null;
    if (email || username) {
      const identifier = String(email || username).trim();
      if (!password) {
        return NextResponse.json({ error: 'Password is required' }, { status: 400 });
      }
      user = await db.user.findFirst({
        where: email
          ? { email: identifier.toLowerCase() }
          : { OR: [{ email: identifier.toLowerCase() }, { id: identifier }] },
        select: { id: true, name: true, email: true, district_id: true, role: true, password_hash: true },
      });
      if (!user || !user.password_hash) {
        return NextResponse.json({ error: 'Invalid credentials or user not found' }, { status: 401 });
      }
      const valid = await bcrypt.compare(String(password), user.password_hash);
      if (!valid) {
        return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
      }
    } else if (officerId) {
      user = await db.user.findUnique({
        where: { id: String(officerId).trim() },
        select: { id: true, name: true, email: true, district_id: true, role: true },
      });
    } else {
      return NextResponse.json({ error: 'Email/password or officerId is required' }, { status: 400 });
    }

    if (!user || !['OFFICER', 'ADMIN', 'MP'].includes(user.role)) {
      return NextResponse.json({ error: 'Unauthorized: Invalid account or insufficient privileges.' }, { status: 401 });
    }

    const token = await signToken({
      id: user.id,
      user_id: user.id,
      officer_id: user.id,
      email: user.email || null,
      name: user.name,
      district_id: user.district_id,
      role: user.role,
    });

    return NextResponse.json({
      ok: true,
      token,
      officer: {
        id: user.id,
        name: user.name,
        email: user.email || null,
        district_id: user.district_id,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('[Auth Error]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// GET /api/auth - Check if server auth API is up
export async function GET() {
  return NextResponse.json({ ok: true, status: 'ok', message: 'MPLADS Auth API' });
}
