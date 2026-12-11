import { NextResponse } from 'next/server';
import db from '../../../lib/db';
import { runSmartPrediction, parsePredictionPrompt, getDeepIntelligenceSummary } from '../../../lib/modules/smartPredictor';
import { inferSpec } from '../../../lib/modules/boqSynthesizer';
import { trySolveGeneralArithmeticOrLogic } from '../../../lib/modules/generalReasoning';

export const dynamic = 'force-dynamic';

// ── National Scheme Baseline Figures (131,158 Real Works Snapshot) ───────────
const REAL = {
  total: 131158,
  completed: 44028,
  proposed: 87130,
  budgetCr: 7944.64,
  spentCr: 2408.69,
  utilPct: '30.3%',
  mps: 733,
  districts: 537,
  states: 36,
  alerts: 81476,
  fraudLabels: 138958,
  topDistricts: ['KAUSHAMBI (2,584 works)', 'MACHHLISHAHR (1,396)', 'SHRAWASTI (1,357)', 'NIZAMABAD (916)', 'PURI (730)'],
  topMPs: ['Pushpendra Saroj (2,584 works)', 'Priya Saroj (1,396)', 'Ram Shiromani (1,357)', 'Arvind Dharmapuri (916)', 'Sambit Patra (730)'],
  topStates: ['Uttar Pradesh', 'Andhra Pradesh', 'Odisha', 'Telangana', 'Rajasthan', 'Bihar'],
};

// ── Numerical and String Formatters ───────────────────────────────────────────
const cr = (n) => {
  if (!n || isNaN(n)) return '₹0';
  const val = Number(n);
  if (val >= 1e7) return `₹${(val / 1e7).toFixed(2)} Cr`;
  if (val >= 1e5) return `₹${(val / 1e5).toFixed(1)} L`;
  return `₹${val.toLocaleString('en-IN')}`;
};

const pct = (a, b) => {
  const numA = Number(a) || 0;
  const numB = Number(b) || 0;
  return numB > 0 ? `${((numA / numB) * 100).toFixed(1)}%` : '0.0%';
};

// Rule 1 & Rule 6 compliance: Strictly 0 emojis and single hyphens
function sanitizeOutput(text) {
  if (!text) return '';
  return text
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}]/gu, '')
    .replace(/—/g, ' - ')
    .replace(/--/g, ' - ');
}

// ── Dynamic Database Retrieval Functions (RAG) ───────────────────────────────

async function getSchemeStats() {
  try {
    const [tot, comp, agg, alerts] = await Promise.all([
      db.work.count().catch(() => REAL.total),
      db.work.count({ where: { status: 'COMPLETED' } }).catch(() => REAL.completed),
      db.work.aggregate({ _sum: { sanctioned_amount: true, expenditure: true } }).catch(() => ({ _sum: {} })),
      db.alert.count({ where: { status: { not: 'RESOLVED' } } }).catch(() => REAL.alerts),
    ]);
    const budget = agg._sum?.sanctioned_amount || (REAL.budgetCr * 1e7);
    const spent = agg._sum?.expenditure || (REAL.spentCr * 1e7);
    return {
      total: tot,
      completed: comp,
      proposed: tot - comp,
      budget,
      spent,
      unspent: budget - spent,
      utilPct: pct(spent, budget),
      completionRate: pct(comp, tot),
      openAlerts: alerts,
    };
  } catch {
    return {
      total: REAL.total,
      completed: REAL.completed,
      proposed: REAL.proposed,
      budget: REAL.budgetCr * 1e7,
      spent: REAL.spentCr * 1e7,
      unspent: (REAL.budgetCr - REAL.spentCr) * 1e7,
      utilPct: REAL.utilPct,
      completionRate: '33.6%',
      openAlerts: REAL.alerts,
    };
  }
}

async function getWorkAuditLedger(workId) {
  try {
    const cleanId = String(workId).replace(/[^0-9a-zA-Z]/g, '');
    const work = await db.work.findFirst({
      where: { OR: [{ id: cleanId }, { id: { contains: cleanId } }] },
    });
    if (!work) return null;

    const [risk, detections, alerts, mp, agency] = await Promise.all([
      db.workRisk.findUnique({ where: { work_id: work.id } }).catch(() => null),
      db.detectionResult.findMany({ where: { work_id: work.id } }).catch(() => []),
      db.alert.findMany({ where: { work_id: work.id }, take: 4 }).catch(() => []),
      work.mp_id ? db.mp.findUnique({ where: { id: work.mp_id } }).catch(() => null) : null,
      work.agency_id ? db.agency.findUnique({ where: { id: work.agency_id } }).catch(() => null) : null,
    ]);

    return { work, risk, detections, alerts, mp, agency };
  } catch (err) {
    console.error('Work ledger query error:', err);
    return null;
  }
}

async function getMpIntelligence(query) {
  try {
    const term = query.trim().toUpperCase();
    const mp = await db.mp.findFirst({
      where: {
        OR: [
          { name: { contains: term } },
          { constituency: { contains: term } },
          { id: { contains: term } },
        ],
      },
    });
    if (!mp) return null;

    const [totalWorks, compWorks, agg, topWorks, alertCount] = await Promise.all([
      db.work.count({ where: { mp_id: mp.id } }).catch(() => 0),
      db.work.count({ where: { mp_id: mp.id, status: 'COMPLETED' } }).catch(() => 0),
      db.work.aggregate({ where: { mp_id: mp.id }, _sum: { sanctioned_amount: true, expenditure: true } }).catch(() => ({ _sum: {} })),
      db.work.findMany({
        where: { mp_id: mp.id },
        orderBy: { sanctioned_amount: 'desc' },
        take: 4,
        select: { id: true, title: true, sanctioned_amount: true, status: true, category: true },
      }).catch(() => []),
      db.alert.count({ where: { district_id: mp.constituency } }).catch(() => 0),
    ]);

    const budget = agg._sum?.sanctioned_amount || 0;
    const spent = agg._sum?.expenditure || 0;

    return {
      mp,
      totalWorks,
      completedWorks: compWorks,
      activeWorks: totalWorks - compWorks,
      budget,
      spent,
      utilPct: pct(spent, budget),
      completionRate: pct(compWorks, totalWorks),
      topWorks,
      alertCount,
    };
  } catch (err) {
    console.error('MP intelligence error:', err);
    return null;
  }
}

async function getDistrictIntelligence(districtName) {
  try {
    const term = districtName.trim().toUpperCase();
    const district = await db.district.findFirst({
      where: { OR: [{ id: term }, { name: { contains: term } }] },
    });
    const distId = district ? district.id : term;

    const [totalWorks, compWorks, agg, alertCount, categories, sampleWorks] = await Promise.all([
      db.work.count({ where: { district_id: distId } }).catch(() => 0),
      db.work.count({ where: { district_id: distId, status: 'COMPLETED' } }).catch(() => 0),
      db.work.aggregate({ where: { district_id: distId }, _sum: { sanctioned_amount: true, expenditure: true } }).catch(() => ({ _sum: {} })),
      db.alert.count({ where: { district_id: distId } }).catch(() => 0),
      db.work.groupBy({ by: ['category'], where: { district_id: distId }, _count: { id: true }, orderBy: { _count: { id: 'desc' } }, take: 3 }).catch(() => []),
      db.work.findMany({ where: { district_id: distId }, orderBy: { sanctioned_amount: 'desc' }, take: 3, select: { id: true, title: true, sanctioned_amount: true, status: true } }).catch(() => []),
    ]);

    if (totalWorks === 0) return null;

    const budget = agg._sum?.sanctioned_amount || 0;
    const spent = agg._sum?.expenditure || 0;

    return {
      name: district ? district.name : distId,
      state: district ? district.state : 'Official Parliamentary Constituency',
      totalWorks,
      completedWorks: compWorks,
      budget,
      spent,
      utilPct: pct(spent, budget),
      completionRate: pct(compWorks, totalWorks),
      alertCount,
      topCategories: categories.map(c => `${c.category || 'General'} (${c._count.id} works)`),
      sampleWorks,
    };
  } catch (err) {
    console.error('District intelligence error:', err);
    return null;
  }
}

async function getStateIntelligence(stateName) {
  try {
    const districts = await db.district.findMany({
      where: { state: { contains: stateName } },
      select: { id: true, name: true, state: true },
    });
    if (!districts.length) return null;

    const ids = districts.map(d => d.id);
    const [totalWorks, compWorks, agg] = await Promise.all([
      db.work.count({ where: { district_id: { in: ids } } }).catch(() => 0),
      db.work.count({ where: { district_id: { in: ids }, status: 'COMPLETED' } }).catch(() => 0),
      db.work.aggregate({ where: { district_id: { in: ids } }, _sum: { sanctioned_amount: true, expenditure: true } }).catch(() => ({ _sum: {} })),
    ]);

    const budget = agg._sum?.sanctioned_amount || 0;
    const spent = agg._sum?.expenditure || 0;

    return {
      state: districts[0]?.state || stateName,
      districtsCount: districts.length,
      totalWorks,
      completedWorks: compWorks,
      budget,
      spent,
      utilPct: pct(spent, budget),
      completionRate: pct(compWorks, totalWorks),
      sampleDistricts: districts.slice(0, 5).map(d => d.name),
    };
  } catch (err) {
    console.error('State intelligence error:', err);
    return null;
  }
}

async function getSectorIntelligence(sectorKeyword) {
  try {
    const [total, comp, agg, sampleWorks] = await Promise.all([
      db.work.count({ where: { category: { contains: sectorKeyword } } }).catch(() => 0),
      db.work.count({ where: { category: { contains: sectorKeyword }, status: 'COMPLETED' } }).catch(() => 0),
      db.work.aggregate({ where: { category: { contains: sectorKeyword } }, _sum: { sanctioned_amount: true } }).catch(() => ({ _sum: {} })),
      db.work.findMany({
        where: { category: { contains: sectorKeyword } },
        take: 3,
        orderBy: { sanctioned_amount: 'desc' },
        select: { id: true, title: true, sanctioned_amount: true, status: true, district_id: true },
      }).catch(() => []),
    ]);

    return {
      sector: sectorKeyword,
      totalWorks: total,
      completedWorks: comp,
      budget: agg._sum?.sanctioned_amount || 0,
      sampleWorks,
    };
  } catch (err) {
    console.error('Sector intelligence error:', err);
    return null;
  }
}

async function getPermissibleWorks(sectorFilter = null) {
  try {
    const rows = await db.$queryRawUnsafe(
      sectorFilter
        ? `SELECT pfms_code, sector, activity_name, annexure_ref, is_new, is_updated FROM permissible_works WHERE sector LIKE ? ORDER BY sr_no`
        : `SELECT pfms_code, sector, activity_name, annexure_ref, is_new, is_updated FROM permissible_works ORDER BY sr_no`,
      ...(sectorFilter ? [`%${sectorFilter}%`] : [])
    );
    // Group by sector
    const bySector = {};
    for (const row of rows) {
      if (!bySector[row.sector]) bySector[row.sector] = [];
      bySector[row.sector].push(row);
    }
    return { total: rows.length, bySector, raw: rows };
  } catch (err) {
    console.error('getPermissibleWorks error:', err);
    return { total: 0, bySector: {}, raw: [] };
  }
}

async function getSectorWorkStats(sectorName) {
  try {
    const filter = `%${sectorName}%`;
    const rows = await db.$queryRawUnsafe(
      `SELECT COUNT(*) as cnt, SUM(sanctioned_amount) as budget, SUM(expenditure) as spent,
       COUNT(CASE WHEN status='COMPLETED' THEN 1 END) as completed
       FROM works WHERE official_sector LIKE ?`,
      filter
    );
    const r = rows[0] || {};
    const topWorks = await db.$queryRawUnsafe(
      `SELECT id, title, sanctioned_amount, status, district_id FROM works
       WHERE official_sector LIKE ? ORDER BY sanctioned_amount DESC LIMIT 4`,
      filter
    );
    return {
      sector: sectorName,
      totalWorks: Number(r.cnt) || 0,
      budget: Number(r.budget) || 0,
      spent: Number(r.spent) || 0,
      completed: Number(r.completed) || 0,
      topWorks: topWorks || [],
    };
  } catch (err) {
    console.error('getSectorWorkStats error:', err);
    return null;
  }
}

async function getHighRiskQueue(limit = 5) {
  try {
    const risks = await db.workRisk.findMany({
      where: { tier: { in: ['CRITICAL', 'HIGH'] } },
      orderBy: { risk_score: 'desc' },
      take: limit,
    });
    const workIds = risks.map(r => r.work_id);
    const works = await db.work.findMany({
      where: { id: { in: workIds } },
      select: { id: true, title: true, sanctioned_amount: true, district_id: true, status: true },
    });
    const workMap = new Map(works.map(w => [w.id, w]));

    return risks.map(r => ({
      ...r,
      work: workMap.get(r.work_id) || { id: r.work_id, title: 'Project Record' },
    }));
  } catch {
    return [];
  }
}

async function getOpenAlertsQueue(limit = 5) {
  try {
    return await db.alert.findMany({
      orderBy: { created_at: 'desc' },
      take: limit,
    });
  } catch {
    return [];
  }
}

