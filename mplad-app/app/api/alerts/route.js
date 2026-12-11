import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import db from '../../../lib/db';
import { verifyRequest } from '../../../lib/auth';
import { authOptions } from '../../../lib/authOptions';
import { buildAlertSummary, sanitizeAlertText } from '../../../lib/modules/alertExplain';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const role = request?.headers?.get('x-user-role') || '';
    const districtId = request?.headers?.get('x-district-id') || '';

    let alerts = [];
    if (role === 'OFFICER' && districtId) {
      alerts = await db.alert.findMany({
        where: { status: { not: 'RESOLVED' }, district_id: districtId },
        orderBy: { created_at: 'desc' },
        take: 12,
      });
    }

    if (alerts.length === 0) {
      alerts = await db.alert.findMany({
        where: { status: { not: 'RESOLVED' } },
        orderBy: { created_at: 'desc' },
        take: 12,
      });
    }

    const workIds = [...new Set(alerts.map(a => a.work_id).filter(Boolean))];
    const [works, detections] = workIds.length > 0
      ? await Promise.all([
          db.work.findMany({
            where: { id: { in: workIds } },
            select: {
              id: true,
              title: true,
              category: true,
              district_id: true,
              sanctioned_amount: true,
              status: true,
              fy: true,
              sanction_date: true,
            },
          }),
          db.detectionResult.findMany({
            where: { work_id: { in: workIds } },
            orderBy: { score: 'desc' },
          }),
        ])
      : [[], []];

    const workMap = Object.fromEntries(works.map(w => [w.id, w]));
    const detMap = {};
    for (const d of detections) {
      detMap[d.work_id] = detMap[d.work_id] || [];
      detMap[d.work_id].push(d);
    }

    const enrichedAlerts = alerts.map(a => {
      const w = a.work_id ? workMap[a.work_id] : null;
      const wDets = a.work_id ? (detMap[a.work_id] || []) : [];
      const summary = buildAlertSummary(a, wDets, w);
      return {
        ...a,
        display_title: sanitizeAlertText(a.title),
        work_title: w?.title || null,
        work_category: w?.category || null,
        work_status: w?.status || null,
        work_amount: w?.sanctioned_amount ?? null,
        work_fy: w?.fy || null,
        primary_code: summary.primaryCode,
        primary_label: summary.primaryLabel,
        headline: summary.headline,
        reason_summary: summary.reasonSummary,
        other_flags: summary.otherFlags,
        href: a.work_id ? `/work/${a.work_id}?alert=${encodeURIComponent(a.id)}` : '/monitor',
      };
    });

    return NextResponse.json({ ok: true, alerts: enrichedAlerts });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const session = await getServerSession(authOptions).catch(() => null);
    const payload = session?.user?.role
      ? session.user
      : await verifyRequest(req);

    if (!payload || (payload.role !== 'OFFICER' && payload.role !== 'ADMIN')) {
      return NextResponse.json({ ok: false, error: 'Unauthorized - officer login required' }, { status: 401 });
    }

    const { id } = await req.json();
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Alert id required' }, { status: 400 });
    }

    const existing = await db.alert.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Alert not found' }, { status: 404 });
    }

    await db.alert.update({
      where: { id },
      data: { status: 'RESOLVED', resolved_at: new Date().toISOString() },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
