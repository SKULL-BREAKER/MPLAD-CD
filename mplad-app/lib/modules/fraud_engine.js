import db from '../db';
import { explainDetection, normalizeRiskScore } from './alertExplain';

/**
 * runFraudEngine(options)
 * Returns { perWork, districtFlags, summary, scannedAt }
 * Uses SQL aggregates + indexed top-K fetches (never loads 81k+ rows into Node memory).
 */
export async function runFraudEngine(options = {}) {
  const start = Date.now();
  const top = Math.min(250, Math.max(1, Number(options.top) || 100));

  const [riskStatsRows, totalFlagsRows, districtFlagCountRows, topRisks, rawDistrictFlags] = await Promise.all([
    db.$queryRaw`
      SELECT
        COUNT(*) as total_works,
        SUM(CASE WHEN (CASE WHEN risk_score <= 1 THEN risk_score * 100 ELSE risk_score END) >= 40 THEN 1 ELSE 0 END) as flagged_works,
        SUM(CASE WHEN UPPER(tier) = 'CRITICAL' THEN 1 ELSE 0 END) as critical_works,
        SUM(CASE WHEN UPPER(tier) = 'HIGH' THEN 1 ELSE 0 END) as high_works,
        AVG(CASE WHEN risk_score <= 1 THEN risk_score * 100 ELSE risk_score END) as avg_risk
      FROM work_risk
    `,
    db.$queryRaw`SELECT COUNT(*) as total_flags FROM detection_results`,
    db.$queryRaw`SELECT COUNT(*) as total_dflags FROM district_flags`,
    db.workRisk.findMany({
      orderBy: { risk_score: 'desc' },
      take: top,
    }),
    db.districtFlag.findMany({
      take: 20,
    }),
  ]);

  const riskWorkIds = topRisks.map(r => r.work_id);

  const [works, detectionResults] = riskWorkIds.length > 0
    ? await Promise.all([
        db.work.findMany({
          where: { id: { in: riskWorkIds } },
          select: {
            id: true,
            title: true,
            category: true,
            status: true,
            sanctioned_amount: true,
            expenditure: true,
            district_id: true,
            village: true,
            fy: true,
          },
        }),
        db.detectionResult.findMany({
          where: { work_id: { in: riskWorkIds } },
          orderBy: { score: 'desc' },
        }),
      ])
    : [[], []];

  const worksMap = Object.fromEntries(works.map(w => [w.id, w]));

  const flagMap = {};
  for (const dr of detectionResults) {
    if (!flagMap[dr.work_id]) flagMap[dr.work_id] = [];
    let evidence = null;
    try {
      evidence = dr.evidence_json ? JSON.parse(dr.evidence_json) : null;
    } catch (_) {}
    flagMap[dr.work_id].push({
      module_code: dr.detector,
      severity: dr.tier,
      evidence: evidence || { message: dr.evidence_json },
    });
  }

  const perWork = topRisks.map(r => {
    const score100 = normalizeRiskScore(r.risk_score);
    const workObj = worksMap[r.work_id] || null;
    const flags = flagMap[r.work_id] || [];

    const factors = flags.map(f => {
      const explained = explainDetection(f.module_code, f.evidence, workObj, null, f.severity);
      return {
        module: f.module_code,
        contribution: f.severity === 'CRITICAL' ? 35 : f.severity === 'HIGH' ? 25 : f.severity === 'MEDIUM' ? 15 : 5,
        severity: f.severity,
        message: explained.clearReason || f.evidence?.message || f.evidence?.detail || 'Compliance review required',
      };
    });

    factors.sort((a, b) => b.contribution - a.contribution);

    return {
      work_id: r.work_id,
      risk_score: score100,
      severity: r.tier || 'LOW',
      module_count: flags.length,
      flags,
      factors,
      timestamp: r.updated_at,
      work_details: workObj,
    };
  });

  const districtFlags = rawDistrictFlags.map(df => {
    let ev = {};
    try { ev = df.evidence_json ? JSON.parse(df.evidence_json) : {}; } catch {}
    return {
      district_id: df.district_id,
      module_code: df.flag,
      severity: Number(df.value || 0) >= 0.8 ? 'CRITICAL' : 'HIGH',
      evidence: {
        ...ev,
        message: ev?.message || `${df.district_id}: ${df.flag.replace(/_/g, ' ')} (${df.value ?? ''})`,
      },
    };
  });

  const statsRow = riskStatsRows?.[0] || {};
  const summary = {
    total_works:    Number(statsRow.total_works || 0),
    flagged_works:  Number(statsRow.flagged_works || 0),
    critical_works: Number(statsRow.critical_works || 0),
    high_works:     Number(statsRow.high_works || 0),
    avg_risk:       Math.round(Number(statsRow.avg_risk || 0)),
    total_flags:    Number(totalFlagsRows?.[0]?.total_flags || 0),
    district_flags: Number(districtFlagCountRows?.[0]?.total_dflags || 0),
    scan_ms:        Date.now() - start,
    scanned_at:     new Date().toISOString(),
  };

  return { perWork, districtFlags, summary };
}
