import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { cookies } from 'next/headers';
import crypto from 'crypto';
import db from '../../../../../lib/db';
import { authOptions } from '../../../../../lib/authOptions';
import { verifyToken } from '../../../../../lib/auth';

const VALID_ACTIONS = new Set([
  'RESOLVE_ALERT',
  'VERIFY_WORK',
  'REQUEST_INFO',
  'MARK_INVESTIGATION',
]);

async function getAuthorizedActor(request) {
  const session = await getServerSession(authOptions).catch(() => null);
  if (session?.user && (session.user.role === 'OFFICER' || session.user.role === 'ADMIN')) {
    return {
      role: session.user.role,
      actor: session.user.name || session.user.email || session.user.role,
    };
  }
  const cookieStore = await cookies();
  const officerToken = cookieStore.get('officer_token')?.value;
  if (officerToken) {
    const payload = await verifyToken(officerToken);
    if (payload) {
      return {
        role: payload.role || 'OFFICER',
        actor: payload.name || payload.email || 'District Officer',
      };
    }
  }
  const authHeader = request.headers.get('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const payload = await verifyToken(authHeader.slice(7));
    if (payload && (payload.role === 'OFFICER' || payload.role === 'ADMIN')) {
      return {
        role: payload.role,
        actor: payload.name || payload.email || payload.role,
      };
    }
  }
  return null;
}

export async function POST(request, { params }) {
  try {
    const actorInfo = await getAuthorizedActor(request);
    if (!actorInfo) {
      return NextResponse.json(
        { ok: false, error: 'Officer or Admin sign-in required to record audit actions.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    const body = await request.json();
    const action = String(body.action || '').trim().toUpperCase();
    const note = String(body.note || '').trim();
    const alertId = body.alertId ? String(body.alertId).trim() : null;

    if (!VALID_ACTIONS.has(action)) {
      return NextResponse.json({ ok: false, error: 'Unsupported audit action.' }, { status: 400 });
    }

    const work = await db.work.findUnique({ where: { id }, select: { id: true } });
    if (!work) {
      return NextResponse.json({ ok: false, error: 'Work record not found.' }, { status: 404 });
    }

    const now = new Date().toISOString();

    if (action === 'RESOLVE_ALERT') {
      if (alertId) {
        await db.alert.update({
          where: { id: alertId },
          data: { status: 'RESOLVED', resolved_at: now },
        });
      } else {
        await db.alert.updateMany({
          where: { work_id: id, status: { not: 'RESOLVED' } },
          data: { status: 'RESOLVED', resolved_at: now },
        });
      }
    } else if (action === 'MARK_INVESTIGATION') {
      await db.alert.updateMany({
        where: { work_id: id, status: { not: 'RESOLVED' } },
        data: { escalated: 1 },
      });
    }

    const auditEntry = await db.auditAction.create({
      data: {
        id: `AUD-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        work_id: id,
        action,
        actor: `${actorInfo.actor} (${actorInfo.role})`,
        note: note || `${action.replace(/_/g, ' ')} recorded for Work #${id}`,
        at: now,
      },
    });

    const updatedAlerts = await db.alert.findMany({
      where: { work_id: id },
      orderBy: { created_at: 'desc' },
    });

    return NextResponse.json({
      ok: true,
      auditAction: auditEntry,
      alerts: updatedAlerts,
    });
  } catch (err) {
    console.error('[works/action] Error:', err);
    return NextResponse.json({ ok: false, error: err.message || 'Internal error' }, { status: 500 });
  }
}