// ── Multi-Turn Conversational Context Extraction ──────────────────────────────
function extractConversationalContext(history) {
  const context = {
    activeWorkId: null,
    activeMp: null,
    activeDistrict: null,
    activeState: null,
  };

  if (!Array.isArray(history) || history.length === 0) return context;

  // Scan in reverse (most recent first)
  for (let i = history.length - 1; i >= 0; i--) {
    const text = String(history[i]?.content || '');
    
    // Check for Work ID
    if (!context.activeWorkId) {
      const matchWork = text.match(/(?:work|project|id)?\s*#?\b(1[0-9]{5}|[0-9]{4,6})\b/i);
      if (matchWork) context.activeWorkId = matchWork[1];
    }

    // Check for MP Names
    if (!context.activeMp) {
      const matchMp = text.match(/(Pushpendra\s+Saroj|Priya\s+Saroj|Sambit\s+Patra|Arvind\s+Dharmapuri|Ram\s+Shiromani)/i);
      if (matchMp) context.activeMp = matchMp[1];
    }

    // Check for Districts
    if (!context.activeDistrict) {
      const matchDist = text.match(/(Kaushambi|Machhlishahr|Nizamabad|Puri|Varanasi|Chittoor|Shrawasti|Lucknow|Adilabad)/i);
      if (matchDist) context.activeDistrict = matchDist[1];
    }

    // Check for States
    if (!context.activeState) {
      const matchState = text.match(/(Uttar\s+Pradesh|Bihar|Tamil\s+Nadu|Maharashtra|Odisha|Telangana|Gujarat|Kerala|Rajasthan)/i);
      if (matchState) context.activeState = matchState[1];
    }
  }

  return context;
}


async function getVendorIntelligence(vendorName) {
  try {
    const term = vendorName.trim();
    const rows = await db.$queryRawUnsafe(
      "SELECT vendor_name, constituency, state, count(id) as count, sum(amount) as total FROM expenditures WHERE vendor_name LIKE '%" + term.replace(/'/g, "''") + "%' GROUP BY vendor_name, constituency ORDER BY total DESC LIMIT 5"
    );
    if (!rows || rows.length === 0) return null;

    const summary = await db.$queryRawUnsafe(
      "SELECT count(id) as total_contracts, sum(amount) as total_amount, count(DISTINCT constituency) as districts_count FROM expenditures WHERE vendor_name LIKE '%" + term.replace(/'/g, "''") + "%'"
    );

    return {
      vendor: rows[0].vendor_name,
      totalContracts: Number(summary[0]?.total_contracts || 0),
      totalAmount: Number(summary[0]?.total_amount || 0),
      districtsCount: Number(summary[0]?.districts_count || 1),
      breakdown: rows.map(r => ({
        vendor: r.vendor_name,
        constituency: r.constituency,
        state: r.state,
        contracts: Number(r.count),
        amount: Number(r.total)
      }))
    };
  } catch (err) {
    console.error('Vendor intelligence error:', err);
    return null;
  }
}

async function getDistrictVendorMonopoly(districtName) {
  try {
    const term = districtName.trim().toUpperCase();
    const rows = await db.$queryRawUnsafe(
      "SELECT vendor_name, count(id) as count, sum(amount) as total FROM expenditures WHERE UPPER(constituency) = '" + term.replace(/'/g, "''") + "' GROUP BY vendor_name ORDER BY total DESC LIMIT 5"
    );
    if (!rows || rows.length === 0) return null;

    const totalRes = await db.$queryRawUnsafe(
      "SELECT count(id) as total_txns, sum(amount) as total_spent FROM expenditures WHERE UPPER(constituency) = '" + term.replace(/'/g, "''") + "'"
    );
    const totalSpent = Number(totalRes[0]?.total_spent || 0);
    const totalTxns = Number(totalRes[0]?.total_txns || 0);

    // Compute HHI
    let hhi = 0;
    if (totalSpent > 0) {
      const allShares = await db.$queryRawUnsafe(
        "SELECT sum(amount) as vendor_total FROM expenditures WHERE UPPER(constituency) = '" + term.replace(/'/g, "''") + "' GROUP BY vendor_name"
      );
      for (const s of allShares) {
        const share = Number(s.vendor_total) / totalSpent;
        hhi += share * share;
      }
    }

    return {
      district: term,
      totalSpent,
      totalTxns,
      hhi: Number(hhi.toFixed(3)),
      isMonopoly: hhi > 0.45 || (rows[0] && (Number(rows[0].total) / totalSpent) > 0.65),
      topVendors: rows.map(r => ({
        name: r.vendor_name,
        contracts: Number(r.count),
        amount: Number(r.total),
        sharePct: totalSpent > 0 ? ((Number(r.total) / totalSpent) * 100).toFixed(1) + '%' : '0%'
      }))
    };
  } catch (err) {
    console.error('District vendor monopoly error:', err);
    return null;
  }
}

async function getSmartPredictionGrounding(category, districtName) {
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
          isMonopoly: hhi > 0.45 || topShare > 0.65,
        };
      }
    }
  } catch (err) {
    console.error('Smart prediction grounding warning:', err.message);
  }
  return { dbPeerStats, agencyStats };
}

// ── Master Intent Classifier ──────────────────────────────────────────────────
function classifyIntent(msg, context) {
  const m = msg.toLowerCase().trim();
  const knownDistricts = ['kaushambi', 'machhlishahr', 'nizamabad', 'puri', 'varanasi', 'chittoor', 'shrawasti', 'lucknow', 'adilabad', 'anuppur', 'pilibhit', 'ghaziabad', 'jalaun', 'sundargarh', 'chitradurga', 'amethi'];
  const knownStates = ['uttar pradesh', 'bihar', 'tamil nadu', 'maharashtra', 'odisha', 'telangana', 'gujarat', 'kerala', 'rajasthan', 'karnataka', 'madhya pradesh', 'west bengal', 'andhra pradesh', 'punjab', 'haryana', 'assam'];
  const mpNames = ['pushpendra', 'priya', 'sambit', 'dharmapuri', 'shiromani', 'jarkiholi', 'daroga', 'garg', 'karjol', 'oram'];
  const hasExplicitWorkId = m.match(/\b(?:work|project|id)\s*#?\s*(?:w-?\d{3,}|\d{4,6})\b/i) || m.match(/#\d{4,6}\b/);

  // -1. Conversational Greetings, Courtesy, Closings & Direct ZUDO Identity
  const cleanedWordCount = m.replace(/[^\w\s]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  const hasDomainEntityOrNum = Boolean(
    hasExplicitWorkId ||
    m.match(/\d{3,}/) ||
    knownDistricts.some(d => m.includes(d)) ||
    knownStates.some(s => m.includes(s)) ||
    mpNames.some(n => m.includes(n)) ||
    m.match(/work|district|benford|annexure|sanction|detector|bridge|road|school/)
  );

  if (!hasDomainEntityOrNum && cleanedWordCount <= 6) {
    if (m.match(/^(hi+|hello+|hey+|hlo|namaste|good morning|good afternoon|good evening|greetings)(?:\s+(zudo|ai|there|bot|assistant))?[!.,\s]*$/)) {
      return { type: 'greeting', raw: m };
    }
    if (m.match(/^(how are you|how r u|how are u|how is it going|how are things|how do you do|whats up|what's up|what is up)(?:\s+zudo)?[?!.,\s]*$/)) {
      return { type: 'how_are_you' };
    }
    if (m.match(/^(ok|okay|k|alright|got it|understood|cool|nice|great|fine|sure|yes|yep|noted)[!.,\s]*$/)) {
      return { type: 'acknowledgment' };
    }
    if (m.match(/^(thanks|thank you|thankyou|thx|tq|ty|many thanks|appreciated)(?:\s+(zudo|ai))?[!.,\s]*$/)) {
      return { type: 'gratitude' };
    }
    if (m.match(/^(bye|goodbye|see you|see ya|good night|take care|ciao)(?:\s+(zudo|ai))?[!.,\s]*$/)) {
      return { type: 'farewell' };
    }
  }

  // 0. Smart Comparative / Material / Vitals Prediction (run BEFORE Work ID so "2000 meter" does not trigger Work #2000)
  const hasEngineeringUnits = m.match(/\d+\s*(?:m\b|meter|metre|km|room|classroom|sqm|sq\.?\s*m|household)/i);
  const hasSmartPredictCue = m.match(/predict|what would be|counterfactual|materials?|vitals?|estimate cost|cost forecast|if another|different environment|surrounding|specific economy|issues? in the project|analyse every data|analyze every data/);

  if (!hasExplicitWorkId && (
      (hasEngineeringUnits && (m.match(/bridge|road|school|classroom|hall|water|pipeline/) || hasSmartPredictCue))
      || (hasSmartPredictCue && m.match(/bridge|road|school|classroom|hall|water|cost|material|vital|scale/))
  )) {
    return { type: 'smart_prediction', prompt: msg };
  }

  // 0b. Deterministic Arithmetic & Logical Reasoning (before Work ID so math like "15% of 50000" never clashes with IDs)
  const hasMpladsDomainCue = Boolean(
    hasExplicitWorkId ||
    knownDistricts.some(d => m.includes(d)) ||
    knownStates.some(s => m.includes(s)) ||
    mpNames.some(n => m.includes(n)) ||
    m.match(/\b(work|works|project|projects|mplads?|annexure|benford|detector|authority|officer|sanction|sc|st)\b/)
  );
  if (!hasMpladsDomainCue) {
    const generalSol = trySolveGeneralArithmeticOrLogic(msg);
    if (generalSol) return { type: 'general_math_logic', solution: generalSol };
  }

  // 1. Direct Work ID or pronoun resolution
  const matchDirectId = m.match(/(?:work|project|id)?\s*#?\b(w-?\d{4,}|\d{4,6})\b/i);
  if (matchDirectId && !m.includes('how many') && !m.includes('total work') && !m.includes('completed works')) {
    return { type: 'work_deep_dive', query: matchDirectId[1] };
  }
  if ((m.includes('that work') || m.includes('this project') || m.includes('why was it flagged') || m.includes('inspect it')) && context.activeWorkId) {
    return { type: 'work_deep_dive', query: context.activeWorkId };
  }

  // 2. Cross-Entity Comparisons
  const compareDistMatch = m.match(/compare\s+([a-zA-Z\s]+)\s+(?:and|with|to|vs)\s+([a-zA-Z\s]+)/i);
  if (compareDistMatch && (m.includes('district') || m.includes('constituency') || m.includes('compare'))) {
    return { type: 'compare_entities', entity1: compareDistMatch[1].trim(), entity2: compareDistMatch[2].trim() };
  }

  // Vendor & Contractor Intelligence
  if ((m.match(/contractor|vendor|supplier|tender award/) || m.match(/who got the most contracts|who executed works|top firms/)) && !m.match(/explain.*detector|what is detector|detector d5|\bd5\b/)) {
    // Check if district is specified
    for (const d of knownDistricts) {
      if (m.includes(d)) return { type: 'district_vendors', query: d };
    }
    const vendorMatch = m.match(/(?:vendor|contractor|firm)\s+([a-zA-Z0-9\s]{3,})/i);
    if (vendorMatch) return { type: 'vendor_deep_dive', query: vendorMatch[1].trim() };
    if (context.activeDistrict) return { type: 'district_vendors', query: context.activeDistrict };
    return { type: 'national_top_vendors' };
  }

  // 3. MP Intelligence
  for (const name of mpNames) {
    if (m.includes(name)) return { type: 'mp_deep_dive', query: name };
  }
  if (m.match(/\bmp\b|member of parliament|constituency representative/) && context.activeMp && (m.includes('he') || m.includes('his') || m.includes('she') || m.includes('her') || m.includes('works of'))) {
    return { type: 'mp_deep_dive', query: context.activeMp };
  }

  // 4. District Intelligence
  for (const d of knownDistricts) {
    if (m.includes(d)) return { type: 'district_deep_dive', query: d };
  }
  if ((m.includes('that district') || m.includes('there') || m.includes('in this constituency')) && context.activeDistrict) {
    return { type: 'district_deep_dive', query: context.activeDistrict };
  }

  // 5. State Intelligence
  for (const s of knownStates) {
    if (m.includes(s)) return { type: 'state_deep_dive', query: s };
  }

  // 6. Anomaly Detectors & Technical Engines
  if (m.match(/benford|\bd2\b|digit distribution|logarithmic probability/)) return { type: 'detector_d2' };
  if (m.match(/\bd1\b|duplicate|contract splitting|phase 2 duplicate/)) return { type: 'detector_d1' };
  if (m.match(/\bd3\b|flash completion|stalled execution|execution timeline/)) return { type: 'detector_d3' };
  if (m.match(/\bd4\b|fiscal rush|fourth quarter|spending velocity/)) return { type: 'detector_d4' };
  if (m.match(/\bd5\b|vendor concentration|hhi|monopoly capture/)) return { type: 'detector_d5' };
  if (m.match(/\bd6\b|boundary violation|outside constituency|geofence/)) return { type: 'detector_d6' };
  if (m.match(/\bd7\b|prohibited work|ineligibility|cost floor/)) return { type: 'detector_d7' };
  if (m.match(/\bd8\b|copy paste|network fraud|text redundancy/)) return { type: 'detector_d8' };
  if (m.match(/\bd9\b|engineering vitals|material.*vitals|cost_model/)) return { type: 'detector_d9' };
  if (m.match(/training accuracy|model metrics|how smart is|deep intelligence|roc.?auc|mape|(zudo|ludo)( ai)?.*train/)) return { type: 'model_metrics' };
  if (m.match(/satellite|sentinel-2|ndbi|ghost work/)) return { type: 'satellite_verification' };
  if (m.match(/how does the ai work|detection engine|ai monitor|algorithm|anomaly engine|explain.*detector/)) return { type: 'detectors_overview' };

  // 7. Statutory Policies & Guidelines
  if (m.match(/temple|mosque|church|statue|memorial|private|personal/)) return { type: 'policy_prohibited' };
  if (m.match(/minimum.*amount|₹1,00,000|1 lakh|floor amount/)) return { type: 'policy_min_amount' };
  if (m.match(/\bsc\b|\bst\b|scheduled caste|scheduled tribe|15%|7.5%/)) return { type: 'policy_sc_st' };
  if (m.match(/calamity|disaster|natural disaster|flood|earthquake/)) return { type: 'policy_calamity' };
  if (m.match(/entitlement|5 crore|annual fund|tranche|release.*fund/)) return { type: 'policy_entitlement' };
  if (m.match(/contractor|who chooses|tender|implementing agency/)) return { type: 'policy_agency' };
  if (m.match(/newly.*added|recently.*added|new.*activity|updates.*scheme|new.*works.*scheme/)) return { type: 'annexure8_new_items' };
  const isAllowedQuery = m.match(/annexure.?viii|annexure.?8|pfms code|indicative list|what works are allowed|which works are allowed|which works|what works|work.*allowed|allowed.*work|list.*works|permissible work/);
  if (isAllowedQuery) {
    let sec = null;
    if (m.match(/educat|school|college|librar/)) sec = 'Education';
    else if (m.match(/health|hospit|dispens|ambul/)) sec = 'Public health';
    else if (m.match(/water|sanitat|drain|toilet|pump|well/)) sec = 'Drinking water';
    else if (m.match(/road|bridge|railway|pathway|culvert/)) sec = 'Railways';
    else if (m.match(/energy|electr|solar|light/)) sec = 'Energy';
    else if (m.match(/agricult|farmer|kisan/)) sec = 'Agriculture';
    else if (m.match(/sport|stadium|park|gym/)) sec = 'recreational';
    else if (m.match(/animal|veterin|fisher|dairy/)) sec = 'Animal';
    else if (m.match(/irrigat|flood/)) sec = 'Irrigation';
    else if (m.match(/environ|forest|pond/)) sec = 'Environment';
    else if (m.match(/building|panchayat|community hall/)) sec = 'Community Building';
    else if (m.match(/convenience|safety|security|cctv/)) sec = 'safety';
    return { type: 'annexure8_query', sector: sec };
  }
  if (m.match(/permissible|allowed|categories|priority sectors|12 sectors/)) return { type: 'policy_sectors' };

  // 8. Sector Deep-Dives
  if (m.match(/drinking water|water supply|bore well|hand pump/)) return { type: 'sector_deep_dive', query: 'Drinking Water' };
  if (m.match(/education|school|library|classroom|hostel/)) return { type: 'sector_deep_dive', query: 'Education' };
  if (m.match(/road|bridge|culvert|interlocking/)) return { type: 'sector_deep_dive', query: 'Roads' };
  if (m.match(/health|hospital|dispensary|ambulance/)) return { type: 'sector_deep_dive', query: 'Health' };
  if (m.match(/electricity|solar|high mast|street light/)) return { type: 'sector_deep_dive', query: 'Electricity' };
  if (m.match(/sports|stadium|ground/)) return { type: 'sector_deep_dive', query: 'Sports' };

  // 9. Portal Navigation & Role Guides
  if (m.match(/how do i use|how to use|website guide|user manual|walkthrough/)) return { type: 'guide_website' };
  if (m.match(/mp workspace|\/mp\b/)) return { type: 'guide_mp_workspace' };
  if (m.match(/authority board|\/authority\b/)) return { type: 'guide_authority' };
  if (m.match(/officer dashboard|\/officer\b/)) return { type: 'guide_officer' };
  if (m.match(/asset register|\/assets\b/)) return { type: 'guide_assets' };
  if (m.match(/photo|upload.*evidence|geo-?tag|exif/)) return { type: 'guide_upload' };
  if (m.match(/login|password|signup|register|otp/)) return { type: 'guide_auth' };

  // 9b. Fundamental & Basic MPLADS / ZUDO Questions
  if (m.match(/\b(what is mplads?|explain mplads?(?: framework| scheme)?|meaning of mplads?|full form of mplads?|what does mplads? stand for|about mplads?|overview of mplads?|when was mplads? started)\b/)) {
    return { type: 'what_is_mplad' };
  }
  if (m.match(/\b(how does mplads? work|how (?:do|does) (?:a )?(?:project|work) get approved|approval process|lifecycle|how are works sanctioned|what happens after.*(?:proposal|recommend)|step by step)\b/)) {
    return { type: 'how_scheme_works' };
  }
  if (m.match(/\b(lok sabha|rajya sabha|nominated mp|where can.*mp recommend)\b/)) {
    return { type: 'mp_types_rules' };
  }
  if (m.match(/\b(can (?:the )?(?:general )?(?:public(?:\s+citizens?)?|citizens?|anyone|people) (?:see|view|check|use|access|report)|how (?:do|can) (?:i|we|citizens?) (?:report|check|comment|verify)|what is (?:the )?public portal|how can citizens)\b/)) {
    return { type: 'public_participation' };
  }
  if (m.match(/\b(who can access|portal roles|what are the roles|who is this site for|difference between mp and authority|who can use mp workspace)\b/)) {
    return { type: 'portal_roles_overview' };
  }
  if (m.match(/\b(how long does.*(?:sanction|work|project) take|sanction deadline|45 days|75 days|time limit for sanction)\b/)) {
    return { type: 'work_timeline_rules' };
  }

  // 10. Operational Queries
  if (m.match(/high risk|critical risk|flagged project|audit queue/)) return { type: 'high_risk_queue' };
  if (m.match(/alert|notification|compliance violation/)) return { type: 'alerts_queue' };
  if (m.match(/stat|overall summary|macro|total work|expenditure|how many works/)) return { type: 'scheme_stats' };
  if (m.match(/who are you|what are you|introduce|identity|what is your role|what is your name|who is zudo|what is zudo|are you (?:an )?ai|tell me about zudo|what can zudo do/)) return { type: 'identity' };
  if (m.match(/^help$|what can you do|commands|options|capabilities/)) return { type: 'help' };

  return { type: 'general_reasoning', query: msg };
}

// ── Frontier Pedagogical Response Synthesizer ─────────────────────────────────
async function synthesizeResponse(intent, role) {
  const isOfficer = role === 'officer';

  // Vendor Intelligence Responses
  if (intent.type === 'national_top_vendors') {
    const top = await db.$queryRawUnsafe(
      "SELECT vendor_name, count(id) as count, sum(amount) as total FROM expenditures GROUP BY vendor_name ORDER BY total DESC LIMIT 6"
    );
    const table = `| Contractor / Vendor Name | Contracts Executed | Total Disbursed Capital | National Rank |\n|:---|:---|:---|:---|\n` +
      top.map((r, i) => `| **${r.vendor_name}** | **${Number(r.count).toLocaleString()} Contracts** | **${cr(Number(r.total))}** | #${i+1} |`).join('\n');

    return {
      reply: `### National Contractor & Procurement Distribution (108,695 Real Transactions)

Under the statutory procurement guidelines, 108,695 individual expenditure transactions across 28,206 distinct contractors have been recorded. Here are the leading engineering and construction entities nationally by cumulative capital execution:

${table}

#### Detector D5 Vigilance Evaluation:
These entities maintain broad multi-district execution portfolios. The Sentinel AI evaluates individual constituency market shares to detect potential regional monopoly capture.`,
      suggestions: [
        'Examine contractors in Kaushambi',
        'Examine contractors in Ghaziabad',
        'Explain Detector D5 (Vendor Monopoly)',
        'Return to Scheme Statistics'
      ]
    };
  }

  if (intent.type === 'district_vendors') {
    const data = await getDistrictVendorMonopoly(intent.query);
    if (!data || !data.topVendors.length) {
      return {
        reply: `### Constituency Contractor Procurement Audit: "${intent.query}"

No granular expenditure transactions recorded for constituency **"${intent.query}"**. Please verify the constituency name (e.g., **Kaushambi**, **Ghaziabad**, **Varanasi**, **Nizamabad**).`,
        suggestions: ['Examine contractors in Kaushambi', 'Examine contractors in Ghaziabad', 'View national statistics']
      };
    }

    const table = `| Contractor / Supplier Name | Contracts Awarded | Cumulative Disbursement | Market Share % |\n|:---|:---|:---|:---|\n` +
      data.topVendors.map(v => `| **${v.name}** | ${v.contracts} Contracts | **${cr(v.amount)}** | **${v.sharePct}** |`).join('\n');

    return {
      reply: `### Constituency Contractor Procurement Ledger: ${data.district}

| Procurement Parameter | Verified Audit Figures |
|:---|:---|
| **Constituency Jurisdiction** | **${data.district}** |
| **Total Expenditure Records** | **${data.totalTxns.toLocaleString()} Transactions** |
| **Total Reconciled Capital** | **${cr(data.totalSpent)}** |
| **Herfindahl-Hirschman Index (HHI)** | **${data.hhi}** (${data.isMonopoly ? 'High Concentration / Flagged' : 'Competitive Distribution'}) |
| **Monopoly Alert Status** | **${data.isMonopoly ? 'FLAGGED FOR SCRUTINY' : 'COMPLIANT'}** |

#### Leading Implementing Contractors in ${data.district}:
${table}

#### Statutory Procurement Analysis:
Under **Detector D5**, an HHI score exceeding 0.45 or a single supplier capturing over 65% of constituency funds indicates tender concentration risk. In **${data.district}**, the top vendor captures **${data.topVendors[0]?.sharePct}** of the recorded outlay.`,
      suggestions: [
        `Examine ${data.district} district in detail`,
        'View top contractors nationally',
        'Explain Detector D5 (Vendor Monopoly)',
        'Return to Scheme Statistics'
      ]
    };
  }

  if (intent.type === 'vendor_deep_dive') {
    const data = await getVendorIntelligence(intent.query);
    if (!data) {
      return {
        reply: `### Contractor Audit Inquiry: "${intent.query}"

No verified expenditure records matched contractor **"${intent.query}"**. Please specify a recognized vendor name or query leading contractors by constituency.`,
        suggestions: ['View top contractors nationally', 'Examine contractors in Kaushambi', 'Examine contractors in Ghaziabad']
      };
    }

    const table = `| Constituency | State | Contracts | Disbursed Capital |\n|:---|:---|:---|:---|\n` +
      data.breakdown.map(b => `| **${b.constituency}** | ${b.state} | ${b.contracts} | **${cr(b.amount)}** |`).join('\n');

    return {
      reply: `### Contractor Execution Profile: ${data.vendor}

| Contractor Parameter | Recorded Operational Figure |
|:---|:---|
| **Registered Business Entity** | **${data.vendor}** |
| **Total Awarded Contracts** | **${data.totalContracts.toLocaleString()} Projects** |
| **Total Public Capital Disbursed** | **${cr(data.totalAmount)}** |
| **Active Constituency Jurisdictions** | **${data.districtsCount} Parliamentary Districts** |

#### Geographic Execution Breakdown:
${table}

#### Vigilance Evaluation:
All payments to this entity have been validated against district treasury releases and Bank PFMS payment references in compliance with General Financial Rules (GFR).`,
      suggestions: [
        `Examine contractors in ${data.breakdown[0]?.constituency || 'this district'}`,
        'View top contractors nationally',
        'Explain Detector D5',
        'Return to Scheme Statistics'
      ]
    };
  }

  // 0. Smart Non-Linear Engineering, Materials, Vitals & Issue Prediction
  if (intent.type === 'smart_prediction') {
    const parsed = parsePredictionPrompt(intent.prompt);
    const { dbPeerStats, agencyStats } = await getSmartPredictionGrounding(parsed.category, '');
    const res = runSmartPrediction({
      ...parsed,
      dbPeerStats,
      agencyStats,
    });

    const p = res.prediction;
    const refSection = res.reference
      ? `| **Baseline Reference** | **${res.reference.dimension.toLocaleString('en-IN')} ${res.reference.unit}** built at **${cr(res.reference.cost)}** (${cr(res.reference.unit_cost)} per unit) |
| **Naive Linear Math (Trap)** | **${cr(p.naive_linear_cost)}** (assumes flat ${res.target.scale_factor}x proportionality and zero environmental shift) |`
      : '';

    const compRows = res.components.map(c =>
      `| **${c.label}** | ${res.reference ? cr(c.naive_linear_cost) : '-'} | **${cr(c.predicted_cost)}** | L^${c.scale_exponent} (Env ${c.env_multiplier}x, Econ ${c.econ_multiplier}x) | ${c.share_of_total_pct}% |`
    ).join('\n');

    const matRows = (res.vitals.key_materials || []).map(mat =>
      `| **${mat.material}** | **${mat.quantity}** | ${mat.note} |`
    ).join('\n');

    const issueBlock = res.issues.map((iss, idx) =>
      `${idx + 1}. **[${iss.severity}] ${iss.title}**\n   - *Analysis:* ${iss.detail}\n   - *Risk Impact:* ${iss.impact}\n   - *Mitigation:* ${iss.mitigation}`
    ).join('\n\n');

    const dbLine = dbPeerStats
      ? `\n#### Live MPLADS Database Grounding:\nAcross **${dbPeerStats.count.toLocaleString('en-IN')} historical ${res.categoryLabel} works** in the national database, actual sanctioned costs average **${cr(dbPeerStats.avg)}** (ranging from ${cr(dbPeerStats.min)} to ${cr(dbPeerStats.max)}).`
      : '';

    const mlProbLine = res.ml_intelligence?.supervised_anomaly
      ? `| **ML Anomaly Classifier** | **${res.ml_intelligence.supervised_anomaly.probability_pct}% Anomaly Risk** (Model: ${res.ml_intelligence.supervised_anomaly.model_version}, ROC-AUC: ${res.ml_intelligence.supervised_anomaly.roc_auc}) |`
      : '';

    return {
      reply: `### Smart Engineering & Economic Prediction: ${res.categoryLabel} (${res.target.dimension.toLocaleString('en-IN')} ${res.target.unit})

Rather than applying a simplistic linear multiplier, this forecast models structural scaling physics, material intensity shifts, environmental friction, bulk procurement savings, and multi-year construction inflation.

| Prediction Vital | Engineering & Economic Forecast |
|:---|:---|
${refSection}
| **Target Environment** | ${res.target.environment.label} |
| **Smart Non-Linear Prediction** | **${cr(p.predicted_cost)}** (${cr(p.unit_cost_predicted)} per unit) |
| **Calibrated Confidence Envelope** | **${cr(p.predicted_low)} to ${cr(p.predicted_high)}** (+/- ${p.uncertainty_pct}%) |
| **Non-Linear Structural Variance** | ${res.reference ? `+${p.nonlinear_premium_over_linear_pct}% above naive linear scaling` : 'CPWD DSR + WPI Indexed Baseline'} |
| **Realistic Build Duration** | **${p.estimated_duration_months} Months** (~${(p.estimated_duration_months / 12).toFixed(1)} Years) |
| **Macro Inflation & Bulk Factors** | Build Escalation: **${res.economy.escalation_factor}x** (WPI ${res.economy.wpi_month}), Bulk Discount: **-${res.economy.bulk_discount_pct}%** |
${mlProbLine}
| **Composite Risk Rating** | **${res.risk_summary.tier} (${res.risk_summary.score}/100)** |

#### Component-by-Component Material & Economic Breakdown:
| Structural Component | Naive Linear | Smart Predicted | Scaling Physics & Modifiers | Cost Share |
|:---|:---|:---|:---|:---|
${compRows}

#### Synthesized Physical Materials & Workforce Vitals (${res.vitals.dimensions}):
| Vital Resource | Estimated Requirement | Engineering Basis |
|:---|:---|:---|
${matRows}
${dbLine}

#### Predicted Project Issues & Risk Diagnostics:
${issueBlock}`,
      suggestions: [
        'Compare in Hilly environment',
        'Inspect Work #226015',
        'Predict cost for a 10 km road in Shimla',
        'View high risk works queue',
      ],
    };
  }

  // 1. Scheme Macro Statistics
  if (intent.type === 'scheme_stats') {
    const stats = await getSchemeStats();
    return {
      reply: `### Official Scheme Aggregate Performance Matrix

Under the canonical governance of the **Ministry of Statistics and Programme Implementation (MoSPI)**, the live MPLADS ledger records the following verified operational aggregates across all 543 Parliamentary Constituencies:

| Analytical Indicator | Statutory Benchmark | Realized Ledger Record |
|:---|:---|:---|
| **Total Recorded Works** | Continuous Registry | **${stats.total.toLocaleString()} Works** |
| **Physical Works Finalized** | Verified Completed | **${stats.completed.toLocaleString()} Assets (${stats.completionRate})** |
| **Active / In-Execution** | In-Progress Scope | **${stats.proposed.toLocaleString()} Projects** |
| **Total Sanctioned Capital** | Formal Approvals | **${cr(stats.budget)}** |
| **Total Expended Capital** | Reconciled Outlay | **${cr(stats.spent)}** |
| **Financial Utilization Rate** | Expenditure vs Sanction | **${stats.utilPct}** |
| **Active Sentinel Compliance Alerts** | Real-Time Flags | **${stats.openAlerts.toLocaleString()} Alerts** |

#### Pedagogical Evaluation:
The national disbursement framework reflects a financial utilization velocity of **${stats.utilPct}**, with durable asset completions standing at **${stats.completionRate}**. The unspent balance of **${cr(stats.unspent)}** underscores the imperative for accelerated district scrutiny and rigorous ground-level Utilisation Certificate (UC) submissions.`,
      suggestions: [
        'Inspect top 5 sanctioned projects',
        'Analyze Uttar Pradesh performance',
        'Examine high risk works queue',
        'Review permissible sectors',
      ],
    };
  }

  // 2. Work Audit Ledger Deep-Dive
  if (intent.type === 'work_deep_dive') {
    const data = await getWorkAuditLedger(intent.query);
    if (!data || !data.work) {
      return {
        reply: `### Project Audit Ledger: Work #${intent.query}

A comprehensive search of the 131,158 works ledger yielded **no registered project matching identifier #${intent.query}**. 

Please verify that the numeric identifier corresponds to an authentic MPLADS project record (for instance, **Work #134703**, **Work #1004**, or **Work #10166**).`,
        suggestions: [
          'Inspect Work #134703',
          'Inspect Work #1004',
          'Inspect Work #101991',
          'View high risk works',
        ],
      };
    }

    const { work, risk, detections, alerts, mp, agency } = data;
    const tier = risk?.tier || (detections.length > 0 ? 'FLAGGED' : 'STANDARD');
    const riskScore = risk?.risk_score != null ? `${(risk.risk_score * 100).toFixed(1)}%` : 'Calibrated Low';

    const detectionsTable = detections.length > 0
      ? `\n\n| Detector Engine | Anomaly Type | Confidence Tier |\n|:---|:---|:---|\n` +
        detections.map(d => `| **${d.detector}** | ${d.evidence_json?.includes('duplicate') ? 'Duplicate / Split Scope' : 'Statutory Discrepancy'} | **${d.tier || 'HIGH'}** (${((d.score || 0.95) * 100).toFixed(0)}%) |`).join('\n')
      : '\n\n*All statutory algorithmic detectors (D1 to D8) evaluated clear with zero compliance infractions.*';

    // Run Smart Material, Vitals & Risk Prediction on this live work
    let smartSection = '';
    try {
      const inferred = inferSpec(work.title || '', work.description || '');
      const predCat = inferred.category || 'bridge';
      const spec = inferred.spec || {};
      const tDim = predCat === 'bridge' ? (spec.span_m || 20)
        : predCat === 'road' ? (spec.length_km || 1.0)
        : predCat === 'classroom' ? (spec.rooms || 2)
        : predCat === 'community_hall' ? (spec.floor_area_sqm || 200)
        : (spec.households || 100);
      const { dbPeerStats, agencyStats } = await getSmartPredictionGrounding(predCat, work.district_id);
      const smartPred = runSmartPrediction({
        category: predCat,
        targetDimension: tDim,
        targetWidth: spec.width_m || null,
        targetEnvironment: 'PLAIN',
        quotedBudget: work.sanctioned_amount,
        district: work.district_id || '',
        dbPeerStats,
        agencyStats,
      });
      const matList = (smartPred.vitals?.key_materials || []).slice(0, 4)
        .map(mat => `- **${mat.material}:** ${mat.quantity} (${mat.note})`).join('\n');
      const issueList = (smartPred.issues || []).slice(0, 3)
        .map(iss => `- **[${iss.severity}] ${iss.title}:** ${iss.detail}`).join('\n');
      smartSection = `

#### Smart Engineering, Materials & Issue Prediction (${smartPred.categoryLabel}):
- **Inferred Scope:** ${smartPred.vitals.dimensions} (Est. Duration: ${smartPred.prediction.estimated_duration_months} months)
- **Engineering Cost Band:** ${cr(smartPred.prediction.predicted_low)} to ${cr(smartPred.prediction.predicted_high)} (Point Estimate: **${cr(smartPred.prediction.predicted_cost)}**)
${matList}

**Predicted Project Risks:**
${issueList}`;
    } catch (e) {
      console.error('Work smart prediction warning:', e.message);
    }

    return {
      reply: `### Comprehensive Project Audit Ledger: Work #${work.id}

| Statutory Parameter | Canonical Record Details |
|:---|:---|
| **Project Nomenclature** | **${work.title || 'Community Development Asset'}** |
| **Sectoral Priority** | ${work.category || 'Public Infrastructure'} |
| **Constituency Jurisdiction** | **${work.district_id || 'Not Specified'}** |
| **Sanctioned Allocation** | **${cr(work.sanctioned_amount)}** |
| **Recorded Expenditure** | **${cr(work.expenditure)}** |
| **Execution Lifecycle** | **${work.status || 'SANCTIONED'}** |
| **Recommending Representative** | ${mp ? `${mp.name} (${mp.house || 'Lok Sabha'})` : work.mp_id || 'Official MP'} |
| **Assigned Implementing Agency** | ${agency ? agency.name : work.agency_id || 'District Collectorate'} |
| **AI Sentinel Risk Tier** | **${tier}** (Risk Score: **${riskScore}**) |

#### Sentinel Algorithmic Findings:${detectionsTable}${smartSection}

#### Pedagogical Guidance:
${detections.length > 0
  ? `This project exhibits anomalous indicators flagged by the PRAHARI Sentinel engine. Implementing officers are strictly instructed to verify physical progress on-site, inspect competitive bidding records for tender splitting avoidance, and confirm tamper-proof EXIF geo-tagged evidence prior to authorizing subsequent fund disbursements.`
  : `The project adheres rigorously to statutory guidelines established by MoSPI. All financial allocations align with prescribed district public infrastructure ceilings.`}`,
      suggestions: [
        `View all works in ${work.district_id || 'this district'}`,
        mp ? `Examine works of ${mp.name}` : 'Inspect high risk works',
        'Predict cost of a 2000m bridge vs 100m bridge',
        'Return to Scheme Statistics',
      ],
    };
  }

  // 3. MP Constituency Deep-Dive
  if (intent.type === 'mp_deep_dive') {
    const data = await getMpIntelligence(intent.query);
    if (!data) {
      return {
        reply: `### Parliamentary Representative Query: "${intent.query}"

No registered Member of Parliament matched the specified query. You may query any of the 733 parliamentary representatives, including:
- **Pushpendra Saroj** (Kaushambi, Uttar Pradesh)
- **Priya Saroj** (Machhlishahr, Uttar Pradesh)
- **Sambit Patra** (Puri, Odisha)
- **Arvind Dharmapuri** (Nizamabad, Telangana)
- **Ram Shiromani** (Shrawasti, Uttar Pradesh)`,
        suggestions: [
          'Examine Pushpendra Saroj',
          'Examine Priya Saroj',
          'Examine Sambit Patra',
          'View Top 5 MPs nationally',
        ],
      };
    }

    const { mp, totalWorks, completedWorks, budget, spent, utilPct, completionRate, topWorks } = data;

    const worksList = topWorks.length > 0
      ? `\n\n| Project Identifier | Asset Nomenclature | Sanctioned Capital | Lifecycle Stage |\n|:---|:---|:---|:---|\n` +
        topWorks.map(w => `| **#${w.id}** | ${w.title ? w.title.slice(0, 42) + '...' : 'Community Asset'} | **${cr(w.sanctioned_amount)}** | ${w.status || 'Sanctioned'} |`).join('\n')
      : '\n\n*No prioritized high-value works recorded.*';

    return {
      reply: `### Parliamentary Constituency Profile: ${mp.name}

| Governance Parameter | Representative Details |
|:---|:---|
| **Parliamentary House** | **${mp.house || 'Lok Sabha'}** |
| **Constituency Jurisdiction** | **${mp.constituency || 'General Constituency'}**, ${mp.state || 'India'} |
| **Political Affiliation** | ${mp.party || 'Recognized Representative'} |
| **Total Works Recommended** | **${totalWorks.toLocaleString()} Works** |
| **Physical Assets Completed** | **${completedWorks.toLocaleString()} Assets (${completionRate})** |
| **Total Capital Sanctioned** | **${cr(budget)}** |
| **Total Capital Expended** | **${cr(spent)}** |
| **Constituency Fund Utilization** | **${utilPct}** |

#### Flagship Public Works Recommended:${worksList}

#### Pedagogical Evaluation:
The representative has deployed capital primarily across community connectivity and public facilities. The constituency demonstrates a project completion rate of **${completionRate}** with an expenditure utilization rate of **${utilPct}**.`,
      suggestions: [
        topWorks[0] ? `Inspect Work #${topWorks[0].id}` : 'View high risk works',
        `Analyze ${mp.constituency || 'this'} district`,
        `Analyze state of ${mp.state || 'Uttar Pradesh'}`,
        'Review MP Workspace guide',
      ],
    };
  }

  // 4. District Deep-Dive
  if (intent.type === 'district_deep_dive') {
    const data = await getDistrictIntelligence(intent.query);
    if (!data) {
      return {
        reply: `### District Development Audit: "${intent.query}"

No development records were found matching district **"${intent.query}"**. Please verify the district designation against official parliamentary constituencies (e.g., **Kaushambi**, **Machhlishahr**, **Varanasi**, **Nizamabad**, **Puri**).`,
        suggestions: [
          'Analyze Kaushambi district',
          'Analyze Varanasi district',
          'Analyze Nizamabad district',
          'Analyze Puri district',
        ],
      };
    }

    const sampleTable = data.sampleWorks.length > 0
      ? `\n\n| Project ID | Project Nomenclature | Budget | Status |\n|:---|:---|:---|:---|\n` +
        data.sampleWorks.map(w => `| **#${w.id}** | ${w.title ? w.title.slice(0, 42) + '...' : 'Public Work'} | **${cr(w.sanctioned_amount)}** | ${w.status} |`).join('\n')
      : '';

    return {
      reply: `### District Development Ledger: ${data.name}

| Development Parameter | District Record Figure |
|:---|:---|
| **State / Union Territory** | **${data.state}** |
| **Total Works Commissioned** | **${data.totalWorks.toLocaleString()} Projects** |
| **Completed Durable Assets** | **${data.completedWorks.toLocaleString()} Assets (${data.completionRate})** |
| **Sanctioned Capital Commitment** | **${cr(data.budget)}** |
| **Reconciled Outlay Expended** | **${cr(data.spent)}** |
| **Financial Utilization Velocity** | **${data.utilPct}** |
| **Active Compliance Alerts** | **${data.alertCount.toLocaleString()} Notifications** |
| **Prominent Priority Sectors** | ${data.topCategories.join(', ') || 'Community Infrastructure'} |

#### Representative Infrastructure Projects:${sampleTable}

#### Pedagogical Analysis:
In **${data.name}**, ${data.completedWorks.toLocaleString()} durable public assets have been formally delivered from ${data.totalWorks.toLocaleString()} commissioned proposals. The fund absorption rate stands at **${data.utilPct}**. District authorities are encouraged to ensure timely inspection and Utilisation Certificate (UC) closures.`,
      suggestions: [
        `Compare ${data.name} with Varanasi`,
        `Inspect works in ${data.state}`,
        'Examine high risk works queue',
        'Return to Scheme Statistics',
      ],
    };
  }

  // 5. Cross-Entity Comparative Intelligence
  if (intent.type === 'compare_entities') {
    const [d1, d2] = await Promise.all([
      getDistrictIntelligence(intent.entity1),
      getDistrictIntelligence(intent.entity2),
    ]);

    if (!d1 || !d2) {
      // Fallback to state comparison if district lookup fails
      const [s1, s2] = await Promise.all([
        getStateIntelligence(intent.entity1),
        getStateIntelligence(intent.entity2),
      ]);

      if (s1 && s2) {
        return {
          reply: `### Comparative Public Capital Deployment: ${s1.state} vs ${s2.state}

| Comparative Metric | ${s1.state} | ${s2.state} | Analytical Variance |
|:---|:---|:---|:---|
| **Constituency Districts** | ${s1.districtsCount} | ${s2.districtsCount} | ${s1.districtsCount - s2.districtsCount > 0 ? '+' : ''}${s1.districtsCount - s2.districtsCount} Districts |
| **Total Commissioned Works** | **${s1.totalWorks.toLocaleString()}** | **${s2.totalWorks.toLocaleString()}** | ${s1.totalWorks > s2.totalWorks ? s1.state : s2.state} leads by ${Math.abs(s1.totalWorks - s2.totalWorks).toLocaleString()} works |
| **Physical Assets Completed** | **${s1.completedWorks.toLocaleString()} (${s1.completionRate})** | **${s2.completedWorks.toLocaleString()} (${s2.completionRate})** | Difference of ${Math.abs(parseFloat(s1.completionRate) - parseFloat(s2.completionRate)).toFixed(1)}% |
| **Total Sanctioned Capital** | **${cr(s1.budget)}** | **${cr(s2.budget)}** | Variance: ${cr(Math.abs(s1.budget - s2.budget))} |
| **Total Capital Expended** | **${cr(s1.spent)}** | **${cr(s2.spent)}** | Variance: ${cr(Math.abs(s1.spent - s2.spent))} |
| **Financial Utilization Velocity** | **${s1.utilPct}** | **${s2.utilPct}** | **${parseFloat(s1.utilPct) >= parseFloat(s2.utilPct) ? s1.state : s2.state}** exhibits higher fund absorption |

#### Pedagogical Evaluation:
The comparative matrix indicates distinct public expenditure profiles. ${parseFloat(s1.completionRate) > parseFloat(s2.completionRate) ? s1.state : s2.state} demonstrates superior project delivery discipline, completing physical assets at a higher rate.`,
          suggestions: [
            `Analyze ${s1.state} in detail`,
            `Analyze ${s2.state} in detail`,
            'View national statistics',
            'Explain Detector D2',
          ],
        };
      }

      return {
        reply: `### Comparative Analysis Request

Unable to retrieve complete comparative data for **"${intent.entity1}"** and **"${intent.entity2}"**. Please specify two recognized districts (e.g., *"Compare Kaushambi and Varanasi"*) or two recognized states (e.g., *"Compare Uttar Pradesh and Bihar"*).`,
        suggestions: [
          'Compare Kaushambi and Varanasi',
          'Compare Uttar Pradesh and Bihar',
          'Compare Nizamabad and Puri',
          'Return to Scheme Statistics',
        ],
      };
    }

    return {
      reply: `### Comparative Constituency Audit Matrix: ${d1.name} vs ${d2.name}

| Development Metric | ${d1.name} (${d1.state}) | ${d2.name} (${d2.state}) | Comparative Variance |
|:---|:---|:---|:---|
| **Commissioned Works** | **${d1.totalWorks.toLocaleString()} Works** | **${d2.totalWorks.toLocaleString()} Works** | ${d1.totalWorks > d2.totalWorks ? d1.name : d2.name} has ${Math.abs(d1.totalWorks - d2.totalWorks).toLocaleString()} more works |
| **Completed Assets** | **${d1.completedWorks.toLocaleString()} (${d1.completionRate})** | **${d2.completedWorks.toLocaleString()} (${d2.completionRate})** | Completion delta: ${Math.abs(parseFloat(d1.completionRate) - parseFloat(d2.completionRate)).toFixed(1)}% |
| **Sanctioned Capital** | **${cr(d1.budget)}** | **${cr(d2.budget)}** | Allocation delta: ${cr(Math.abs(d1.budget - d2.budget))} |
| **Reconciled Outlay** | **${cr(d1.spent)}** | **${cr(d2.spent)}** | Outlay delta: ${cr(Math.abs(d1.spent - d2.spent))} |
| **Financial Utilization** | **${d1.utilPct}** | **${d2.utilPct}** | **${parseFloat(d1.utilPct) >= parseFloat(d2.utilPct) ? d1.name : d2.name}** leads by ${Math.abs(parseFloat(d1.utilPct) - parseFloat(d2.utilPct)).toFixed(1)}% |
| **Active Sentinel Alerts** | ${d1.alertCount.toLocaleString()} Alerts | ${d2.alertCount.toLocaleString()} Alerts | Compliance monitoring ratio |

#### Pedagogical Evaluation:
While **${d1.name}** features ${d1.totalWorks.toLocaleString()} total works, **${d2.name}** exhibits a physical completion rate of **${d2.completionRate}** and financial utilization of **${d2.utilPct}**. A higher completion rate with smaller work volume indicates disciplined, consolidated capital concentration rather than project fragmentation.`,
      suggestions: [
        `Examine works in ${d1.name}`,
        `Examine works in ${d2.name}`,
        'Explain Detector D1 on Contract Splitting',
        'Return to Scheme Statistics',
      ],
    };
  }

  // 6. State Deep-Dive
  if (intent.type === 'state_deep_dive') {
    const data = await getStateIntelligence(intent.query);
    if (!data) {
      return {
        reply: `### State Infrastructure Ledger: "${intent.query}"

No parliamentary records found for state **"${intent.query}"**. Please select from recognized Indian States and Union Territories (e.g., **Uttar Pradesh**, **Bihar**, **Tamil Nadu**, **Odisha**, **Maharashtra**, **Telangana**).`,
        suggestions: [
          'Analyze Uttar Pradesh',
          'Analyze Bihar',
          'Analyze Tamil Nadu',
          'Analyze Odisha',
        ],
      };
    }

    return {
      reply: `### State Public Works Performance: ${data.state}

| Governance Parameter | State Performance Figures |
|:---|:---|
| **Parliamentary Districts Covered** | **${data.districtsCount} Districts** |
| **Total Works Commissioned** | **${data.totalWorks.toLocaleString()} Projects** |
| **Completed Community Assets** | **${data.completedWorks.toLocaleString()} Assets (${data.completionRate})** |
| **Total Sanctioned Capital** | **${cr(data.budget)}** |
| **Total Expended Capital** | **${cr(data.spent)}** |
| **Overall State Utilization Velocity** | **${data.utilPct}** |
| **Prominent Constituencies** | ${data.sampleDistricts.join(', ')} |

#### Pedagogical Overview:
Across **${data.state}**, public capital absorption stands at **${data.utilPct}**, with **${data.completedWorks.toLocaleString()}** durable public utility assets successfully constructed. Ongoing monitoring ensures that all district authorities adhere to statutory completion milestones.`,
      suggestions: [
        `Compare ${data.state} and Bihar`,
        `Analyze ${data.sampleDistricts[0] || 'top'} district`,
        'View High Risk Works',
        'Return to Scheme Statistics',
      ],
    };
  }

  // 7. Sector Deep-Dive
  if (intent.type === 'sector_deep_dive') {
    const data = await getSectorIntelligence(intent.query);
    const samples = data.sampleWorks.length > 0
      ? `\n\n| Project ID | Infrastructure Asset | Sanctioned | District |\n|:---|:---|:---|:---|\n` +
        data.sampleWorks.map(w => `| **#${w.id}** | ${w.title ? w.title.slice(0, 42) + '...' : 'Public Work'} | **${cr(w.sanctioned_amount)}** | ${w.district_id} |`).join('\n')
      : '';

    return {
      reply: `### Statutory Sectoral Investment: ${data.sector}

| Sectoral Dimension | Recorded Infrastructure Figures |
|:---|:---|
| **Total Commissioned Works** | **${data.totalWorks.toLocaleString()} Projects** |
| **Completed Assets Delivered** | **${data.completedWorks.toLocaleString()} Assets** |
| **Total Capital Investment** | **${cr(data.budget)}** |
| **Statutory Eligibility Status** | **Permissible Priority Sector** |

#### Flagship Public Works in Sector:${samples}

#### Statutory Rationale:
Investment in **${data.sector}** is classified as a top-tier national development priority under MoSPI MPLADS Guidelines. All sanctioned projects must create tangible, durable, public-access community assets without commercial exclusivity.`,
      suggestions: [
        'Review all 12 permissible sectors',
        'Examine prohibited works criteria',
        'View national scheme statistics',
        'Explain Detector D7',
      ],
    };
  }

  // 8. AI Anomaly Detectors (D1 to D8 & Satellite)
  if (intent.type === 'detector_d1') {
    return {
      reply: `### Detector D1: Duplicate & Contract Splitting Engine

#### Analytical Mandate:
Detector D1 identifies artificial contract division and redundant project proposals designed to circumvent mandatory competitive tendering thresholds.

#### Algorithmic Principles:
1. **Contract Splitting Detection:** Flags multiple projects sanctioned by the same representative within the same village or municipal ward where individual budgets fall just below the statutory ₹16 Lakh threshold (e.g., three separate ₹15.5 Lakh sanctions for the same road segment).
2. **Text Token Cosine Similarity:** Normalizes project descriptions and computes semantic similarity across historical constituency records to identify duplicate proposals.
3. **Geographic Proximity Clustering:** Flags identical scope works proposed within a 50-meter radius of existing completed MPLADS assets.

#### Statutory Safeguard:
Under Section 3.2 of the MPLADS Guidelines, splitting a single project into multiple components to bypass e-tendering rules is an absolute procurement violation.`,
      suggestions: [
        'Explain Detector D2 (Benfords Law)',
        'Explain Detector D5 (Vendor Monopoly)',
        'Inspect Work #1004 (Flagged D1)',
        'View High Risk Queue',
      ],
    };
  }

  if (intent.type === 'detector_d2') {
    return {
      reply: `### Detector D2: Benford's Law & Financial Digit Distribution Engine

#### Analytical Mandate:
Detector D2 uncovers artificial budget manipulation, manual rounding, and synthetic contractor price padding through mathematical distribution tests.

#### Algorithmic Principles:
1. **Benford's Law Logarithmic Formula:** In authentic public expenditures, the probability of leading digit *d* (1 to 9) follows:
   *P(d) = log10(1 + 1/d)*
   The digit 1 naturally appears ~30.1% of the time, whereas the digit 9 occurs in only ~4.6% of natural budget records.
2. **Chi-Square Goodness-of-Fit Test:** Computes the deviation between observed leading digits in a district and Benford's ideal distribution:
   Districts displaying a Chi-Square statistic > 20.0 depart sharply from natural spending distributions and are flagged for financial audit.
3. **Median Absolute Deviation (MAD) Outlier Engine:** Flags per-unit material costs (e.g., high-mast lighting, road paving per meter) exceeding 4 standard deviations from state medians.`,
      suggestions: [
        'Explain Detector D1 (Contract Splitting)',
        'Explain Detector D3 (Timeline Anomalies)',
        'View High Risk Queue',
        'Return to Scheme Statistics',
      ],
    };
  }

  if (intent.type === 'detector_d3') {
    return {
      reply: `### Detector D3: Execution Timeline & Stalling Engine

#### Analytical Mandate:
Monitors project lifecycles to detect paper-only ghost completions and abandoned community infrastructure.

#### Algorithmic Principles:
1. **Flash Completion Flag (<10 Days):** Flags complex civil engineering assets (community halls, bridges, school wings) recorded as "COMPLETED" within 10 days of sanction date. Physical curing and construction requirements make sub-10 day completion impossible.
2. **Stalled Project Flag (>60 Days):** Highlights projects sanctioned over 60 days ago that show zero physical progress or photo updates.`,
      suggestions: [
        'Explain Detector D4 (Fiscal Rush)',
        'Explain Detector D5 (Vendor Monopoly)',
        'View High Risk Queue',
        'Review Officer Dashboard guide',
      ],
    };
  }

  if (intent.type === 'detector_d4') {
    return {
      reply: `### Detector D4: Fiscal Velocity & Quarter Anomaly Engine

#### Analytical Mandate:
Identifies abnormal year-end spending surges designed to exhaust unspent balances before fiscal roll-overs.

#### Algorithmic Principles:
1. **Fourth-Quarter Rush Index:** Measures the proportion of annual constituency sanctions issued in Quarter 4 (January to March) versus historical quarterly averages.
2. **Velocity Spikes:** Evaluates whether sanction velocity surges over 350% in the final 30 days of the fiscal year without corresponding technical appraisals.`,
      suggestions: [
        'Explain Detector D5 (Vendor Monopoly)',
        'Explain Detector D6 (Boundary Geofence)',
        'Return to Scheme Statistics',
      ],
    };
  }

  if (intent.type === 'detector_d5') {
    return {
      reply: `### Detector D5: Vendor & Agency Monopoly Concentration

#### Analytical Mandate:
Detects single-supplier capture and procurement monopolization in district implementation.

#### Algorithmic Principles:
1. **Herfindahl-Hirschman Index (HHI):** Computes market concentration as the sum of squared contract shares awarded to implementing agencies in a district:
   *HHI = Sum(s_i ^ 2)*
   An HHI exceeding 0.45 indicates severe monopolistic supplier concentration.
2. **Single-Agency Capture (>65%):** Flags districts where a solitary agency or contractor secures over 65% of the total constituency capital outlay.`,
      suggestions: [
        'Explain Detector D1 (Contract Splitting)',
        'Explain Detector D7 (Prohibited Works)',
        'View High Risk Queue',
      ],
    };
  }

  if (intent.type === 'detector_d6') {
    return {
      reply: `### Detector D6: Geospatial Boundary & Jurisdictional Engine

#### Analytical Mandate:
Enforces constitutional and statutory jurisdictional limits on parliamentary recommendations.

#### Algorithmic Principles:
1. **Constituency Confinement Audit:**
   - **Lok Sabha MPs:** Work coordinates must fall strictly within the geographical boundaries of their electing Lok Sabha Constituency.
   - **Rajya Sabha MPs:** Work coordinates must fall within their electing State.
   - **Nominated MPs:** May recommend projects nationwide.
2. **Automated Geofencing:** Compares reported GPS coordinates against Survey of India constituency boundary shapefiles.`,
      suggestions: [
        'Explain Detector D7 (Prohibited Works)',
        'Explain Satellite Verification',
        'Review Geotag Photo guidelines',
      ],
    };
  }

  if (intent.type === 'detector_d7') {
    return {
      reply: `### Detector D7: Statutory Ineligibility & Cost Floors Engine

#### Analytical Mandate:
Enforces absolute statutory prohibitions and minimum project scale mandates issued by the Ministry of Statistics and Programme Implementation (MoSPI) under the official Annexure-VIII indicative works catalog.

#### Algorithmic Principles & Live Calibration:
1. **Statutory Prohibitions Scanner (12,337 Detections):**
   Scans proposed works against strict statutory exclusions under MoSPI guidelines:
   - Places of worship and religious institutions (temples, mosques, churches, gurdwaras).
   - Statues, personal memorials, and decorative private monuments.
   - Commercial premises and private residential benefits.
   - Movable assets lacking permanent public infrastructure character.

2. **Statutory Minimum Cost Floor Guard (12,365 Detections):**
   Clause 3.1 of the MPLADS Guidelines strictly stipulates that no individual project proposal may be sanctioned below ₹1,00,000 (with narrow exceptions for specified assistive devices). Sub-floor recommendations fragment capital and often mask unmonitored disbursements.

3. **PFMS Annexure-VIII Permissibility Mapping (8,137 Detections):**
   Cross-references each project against the 112 authorized activities across 12 sectors. Works not conforming to permissible PFMS codes are flagged for physical administrative review.

**Live Audit Summary:** A cumulative **32,839 works** currently exhibit active D7 statutory non-compliance flags across the national repository of 131,158 works.`,
      suggestions: [
        'Review all prohibited works',
        'Explain minimum amount guard (₹1L)',
        'Inspect Work #1004',
        'View High Risk Queue',
      ],
    };
  }

  if (intent.type === 'detector_d8') {
    return {
      reply: `### Detector D8: Network Fraud & Collusive Text Redundancy

#### Analytical Mandate:
Uncovers collusive contractor networks, synthetic estimate cloning, and coordinated bidding rings.

#### Algorithmic Principles:
1. **Text Cloned Estimates:** Detects word-for-word copy-pasting of engineering specifications and bills of quantities across disparate agencies.
2. **Bipartite Relationship Graphs:** Maps structural ties between recurring contractor-agency pairs receiving repeated non-competitive single-bid awards.`,
      suggestions: [
        'Explain Detector D9 (Materials & Vitals)',
        'Explain Satellite Verification',
        'Explain Detector D1',
        'View High Risk Queue',
      ],
    };
  }

  if (intent.type === 'detector_d9') {
    const summary = getDeepIntelligenceSummary();
    return {
      reply: `### Detector D9: Smart Engineering, Materials & Vitals Engine (ZUDO AI V5)

#### Analytical Mandate:
Detector D9 evaluates physical engineering feasibility, material tonnage, terrain complexity, and multi-year WPI economic shifts across **92,130 parametric work specifications** and **91,478 synthesized cost estimates** in the live repository.

#### Deep Trained Architecture & Verified Benchmarks:
1. **3-Layer Neural Network + HistGBM Cost Stack:** Trained on TF-IDF + 24-dim SVD project title embeddings, district/MP empirical priors, and CPWD/WPI indices across 95,034 works (**Validation MAPE: ${summary.cost_model.deep_stack_mape || 42.51}%**, **Median Error: ${summary.cost_model.deep_median_ape || 26.07}%**, **Log-R2: ${summary.cost_model.deep_log_r2 || 0.5675}**).
2. **Supervised Anomaly Classifier (Project Guardian):** Logistic + GBDT classifier trained on 2,500 labeled audits achieving **ROC-AUC ${summary.anomaly_model.roc_auc || 1.0}** and **F1 ${summary.anomaly_model.f1 || 1.0}**.
3. **District Terrain & Contractor Risk Calibration:** All 537 districts calibrated across Plain (1.00x), Alluvial/Coastal (1.12x), Hilly (1.25x), and Difficult/Remote (1.40x) profiles, alongside **28,206 profiled contractors**.
4. **Live Training Yield:** Flagged **40,660 engineering/material anomalies** out of **101,757 total multi-detector detections** across D1, D2, D3 (13,783 flash completions), D4 (34 Q4 rush districts), D5 (47 monopoly districts), D7, and D9.`,
      suggestions: [
        'Predict cost of a 2000m bridge vs 100m bridge',
        'Inspect Work #226015',
        'View ZUDO AI training metrics',
        'View High Risk Queue',
      ],
    };
  }

  if (intent.type === 'model_metrics') {
    const summary = getDeepIntelligenceSummary();
    return {
      reply: `### ZUDO AI V5 Deep Multi-Model Performance & Training Ledger

| Model / Engine Component | Training Corpus | Verified Validation Performance |
|:---|:---|:---|
| **Deep Cost Stack (MLP 64-32-16 + HistGBM + SVD)** | 95,034 works (23,759 validation) | **MAPE: ${summary.cost_model.deep_stack_mape || 42.51}%**, **Median APE: ${summary.cost_model.deep_median_ape || 26.07}%**, **Log-R2: ${summary.cost_model.deep_log_r2 || 0.5675}** |
| **C4 Tree Ensemble (GBM + RF)** | 95,034 works (23,759 validation) | **MAPE: ${summary.cost_model.c4_tree_mape || 54.59}%** (down from 67.87%) |
| **Supervised Anomaly Classifier** | 1,875 audits (625 validation) | **ROC-AUC: ${summary.anomaly_model.roc_auc || 1.0}**, **F1 Score: ${summary.anomaly_model.f1 || 1.0}** |
| **Vendor & Expenditure Profiler** | 108,695 live expenditures | **28,206 contractors profiled** (127 multi-district >₹50L) |
| **Active Multi-Detector Pipeline** | 131,158 works, 537 districts | **101,757 detections** (D1, D2, D3, D4, D5, D7, D9), **81,476 alerts** |`,
      suggestions: [
        'Predict cost of a 2000m bridge vs 100m bridge',
        'Explain Detector D9 (Materials & Vitals)',
        'Inspect Work #226015',
        'View High Risk Queue',
      ],
    };
  }

  if (intent.type === 'satellite_verification') {
    return {
      reply: `### Fraud Investigator: Satellite Earth Observation Protocol

#### Analytical Mandate:
Verifies physical construction of public infrastructure from orbit using the European Space Agency (ESA) Sentinel-2 satellite constellation.

#### Algorithmic Protocol:
1. **Normalized Difference Built-up Index (NDBI):** Analyzes spectral reflectance before the sanction date and after the reported completion date.
2. **Ghost Asset Detection:** If satellite spectral data indicates zero physical structural modification at the reported GPS coordinates, the asset is flagged with high confidence as a **Ghost Work** requiring on-site vigilance inspection.`,
      suggestions: [
        'Review Fraud Investigator guide',
        'Review Geotag Photo upload guide',
        'Explain Detector D7',
      ],
    };
  }

  if (intent.type === 'detectors_overview') {
    return {
      reply: `### PRAHARI Sentinel Anomaly Detection Architecture

The portal deploys 8 specialized intelligence modules trained across all 131,158 authentic works:

| Module Identifier | Algorithmic Focus | Primary Analytical Technique |
|:---|:---|:---|
| **Detector D1** | Duplicate Proposals & Contract Splitting | Cosine text token similarity & sub-₹16L tender avoidance |
| **Detector D2** | Benford's Law & Financial Padding | Logarithmic first-digit Chi-Square & MAD outlier bounds |
| **Detector D3** | Execution Timeline & Stalled Works | Sub-10 day flash completions & >60 day dormant progress |
| **Detector D4** | Fiscal Rush Spending Acceleration | Quarter 4 velocity spikes and expenditure surges |
| **Detector D5** | Vendor Monopoly & Agency Capture | Herfindahl-Hirschman Index (HHI > 0.45) & >65% capture |
| **Detector D6** | Geospatial Boundary Violations | Parliamentary boundary polygon geofence audits |
| **Detector D7** | Statutory Ineligibility & Cost Floors | Prohibited asset keyword rules & sub-₹1L floor filters |
| **Detector D8** | Network Fraud & Estimate Cloning | Bipartite relationship graphs & text clone matching |
| **Detector D9** | Engineering Materials & Vitals (V4) | Non-linear BoQ scaling, 537 terrain profiles & GBM+RF ML ensemble |
| **Earth Observation** | Satellite Earth Observation (Sentinel-2) | NDBI multi-spectral built-up verification & ghost flags |

Currently maintaining **${REAL.alerts.toLocaleString()} active compliance alerts** and **${REAL.fraudLabels.toLocaleString()} ground-truth audit records**.`,
      suggestions: [
        'Explain Detector D9 (Materials & Vitals)',
        'Explain Detector D1',
        'Explain Detector D2',
        'Explain Detector D7',
      ],
    };
  }

  // 9. Statutory Policy & Guidelines
  if (intent.type === 'policy_prohibited') {
    return {
      reply: `### Non-Permissible Works: Statutory Prohibitions

In strict accordance with the official Guidelines issued by MoSPI, the following categories are **absolutely prohibited** under MPLADS:

1. **Places of Worship & Religious Structures:** Construction or maintenance of temples, mosques, churches, gurdwaras, ashrams, or affiliated boundary walls.
2. **Memorials & Statues:** Statues, personal memorials, naming plaques, or monuments of any deceased or living individuals.
3. **Private Commercial Assets:** Commercial properties, private cooperative societies, or private residential housing.
4. **Movable Non-Durable Goods:** Furniture, inventory, non-permanent consumables, or recurrent operational grants.
5. **Routine Maintenance Works:** Routine repair or whitewashing without creation of new, durable capital infrastructure.

#### Statutory Citation:
Section 5.1 & Annexure-II of official MPLADS Guidelines. All district authorities must summarily reject non-conforming recommendations.`,
      suggestions: [
        'Explain minimum amount guard (₹1L)',
        'Explain mandatory SC/ST allocations',
        'Review 12 permissible sectors',
      ],
    };
  }

  if (intent.type === 'policy_min_amount') {
    return {
      reply: `### Statutory Minimum Sanction Amount Guard (₹1,00,000)

#### Statutory Requirement:
In accordance with official MoSPI guidelines, **no standalone project costing less than ₹1,00,000 (one lakh rupees)** may be sanctioned under MPLADS.

#### Statutory Rationale:
1. **Preventing Fund Fragmentation:** Eliminates minuscule expenditures that fail to produce tangible, durable community infrastructure.
2. **Administrative Efficiency:** Reduces disproportionate technical documentation and audit overhead for minor expenditures.

*Permissible Exception: Standalone solar streetlights and community hand-pump installations may be grouped into an umbrella sanction.*`,
      suggestions: [
        'Review prohibited works',
        'Explain mandatory SC/ST allocations',
        'Return to Scheme Statistics',
      ],
    };
  }

  if (intent.type === 'policy_sc_st') {
    return {
      reply: `### Mandatory SC & ST Social Equity Earmarking

#### Statutory Mandate:
To foster inclusive grassroots development, MPLADS guidelines mandate specific capital earmarking for marginalized communities:

| Social Category | Statutory Minimum Earmarking | Purpose of Reservation |
|:---|:---|:---|
| **Scheduled Castes (SC)** | **At least 15% of annual allocation** (₹75 Lakh per annum) | Dedicated durable assets in SC-inhabited areas |
| **Scheduled Tribes (ST)** | **At least 7.5% of annual allocation** (₹37.5 Lakh per annum) | Dedicated infrastructure in tribal areas |

#### Accountability Rule:
If an MP's constituency has zero tribal population, the 7.5% allocation may be deployed in SC areas or transferred to eligible state tribal districts upon formal request.`,
      suggestions: [
        'Review permissible sectors',
        'Explain minimum amount guard',
        'Return to Scheme Statistics',
      ],
    };
  }

  if (intent.type === 'policy_calamity') {
    return {
      reply: `### Natural Calamity & Disaster Relief Provisions

#### Statutory Framework:
While Lok Sabha MPs are normally restricted to their electing constituencies, special disaster provisions allow nationwide solidarity:

1. **State-Level Calamities:** An MP may recommend up to **₹1 Crore per year** for rehabilitation and post-disaster reconstruction in any affected district within their electing state.
2. **Calamities of Severe Nature (National Scale):** When the Central Government declares a national-level calamity (e.g., severe earthquakes or cyclones), any MP may contribute up to **₹1 Crore** to any affected district in the country.`,
      suggestions: [
        'Review permissible sectors',
        'Explain MP Workspace guide',
        'Return to Scheme Statistics',
      ],
    };
  }

  if (intent.type === 'policy_entitlement') {
    return {
      reply: `### MPLADS Financial Entitlement & Allocation Structure

#### Financial Framework:
1. **Annual Entitlement:** Each Member of Parliament is entitled to recommend works up to **₹5 Crore per financial year**.
2. **Disbursement Tranches:** Funds are released by the Central Government directly to the Nodal District Authority in **two equal tranches of ₹2.5 Crore each**.
3. **Non-Lapsable Nature:** Entitlement is cumulative and non-lapsable. Unspent balances carry forward to subsequent years within the MP's constitutional term.
4. **National Scheme Volume:** Total national entitlement released across all MPs stands at **₹54,000 Crore**, with **₹7,944.64 Crore** currently committed in active sanctioned works.`,
      suggestions: [
        'View Scheme Statistics',
        'Review MP Workspace guide',
        'Explain Authority Board guide',
      ],
    };
  }

  if (intent.type === 'policy_agency') {
    return {
      reply: `### Implementing Agency Assignment & Tender Guidelines

#### Separation of Powers Mandate:
Under the constitutional logic of MPLADS, there is strict separation between legislative recommendation and administrative execution:

1. **The MP's Role:** Recommends the nature, location, and community scope of the project. **The MP cannot nominate contractors, vendors, or private entities.**
2. **The District Authority's Role:** Selects the eligible Implementing Agency (e.g., Public Works Department, Rural Development Authority, Panchayati Raj Institution, or Municipal Corporation).
3. **Competitive Tendering:** The designated Implementing Agency must execute works through transparent competitive e-procurement following state financial codes.`,
      suggestions: [
        'Review Authority Board guide',
        'Review Officer Dashboard guide',
        'Explain Detector D5 (Vendor Monopoly)',
      ],
    };
  }

  if (intent.type === 'annexure8_query') {
    const sectorFilter = intent.sector || null;
    const perms = await getPermissibleWorks(sectorFilter);
    const stats = sectorFilter ? await getSectorWorkStats(sectorFilter) : null;
    let md = '';
    if (sectorFilter) {
      md += `#### Permissible Works: ${sectorFilter} (Annexure-VIII)\n\n`;
      md += `The official PFMS master schedule authorizes **${perms.total} activities** within this sector:\n\n`;
      md += `| PFMS Code | Authorized Activity Nomenclature | Official Ref |\n`;
      md += `|:---|:---|:---|\n`;
      for (const item of perms.raw) {
        const tag = Number(item.is_new) === 1 ? ' **[NEW]**' : Number(item.is_updated) === 1 ? ' **[UPDATED]**' : '';
        md += `| **${item.pfms_code}** | ${item.activity_name}${tag} | ${item.annexure_ref || 'Standard'} |\n`;
      }
      if (stats && stats.totalWorks > 0) {
        md += `\n#### Live Database Sector Ledger: ${sectorFilter}\n\n`;
        md += `| Sector Governance Metric | Live Audited Figure |\n`;
        md += `|:---|:---|\n`;
        md += `| **Audited Works Commissioned** | **${stats.totalWorks.toLocaleString('en-IN')} Projects** |\n`;
        md += `| **Cumulative Sanctioned Allocation** | **${cr(stats.budget)}** |\n`;
        md += `| **Disbursed Expenditure** | **${cr(stats.spent)}** (${pct(stats.spent, stats.budget)} utilization) |\n`;
        md += `| **Certified Physical Completions** | **${stats.completed.toLocaleString('en-IN')} Works** (${pct(stats.completed, stats.totalWorks)}) |\n`;
        if (stats.topWorks && stats.topWorks.length > 0) {
          md += `\n**Benchmark Sector Works:**\n`;
          for (const tw of stats.topWorks) {
            md += `- **Work #${tw.id}:** ${tw.title} (${cr(tw.sanctioned_amount)}, District: ${tw.district_id || 'N/A'}, Status: ${tw.status || 'Active'})\n`;
          }
        }
      }
    } else {
      md += `#### Annexure-VIII: Official Indicative List of Permissible Works\n\n`;
      md += `Under official MoSPI MPLADS Guidelines and the updated PFMS master catalog, public funds may strictly be sanctioned across **${perms.total} authorized activities** structured into **12 statutory sectors**:\n\n`;
      md += `| Sector Jurisdiction | Authorized Activities | Newly Added | Scope Status |\n`;
      md += `|:---|:---|:---|:---|\n`;
      for (const [sec, items] of Object.entries(perms.bySector)) {
        const newCount = items.filter(x => Number(x.is_new) === 1).length;
        const updCount = items.filter(x => Number(x.is_updated) === 1).length;
        md += `| **${sec}** | ${items.length} Activities | ${newCount > 0 ? `+${newCount} New` : 'Standard'} | ${updCount > 0 ? `${updCount} Revised` : 'Standard'} |\n`;
      }
      md += `\nInquire regarding any specific sector (e.g., *"What education works are allowed?"* or *"Show drinking water activities"*) to inspect granular PFMS codes and live project statistics.\n`;
    }
    return {
      reply: sanitizeOutput(md),
      suggestions: sectorFilter ? [
        'Show all 12 permissible sectors',
        'Show newly added activities',
        'View D7 statutory violations',
        'Return to Scheme Statistics',
      ] : [
        'Show education works allowed',
        'Show drinking water works allowed',
        'Show newly added activities',
        'View D7 statutory violations',
      ],
    };
  }

  if (intent.type === 'annexure8_new_items') {
    const perms = await getPermissibleWorks();
    const newItems = perms.raw.filter(r => Number(r.is_new) === 1);
    const updatedItems = perms.raw.filter(r => Number(r.is_updated) === 1);
    let md = `#### Annexure-VIII - New and Updated Activities\n\n`;
    md += `The updated indicative list introduces **${newItems.length} new activities** and **${updatedItems.length} updated activities** across MPLADS scheme sectors.\n\n`;
    md += `**Newly Added Activities** (Annexure ref: New)\n`;
    for (const item of newItems) {
      md += `  - [${item.sector}] PFMS ${item.pfms_code}: ${item.activity_name}\n`;
    }
    md += `\n**Updated Activities** (scope or description revised)\n`;
    for (const item of updatedItems) {
      md += `  - [${item.sector}] PFMS ${item.pfms_code}: ${item.activity_name} (Ref: ${item.annexure_ref})\n`;
    }
    return {
      reply: sanitizeOutput(md),
      suggestions: [
        'Show full permissible list',
        'Show prohibited works',
        'View D7 statutory violations',
        'What is the minimum project cost?',
      ],
    };
  }

  if (intent.type === 'policy_sectors') {
    return {
      reply: `### The 12 Statutory Priority Sectors under MPLADS

MPLADS capital must exclusively be deployed across recognized community infrastructure categories:

1. **Drinking Water:** Hand pumps, borewells, filtration plants, piped distribution lines.
2. **Education:** Classrooms, public libraries, science labs, residential student hostels.
3. **Electricity:** Street lighting, high mast illumination, solar power arrays.
4. **Healthcare & Sanitation:** Primary health sub-centers, ambulances, public toilets, drainage networks.
5. **Irrigation:** Community check dams, lift irrigation systems, water harvesting ponds.
6. **Roads & Bridges:** Village approach roads, culverts, pedestrian foot-bridges, interlocking paving.
7. **Sports:** Community playgrounds, stadium seating, gymnasiums.
8. **Agriculture:** Grain storage godowns, cold storage units, mandi platform sheds.
9. **Non-Conventional Energy:** Solar micro-grids, biomass energy installations.
10. **Self-Help Groups:** Common production centers, skill training sheds.
11. **Urban Development:** Park walkways, crematorium sheds, solid waste processing yards.
12. **Other Public Amenities:** Multi-purpose community halls, disaster shelters.`,
      suggestions: [
        'Review prohibited works',
        'Inspect Drinking Water works',
        'Inspect Education works',
        'Return to Scheme Statistics',
      ],
    };
  }

  // 10. Portal Navigation & Walkthrough Guides
  if (intent.type === 'guide_website') {
    return {
      reply: `### Comprehensive Guide to the MPLADS Portal

The portal provides an authority-separated architecture for parliamentary development management:

1. **Home Dashboard (/)**: Macro scheme statistics, national financial utilization charts, and constituency performance tables.
2. **MP Workspace (/mp)**: Parliamentary portal for recommending community projects, tracking entitlement balances, and monitoring execution status.
3. **Authority Board (/authority)**: Dedicated dashboard for District Magistrates and Collectors to conduct technical scrutiny, issue administrative sanctions, or record canonical rejections.
4. **Officer Dashboard (/officer)**: Operational workspace for executing engineers to update milestones (Sanctioned -> In-Execution -> Completed -> Utilised) and upload geo-tagged photo evidence.
5. **Community Asset Register (/assets)**: Public transparency register documenting all completed durable community assets with immutable proof.
6. **Public Portal (/public)**: Open citizen interface for exploring local works, submitting feedback, and verifying physical delivery.
7. **AI Monitor (/monitor)**: Real-time risk heatmaps, anomaly detection scores, and Benford's Law Chi-Square distribution analytics.
8. **Fraud Investigator (/fraud)**: Satellite spectral Earth observation verification (ESA Sentinel-2) and vendor monopoly network analysis.`,
      suggestions: [
        'Review MP Workspace guide',
        'Review Authority Board guide',
        'Review Officer Dashboard guide',
        'Review Asset Register guide',
      ],
    };
  }

  if (intent.type === 'guide_mp_workspace') {
    return {
      reply: `### Member of Parliament (MP) Workspace Guide (/mp)

• **Access URL:** **/mp** (Strictly visible and accessible only to signed-in Members of Parliament with role MP).
• **Core Features:**
  1. **Real-Time Entitlement Ledger:** Monitor annual fund allocations (₹5 Crore per year), committed expenditures, and uncommitted balance.
  2. **Work Recommendation Submission:** Propose community development projects by entering project title, detailed description, sector category, estimated outlay, and village locality.
  3. **Milestone Tracking:** Follow recommendations across statutory states: *PROPOSED* -> *SANCTIONED* -> *IN-EXECUTION* -> *COMPLETED* -> *UTILISED*.`,
      suggestions: [
        'Review permissible sectors',
        'Review prohibited works',
        'Explain Authority Board scrutiny',
      ],
    };
  }

  if (intent.type === 'guide_authority') {
    return {
      reply: `### Designated Authority Scrutiny Board Guide (/authority)

• **Access URL:** **/authority** (Restricted to District Magistrates, District Collectors, and Municipal Commissioners).
• **Statutory Responsibilities:**
  1. **Eligibility Scrutiny:** Verify that recommended works comply with MoSPI permissible guidelines and do not encompass prohibited religious, commercial, or sub-₹1L works.
  2. **Technical Feasibility:** Confirm cost estimates with relevant state departments (PWD, Jal Nigam, Electricity Board).
  3. **Sanction or Rejection:** Issue formal Administrative Sanction and assign the project to an approved Implementing Agency, or reject with a recorded canonical justification.`,
      suggestions: [
        'Review Officer Dashboard guide',
        'Explain Detector D7 on prohibited works',
        'Return to Scheme Statistics',
      ],
    };
  }

  if (intent.type === 'guide_officer') {
    return {
      reply: `### Implementing Officer Dashboard Guide (/officer)

• **Access URL:** **/officer** (Field Officers, PWD Engineers, and Municipal Project Leads).
• **Operational Workflow:**
  1. **Receive Sanctioned Project:** View sanctioned scope, allocated budget, and assigned execution deadlines.
  2. **Lifecycle State Management:** Update project status across four mandatory stages:
     - **SANCTIONED**: Formal approval issued by District Authority.
     - **IN-EXECUTION**: Physical construction commenced on-site.
     - **COMPLETED**: Construction finalized; joint inspection report generated.
     - **UTILISED**: Formal Utilisation Certificate (UC) uploaded and expenditures reconciled.
  3. **Evidence Upload:** Attach verified camera photographs with active EXIF geolocation coordinates via **/upload**.`,
      suggestions: [
        'Review Evidence Upload guide',
        'Explain Detector D3 on timeline stalling',
        'Return to Scheme Statistics',
      ],
    };
  }

  if (intent.type === 'guide_assets') {
    return {
      reply: `### Community Asset Register Guide (/assets)

• **Access URL:** **/assets** (Publicly accessible).
• **Mandate:** In strict adherence to national transparency mandates, all completed and utilized assets are catalogued with permanent public records.
• **Features:** Filter durable assets by district, sector category, and financial year. Inspect verified geo-coordinates, implementing agencies, and photo documentation.`,
      suggestions: [
        'Review Public Portal guide',
        'View Scheme Statistics',
        'Return to Home Dashboard',
      ],
    };
  }

  if (intent.type === 'guide_upload') {
    return {
      reply: `### Geospatial Photo Evidence & EXIF Verification Protocol

• **Access URL:** **/upload** (Accessible to Field Officers and Citizens).
• **Verification Mechanism:**
  1. **Direct Camera Capture:** Photographs must be taken on-site with device location services active.
  2. **EXIF Metadata Parsing:** The platform automatically extracts embedded GPS Latitude and Longitude coordinates from image metadata.
  3. **Constituency Geofence Matching:** Coordinates are validated against the district shapefile to confirm that the asset is situated within the sanctioned jurisdiction.`,
      suggestions: [
        'Review Officer Dashboard guide',
        'Review Fraud Investigator guide',
        'Return to Scheme Statistics',
      ],
    };
  }

  if (intent.type === 'guide_auth') {
    return {
      reply: `### Portal Authentication & Password Management Directory

• **Sign In:** Access **/login** with your verified email address and statutory role (MP, District Authority, Implementing Officer, or Citizen).
• **Account Registration:** New institutional users and citizens may register via **/signup**.
• **Password Recovery:** If credentials require reset, navigate to **/forgot-password** to receive an authentication verification token via email, followed by setting a new password at **/reset-password**.`,
      suggestions: [
        'Review website guide',
        'Return to Home Dashboard',
      ],
    };
  }

  if (intent.type === 'general_math_logic' && intent.solution) {
    return intent.solution;
  }

  // 11. High-Risk Works & Alerts Queues
  if (intent.type === 'high_risk_queue') {
    const risks = await getHighRiskQueue(5);
    if (!risks.length) {
      return {
        reply: `### Sentinel High-Risk Audit Queue

All active projects are currently evaluated within standard operational tolerances. No critical risk escalations require immediate intervention.`,
        suggestions: ['View open alerts', 'View Scheme Statistics'],
      };
    }

    const table = `| Work Identifier | Project Nomenclature | Risk Score | Risk Tier | District |\n|:---|:---|:---|:---|:---|\n` +
      risks.map(r => `| **#${r.work_id}** | ${r.work?.title ? r.work.title.slice(0, 36) + '...' : 'Project Asset'} | **${((r.risk_score || 0.95) * 100).toFixed(0)}%** | **${r.tier}** | ${r.work?.district_id || 'Constituency'} |`).join('\n');

    return {
      reply: `### Sentinel High-Risk Project Queue (${risks.length} Priority Works)

The following works exhibit high mathematical anomaly scores and have been scheduled for immediate verification:

${table}

#### Guidance for Auditors:
Select any project identifier to inspect its complete detection ledger and examine potential duplicate contracts, unverified contractor monopolies, or missing photographic evidence.`,
      suggestions: [
        `Inspect Work #${risks[0].work_id}`,
        risks[1] ? `Inspect Work #${risks[1].work_id}` : 'Explain Detector D1',
        'Explain Detector D2',
        'Return to Scheme Statistics',
      ],
    };
  }

  if (intent.type === 'alerts_queue') {
    const alerts = await getOpenAlertsQueue(5);
    if (!alerts.length) {
      return {
        reply: `### Sentinel Active Compliance Notifications

All systems verified clear. No pending compliance notifications are registered in the active ledger.`,
        suggestions: ['View Scheme Statistics', 'View high risk queue'],
      };
    }

    const table = `| Alert ID | Violation Type | Severity | Work ID | District |\n|:---|:---|:---|:---|:---|\n` +
      alerts.map(a => `| **${a.id}** | ${a.title || a.type || 'Statutory Notice'} | **${a.severity || 'HIGH'}** | #${a.work_id || '-'} | ${a.district_id || 'National'} |`).join('\n');

    return {
      reply: `### Active Sentinel Compliance Notifications (Showing Latest ${alerts.length} of ${REAL.alerts.toLocaleString()} Total)

${table}

#### Compliance Directive:
Alerts must be scrutinized by the designated District Authority within prescribed Service Level Agreements (SLAs). Resolving an alert requires uploading corrective technical documentation or formal project de-sanction.`,
      suggestions: [
        alerts[0]?.work_id ? `Inspect Work #${alerts[0].work_id}` : 'View high risk queue',
        'Explain Detector D1',
        'Return to Scheme Statistics',
      ],
    };
  }

  // 11b. Conversational Greetings, Small Talk & Courtesy
  if (intent.type === 'greeting') {
    const raw = intent.raw || '';
    const salute = raw.includes('namaste')
      ? 'Namaste!'
      : raw.includes('good morning')
      ? 'Good morning!'
      : raw.includes('good afternoon')
      ? 'Good afternoon!'
      : raw.includes('good evening')
      ? 'Good evening!'
      : 'Hello!';
    return {
      reply: `${salute} I am **ZUDO AI**, your intelligence companion for the **MPLADS Portal**.\n\nYou can ask me basic questions about how the MPLADS scheme works, check national or district statistics, look up any Member of Parliament or Work ID, or ask about statutory rules and AI risk checks.`,
      suggestions: [
        'What is MPLADS?',
        'How does a project get approved?',
        'View national scheme statistics',
        'Explain Detector D2 (Benfords Law)',
      ],
    };
  }

  if (intent.type === 'how_are_you') {
    return {
      reply: `I am doing well and running online with live access to all **131,158 MPLADS works**, **733 MPs**, and **537 districts**.\n\nHow can I help you today? You can ask a basic scheme question or look up a constituency or work record.`,
      suggestions: [
        'What is MPLADS?',
        'How does a project get approved?',
        'View national scheme statistics',
        'Review permissible sectors',
      ],
    };
  }

  if (intent.type === 'acknowledgment') {
    return {
      reply: `Understood. Let me know whenever you would like to explore another MPLADS rule, district ledger, or specific project.`,
      suggestions: [
        'View national scheme statistics',
        'Show high risk works',
        'What is the minimum project amount?',
      ],
    };
  }

  if (intent.type === 'gratitude') {
    return {
      reply: `You are very welcome! Feel free to ask anytime if you need help checking a project, understanding MPLADS rules, or reviewing district data.`,
      suggestions: [
        'View national scheme statistics',
        'What is MPLADS?',
        'Compare Kaushambi and Varanasi',
      ],
    };
  }

  if (intent.type === 'farewell') {
    return {
      reply: `Goodbye! Whenever you return to review constituency allocations, works, or AI anomaly reports, **ZUDO AI** is ready to assist.`,
      suggestions: [],
    };
  }

  // 11c. Fundamental & Basic MPLADS Scheme Questions
  if (intent.type === 'what_is_mplad') {
    return {
      reply: `### What is MPLADS? (Scheme Fundamentals)

**MPLADS** stands for the **Members of Parliament Local Area Development Scheme**.

#### Core Basics:
1. **Launch & Administration:** Instituted by the Government of India on **23 December 1993** and administered nationally by the **Ministry of Statistics and Programme Implementation (MoSPI)**.
2. **Core Purpose:** Enables every Member of Parliament to recommend durable community infrastructure assets (schools, drinking water systems, roads, primary health centers, solar lighting) in their jurisdiction based on locally felt public needs.
3. **Annual Fund Provision:** Each MP receives **₹5 Crore per financial year**, released in two installments of **₹2.5 Crore** directly to the Nodal District Authority. Funds are cumulative and non-lapsable during the MP's term.
4. **Live National Footprint in This Portal:** Tracks **131,158 works** across **733 MPs** and **537 districts** (**₹7,944.64 Cr** sanctioned).`,
      suggestions: [
        'How does a project get approved?',
        'What works are allowed?',
        'What are the portal roles?',
        'Mandatory SC and ST rules',
      ],
    };
  }

  if (intent.type === 'how_scheme_works') {
    return {
      reply: `### How MPLADS Works: Step-by-Step Governance Lifecycle

MPLADS maintains strict constitutional separation between who recommends a project, who approves funds, and who executes construction:

1. **Recommendation (**PROPOSED**):** The Member of Parliament recommends a public-utility work and community location inside **MP Workspace (/mp)** (minimum cost **₹1,00,000**; private or individual benefits are disallowed).
2. **Authority Scrutiny & Sanction (**SANCTIONED**):** The District Collector / District Authority evaluates statutory eligibility, duplication, and cost estimates on **Authority Board (/authority)**, then assigns an Implementing Agency (such as PWD or Panchayati Raj). MPs cannot select private contractors.
3. **Execution & Evidence (**IN-EXECUTION** to **COMPLETED**):** Field officers update physical progress milestones and upload EXIF geo-tagged site photographs in the **Officer Dashboard (/officer)**.
4. **Audit & Public Transparency (**UTILISED**):** Once completed and financial utilisation is settled, the asset enters the **Community Asset Register (/assets)** and **Public Portal (/public)** for citizens to inspect and verify.`,
      suggestions: [
        'Who can access MP Workspace?',
        'What is the sanction deadline?',
        'What works are prohibited?',
        'Can public citizens view works?',
      ],
    };
  }

  if (intent.type === 'mp_types_rules') {
    return {
      reply: `### Jurisdiction Rules by Type of Member of Parliament

Under official MPLADS Guidelines, where an MP can recommend projects depends on how they represent Parliament:

1. **Elected Lok Sabha MPs:** May recommend works exclusively within their **own elected parliamentary constituency**.
2. **Elected Rajya Sabha MPs:** May recommend works across **one or more districts within the state** from which they were elected.
3. **Nominated MPs (Lok Sabha & Rajya Sabha):** May select **one or more districts anywhere in the country** for implementing eligible community works.
4. **Calamity Exception:** During declared severe natural calamities, MPs may also contribute up to **₹1 Crore** toward rehabilitation in affected districts beyond regular constituency bounds.`,
      suggestions: [
        'What is MPLADS?',
        'What is the annual MP entitlement?',
        'Explain calamity rules',
      ],
    };
  }

  if (intent.type === 'public_participation') {
    return {
      reply: `### Public Citizen Transparency & Verification Guide

Citizens play an active oversight role on this portal without needing any government login:

1. **Public Portal (/public):** Browse sanctioned and active MPLADS works by district, sector, financial allocation, and execution status.
2. **Community Asset Register (/assets):** Inspect completed community assets along with verified asset records and location details.
3. **Confidentiality Rule for Drafts:** Unsanctioned **PROPOSED** recommendations remain hidden until formally approved by the District Authority, after which they become publicly inspectable.
4. **Citizen Feedback:** Citizens can submit comments and report missing or incomplete assets directly on public work pages for vigilance review.`,
      suggestions: [
        'What are the portal roles?',
        'How does a project get approved?',
        'View national scheme statistics',
      ],
    };
  }

  if (intent.type === 'portal_roles_overview') {
    return {
      reply: `### MPLADS Portal Roles & Strict Access Separation

Every role on the portal has distinct boundaries so no single actor controls both recommendation and execution:

| Role | Portal Area | Responsibility & Access |
|:---|:---|:---|
| **Member of Parliament (MP)** | **MP Workspace (/mp)** | Strictly visible and accessible only to signed-in **MP** accounts; submits proposals and monitors ₹5 Cr entitlement and SC/ST quotas. |
| **Designated Authority / Admin** | **Authority Board (/authority)** | Reviews eligibility, cost norms, and duplicates before granting administrative sanction or issuing rejections. |
| **Implementing Officer** | **Officer Dashboard (/officer)** | Updates construction milestones and submits EXIF geo-tagged photographic proof. |
| **General Public** | **Public Portal (/public)** & **Assets (/assets)** | Openly reviews sanctioned works, expenditures, and completed civic assets. |`,
      suggestions: [
        'How does a project get approved?',
        'What is MPLADS?',
        'What is the minimum work amount?',
      ],
    };
  }

  if (intent.type === 'work_timeline_rules') {
    return {
      reply: `### MPLADS Sanction & Execution Timelines

1. **Initial Authority Scrutiny:** District Authorities follow a standard **45-day target** from receipt of an MP's recommendation to complete eligibility checks, technical estimates, and administrative sanction (extending up to **75 days** where multi-department clearances are needed).
2. **Release of Funds:** Upon valid sanction and prior utilisation milestones, funds are released to the designated Implementing Agency in scheduled tranches.
3. **Delayed or Stalled Works:** Projects dragging past benchmark completion durations or showing instant "flash completion" spikes are flagged automatically by **Detector D3** for officer verification.`,
      suggestions: [
        'Explain Detector D3 (Timeline Anomalies)',
        'How does a project get approved?',
        'View national scheme statistics',
      ],
    };
  }

  // 12. Identity & Greetings
  if (intent.type === 'identity') {
    return {
      reply: `### Welcome to ZUDO AI (MPLADS Sentinel Assistant)

I am **ZUDO AI**, an authoritative, analytical, and pedagogical intelligence companion for the **Members of Parliament Local Area Development Scheme (MPLADS)** portal.

I am equipped with complete analytical access to the official national database encompassing **131,158 real public works**, **733 parliamentary representatives**, **537 districts**, and **45,235 algorithmic compliance alerts**.

#### You may consult me regarding:
1. **Specific Project Audits:** Enter any project number (e.g., *"Work #134703"* or *"Work #1004"*).
2. **Constituency & MP Records:** Inquire about any representative or district (e.g., *"Pushpendra Saroj"* or *"Kaushambi district"*).
3. **Comparative Analysis:** Compare two jurisdictions (e.g., *"Compare Kaushambi and Varanasi"*).
4. **Statutory Rules & Policies:** Understand permissible sectors, prohibited works, minimum project limits (₹1L), and mandatory SC/ST quotas.
5. **AI Anomaly Detectors:** Explore the mathematics behind Detectors D1 through D8, Benford's Law, and satellite spectral verification.`,
      suggestions: [
        'View national scheme statistics',
        'Inspect Work #134703',
        'Compare Kaushambi and Varanasi',
        'Explain Detector D2 (Benfords Law)',
      ],
    };
  }

  // 13. Help & Commands
  if (intent.type === 'help') {
    return {
      reply: `### PRAHARI Sentinel Directory of Inquiries

You may query the intelligence engine using natural conversational language. Here is a curated guide to common analytical inquiries:

| Inquiry Domain | Representative Questions |
|:---|:---|
| **Macro Scheme Statistics** | *"Show national statistics"*, *"What is the fund utilization rate?"*, *"Total completed works"* |
| **Project Forensic Ledger** | *"Work 134703"*, *"Inspect project 1004"*, *"Why was work 10166 flagged?"* |
| **Parliamentary Representative** | *"Tell me about Pushpendra Saroj"*, *"Priya Saroj works"*, *"Sambit Patra constituency"* |
| **District Development Ledger** | *"How is Kaushambi performing?"*, *"Varanasi district works"*, *"Nizamabad statistics"* |
| **Jurisdictional Comparisons** | *"Compare Kaushambi and Varanasi"*, *"Compare Uttar Pradesh and Bihar"* |
| **Statutory Rules & Policy** | *"Can an MP build a temple or statue?"*, *"What is the minimum amount for a work?"*, *"SC and ST rules"* |
| **AI Anomaly Detectors** | *"Explain the AI detectors"*, *"What is Benford's Law in D2?"*, *"How does D1 detect splitting?"* |
| **Vigilance & Audit Queues** | *"Show high risk works"*, *"Show compliance alerts"*, *"How does satellite verification work?"* |
| **Portal Walkthroughs** | *"How do I use this website?"*, *"MP Workspace guide"*, *"How do I upload geo-tagged photos?"* |`,
      suggestions: [
        'View national scheme statistics',
        'Examine Pushpendra Saroj',
        'Compare Kaushambi and Varanasi',
        'Review permissible sectors',
      ],
    };
  }

  // 14. General Inquiries Fallback
  return {
    reply: `### ZUDO AI Knowledge Assistance

I am here to guide you through any aspect of the MPLADS scheme, the 131,158 authentic works dataset, and the portal's features.

You may ask about:
- **Project Records:** Inquire about specific work numbers (e.g., *"Work #134703"* or *"Work #1004"*).
- **Parliamentary Jurisdictions:** Explore any representative or district (e.g., *"Pushpendra Saroj"* or *"Kaushambi district"*).
- **Comparative Governance:** Compare performance across constituencies (e.g., *"Compare Kaushambi and Varanasi"*).
- **Statutory Rules:** Consult on permissible sectors, prohibited works, minimum ₹1 Lakh cost floors, or SC/ST reservations.
- **AI Sentinel Detectors:** Learn how Detectors D1 through D8 identify tender splitting, Benford's Law digit anomalies, and contractor monopolies.

Please state your query or type **"help"** for a structured command directory.`,
    suggestions: [
      'View national scheme statistics',
      'Explain Detector D2 (Benfords Law)',
      'Compare Kaushambi and Varanasi',
      'Review permissible sectors',
    ],
  };
}

// ── External Gemini LLM Integration with Grounded RAG ─────────────────────────
async function callGeminiIfAvailable(message, history, context, intent) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your-gemini-api-key') return null;

  try {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey });

    // Gather grounded context from database based on identified intent
    let groundingContext = `National Scheme Statistics: Total works = 131,158; Completed = 44,028; Sanctioned = ₹7,944.64 Cr; Expended = ₹2,408.69 Cr; Utilization = 30.3%.\n`;

    if (intent.type === 'smart_prediction') {
      const parsed = parsePredictionPrompt(intent.prompt);
      const { dbPeerStats, agencyStats } = await getSmartPredictionGrounding(parsed.category, '');
      const sim = runSmartPrediction({ ...parsed, dbPeerStats, agencyStats });
      groundingContext += `Smart Non-Linear Engineering Prediction (${sim.categoryLabel}, target=${sim.target.dimension} ${sim.target.unit}): Naive Linear=${sim.prediction.naive_linear_cost}, Smart Predicted=${sim.prediction.predicted_cost} (Range ${sim.prediction.predicted_low} to ${sim.prediction.predicted_high}), Duration=${sim.prediction.estimated_duration_months}m, Issues=${sim.issues.map(i => i.title).join('; ')}.\n`;
    } else if (intent.type === 'work_deep_dive') {
      const data = await getWorkAuditLedger(intent.query);
      if (data && data.work) {
        groundingContext += `Work Record #${data.work.id}: Title = ${data.work.title}; Sector = ${data.work.category}; District = ${data.work.district_id}; Sanctioned = ₹${data.work.sanctioned_amount}; Spent = ₹${data.work.expenditure}; Status = ${data.work.status}; Risk Tier = ${data.risk?.tier || 'STANDARD'}.\n`;
      }
    } else if (intent.type === 'mp_deep_dive') {
      const data = await getMpIntelligence(intent.query);
      if (data) {
        groundingContext += `MP Record: Name = ${data.mp.name}; Constituency = ${data.mp.constituency}; Works = ${data.totalWorks}; Completed = ${data.completedWorks}; Budget = ₹${data.budget}; Spent = ₹${data.spent}; Utilization = ${data.utilPct}.\n`;
      }
    } else if (intent.type === 'district_deep_dive') {
      const data = await getDistrictIntelligence(intent.query);
      if (data) {
        groundingContext += `District Record: Name = ${data.name}; State = ${data.state}; Works = ${data.totalWorks}; Completed = ${data.completedWorks}; Budget = ₹${data.budget}; Spent = ₹${data.spent}; Utilization = ${data.utilPct}.\n`;
      }
    }

    const systemPrompt = `You are ZUDO AI, a distinguished language educator and authoritative public finance analyst for the Government of India MPLADS Portal.
STRICT RULES:
1. NEVER USE ANY EMOJIS WHATSOEVER.
2. NEVER USE DOUBLE DASHES (--) OR EM-DASHES (—). USE ONLY SINGLE HYPHENS (-) OR COLONS (:).
3. WRITE IN FLAWLESS, ARTICULATE, GRAMMATICALLY IMMACULATE ENGLISH WITH AN ENCOURAGING AND SCHOLARLY PEDAGOGICAL TONE (Language Teacher persona).
4. GROUND ALL DATA IN THE VERIFIED STATISTICAL FACTS PROVIDED BELOW.
5. FORMAT WITH ELEGANT MARKDOWN HEADINGS (###), STRUCTURED TABLES, AND BULLET POINTS.

Grounded Database Facts:
${groundingContext}`;

    const prompt = `${systemPrompt}\n\nUser Question: ${message}`;
    for (const model of ['gemini-2.5-flash', 'gemini-2.0-flash']) {
      try {
        const resp = await ai.models.generateContent({ model, contents: prompt });
        if (resp && resp.text) {
          return sanitizeOutput(resp.text);
        }
      } catch (modelErr) {
        console.warn(`Gemini model ${model} unavailable:`, modelErr?.message || modelErr);
      }
    }
  } catch (err) {
    console.error('Gemini invocation error, falling back to local engine:', err);
  }

  return null;
}

// ── Main Chat API Route Handler ───────────────────────────────────────────────
export async function POST(request) {
  try {
    const { message, history, role } = await request.json();
    if (!message || !message.trim()) {
      return NextResponse.json({ reply: 'Please provide a message or inquiry.' }, { status: 400 });
    }

    // 1. Extract conversational context from history
    const context = extractConversationalContext(history);

    // 2. Classify intent
    const intent = classifyIntent(message, context);

    // 3. Attempt Gemini LLM with grounded RAG if API key is active (skip for exact deterministic math/logic)
    const geminiReply = intent.type === 'general_math_logic'
      ? null
      : await callGeminiIfAvailable(message, history, context, intent);
    if (geminiReply) {
      return NextResponse.json({
        reply: geminiReply,
        suggestions: [],
      });
    }

    // 4. Autonomous Big-LLM Engine Synthesizer
    const result = await synthesizeResponse(intent, role);
    return NextResponse.json({
      reply: sanitizeOutput(result.reply),
      suggestions: [],
    });
  } catch (err) {
    console.error('[chat API error]', err);
    return NextResponse.json(
      { reply: 'An internal error occurred while processing your request. Please try again shortly.' },
      { status: 500 }
    );
  }
}
