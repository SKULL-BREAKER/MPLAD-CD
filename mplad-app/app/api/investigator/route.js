import { NextResponse } from 'next/server';
import db from '../../../lib/db';
import { verifyRequest } from '../../../lib/auth';
import { explainDetection, normalizeRiskScore } from '../../../lib/modules/alertExplain';

export const dynamic = 'force-dynamic';

/**
 * GET /api/investigator
 * Returns top 50 works by risk score for the officer's own district, with their flags.
 * Uses indexed SQL JOIN + LIMIT 50 so response completes in a few milliseconds.
 */
export async function GET(request) {
  const payload = await verifyRequest(request);
  if (!payload) {
    return NextResponse.json({ error: 'Unauthorized - officer login required' }, { status: 401 });
  }

  try {
    const districtId = payload.district_id || null;

    const rows = districtId
      ? await db.$queryRaw`
          SELECT w.id, w.title, w.category, w.status, w.sanctioned_amount, w.expenditure,
                 w.district_id, w.village, w.fy, w.area_type, w.agency_id,
                 r.risk_score, r.tier, r.contributions_json
          FROM work_risk r
          INNER JOIN works w ON w.id = r.work_id
          WHERE w.district_id = ${districtId}
          ORDER BY r.risk_score DESC
          LIMIT 50
        `
      : await db.$queryRaw`
          SELECT w.id, w.title, w.category, w.status, w.sanctioned_amount, w.expenditure,
                 w.district_id, w.village, w.fy, w.area_type, w.agency_id,
                 r.risk_score, r.tier, r.contributions_json
          FROM work_risk r
          INNER JOIN works w ON w.id = r.work_id
          ORDER BY r.risk_score DESC
          LIMIT 50
        `;

    const workIds = rows.map(r => r.id);
    const detections = workIds.length > 0
      ? await db.detectionResult.findMany({
          where: { work_id: { in: workIds } },
          orderBy: { score: 'desc' },
        })
      : [];

    const detMap = {};
    for (const d of detections) {
      detMap[d.work_id] = detMap[d.work_id] || [];
      detMap[d.work_id].push(d);
    }

    const queue = rows.map(row => {
      const workDets = detMap[row.id] || [];
      let factors = workDets.map(d => {
        const exp = explainDetection(d.detector, d.evidence_json, row, d.score, d.tier);
        return {
          module: exp.code,
          severity: exp.severity,
          detail: exp.clearReason,
        };
      });

      if (factors.length === 0 && row.contributions_json) {
        try {
          const parsed = JSON.parse(row.contributions_json);
          if (Array.isArray(parsed)) {
            factors = parsed.map(f => ({
              module: f.module_code || 'RISK',
              severity: f.severity || 'HIGH',
              detail: f.evidence?.message || (f.evidence ? JSON.stringify(f.evidence) : ''),
            }));
          } else if (typeof parsed === 'object') {
            factors = Object.entries(parsed).map(([k, v]) => ({
              module: k,
              severity: Number(v) >= 0.85 ? 'CRITICAL' : 'HIGH',
              detail: `Detector ${k} confidence: ${normalizeRiskScore(v)}%`,
            }));
          }
        } catch {}
      }

      return {
        id: row.id,
        work_id: row.id,
        title: row.title,
        category: row.category,
        status: row.status,
        sanctioned_amount: Number(row.sanctioned_amount || 0),
        expenditure: Number(row.expenditure || 0),
        district_id: row.district_id,
        village: row.village,
        fy: row.fy,
        area_type: row.area_type,
        agency_id: row.agency_id,
        aiAnalysis: {
          score: normalizeRiskScore(row.risk_score),
          level: row.tier || 'LOW',
          factors,
        },
      };
    });

    return NextResponse.json({ success: true, queue });
  } catch (err) {
    console.error('[investigator]', err.message);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}
