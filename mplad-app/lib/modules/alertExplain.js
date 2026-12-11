/**
 * Shared alert & detector explanation utilities (safe for server and client).
 * Translates raw database detector JSON and alert scores into clear reasons,
 * statutory rule references, key metrics, and related work IDs.
 */

export const DETECTOR_CATALOG = {
  D1: {
    code: 'D1',
    name: 'Duplicate & Overlapping Work',
    category: 'Non-Duplication Audit',
    statutoryRule: 'MPLADS Guidelines Sec. 3.12 - Prohibition of Duplicate Sanctions',
    summary: 'Matches another work with identical scope, locality, or agency.',
  },
  D2: {
    code: 'D2',
    name: 'Statistical Cost Outlier',
    category: 'Financial Deviation Audit',
    statutoryRule: 'Financial Propriety Standard - Peer Category Cost Band',
    summary: 'Sanctioned cost deviates steeply above local district peer median.',
  },
  D3: {
    code: 'D3',
    name: 'Execution Timeline Anomaly',
    category: 'Temporal Integrity Audit',
    statutoryRule: 'MPLADS Physical Milestone & Sanction-to-Completion Rules',
    summary: 'Unrealistic sanction-to-completion window or stalled execution delay.',
  },
  D4: {
    code: 'D4',
    name: 'Fiscal Q4 Rush Pattern',
    category: 'Expenditure Pacing Audit',
    statutoryRule: 'GFR Financial Year Pacing & Year-End Release Controls',
    summary: 'Disproportionate concentration of sanctions or payouts near FY close.',
  },
  D5: {
    code: 'D5',
    name: 'Contractor Concentration / Monopoly',
    category: 'Vendor Competition Audit',
    statutoryRule: 'Competitive Tendering & Single-Agency Dominance Check',
    summary: 'High share of works awarded to a single implementing vendor.',
  },
  D6: {
    code: 'D6',
    name: 'Geospatial Settlement Conflict',
    category: 'Geo-Coordinate Audit',
    statutoryRule: 'Geo-Tagged Asset Location Verification Mandate',
    summary: 'Work coordinates fall unusually far from nearest mapped habitation.',
  },
  D6_overlap: {
    code: 'D6_overlap',
    name: 'Spatial Cluster Overlap',
    category: 'Spatial Proximity Audit',
    statutoryRule: 'Site-Level De-Duplication & Asset Boundary Verification',
    summary: 'Multiple works of the same category cluster in tight proximity.',
  },
  D7: {
    code: 'D7',
    name: 'Statutory Guideline Violation',
    category: 'Permissibility & Threshold Audit',
    statutoryRule: 'MPLADS Annex-II Permissible List & Rs. 1,00,000 Minimum Floor',
    summary: 'Violates asset permissibility rules or statutory minimum work cost.',
  },
  D8: {
    code: 'D8',
    name: 'Cross-District Vendor Network',
    category: 'Network Risk Audit',
    statutoryRule: 'Cross-Jurisdiction Contractor Capacity & Split-Work Check',
    summary: 'Vendor operates simultaneously across multiple districts with overlaps.',
  },
  D9: {
    code: 'D9',
    name: 'Engineering Material & BOQ Vitals',
    category: 'CPWD Engineering Audit',
    statutoryRule: 'CPWD DSR 2021 + WPI Material-Vitals Benchmark',
    summary: 'Sanctioned amount diverges sharply from engineering material-vitals cost.',
  },
  ENSEMBLE: {
    code: 'ENSEMBLE',
    name: 'ZUDO AI Composite Risk Ensemble',
    category: 'Multi-Feature ML Score',
    statutoryRule: 'Multi-Factor Fraud Risk Fusion Model',
    summary: 'Combined ML probability indicates elevated multi-signal irregularity.',
  },
  SATELLITE: {
    code: 'SATELLITE',
    name: 'Satellite Change Verification',
    category: 'Earth Observation Audit',
    statutoryRule: 'Sentinel-2 Before/After Structural Change Verification',
    summary: 'Low structural ground change detected at reported asset coordinates.',
  },
};

export function sanitizeAlertText(text) {
  if (!text || typeof text !== 'string') return '';
  return text.replace(/\bLUDO AI\b/gi, 'ZUDO AI');
}

