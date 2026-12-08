import { NextResponse } from 'next/server';
import db from '../../../lib/db';
import { inferSpec } from '../../../lib/modules/boqSynthesizer';
import { runSmartPrediction, parsePredictionPrompt, ENVIRONMENT_PROFILES } from '../../../lib/modules/smartPredictor';

export const dynamic = 'force-dynamic';

/**
 * Fetch real database peer works and contractor HHI stats for grounding.
 */
async function getDatabaseGrounding(category, districtName) {
  let dbPeerStats = null;
  let agencyStats = null;

  try {
    const keyword = category === 'bridge' ? 'bridge'
      : category === 'road' ? 'road'
      : category === 'classroom' ? 'school'
      : category === 'community_hall' ? 'community hall'
      : category === 'drinking_water' ? 'water'
      : category;

    const peerRows = await db.$queryRawUnsafe(
      `SELECT COUNT(*) as cnt, AVG(sanctioned_amount) as avg_amt, MIN(sanctioned_amount) as min_amt, MAX(sanctioned_amount) as max_amt
       FROM works WHERE LOWER(title) LIKE ? AND sanctioned_amount > 0`,
      `%${keyword.toLowerCase()}%`
    );

    if (peerRows && peerRows[0] && Number(peerRows[0].cnt) > 0) {
      dbPeerStats = {
        count: Number(peerRows[0].cnt),
        avg: Math.round(Number(peerRows[0].avg_amt) || 0),
        min: Math.round(Number(peerRows[0].min_amt) || 0),
        max: Math.round(Number(peerRows[0].max_amt) || 0),
      };
    }

    // Comparable sample projects from live DB
    const sampleRows = await db.$queryRawUnsafe(
      `SELECT id, title, district_id, sanctioned_amount, expenditure, status
       FROM works WHERE LOWER(title) LIKE ? AND sanctioned_amount > 0
       ORDER BY sanctioned_amount DESC LIMIT 5`,
      `%${keyword.toLowerCase()}%`
    );
    if (dbPeerStats) {
      dbPeerStats.samples = sampleRows.map(r => ({
        id: r.id,
        title: r.title,
        district: r.district_id,
        sanctioned_amount: Number(r.sanctioned_amount),
        expenditure: Number(r.expenditure || 0),
        status: r.status,
      }));
    }

    // District vendor concentration check if district supplied
    if (districtName && districtName.trim()) {
      const distUpper = districtName.trim().toUpperCase().replace(/'/g, "''");
      const expTotal = await db.$queryRawUnsafe(
        `SELECT SUM(amount) as total_spent FROM expenditures WHERE UPPER(constituency) = '${distUpper}'`
      );
      const totalSpent = Number(expTotal[0]?.total_spent || 0);
      if (totalSpent > 0) {
        const shares = await db.$queryRawUnsafe(
          `SELECT vendor_name, SUM(amount) as vendor_total FROM expenditures WHERE UPPER(constituency) = '${distUpper}' GROUP BY vendor_name ORDER BY vendor_total DESC LIMIT 20`
        );
        let hhi = 0;
        for (const s of shares) {
          const sh = Number(s.vendor_total) / totalSpent;
          hhi += sh * sh;
        }
        const topShare = shares[0] ? Number(shares[0].vendor_total) / totalSpent : 0;
        agencyStats = {
          district: distUpper,
          hhi: Number(hhi.toFixed(3)),
          topVendor: shares[0]?.vendor_name || null,
          topSharePct: Math.round(topShare * 1000) / 10,
          isMonopoly: hhi > 0.45 || topShare > 0.65,
        };
      }
    }
  } catch (err) {
    console.error('[api/predict] DB grounding warning:', err.message);
  }

  return { dbPeerStats, agencyStats };
}

/**
 * POST /api/predict
 * Supports:
 *   1. { workId: "226015" } -> Pulls real project from demo.db, extracts specs & vitals, predicts issues
 *   2. { prompt: "a 100meter bridge..." } -> Natural language prediction parsing
 *   3. Structured parameters ({ category, refDimension, refCost, refEnvironment, targetDimension, targetEnvironment, ... })
 */
export async function POST(request) {
  try {
    const body = await request.json();

    // Case 1: Live Database Work ID Forensic Prediction
    if (body.workId) {
      const cleanId = String(body.workId).replace(/[^a-zA-Z0-9-]/g, '');
      const work = await db.work.findFirst({
        where: { OR: [{ id: cleanId }, { id: { contains: cleanId } }] },
      });

      if (!work) {
        return NextResponse.json({ ok: false, error: `Work #${cleanId} not found in the database.` }, { status: 404 });
      }

      const [districtRec, agencyRec, mpRec, workSpecRec] = await Promise.all([
        work.district_id ? db.district.findUnique({ where: { id: work.district_id } }).catch(() => null) : null,
        work.agency_id ? db.agency.findUnique({ where: { id: work.agency_id } }).catch(() => null) : null,
        work.mp_id ? db.mp.findUnique({ where: { id: work.mp_id } }).catch(() => null) : null,
        db.workSpec.findUnique({ where: { work_id: work.id } }).catch(() => null),
      ]);

      const inferred = inferSpec(work.title || '', work.description || '');
      const cat = inferred.category || 'bridge';
      const spec = workSpecRec?.spec_json ? JSON.parse(workSpecRec.spec_json) : inferred.spec;

      const targetDim = cat === 'bridge' ? (spec.span_m || 25)
        : cat === 'road' ? (spec.length_km || 1.2)
        : cat === 'classroom' ? (spec.rooms || 2)
        : cat === 'community_hall' ? (spec.floor_area_sqm || 200)
        : (spec.households || 100);

      // Map district name/state to environmental difficulty
      let envKey = 'PLAIN';
      const stateStr = (districtRec?.state || '').toLowerCase();
      const titleLower = (work.title || '').toLowerCase();
      if (stateStr.match(/arunachal|himachal|uttarakhand|sikkim|jammu|nagaland|manipur|mizoram|meghalaya/)) envKey = 'HILLY';
      else if (stateStr.match(/ladakh|andaman|lakshadweep/)) envKey = 'DIFFICULT_REMOTE';
      else if (titleLower.match(/river|hanging|culvert|coastal|flood/)) envKey = 'SLIGHTLY_DIFFERENT';

      const { dbPeerStats, agencyStats } = await getDatabaseGrounding(cat, work.district_id);

      const prediction = runSmartPrediction({
        category: cat,
        targetDimension: targetDim,
        targetWidth: spec.width_m || null,
        targetEnvironment: body.targetEnvironment || envKey,
        quotedBudget: work.sanctioned_amount,
        district: work.district_id || '',
        dbPeerStats,
        agencyStats,
      });

      return NextResponse.json({
        ...prediction,
        work: {
          id: work.id,
          title: work.title,
          category: work.category,
          district: work.district_id,
          state: districtRec?.state || null,
          mp: mpRec?.name || null,
          agency: agencyRec?.name || work.agency_id || null,
          sanctioned_amount: work.sanctioned_amount,
          expenditure: work.expenditure,
          status: work.status,
          inferred_spec: spec,
          spec_confidence: inferred.confidence,
        },
        dbPeerStats,
        agencyStats,
      });
    }

    // Case 2: Natural Language Scenario
    let params = { ...body };
    if (body.prompt && !body.targetDimension) {
      params = { ...parsePredictionPrompt(body.prompt), ...body };
    }

    const { dbPeerStats, agencyStats } = await getDatabaseGrounding(params.category || 'bridge', params.district || '');

    const result = runSmartPrediction({
      ...params,
      dbPeerStats,
      agencyStats,
    });

    return NextResponse.json({
      ...result,
      dbPeerStats,
      agencyStats,
      availableEnvironments: Object.values(ENVIRONMENT_PROFILES),
    });
  } catch (err) {
    console.error('[api/predict] Error:', err);
    return NextResponse.json({ ok: false, error: err.message || 'Prediction failed' }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    engine: 'PRAHARI Smart Engineering & Forensic Cost Predictor',
    environments: Object.values(ENVIRONMENT_PROFILES),
  });
}
