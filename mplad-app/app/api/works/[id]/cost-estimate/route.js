import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import db from '../../../../../lib/db';
import { verifyRequest } from '../../../../../lib/auth';
import { authOptions } from '../../../../../lib/authOptions';
import {
  ESTIMATOR_CONFIG,
  estimateNorm,
  computeVerdict,
  generateEvidenceCard,
  sanctionMonth,
} from '../../../../../lib/modules/costEstimator';
import { inferSpec } from '../../../../../lib/modules/boqSynthesizer';
import { predictCost } from '../../../../../lib/modules/mlCorroborator';

export const dynamic = 'force-dynamic';

const CATEGORY_ALIASES = [
  { cat: 'bridge', re: /bridge|culvert|viaduct|causeway/i },
  { cat: 'road', re: /road|street|path|pavement|cc road|lane/i },
  { cat: 'classroom', re: /school|class|room|anganwadi|education|library/i },
  { cat: 'drinking_water', re: /water|handpump|borewell|tank|tubewell|drinking/i },
  { cat: 'sanitation_block', re: /toilet|latrine|sanitation|drain|swachh/i },
  { cat: 'community_hall', re: /community|hall|panchayat|bhavan|center|centre/i },
  { cat: 'electrification', re: /electr|solar|light|transformer|power|high mast/i },
];

function inferCategoryFromWork(work) {
  const combined = `${work.title || ''} ${work.description || ''} ${work.category || ''}`;
  const inferred = inferSpec(combined, '');
  if (inferred.category) return inferred;
  for (const entry of CATEGORY_ALIASES) {
    if (entry.re.test(combined)) {
      const fb = inferSpec(entry.cat, '');
      return {
        category: entry.cat,
        spec: fb.spec || {},
        confidence: 0.35,
        source: 'inferred',
      };
    }
  }
  return inferred;
}

async function computePeerStats(work) {
  try {
    const category = work.category || '';
    const rows = category
      ? await db.work.findMany({
          where: {
            category,
            id: { not: work.id },
            sanctioned_amount: { gt: 0 },
          },
          select: { sanctioned_amount: true },
          take: 500,
        })
      : await db.work.findMany({
          where: {
            district_id: work.district_id || undefined,
            id: { not: work.id },
            sanctioned_amount: { gt: 0 },
          },
          select: { sanctioned_amount: true },
          take: 500,
        });

    const vals = rows
      .map(r => Number(r.sanctioned_amount))
      .filter(v => Number.isFinite(v) && v > 0)
      .sort((a, b) => a - b);

    if (vals.length === 0) {
      return { median: null, n: 0, z_score: null };
    }

    const mid = Math.floor(vals.length / 2);
    const median = vals.length % 2 === 0 ? (vals[mid - 1] + vals[mid]) / 2 : vals[mid];
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length;
    const std = Math.sqrt(variance);
    const z_score = std > 0 && work.sanctioned_amount
      ? (Number(work.sanctioned_amount) - mean) / std
      : null;

    return {
      median: Math.round(median * 100) / 100,
      n: vals.length,
      z_score: z_score !== null ? Math.round(z_score * 100) / 100 : null,
    };
  } catch {
    return { median: null, n: 0, z_score: null };
  }
}

/**
 * GET /api/works/[id]/cost-estimate
 * Returns full V3 deterministic norm estimate, peer stats, ML corroboration, verdict, and BoQ.
 */
export async function GET(request, { params }) {
  const session = await getServerSession(authOptions).catch(() => null);
  const payload = session?.user?.role
    ? session.user
    : await verifyRequest(request);

  if (!payload || (payload.role !== 'OFFICER' && payload.role !== 'ADMIN')) {
    return NextResponse.json({ success: false, error: 'Unauthorized - officer login required' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const [storedEstimate, work, dbSpec] = await Promise.all([
      db.costEstimate.findFirst({
        where: { work_id: id },
        orderBy: { created_at: 'desc' },
      }),
      db.work.findUnique({
        where: { id },
        select: {
          id: true,
          title: true,
          description: true,
          category: true,
          status: true,
          fy: true,
          district_id: true,
          sanction_date: true,
          sanctioned_amount: true,
        },
      }),
      db.workSpec.findUnique({ where: { work_id: id } }),
    ]);

    if (!work) {
      return NextResponse.json({ success: false, error: 'Work not found' }, { status: 404 });
    }

    const district = work.district_id
      ? await db.district.findUnique({
          where: { id: work.district_id },
          select: { name: true, state: true },
        }).catch(() => null)
      : null;

    let parsedDbSpec = null;
    if (dbSpec?.spec_json) {
      try {
        parsedDbSpec = JSON.parse(dbSpec.spec_json);
      } catch {
        parsedDbSpec = null;
      }
    }

    const fallback = inferCategoryFromWork(work);
    const resolvedCategory = parsedDbSpec?._category || fallback.category || null;
    const specVars = parsedDbSpec
      ? Object.fromEntries(Object.entries(parsedDbSpec).filter(([k]) => !k.startsWith('_')))
      : (fallback.spec || {});

    const fyStartYear = work.fy ? parseInt(String(work.fy).split('-')[0], 10) : NaN;
    const month = sanctionMonth({
      sanction_date: work.sanction_date,
      year_val: Number.isFinite(fyStartYear) ? fyStartYear : 2023,
    });
    const districtName = district?.name || work.district_id || '';

    const normRes = estimateNorm(work, resolvedCategory, specVars, month, districtName);
    let parsedBreakdown = null;
    try {
      parsedBreakdown = normRes?.breakdown_json ? JSON.parse(normRes.breakdown_json) : null;
    } catch {
      parsedBreakdown = null;
    }

    const [peerStats, mlRes] = await Promise.all([
      computePeerStats(work),
      Promise.resolve(predictCost({ ...work, state: district?.state }, resolvedCategory)),
    ]);

    const indexCheck = resolvedCategory
      ? estimateNorm(work, resolvedCategory, specVars, '2021-06', districtName)
      : null;

    const verdictResult = computeVerdict(
      normRes?.expected_cost || null,
      work.sanctioned_amount,
      peerStats,
      mlRes?.ml_pred ?? null,
      indexCheck?.expected_cost ? { old_month: '2021-06', old_norm_expected: indexCheck.expected_cost } : null
    );

    const evidenceCard = generateEvidenceCard(work, normRes, verdictResult, peerStats, parsedBreakdown);
    const rawMape = mlRes?.mape;
    const normalizedMape = rawMape != null ? (rawMape > 1 ? rawMape / 100 : rawMape) : null;

    return NextResponse.json({
      success: true,
      work,
      sanctioned_amount: work.sanctioned_amount,
      spec: {
        category: resolvedCategory,
        source: dbSpec?.source || 'inferred',
        confidence: dbSpec?.confidence ?? fallback.confidence ?? 0.3,
        specJson: specVars,
      },
      config: ESTIMATOR_CONFIG,
      estimates: {
        norm: {
          ...normRes,
          month,
        },
        peer: peerStats,
        ml: {
          prediction: mlRes?.ml_pred ?? null,
          available: Boolean(mlRes?.available),
          mape: normalizedMape,
          note: mlRes?.temporal_split_note || mlRes?.model_version || '',
        },
      },
      verdict: verdictResult,
      boq: parsedBreakdown?.boq_items || [],
      evidence_card: evidenceCard,
      estimate: storedEstimate || normRes,
    });
  } catch (err) {
    console.error('[works/cost-estimate]', err.message);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
