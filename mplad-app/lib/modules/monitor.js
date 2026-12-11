import db from '../db';

// ─────────────────────────────────────────────────────────────────────────────
// DEFAULT THRESHOLDS  (officer-overridable via UI)
// ─────────────────────────────────────────────────────────────────────────────
export const DEFAULT_THRESHOLDS = {
  minSanctionAmount: 100_000,   // ₹1,00,000 - MPLADS statutory floor (officer can raise)
  fundBalanceWarnPct: 0.25,      // warn when balance < 25%
  fundBalanceCriticalPct: 0.10,      // critical when balance < 10%
  stalledExecutionDays: 30,        // IN-EXECUTION with no evidence
  unstartedSanctionDays: 60,        // SANCTIONED but not started
  lowUtilisationPct: 0.30,      // scheme-level utilisation floor
  expenditureGapPct: 0.50,      // expended vs sanctioned for completed works
  highRejectionRatePct: 0.40,      // historical rejection rate threshold
  minWorksForTrend: 2,         // need at least N data points for trend confidence
};

const SC_MINIMUM_RATIO = 0.15;
const ST_MINIMUM_RATIO = 0.075;

const SEV = { CRITICAL: 'CRITICAL', HIGH: 'HIGH', MEDIUM: 'MEDIUM', LOW: 'LOW' };
const DIM = { PAST: 'PAST', PRESENT: 'PRESENT', FUTURE: 'FUTURE' };
const CONF = { HIGH: 'HIGH', MEDIUM: 'MEDIUM', LOW: 'LOW' };

function daysSince(date) {
  if (!date) return 9999;
  const ts = new Date(date).getTime();
  if (Number.isNaN(ts)) return 9999;
  return Math.floor((Date.now() - ts) / 864e5);
}