export function normalizeRiskScore(raw) {
  if (raw === null || raw === undefined || Number.isNaN(Number(raw))) return 0;
  const num = Number(raw);
  if (num > 0 && num <= 1) return Math.round(num * 100);
  return Math.round(Math.min(100, Math.max(0, num)));
}

export function normalizeDetectorCode(rawCode) {
  if (!rawCode) return 'GENERAL';
  const clean = String(rawCode).trim();
  if (clean.startsWith('VIOLATION_')) return clean.replace('VIOLATION_', '');
  return clean;
}

export function parseJsonSafe(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function fmtInr(n) {
  const num = Number(n);
  if (!num || Number.isNaN(num)) return '₹0';
  return `₹${Math.round(num).toLocaleString('en-IN')}`;
}

export function fmtPctRatio(n) {
  const num = Number(n);
  if (Number.isNaN(num)) return '0%';
  return `${Math.round(num * 100)}%`;
}

const D7_PROHIBITED_TERMS = [
  { term: 'temple', note: 'religious structure reference ("Temple")' },
  { term: 'mosque', note: 'religious structure reference ("Mosque")' },
  { term: 'church', note: 'religious structure reference ("Church")' },
  { term: 'gurudwara', note: 'religious structure reference ("Gurudwara")' },
  { term: 'dargah', note: 'religious structure reference ("Dargah")' },
  { term: 'ashram', note: 'religious/trust premises ("Ashram")' },
  { term: 'sevashram', note: 'trust/religious premises ("Sevashram")' },
  { term: 'shrine', note: 'religious structure reference ("Shrine")' },
  { term: 'statue', note: 'statue/monument installation ("Statue")' },
  { term: 'memorial', note: 'memorial structure ("Memorial")' },
  { term: 'house', note: 'private/individual property reference ("House")' },
  { term: 'private', note: 'private benefit/land keyword ("Private")' },
  { term: 'commercial', note: 'commercial facility keyword ("Commercial")' },
  { term: 'repair', note: 'non-durable maintenance/repair work ("Repair")' },
  { term: 'renovation', note: 'renovation of restricted/existing facility ("Renovation")' },
];

function detectD7Terms(title) {
  if (!title || typeof title !== 'string') return [];
  const lower = title.toLowerCase();
  const hits = [];
  for (const item of D7_PROHIBITED_TERMS) {
    const regex = new RegExp(`\\b${item.term}\\w*`, 'i');
    if (regex.test(lower)) hits.push(item.note);
  }
  return hits;
}

function formatVitalsList(vitals) {
  if (!vitals || typeof vitals !== 'object') return '';
  const labels = {
    bitumen_mt: 'Bitumen (MT)',
    aggregates_cum: 'Aggregates (cu.m)',
    cement_bags: 'Cement (bags)',
    steel_mt: 'Steel (MT)',
    duration_months: 'Est. Duration (months)',
  };
  const parts = [];
  for (const [k, v] of Object.entries(vitals)) {
    if (v === null || v === undefined) continue;
    parts.push(`${labels[k] || k.replace(/_/g, ' ')}: ${v}`);
  }
  return parts.join(' · ');
}

export function extractAlertDetectors(alertRow) {
  const ev = parseJsonSafe(alertRow?.evidence_json);
  const scores = [];
  if (ev && typeof ev === 'object' && !Array.isArray(ev)) {
    for (const [k, v] of Object.entries(ev)) {
      if (typeof v === 'number' && /^D\d|^ENSEMBLE|^SATELLITE/i.test(k)) {
        scores.push({
          code: normalizeDetectorCode(k),
          score: v,
          scorePct: normalizeRiskScore(v),
        });
      }
    }
  }
  if (scores.length === 0 && alertRow?.type) {
    scores.push({
      code: normalizeDetectorCode(alertRow.type),
      score: null,
      scorePct: null,
    });
  }
  return scores.sort((a, b) => (b.scorePct || 0) - (a.scorePct || 0));
}

export function explainDetection(rawCode, evidenceRaw, work = null, scoreRaw = null, tierRaw = null) {
  const code = normalizeDetectorCode(rawCode);
  const meta = DETECTOR_CATALOG[code] || {
    code,
    name: `${code} Compliance Check`,
    category: 'Automated Audit Signal',
    statutoryRule: 'MPLADS Guidelines & Financial Scrutiny Rules',
    summary: 'Flagged for supervisory verification.',
  };
  const ev = parseJsonSafe(evidenceRaw) || {};
  const scorePct = scoreRaw !== null && scoreRaw !== undefined ? normalizeRiskScore(scoreRaw) : null;
  const severity = (tierRaw || (scorePct >= 90 ? 'CRITICAL' : scorePct >= 75 ? 'HIGH' : 'MEDIUM')).toUpperCase();

  let headline = meta.name;
  let clearReason = meta.summary;
  let ruleViolated = meta.statutoryRule;
  const keyMetrics = [];
  const relatedWorkIds = [];

  if (code === 'D1') {
    const dupId = ev.duplicate_work_id || ev.matched_with;
    const amt = ev.amount ?? work?.sanctioned_amount;
    const dist = ev.district || work?.district_id;
    if (dupId) {
      relatedWorkIds.push(String(dupId));
      headline = `Duplicate Scope Match with Work #${dupId}`;
      const simText = ev.similarity !== undefined ? `${fmtPctRatio(ev.similarity)} similarity` : (ev.pattern || 'Identical work scope');
      const geoText = ev.geo_distance_km !== undefined ? ` located ${Number(ev.geo_distance_km).toFixed(1)} km apart` : '';
      clearReason = `ZUDO AI detected a probable duplicate sanction (${simText}) matching Work #${dupId}${dist ? ` in ${dist}` : ''}${geoText}. Both entries carry overlapping scope at ${fmtInr(amt)}, violating MPLADS non-duplication rules.`;
    } else if (ev.message) {
      clearReason = sanitizeAlertText(ev.message);
    }
    if (dupId) keyMetrics.push({ label: 'Matched Duplicate Work', value: `#${dupId}` });
    if (ev.similarity !== undefined) keyMetrics.push({ label: 'Scope Similarity', value: fmtPctRatio(ev.similarity) });
    if (amt) keyMetrics.push({ label: 'Flagged Amount', value: fmtInr(amt) });
    if (ev.pattern) keyMetrics.push({ label: 'Detected Pattern', value: ev.pattern });
  } else if (code === 'D2') {
    const cost = ev.cost ?? ev.amount ?? work?.sanctioned_amount;
    const median = ev.category_median ?? ev.peer_mean;
    const ratio = ev.deviation_ratio ?? (median > 0 && cost ? Number((cost / median).toFixed(2)) : null);
    headline = ratio ? `Cost Outlier - ${ratio}x Above Peer Median` : 'Statistical Cost Outlier Detected';
    clearReason = ev.message
      ? sanitizeAlertText(ev.message)
      : `The sanctioned cost of ${fmtInr(cost)} is ${ratio ? `${ratio}x higher than` : 'significantly above'} the district category median benchmark of ${fmtInr(median)}${ev.z_score !== undefined ? ` (Z-score: ${Number(ev.z_score).toFixed(1)})` : ''}. Excess over category median: ${fmtInr((cost || 0) - (median || 0))}. Requires itemized technical estimate justification.`;
    if (cost !== undefined) keyMetrics.push({ label: 'Sanctioned Cost', value: fmtInr(cost) });
    if (median !== undefined) keyMetrics.push({ label: 'Category Peer Median', value: fmtInr(median) });
    if (ratio !== null) keyMetrics.push({ label: 'Deviation Multiple', value: `${ratio}x median` });
    if (ev.z_score !== undefined) keyMetrics.push({ label: 'Statistical Z-Score', value: `${Number(ev.z_score).toFixed(2)}` });
  } else if (code === 'D3') {
    if (ev.pattern === 'SAME_DAY_FLASH_COMPLETION') {
      headline = `Same-Day Flash Completion (${ev.sanction_date || work?.sanction_date || 'Identical Dates'})`;
      clearReason = ev.message
        ? sanitizeAlertText(ev.message)
        : `High-value work (${fmtInr(ev.amount ?? work?.sanctioned_amount)}) records identical sanction and completion dates (${ev.sanction_date || work?.sanction_date}), indicating missing milestone tracking or post-facto regularisation.`;
      if (ev.sanction_date) keyMetrics.push({ label: 'Sanction Date', value: ev.sanction_date });
      if (ev.completion_date) keyMetrics.push({ label: 'Completion Date', value: ev.completion_date });
      if (ev.amount !== undefined) keyMetrics.push({ label: 'Work Amount', value: fmtInr(ev.amount) });
    } else {
      headline = 'Execution Timeline & Milestone Irregularity';
      clearReason = ev.message
        ? sanitizeAlertText(ev.message)
        : `Delay between fund release and execution start is ${ev.start_gap_days ?? 'N/A'} days with an expenditure ratio of ${fmtPctRatio(ev.spend_ratio)} on ${fmtInr(ev.amount ?? work?.sanctioned_amount)}.`;
      if (ev.start_gap_days !== undefined) keyMetrics.push({ label: 'Start Delay', value: `${ev.start_gap_days} days` });
      if (ev.spend_ratio !== undefined) keyMetrics.push({ label: 'Spend Ratio', value: fmtPctRatio(ev.spend_ratio) });
    }
  } else if (code === 'D7') {
    const amt = ev.amount ?? work?.sanctioned_amount ?? 0;
    const titleText = ev.title || work?.title || '';
    if (ev.violation_type === 'PROHIBITED_ASSET') {
      const termHits = detectD7Terms(titleText);
      headline = 'Prohibited / Restricted Asset Keyword Triggered';
      clearReason = `Statutory screening flagged this work for potential Annex-II non-permissibility${termHits.length ? ` due to ${termHits.join(', ')} appearing in the project title` : ''}. MPLADS funds cannot finance private/individual benefit works, places of worship, or non-community assets; public land ownership & community-wide access must be verified before closure.`;
      ruleViolated = 'MPLADS Guidelines Annex-II - Prohibited & Private-Premise Works';
      if (termHits.length) keyMetrics.push({ label: 'Title Trigger(s)', value: termHits.join(', ') });
      keyMetrics.push({ label: 'Violation Type', value: 'PROHIBITED_ASSET' });
      keyMetrics.push({ label: 'Sanctioned Amount', value: fmtInr(amt) });
    } else if (ev.violation_type === 'SUB_FLOOR_COST') {
      const shortfall = Math.max(0, 100000 - Number(amt || 0));
      headline = `Below Statutory Minimum Work Cost (${fmtInr(amt)})`;
      clearReason = `Sanctioned amount ${fmtInr(amt)} is ${fmtInr(shortfall)} below the mandatory MPLADS minimum threshold of ₹1,00,000 per work. Sub-floor sanctions carry fragmented/split-tender risk and require authority exception or consolidation.`;
      ruleViolated = 'MPLADS Guidelines - Statutory ₹1,00,000 Minimum Work Floor';
      keyMetrics.push({ label: 'Violation Type', value: 'SUB_FLOOR_COST' });
      keyMetrics.push({ label: 'Sanctioned Amount', value: fmtInr(amt) });
      keyMetrics.push({ label: 'Statutory Floor', value: '₹1,00,000' });
      keyMetrics.push({ label: 'Shortfall', value: fmtInr(shortfall) });
    } else {
      clearReason = ev.message ? sanitizeAlertText(ev.message) : `Statutory rule check D7 flagged violation type ${ev.violation_type || 'GENERAL'} (${fmtInr(amt)}).`;
      if (ev.violation_type) keyMetrics.push({ label: 'Violation Type', value: ev.violation_type });
    }
  } else if (code === 'D9') {
    const sanctioned = Number(ev.sanctioned ?? work?.sanctioned_amount ?? 0);
    const expected = Number(ev.engineering_expected ?? 0);
    const vitalsText = formatVitalsList(ev.vitals);
    if (ev.issue_code === 'SEVERE_UNDERBUDGET_TRAP' && expected > 0) {
      const pctBelow = Math.round(((expected - sanctioned) / expected) * 100);
      headline = `Severe Under-Budget Trap (${pctBelow}% Below Engineering Norm)`;
      clearReason = `${ev.message ? sanitizeAlertText(ev.message) : `Sanctioned ${fmtInr(sanctioned)} is ${pctBelow}% below the CPWD material-vitals cost estimate of ${fmtInr(expected)}.`} Under-budgeting well below raw material requirements indicates potential incomplete physical scope, substandard execution, or hidden tender splitting.`;
    } else if (ev.issue_code === 'UNEXPLAINED_MATERIAL_PREMIUM' && expected > 0) {
      const mult = (sanctioned / expected).toFixed(2);
      headline = `Unexplained Cost Premium (${mult}x Above CPWD/WPI Norm)`;
      clearReason = `${ev.message ? sanitizeAlertText(ev.message) : `Sanctioned ${fmtInr(sanctioned)} is ${mult}x above CPWD/WPI norm cost of ${fmtInr(expected)}.`} Excess above engineering benchmark (${fmtInr(sanctioned - expected)}) indicates possible over-invoicing or quantity padding.`;
    } else {
      clearReason = ev.message ? sanitizeAlertText(ev.message) : meta.summary;
    }
    if (ev.category) keyMetrics.push({ label: 'Inferred Asset Type', value: ev.category.replace(/_/g, ' ') });
    if (sanctioned) keyMetrics.push({ label: 'Sanctioned Cost', value: fmtInr(sanctioned) });
    if (expected) keyMetrics.push({ label: 'Engineering Expected', value: fmtInr(expected) });
    if (ev.terrain_mult !== undefined) keyMetrics.push({ label: 'Terrain Multiplier', value: `${ev.terrain_mult}x` });
    if (vitalsText) keyMetrics.push({ label: 'Material Vitals', value: vitalsText });
  } else if (code === 'D6' || code === 'D6_overlap' || code === 'D8' || code === 'ENSEMBLE' || code === 'SATELLITE') {
    if (ev.message) {
      clearReason = sanitizeAlertText(ev.message);
    } else if (code === 'D6') {
      clearReason = `Geo-coordinates are ${Number(ev.distance_km || 0).toFixed(1)} km from nearest mapped village (${ev.nearest_village || 'unknown'}).`;
    } else if (code === 'D6_overlap') {
      const members = ev.cluster_members || [];
      members.filter(Boolean).forEach(m => relatedWorkIds.push(String(m)));
      clearReason = `Spatial cluster overlap with works: ${members.join(', ')} (${ev.categories?.join(', ') || 'same sector'}).`;
    } else if (code === 'D8') {
      (ev.matched_works || []).filter(Boolean).forEach(m => relatedWorkIds.push(String(m)));
      clearReason = `Agency ${ev.agency_id} operates across ${ev.cross_districts} districts simultaneously with ${ev.dup_matches || 0} overlapping patterns.`;
    } else if (code === 'ENSEMBLE') {
      clearReason = `Ensemble model flagged high risk (log-amount ${ev.feature_values?.log_amount?.toFixed(2) || 'N/A'}, agency share ${fmtPctRatio(ev.feature_values?.agency_share || 0)}).`;
    }
  } else if (ev.message) {
    clearReason = sanitizeAlertText(ev.message);
  } else if (Object.keys(ev).length > 0) {
    const scoreKeys = Object.entries(ev).filter(([k, v]) => typeof v === 'number' && /^D\d/i.test(k));
    if (scoreKeys.length > 0) {
      clearReason = scoreKeys
        .map(([k, v]) => `${DETECTOR_CATALOG[normalizeDetectorCode(k)]?.name || k}: ${normalizeRiskScore(v)}% confidence`)
        .join(' · ');
    }
  }

  return {
    code,
    name: meta.name,
    category: meta.category,
    statutoryRule: ruleViolated,
    severity,
    scorePct,
    headline,
    clearReason,
    keyMetrics,
    relatedWorkIds,
  };
}

export function buildAlertSummary(alertRow, detections = [], work = null) {
  const alertDetectors = extractAlertDetectors(alertRow);
  const primaryCode = alertDetectors[0]?.code || normalizeDetectorCode(alertRow?.type);
  const matchedDetection =
    detections.find(d => normalizeDetectorCode(d.detector) === primaryCode) ||
    detections[0] ||
    null;

  if (matchedDetection) {
    const explained = explainDetection(
      matchedDetection.detector,
      matchedDetection.evidence_json,
      work,
      matchedDetection.score,
      matchedDetection.tier
    );
    return {
      primaryCode: explained.code,
      primaryLabel: explained.name,
      headline: explained.headline,
      reasonSummary: explained.clearReason,
      otherFlags: detections
        .filter(d => d.detector !== matchedDetection.detector)
        .map(d => `${normalizeDetectorCode(d.detector)} (${normalizeRiskScore(d.score)}%)`),
    };
  }

  const fallback = explainDetection(primaryCode, alertRow?.evidence_json, work, alertDetectors[0]?.score, alertRow?.severity);
  return {
    primaryCode: fallback.code,
    primaryLabel: fallback.name,
    headline: sanitizeAlertText(alertRow?.title) || fallback.headline,
    reasonSummary: fallback.clearReason,
    otherFlags: alertDetectors.slice(1).map(s => `${s.code} (${s.scorePct}%)`),
  };
}