function fmt(n) {
  if (!n || n === 0) return '₹0';
  if (n >= 10_000_000) return `₹${(n / 10_000_000).toFixed(2)} Cr`;
  if (n >= 100_000) return `₹${(n / 100_000).toFixed(1)} L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

function pct(num, den) {
  if (!den || den === 0) return 0;
  return Math.round((num / den) * 100);
}

function trend(values) {
  if (values.length < 2) return 0;
  const n = values.length;
  const avg = values.reduce((a, b) => a + b, 0) / n;
  let slope = 0;
  values.forEach((v, i) => { slope += (i - (n - 1) / 2) * (v - avg); });
  return slope;
}

function makeAlert(id, category, severity, dimension, confidence, title, detail, affectedIds = [], meta = {}) {
  return { id, category, severity, dimension, confidence, title, detail, affectedIds, meta, timestamp: new Date().toISOString() };
}

function parseStartYear(fy) {
  const m = String(fy || '').match(/\d{4}/);
  return m ? parseInt(m[0], 10) : 0;
}

const _monitorCache = globalThis.__monitorCache || (globalThis.__monitorCache = new Map());
const MONITOR_CACHE_TTL_MS = 20_000;

/**
 * Compute all three temporal dimensions using batched SQL aggregations
 * and bounded indexed queries (zero N+1 loops over 131k works).
 */
export async function runMonitorScan(customThresholds = {}) {
  const start = Date.now();
  const thresholds = { ...DEFAULT_THRESHOLDS, ...customThresholds };
  const cacheKey = JSON.stringify(thresholds);
  const cached = _monitorCache.get(cacheKey);
  if (cached && (Date.now() - cached.at) < MONITOR_CACHE_TTL_MS) {
    return {
      ...cached.result,
      summary: { ...cached.result.summary, scanDurationMs: Date.now() - start, cached: true },
    };
  }
  const alerts = [];
  const currentYear = new Date().getFullYear();
  const now = new Date();
  const dayOfYear = Math.max(1, Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5));
  const daysLeft = Math.max(0, 365 - dayOfYear);

  const stalledCutoffDate = new Date(Date.now() - thresholds.stalledExecutionDays * 864e5).toISOString().slice(0, 10);
  const unstartedCutoffDate = new Date(Date.now() - thresholds.unstartedSanctionDays * 864e5).toISOString().slice(0, 10);

  const [
    entitlements,
    yearlyAgg,
    mpFyAgg,
    globalAgg,
    stalledWorks,
    unstartedWorks,
    expGapWorks,
    lowValProposals,
    duplicateGroups,
    sectorCurrentAgg,
  ] = await Promise.all([
    db.fundFlow.findMany({ orderBy: { fy: 'asc' } }),
    db.$queryRaw`
      SELECT
        COALESCE(fy, 'Unknown') as year,
        COUNT(*) as works,
        SUM(CASE WHEN UPPER(status) = 'PROPOSED' THEN 1 ELSE 0 END) as proposals,
        SUM(COALESCE(sanctioned_amount, 0)) as sanctionedTotal,
        SUM(COALESCE(expenditure, 0)) as expendedTotal,
        SUM(CASE WHEN UPPER(status) = 'UTILISED' THEN 1 ELSE 0 END) as utilisedCount,
        SUM(CASE WHEN UPPER(status) IN ('COMPLETED', 'UTILISED') THEN 1 ELSE 0 END) as completedCount,
        SUM(CASE WHEN UPPER(status) = 'DROPPED' THEN 1 ELSE 0 END) as rejectedAudits,
        SUM(CASE WHEN UPPER(COALESCE(area_type, '') || COALESCE(village, '')) LIKE '%SC-%' THEN COALESCE(sanctioned_amount, 0) ELSE 0 END) as scAmount,
        SUM(CASE WHEN UPPER(COALESCE(area_type, '') || COALESCE(village, '')) LIKE '%ST-%' THEN COALESCE(sanctioned_amount, 0) ELSE 0 END) as stAmount
      FROM works
      GROUP BY fy
      ORDER BY fy ASC
    `,
    db.$queryRaw`
      SELECT
        mp_id,
        COALESCE(fy, '') as fy,
        SUM(COALESCE(sanctioned_amount, 0)) as sanctioned,
        SUM(CASE WHEN UPPER(status) NOT IN ('COMPLETED', 'UTILISED', 'DROPPED') THEN COALESCE(sanctioned_amount, 0) ELSE 0 END) as activeCommitted,
        SUM(CASE WHEN UPPER(COALESCE(area_type, '') || COALESCE(village, '')) LIKE '%SC-%' THEN COALESCE(sanctioned_amount, 0) ELSE 0 END) as scAmount,
        SUM(CASE WHEN UPPER(COALESCE(area_type, '') || COALESCE(village, '')) LIKE '%ST-%' THEN COALESCE(sanctioned_amount, 0) ELSE 0 END) as stAmount
      FROM works
      GROUP BY mp_id, fy
    `,
    db.$queryRaw`
      SELECT
        COUNT(*) as totalWorks,
        SUM(CASE WHEN UPPER(status) = 'UTILISED' THEN 1 ELSE 0 END) as utilisedCount
      FROM works
    `,
    db.$queryRaw`
      SELECT id, sanctioned_amount, sanction_date
      FROM works
      WHERE status IN ('IN-EXECUTION', 'IN_PROGRESS', 'in_progress')
        AND sanction_date IS NOT NULL
        AND sanction_date != ''
        AND sanction_date < ${stalledCutoffDate}
      ORDER BY sanctioned_amount DESC
      LIMIT 20
    `,
    db.$queryRaw`
      SELECT id, sanctioned_amount, sanction_date
      FROM works
      WHERE status IN ('SANCTIONED', 'sanctioned')
        AND sanction_date IS NOT NULL
        AND sanction_date != ''
        AND sanction_date < ${unstartedCutoffDate}
      ORDER BY sanctioned_amount DESC
      LIMIT 20
    `,
    db.$queryRaw`
      SELECT id, sanctioned_amount, COALESCE(expenditure, 0) as expenditure, status
      FROM works
      WHERE status IN ('COMPLETED', 'UTILISED', 'completed', 'utilised')
        AND sanctioned_amount > 0
        AND (COALESCE(expenditure, 0) / sanctioned_amount) < ${thresholds.expenditureGapPct}
      ORDER BY sanctioned_amount DESC
      LIMIT 20
    `,
    db.work.findMany({
      where: {
        status: 'PROPOSED',
        sanctioned_amount: { lt: thresholds.minSanctionAmount },
      },
      select: { id: true, fy: true, sanctioned_amount: true },
      take: 25,
    }),
    db.$queryRaw`
      SELECT category, district_id, COALESCE(village, area_type, '') as loc, COUNT(*) as cnt, GROUP_CONCAT(id) as ids
      FROM works
      WHERE UPPER(status) NOT IN ('COMPLETED', 'UTILISED', 'DROPPED')
        AND category IS NOT NULL
        AND (village IS NOT NULL OR area_type IS NOT NULL)
      GROUP BY category, district_id, loc
      HAVING COUNT(*) > 1
      LIMIT 15
    `,
    db.$queryRaw`
      SELECT COALESCE(category, 'Other') as category, SUM(COALESCE(sanctioned_amount, 0)) as total
      FROM works
      WHERE fy LIKE ${`%${currentYear}%`} OR fy LIKE ${`%${currentYear - 1}%`}
      GROUP BY category
    `,
  ]);

  // Index yearly entitlement sums
  const entByFy = {};
  const memberActiveMap = {};
  const mpFyMap = {};

  for (const e of entitlements) {
    const yr = e.fy || 'Unknown';
    entByFy[yr] = (entByFy[yr] || 0) + (e.entitlement || 0);
  }
  for (const row of mpFyAgg) {
    const mpId = row.mp_id || '';
    const fy = row.fy || '';
    memberActiveMap[mpId] = (memberActiveMap[mpId] || 0) + Number(row.activeCommitted || 0);
    mpFyMap[`${mpId}|${fy}`] = {
      sanctioned: Number(row.sanctioned || 0),
      scAmount: Number(row.scAmount || 0),
      stAmount: Number(row.stAmount || 0),
    };
  }

  // ── 1. PAST: Historical trends ───────────────────────────────────────────────
  const yearlyStats = yearlyAgg
    .filter(r => r.year && r.year !== 'Unknown')
    .map(r => {
      const works = Number(r.works || 0);
      const proposals = Number(r.proposals || 0);
      const annualTotal = entByFy[r.year] || 0;
      const sanctionedTotal = Number(r.sanctionedTotal || 0);
      const expendedTotal = Number(r.expendedTotal || 0);
      const utilisedCount = Number(r.utilisedCount || 0);
      const completedCount = Number(r.completedCount || 0);
      const rejectedAudits = Number(r.rejectedAudits || 0);
      const scAmount = Number(r.scAmount || 0);
      const stAmount = Number(r.stAmount || 0);
      const sanctionRate = proposals > 0 ? Math.max(0, (works - proposals) / proposals) : 0;
      const utilisationRate = works > 0 ? utilisedCount / works : 0;
      const fundUsagePct = annualTotal > 0 ? sanctionedTotal / annualTotal : 0;

      return {
        year: r.year, works, proposals, annualTotal, sanctionedTotal, expendedTotal,
        utilisedCount, completedCount, rejectedAudits, sanctionRate, utilisationRate,
        fundUsagePct, scAmount, stAmount,
      };
    });

  if (yearlyStats.length >= thresholds.minWorksForTrend) {
    const trendData = yearlyStats.map(s => s.utilisationRate);
    const utilisationSlope = trend(trendData);
    if (utilisationSlope < -0.05) {
      const latest = yearlyStats[yearlyStats.length - 1];
      const oldest = yearlyStats[0];
      alerts.push(makeAlert(
        'hist-declining-utilisation', 'TREND_UTILISATION', SEV.HIGH, DIM.PAST,
        yearlyStats.length >= 3 ? CONF.HIGH : CONF.MEDIUM,
        'Declining Utilisation Trend Detected',
        `Work utilisation has been declining over ${yearlyStats.length} year(s). From ${pct(oldest.utilisationRate, 1)}% (${oldest.year}) to ${pct(latest.utilisationRate, 1)}% (${latest.year}).`,
        [],
        { yearlyRates: yearlyStats.map(s => ({ year: s.year, rate: Math.round(s.utilisationRate * 100) })), slope: utilisationSlope }
      ));
    }
  }

  for (const s of yearlyStats) {
    if (s.proposals >= 3) {
      const rejRate = Math.max(0, (s.proposals - s.works) / s.proposals);
      if (rejRate >= thresholds.highRejectionRatePct) {
        alerts.push(makeAlert(
          `hist-rejection-${s.year}`, 'TREND_REJECTION', SEV.MEDIUM, DIM.PAST, CONF.HIGH,
          `High Proposal Rejection Rate - ${s.year}`,
          `${pct(rejRate, 1)}% of proposals in ${s.year} were rejected (${s.proposals - s.works} of ${s.proposals}). Exceeds threshold of ${pct(thresholds.highRejectionRatePct, 1)}%.`,
          [],
          { year: s.year, rejectionRate: Math.round(rejRate * 100) }
        ));
      }
    }

    const startYr = parseStartYear(s.year);
    if (startYr > 0 && startYr < currentYear && s.annualTotal > 0) {
      if (s.fundUsagePct < 0.60) {
        alerts.push(makeAlert(
          `hist-lowfund-${s.year}`, 'TREND_FUND_USAGE', SEV.MEDIUM, DIM.PAST, CONF.HIGH,
          `Low Fund Deployment - ${s.year}`,
          `Only ${pct(s.fundUsagePct, 1)}% of the ${fmt(s.annualTotal)} entitlement was deployed in ${s.year}.`,
          [],
          { year: s.year, deployed: Math.round(s.fundUsagePct * 100), annualTotal: s.annualTotal }
        ));
      }
      const scTarget = s.annualTotal * SC_MINIMUM_RATIO;
      const stTarget = s.annualTotal * ST_MINIMUM_RATIO;
      if (s.scAmount < scTarget) {
        alerts.push(makeAlert(
          `hist-sc-breach-${s.year}`, 'SCST_HISTORY', SEV.HIGH, DIM.PAST, CONF.HIGH,
          `SC Earmarking Shortfall in ${s.year}`,
          `SC allocation in ${s.year} was ${fmt(s.scAmount)} (${pct(s.scAmount, s.annualTotal)}%), below the 15% mandatory minimum (${fmt(scTarget)}).`,
          [],
          { year: s.year, scPct: pct(s.scAmount, s.annualTotal), required: 15 }
        ));
      }
      if (s.stAmount < stTarget) {
        alerts.push(makeAlert(
          `hist-st-breach-${s.year}`, 'SCST_HISTORY', SEV.HIGH, DIM.PAST, CONF.HIGH,
          `ST Earmarking Shortfall in ${s.year}`,
          `ST allocation in ${s.year} was ${fmt(s.stAmount)} (${pct(s.stAmount, s.annualTotal)}%), below the 7.5% mandatory minimum (${fmt(stTarget)}).`,
          [],
          { year: s.year, stPct: pct(s.stAmount, s.annualTotal), required: 7.5 }
        ));
      }
    }
  }

  // ── 2. PRESENT + 3. FUTURE: Entitlements & SC/ST Checks (capped to avoid alert flood) ──
  let fundWarnCount = 0;
  let scstPresentCount = 0;
  let forecastCount = 0;

  for (const ey of entitlements) {
    const annual = ey.entitlement || 0;
    if (annual <= 0) continue;

    const committed = memberActiveMap[ey.mp_id] || 0;
    const balance = annual - committed;
    const balPct = balance / annual;

    if (fundWarnCount < 25) {
      if (balPct < thresholds.fundBalanceCriticalPct) {
        fundWarnCount++;
        alerts.push(makeAlert(
          `present-fund-crit-${ey.district_id}-${ey.mp_id}-${ey.fy}`, 'FUND_BALANCE', SEV.CRITICAL, DIM.PRESENT, CONF.HIGH,
          `Critical Fund Balance - ${ey.district_id} (${ey.fy})`,
          `Remaining balance is ${fmt(balance)} (${pct(balPct, 1)}% of ${fmt(annual)}), below the ${pct(thresholds.fundBalanceCriticalPct, 1)}% critical threshold.`,
          [`${ey.district_id}-${ey.fy}-${ey.mp_id}`, ey.mp_id],
          { balance, annual, pct: Math.round(balPct * 100) }
        ));
      } else if (balPct < thresholds.fundBalanceWarnPct) {
        fundWarnCount++;
        alerts.push(makeAlert(
          `present-fund-warn-${ey.district_id}-${ey.mp_id}-${ey.fy}`, 'FUND_BALANCE', SEV.HIGH, DIM.PRESENT, CONF.HIGH,
          `Low Fund Balance Warning - ${ey.district_id} (${ey.fy})`,
          `Balance is ${fmt(balance)} (${pct(balPct, 1)}% remaining), below ${pct(thresholds.fundBalanceWarnPct, 1)}% threshold.`,
          [`${ey.district_id}-${ey.fy}-${ey.mp_id}`, ey.mp_id],
          { balance, annual, pct: Math.round(balPct * 100) }
        ));
      }
    }

    const mpStats = mpFyMap[`${ey.mp_id}|${ey.fy}`];
    if (mpStats && scstPresentCount < 20) {
      if (mpStats.scAmount < annual * SC_MINIMUM_RATIO) {
        scstPresentCount++;
        alerts.push(makeAlert(
          `present-sc-${ey.district_id}-${ey.mp_id}-${ey.fy}`, 'SCST_COMPLIANCE', SEV.CRITICAL, DIM.PRESENT, CONF.HIGH,
          `SC Earmarking Breach - ${ey.district_id} (${ey.fy})`,
          `SC allocation is ${fmt(mpStats.scAmount)} (${pct(mpStats.scAmount, annual)}%), below mandatory 15% (${fmt(annual * SC_MINIMUM_RATIO)}).`,
          [`${ey.district_id}-${ey.fy}-${ey.mp_id}`],
          { scPct: pct(mpStats.scAmount, annual), target: 15, deficit: annual * SC_MINIMUM_RATIO - mpStats.scAmount }
        ));
      }
      if (mpStats.stAmount < annual * ST_MINIMUM_RATIO) {
        scstPresentCount++;
        alerts.push(makeAlert(
          `present-st-${ey.district_id}-${ey.mp_id}-${ey.fy}`, 'SCST_COMPLIANCE', SEV.CRITICAL, DIM.PRESENT, CONF.HIGH,
          `ST Earmarking Breach - ${ey.district_id} (${ey.fy})`,
          `ST allocation is ${fmt(mpStats.stAmount)} (${pct(mpStats.stAmount, annual)}%), below mandatory 7.5% (${fmt(annual * ST_MINIMUM_RATIO)}).`,
          [`${ey.district_id}-${ey.fy}-${ey.mp_id}`],
          { stPct: pct(mpStats.stAmount, annual), target: 7.5, deficit: annual * ST_MINIMUM_RATIO - mpStats.stAmount }
        ));
      }
    }

    if (forecastCount < 20 && mpStats && mpStats.sanctioned > 0) {
      const uncommitted = annual - mpStats.sanctioned;
      const dailyBurn = mpStats.sanctioned / dayOfYear;
      const daysToExhaust = dailyBurn > 0 ? Math.round(uncommitted / dailyBurn) : Infinity;
      if (daysToExhaust > 0 && daysToExhaust < 90) {
        forecastCount++;
        const sev = daysToExhaust < 30 ? SEV.CRITICAL : daysToExhaust < 60 ? SEV.HIGH : SEV.MEDIUM;
        alerts.push(makeAlert(
          `future-exhaustion-${ey.district_id}-${ey.mp_id}-${ey.fy}`, 'FUND_FORECAST', sev, DIM.FUTURE,
          daysToExhaust < 30 ? CONF.HIGH : CONF.MEDIUM,
          `Fund Exhaustion Forecast - ${ey.district_id} (~${daysToExhaust} Days)`,
          `At daily pace of ${fmt(dailyBurn)}/day, remaining ${fmt(uncommitted)} will exhaust in ~${daysToExhaust} days.`,
          [`${ey.district_id}-${ey.fy}`],
          { daysToExhaust, dailyBurnRate: Math.round(dailyBurn), uncommitted, daysLeft }
        ));
      } else {
        const projectedSpend = dailyBurn * 365;
        if (projectedSpend < annual * 0.60 && daysLeft < 120) {
          forecastCount++;
          alerts.push(makeAlert(
            `future-underspend-${ey.district_id}-${ey.mp_id}-${ey.fy}`, 'UNDERSPEND_RISK', SEV.HIGH, DIM.FUTURE, CONF.MEDIUM,
            `Under-Spend Risk - ${ey.district_id} (${ey.fy})`,
            `Projected spend ${fmt(projectedSpend)} (${pct(projectedSpend, annual)}% of ${fmt(annual)}) leaves funds at lapse risk with ${daysLeft} days left.`,
            [`${ey.district_id}-${ey.fy}`],
            { projectedSpend: Math.round(projectedSpend), annual, daysLeft, projectedPct: pct(projectedSpend, annual) }
          ));
        }
      }
    }
  }

  for (const w of stalledWorks) {
    const days = daysSince(w.sanction_date);
    alerts.push(makeAlert(
      `present-stalled-${w.id}`, 'STALLED_WORK', SEV.HIGH, DIM.PRESENT, CONF.HIGH,
      `Stalled IN-EXECUTION Work (${days === 9999 ? 'N/A' : `${days} days`})`,
      `Work ${w.id} has remained IN-EXECUTION since ${w.sanction_date} (threshold: ${thresholds.stalledExecutionDays} days). Sanctioned: ${fmt(w.sanctioned_amount)}.`,
      [w.id],
      { days: days === 9999 ? null : days, threshold: thresholds.stalledExecutionDays }
    ));
  }

  for (const w of unstartedWorks) {
    const days = daysSince(w.sanction_date);
    alerts.push(makeAlert(
      `present-unstarted-${w.id}`, 'UNSTARTED_WORK', SEV.MEDIUM, DIM.PRESENT, CONF.HIGH,
      `Sanctioned Work Not Started (${days} days)`,
      `Work ${w.id} sanctioned on ${w.sanction_date} (${days} days ago) has not moved to execution. Threshold: ${thresholds.unstartedSanctionDays} days.`,
      [w.id],
      { days, threshold: thresholds.unstartedSanctionDays }
    ));
  }

  for (const d of duplicateGroups) {
    const ids = String(d.ids || '').split(',').filter(Boolean).slice(0, 6);
    if (ids.length > 1) {
      alerts.push(makeAlert(
        `present-dup-${ids[0]}`, 'DUPLICATION', SEV.HIGH, DIM.PRESENT, CONF.HIGH,
        `Potential Duplicate Active Works (${d.cnt} records)`,
        `${d.cnt} active works share sector "${d.category}" at "${d.loc}" in ${d.district_id}.`,
        ids,
        { category: d.category, locality: d.loc, count: Number(d.cnt) }
      ));
    }
  }

  for (const w of expGapWorks) {
    const ratio = w.sanctioned_amount > 0 ? Number(w.expenditure) / w.sanctioned_amount : 0;
    alerts.push(makeAlert(
      `present-expgap-${w.id}`, 'EXPENDITURE', SEV.MEDIUM, DIM.PRESENT, CONF.MEDIUM,
      `Expenditure Shortfall on ${w.status} Work`,
      `Work ${w.id}: ${pct(ratio, 1)}% expended (${fmt(w.expenditure)} of ${fmt(w.sanctioned_amount)}), below ${pct(thresholds.expenditureGapPct, 1)}% threshold.`,
      [w.id],
      { expPct: Math.round(ratio * 100), sanctioned: w.sanctioned_amount, expended: Number(w.expenditure || 0) }
    ));
  }

  for (const p of lowValProposals) {
    alerts.push(makeAlert(
      `present-lowval-${p.id}`, 'LOW_VALUE_PROPOSAL', SEV.LOW, DIM.PRESENT, CONF.HIGH,
      'Proposal Below Custom Minimum Amount',
      `Proposal ${p.id} (${p.fy}) requests ${fmt(p.sanctioned_amount || 0)}, below ${fmt(thresholds.minSanctionAmount)} floor.`,
      [p.id],
      { requested: p.sanctioned_amount, customMinimum: thresholds.minSanctionAmount }
    ));
  }

  const totalAllWorks = Number(globalAgg?.[0]?.totalWorks || 0);
  const totalUtilised = Number(globalAgg?.[0]?.utilisedCount || 0);
  if (totalAllWorks > 0) {
    const utilRate = totalUtilised / totalAllWorks;
    if (utilRate < thresholds.lowUtilisationPct) {
      alerts.push(makeAlert(
        'present-low-util', 'UTILISATION', SEV.MEDIUM, DIM.PRESENT, CONF.HIGH,
        'Low Scheme Utilisation Rate',
        `${pct(utilRate, 1)}% of works (${totalUtilised.toLocaleString()}/${totalAllWorks.toLocaleString()}) are fully utilised, below ${pct(thresholds.lowUtilisationPct, 1)}% threshold.`,
        [],
        { utilisedPct: Math.round(utilRate * 100), total: totalAllWorks, utilised: totalUtilised }
      ));
    }
  }

  const totalCurSanctioned = sectorCurrentAgg.reduce((s, r) => s + Number(r.total || 0), 0);
  for (const row of sectorCurrentAgg) {
    const amt = Number(row.total || 0);
    if (totalCurSanctioned > 0 && amt / totalCurSanctioned > 0.70) {
      alerts.push(makeAlert(
        `future-sector-conc-${String(row.category).replace(/[^a-z0-9]/gi, '-').toLowerCase()}`,
        'SECTOR_CONCENTRATION', SEV.MEDIUM, DIM.FUTURE, CONF.HIGH,
        `Sector Concentration Risk - ${row.category}`,
        `${pct(amt, totalCurSanctioned)}% of recent sanctioned funds (${fmt(amt)}) are concentrated in "${row.category}".`,
        [],
        { sector: row.category, pct: pct(amt, totalCurSanctioned), amount: Math.round(amt) }
      ));
    }
  }

  const SEV_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  const DIM_ORDER = { FUTURE: 0, PRESENT: 1, PAST: 2 };
  alerts.sort((a, b) => {
    const sd = (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9);
    return sd !== 0 ? sd : (DIM_ORDER[a.dimension] ?? 9) - (DIM_ORDER[b.dimension] ?? 9);
  });

  const counts = {
    [SEV.CRITICAL]: alerts.filter(a => a.severity === SEV.CRITICAL).length,
    [SEV.HIGH]: alerts.filter(a => a.severity === SEV.HIGH).length,
    [SEV.MEDIUM]: alerts.filter(a => a.severity === SEV.MEDIUM).length,
    [SEV.LOW]: alerts.filter(a => a.severity === SEV.LOW).length,
  };
  const penalty = Math.min(92, counts.CRITICAL * 6 + counts.HIGH * 3 + counts.MEDIUM * 1);
  const summary = {
    total: alerts.length,
    counts,
    healthScore: Math.max(8, 100 - penalty),
    scannedAt: new Date().toISOString(),
    scanDurationMs: Date.now() - start,
    status:
      counts[SEV.CRITICAL] > 0 ? 'CRITICAL' :
        counts[SEV.HIGH] > 0 ? 'WARNING' :
          counts[SEV.MEDIUM] > 0 ? 'CAUTION' : 'HEALTHY',
  };

  const byDim = {
    [DIM.PAST]: alerts.filter(a => a.dimension === DIM.PAST).length,
    [DIM.PRESENT]: alerts.filter(a => a.dimension === DIM.PRESENT).length,
    [DIM.FUTURE]: alerts.filter(a => a.dimension === DIM.FUTURE).length,
  };
  const topCat = Object.entries(
    alerts.reduce((acc, a) => { acc[a.category] = (acc[a.category] || 0) + 1; return acc; }, {})
  ).sort((x, y) => y[1] - x[1])[0];

  const insights = {
    dimensionCounts: byDim,
    criticalFutureCount: alerts.filter(a => a.dimension === DIM.FUTURE && a.severity === SEV.CRITICAL).length,
    topAlertCategory: topCat ? topCat[0] : null,
    yearlyStats: yearlyStats.map(s => ({
      year: s.year,
      fundUsagePct: Math.round(s.fundUsagePct * 100),
      utilisationPct: Math.round(s.utilisationRate * 100),
      works: s.works,
      proposals: s.proposals,
      scPct: s.annualTotal > 0 ? pct(s.scAmount, s.annualTotal) : 0,
      stPct: s.annualTotal > 0 ? pct(s.stAmount, s.annualTotal) : 0,
    })),
    overallTrend:
      yearlyStats.length >= 2
        ? trend(yearlyStats.map(s => s.utilisationRate)) > 0 ? 'IMPROVING' : 'DECLINING'
        : 'INSUFFICIENT_DATA',
  };

  const result = { alerts, summary, insights, daysLeft };
  _monitorCache.set(cacheKey, { at: Date.now(), result });
  if (_monitorCache.size > 10) {
    const oldest = _monitorCache.keys().next().value;
    _monitorCache.delete(oldest);
  }
  return result;
}
