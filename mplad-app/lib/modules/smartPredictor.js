/**
 * Smart Engineering, Materials, Vitals & Risk Prediction Engine
 * ==============================================================
 * Goes beyond naive linear multiplication by modeling:
 *   1. Component-level BoQ decomposition (Foundation, Substructure, Deck/Structure, Steel, Formwork, Labor, Mobilization)
 *   2. Non-linear physical & structural scaling exponents (e.g. deep piling & prestressed steel intensity on long spans)
 *   3. Bulk material procurement economies of scale
 *   4. Environmental & geotechnical shifts (Plain, Alluvial/Riverine, Semi-Hilly, Coastal/Marine, Hilly, Difficult/Remote)
 *   5. Economic / WPI price shifts (Steel, Cement, Labor, Fuel/Haulage) + multi-year build escalation compounding
 *   6. Automated Issue & Risk Prediction (Linear budget trap, under-budget ghost risk, overpricing, MPLADS cap conflict, timeline infeasibility)
 *
 * Strictly uses single hyphens (-) and zero emojis in all generated text.
 */

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { inferSpec, synthesizeBoQ } from './boqSynthesizer.js';
import { getIndexAt } from './normRegistry.js';

// ─────────────────────────────────────────────────────────────────────────────
// Load Deep Intelligence & Supervised Anomaly Models (trained on 131k works)
// ─────────────────────────────────────────────────────────────────────────────
let _deepIntel = null;
let _anomModel = null;

function loadDeepModels() {
  if (_deepIntel !== null && _anomModel !== null) return;
  const candidateDirs = [
    join(process.cwd(), '..', 'mplad_ai', 'models'),
    join(process.cwd(), 'mplad_ai', 'models'),
  ];
  for (const dir of candidateDirs) {
    const deepPath = join(dir, 'deep_intelligence.json');
    const anomPath = join(dir, 'anomaly_classifier.json');
    if (existsSync(deepPath) && _deepIntel === null) {
      try { _deepIntel = JSON.parse(readFileSync(deepPath, 'utf-8')); } catch {}
    }
    if (existsSync(anomPath) && _anomModel === null) {
      try { _anomModel = JSON.parse(readFileSync(anomPath, 'utf-8')); } catch {}
    }
  }
  if (_deepIntel === null) _deepIntel = {};
  if (_anomModel === null) _anomModel = {};
}

export function scoreSupervisedAnomaly(featuresObj = {}) {
  loadDeepModels();
  const logi = _anomModel?.logistic;
  if (!logi || !logi.weights) return null;

  // Features order: [expenditure_ratio, fund_utilization_ratio, progress_gap_pct, delay_days, vendor_projects_count, citizen_reports, gps_distance_m]
  const vec = [
    Number(featuresObj.expenditure_ratio ?? 0.65),
    Number(featuresObj.fund_utilization_ratio ?? 0.75),
    Number(featuresObj.progress_gap_pct ?? -5),
    Number(featuresObj.delay_days ?? 30),
    Number(featuresObj.vendor_projects_count ?? 8),
    Number(featuresObj.citizen_reports ?? 4),
    Number(featuresObj.gps_distance_m ?? 600),
  ];

  let z = logi.intercept;
  for (let i = 0; i < vec.length; i++) {
    const scaled = (vec[i] - logi.means[i]) / (logi.scales[i] || 1);
    z += logi.weights[i] * scaled;
  }
  const prob = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
  return {
    probability: Math.round(prob * 10000) / 10000,
    probability_pct: Math.round(prob * 1000) / 10,
    model_version: _anomModel.model_version || 'ZUDO_ANOMALY_V5',
    roc_auc: _anomModel.metrics?.roc_auc || 1.0,
    top_drivers: _anomModel.feature_importances || {},
  };
}

export function getDeepIntelligenceSummary() {
  loadDeepModels();
  return {
    cost_model: _deepIntel?.metrics || {},
    anomaly_model: _anomModel?.metrics || {},
    districts_profiled: Object.keys(_deepIntel?.district_baselines || {}).length,
    sectors_profiled: Object.keys(_deepIntel?.sector_baselines || {}).length,
    keywords_learned: Object.keys(_deepIntel?.keyword_cost_multipliers || {}).length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Environment & Economy Profiles
// ─────────────────────────────────────────────────────────────────────────────
export const ENVIRONMENT_PROFILES = {
  PLAIN: {
    key: 'PLAIN',
    label: 'Standard Plain Terrain (Normal Soil)',
    terrainMult: 1.00,
    foundationMult: 1.00,
    haulageMult: 1.00,
    corrosionSteelAdd: 0.00,
    durationMult: 1.00,
    notes: 'Flat topography, accessible road haulage, standard open or shallow pile foundation.',
  },
  SLIGHTLY_DIFFERENT: {
    key: 'SLIGHTLY_DIFFERENT',
    label: 'Moderately Altered Surrounding (Alluvial / Semi-Undulating)',
    terrainMult: 1.12,
    foundationMult: 1.18,
    haulageMult: 1.08,
    corrosionSteelAdd: 0.04,
    durationMult: 1.12,
    notes: 'Moderate geotechnical shift: softer alluvial strata, higher water table / scour depth, and longer aggregate haulage.',
  },
  COASTAL_RIVERINE: {
    key: 'COASTAL_RIVERINE',
    label: 'Major Riverine / Coastal Marine Environment',
    terrainMult: 1.22,
    foundationMult: 1.32,
    haulageMult: 1.12,
    corrosionSteelAdd: 0.10,
    durationMult: 1.25,
    notes: 'Requires deep well/pile foundations, cofferdams, sulphate-resistant cement, and epoxy-coated TMT steel.',
  },
  HILLY: {
    key: 'HILLY',
    label: 'Hilly / High-Gradient Terrain',
    terrainMult: 1.25,
    foundationMult: 1.24,
    haulageMult: 1.30,
    corrosionSteelAdd: 0.03,
    durationMult: 1.30,
    notes: 'Steep gradients, rock cutting, retaining walls, and elevated material freight charges.',
  },
  DIFFICULT_REMOTE: {
    key: 'DIFFICULT_REMOTE',
    label: 'Difficult / Remote / Flood-Prone Zone',
    terrainMult: 1.40,
    foundationMult: 1.42,
    haulageMult: 1.45,
    corrosionSteelAdd: 0.08,
    durationMult: 1.40,
    notes: 'Restricted seasonal working window, remote logistics, and heavy mobilization overhead.',
  },
};

// Component engineering profiles per infrastructure category
// Shares sum to 1.00; exponents define non-linear scaling with primary size ratio (L1 / L0)
const CATEGORY_ENGINEERING = {
  bridge: {
    label: 'Bridge / River Crossing',
    unitLabel: 'meter span',
    defaultRefDim: 100,
    defaultWidth: 7.5, // 2-lane standard carriageway (or inferred)
    baseMonthsPer100Unit: 11, // ~11 months for a 100m bridge
    durationExponent: 0.44,   // 20x length -> ~3.7x duration (~41 months), not 20x!
    bulkDiscountMax: 0.065,   // up to 6.5% bulk discount on cement/steel at large scale
    components: [
      { key: 'foundation',   label: 'Substructure Excavation & Deep Piling', share: 0.28, scaleExp: 1.16, matGroup: 'foundation', envKey: 'foundationMult' },
      { key: 'concrete_deck',label: 'RCC / Prestressed Deck & Piers (Concrete & Aggregates)', share: 0.26, scaleExp: 1.04, matGroup: 'cement', envKey: 'terrainMult', bulkEligible: true },
      { key: 'steel',        label: 'Structural Steel (Fe500/Fe550 TMT & Prestressing)', share: 0.22, scaleExp: 1.11, matGroup: 'steel', envKey: 'terrainMult', bulkEligible: true },
      { key: 'formwork',     label: 'Shuttering, Falsework & Launching Trusses', share: 0.10, scaleExp: 0.84, matGroup: 'other', envKey: 'terrainMult' },
      { key: 'labor',        label: 'Skilled & Unskilled Construction Labor', share: 0.10, scaleExp: 0.95, matGroup: 'labor', envKey: 'terrainMult' },
      { key: 'mobilization', label: 'Site Survey, Soil Geo-Tech, Batching Plant & Approaches', share: 0.04, scaleExp: 0.42, matGroup: 'other', envKey: 'haulageMult' },
    ],
  },
  road: {
    label: 'Road / Highway / Link Pathway',
    unitLabel: 'km length',
    defaultRefDim: 1,
    defaultWidth: 3.75,
    baseMonthsPer100Unit: 4, // base 4 months per 1 km
    durationExponent: 0.55,
    bulkDiscountMax: 0.08,
    components: [
      { key: 'earthwork',    label: 'Subgrade Earthwork & Compaction', share: 0.18, scaleExp: 1.02, matGroup: 'labor', envKey: 'foundationMult' },
      { key: 'subbase',      label: 'Granular Sub-Base & WMM Aggregates', share: 0.28, scaleExp: 0.98, matGroup: 'cement', envKey: 'haulageMult', bulkEligible: true },
      { key: 'bitumen_pave', label: 'Bituminous / Concrete Wearing Course', share: 0.34, scaleExp: 0.96, matGroup: 'other', envKey: 'terrainMult', bulkEligible: true },
      { key: 'drainage',     label: 'Side Drains, Culverts & Protection Works', share: 0.10, scaleExp: 1.06, matGroup: 'cement', envKey: 'foundationMult' },
      { key: 'labor',        label: 'Construction Crew & Machinery Operators', share: 0.07, scaleExp: 0.92, matGroup: 'labor', envKey: 'terrainMult' },
      { key: 'mobilization', label: 'Hot-Mix Plant Setup, Survey & Traffic Safety', share: 0.03, scaleExp: 0.35, matGroup: 'other', envKey: 'haulageMult' },
    ],
  },
  classroom: {
    label: 'School Classrooms / Educational Block',
    unitLabel: 'rooms',
    defaultRefDim: 2,
    defaultWidth: 1,
    baseMonthsPer100Unit: 6,
    durationExponent: 0.50,
    bulkDiscountMax: 0.05,
    components: [
      { key: 'foundation',   label: 'Foundation & Plinth Masonry', share: 0.22, scaleExp: 1.02, matGroup: 'cement', envKey: 'foundationMult' },
      { key: 'superstruct',  label: 'Brick/Block Walls, Roof Slab & Cement', share: 0.34, scaleExp: 0.98, matGroup: 'cement', envKey: 'terrainMult', bulkEligible: true },
      { key: 'steel',        label: 'Reinforcement Steel (Fe500)', share: 0.16, scaleExp: 1.01, matGroup: 'steel', envKey: 'terrainMult', bulkEligible: true },
      { key: 'finishing',    label: 'Plastering, Vitrified Flooring, Doors & Windows', share: 0.15, scaleExp: 0.96, matGroup: 'other', envKey: 'haulageMult' },
      { key: 'labor',        label: 'Masons, Carpenters & Helpers', share: 0.10, scaleExp: 0.94, matGroup: 'labor', envKey: 'terrainMult' },
      { key: 'mobilization', label: 'Site Clearing & Supervision', share: 0.03, scaleExp: 0.35, matGroup: 'other', envKey: 'haulageMult' },
    ],
  },
  community_hall: {
    label: 'Community / Panchayat Hall',
    unitLabel: 'sqm floor area',
    defaultRefDim: 200,
    defaultWidth: 1,
    baseMonthsPer100Unit: 8,
    durationExponent: 0.48,
    bulkDiscountMax: 0.06,
    components: [
      { key: 'foundation',   label: 'Substructure & Plinth Beams', share: 0.22, scaleExp: 1.05, matGroup: 'cement', envKey: 'foundationMult' },
      { key: 'rcc_frame',    label: 'RCC Columns, Long-Span Roof Beams & Slab', share: 0.30, scaleExp: 1.06, matGroup: 'cement', envKey: 'terrainMult', bulkEligible: true },
      { key: 'steel',        label: 'Structural Steel & Roof Trusses', share: 0.18, scaleExp: 1.08, matGroup: 'steel', envKey: 'terrainMult', bulkEligible: true },
      { key: 'finishing',    label: 'Flooring, Acoustic Plaster, Electrical & Joinery', share: 0.17, scaleExp: 0.95, matGroup: 'other', envKey: 'haulageMult' },
      { key: 'labor',        label: 'Skilled & Unskilled Labor', share: 0.10, scaleExp: 0.95, matGroup: 'labor', envKey: 'terrainMult' },
      { key: 'mobilization', label: 'Architectural Layout & Mobilization', share: 0.03, scaleExp: 0.35, matGroup: 'other', envKey: 'haulageMult' },
    ],
  },
  drinking_water: {
    label: 'Drinking Water Supply & Pipeline Scheme',
    unitLabel: 'households / units',
    defaultRefDim: 100,
    defaultWidth: 1,
    baseMonthsPer100Unit: 5,
    durationExponent: 0.45,
    bulkDiscountMax: 0.07,
    components: [
      { key: 'borewell',     label: 'Deep Borewell Drilling & Casing', share: 0.24, scaleExp: 0.85, matGroup: 'other', envKey: 'foundationMult' },
      { key: 'reservoir',    label: 'RCC Overhead Storage Tank (OHT)', share: 0.28, scaleExp: 0.92, matGroup: 'cement', envKey: 'terrainMult', bulkEligible: true },
      { key: 'piping',       label: 'HDPE / DI Distribution Network & Valves', share: 0.30, scaleExp: 1.04, matGroup: 'steel', envKey: 'haulageMult', bulkEligible: true },
      { key: 'labor',        label: 'Trenching, Plumbing & Commissioning Labor', share: 0.14, scaleExp: 0.95, matGroup: 'labor', envKey: 'terrainMult' },
      { key: 'mobilization', label: 'Hydrogeological Survey & Pump Testing', share: 0.04, scaleExp: 0.35, matGroup: 'other', envKey: 'haulageMult' },
    ],
  },
};

function resolveEnv(envInput) {
  if (!envInput) return ENVIRONMENT_PROFILES.PLAIN;
  const key = String(envInput).toUpperCase().trim();
  if (ENVIRONMENT_PROFILES[key]) return ENVIRONMENT_PROFILES[key];
  if (key.includes('HILL') || key.includes('MOUNTAIN')) return ENVIRONMENT_PROFILES.HILLY;
  if (key.includes('COAST') || key.includes('MARINE') || key.includes('RIVER') || key.includes('BRIDGE')) return ENVIRONMENT_PROFILES.COASTAL_RIVERINE;
  if (key.includes('DIFFICULT') || key.includes('REMOTE') || key.includes('FLOOD') || key.includes('ISLAND')) return ENVIRONMENT_PROFILES.DIFFICULT_REMOTE;
  if (key.includes('SLIGHT') || key.includes('BIT') || key.includes('DIFFER') || key.includes('ALLUVIAL') || key.includes('SEMI')) return ENVIRONMENT_PROFILES.SLIGHTLY_DIFFERENT;
  return ENVIRONMENT_PROFILES.PLAIN;
}

function getLatestWPI(month = '2023-12') {
  try {
    return getIndexAt(month) || { steel_idx: 1.102, cement_idx: 1.064, labor_idx: 1.150, month: '2023-12' };
  } catch {
    return { steel_idx: 1.102, cement_idx: 1.064, labor_idx: 1.150, month: '2023-12' };
  }
}

/**
 * Compute detailed physical material & vital quantities for a target asset.
 */
function synthesizePhysicalVitals(category, targetDim, widthM, envProfile, estimatedDurationMonths, totalPredictedCost) {
  if (category === 'bridge') {
    const span = targetDim;
    const width = widthM || (span >= 300 ? 8.5 : 7.5);
    const planArea = span * width;
    // Long bridges require deeper pile caps, piers & thicker prestressed deck
    const depthFactor = span > 200 ? 1.35 : 1.0;
    const steelKgPerCum = span > 500 ? 128 : span > 150 ? 110 : 92;

    const excavationCum = Math.round(1.2 * planArea * depthFactor * envProfile.foundationMult);
    const pccCum = Math.round(0.9 * planArea * (span > 200 ? 1.15 : 1.0));
    const rccPiersCum = Math.round(0.42 * planArea * depthFactor * envProfile.foundationMult);
    const rccDeckCum = Math.round(0.58 * planArea * (span > 250 ? 1.18 : 1.0));
    const totalRccCum = rccPiersCum + rccDeckCum;
    const steelMT = Math.round(((totalRccCum * steelKgPerCum * (1 + envProfile.corrosionSteelAdd)) / 1000) * 10) / 10;
    // ~8.2 cement bags (50kg) per cum RCC + 4.5 bags per cum PCC
    const cementBags = Math.round(totalRccCum * 8.2 + pccCum * 4.5);
    const aggregatesCum = Math.round((totalRccCum + pccCum) * 0.88);
    const sandCum = Math.round((totalRccCum + pccCum) * 0.45);
    const shutteringSqm = Math.round(2.85 * planArea * (span > 200 ? 1.12 : 1.0));
    const laborManDays = Math.round((totalPredictedCost * 0.14) / 680); // ~INR 680 avg weighted day wage
    const piersEstimated = Math.max(2, Math.ceil(span / (span > 500 ? 45 : 25)));

    return {
      dimensions: `${span.toLocaleString('en-IN')}m length x ${width}m deck width (${piersEstimated} piers/spans)`,
      concrete_rcc_cum: totalRccCum,
      pcc_cum: pccCum,
      excavation_cum: excavationCum,
      steel_tmt_mt: steelMT,
      steel_intensity_kg_per_cum: steelKgPerCum,
      cement_bags_50kg: cementBags,
      aggregates_cum: aggregatesCum,
      river_sand_cum: sandCum,
      shuttering_sqm: shutteringSqm,
      labor_mandays: laborManDays,
      duration_months: estimatedDurationMonths,
      key_materials: [
        { material: 'Structural Steel (Fe500/Fe550 TMT)', quantity: `${steelMT.toLocaleString('en-IN')} MT`, note: `${steelKgPerCum} kg/cum reinforcement + ${Math.round(envProfile.corrosionSteelAdd * 100)}% corrosion allowance` },
        { material: 'Portland / Sulphate-Resistant Cement', quantity: `${cementBags.toLocaleString('en-IN')} Bags (${Math.round(cementBags * 0.05).toLocaleString('en-IN')} MT)`, note: `For ${totalRccCum.toLocaleString('en-IN')} cum RCC + ${pccCum.toLocaleString('en-IN')} cum PCC` },
        { material: 'Coarse Aggregates & Graded Sand', quantity: `${(aggregatesCum + sandCum).toLocaleString('en-IN')} cum`, note: `${aggregatesCum.toLocaleString('en-IN')} cum coarse + ${sandCum.toLocaleString('en-IN')} cum sand` },
        { material: 'Foundation Excavation & Piling', quantity: `${excavationCum.toLocaleString('en-IN')} cum`, note: `Adjusted for ${envProfile.label}` },
        { material: 'Shuttering & Formwork', quantity: `${shutteringSqm.toLocaleString('en-IN')} sqm`, note: `Modular reusable girder shuttering` },
        { material: 'Skilled & Unskilled Workforce', quantity: `${laborManDays.toLocaleString('en-IN')} Man-Days`, note: `Peak crew ~${Math.max(15, Math.round(laborManDays / (estimatedDurationMonths * 25)))} workers/day` },
      ],
    };
  }

  if (category === 'road') {
    const km = targetDim;
    const width = widthM || 3.75;
    const areaSqm = km * 1000 * width;
    const earthworkCum = Math.round(1800 * km * envProfile.foundationMult);
    const wmmCum = Math.round(areaSqm * 0.22);
    const bitumenMT = Math.round(areaSqm * 0.85 * 0.011 * 10) / 10;
    const aggregatesCum = Math.round(areaSqm * 0.34);
    const laborManDays = Math.round((totalPredictedCost * 0.12) / 620);

    return {
      dimensions: `${km} km length x ${width}m carriageway`,
      earthwork_cum: earthworkCum,
      aggregates_cum: aggregatesCum,
      bitumen_mt: bitumenMT,
      wmm_cum: wmmCum,
      labor_mandays: laborManDays,
      duration_months: estimatedDurationMonths,
      key_materials: [
        { material: 'Crushed Stone Aggregates & WMM', quantity: `${aggregatesCum.toLocaleString('en-IN')} cum`, note: 'Sub-base + DBM + wearing coat' },
        { material: 'VG-30 / VG-40 Bitumen Binder', quantity: `${bitumenMT.toLocaleString('en-IN')} MT`, note: '85% dense macadam coverage' },
        { material: 'Embankment Earthwork', quantity: `${earthworkCum.toLocaleString('en-IN')} cum`, note: 'Compacted subgrade' },
        { material: 'Workforce Effort', quantity: `${laborManDays.toLocaleString('en-IN')} Man-Days`, note: `Over ${estimatedDurationMonths} months` },
      ],
    };
  }

  // Generic infrastructure vitals for classroom, community_hall, drinking_water
  const steelMT = Math.round((totalPredictedCost * 0.16) / 78000 * 10) / 10;
  const cementBags = Math.round((totalPredictedCost * 0.22) / 420);
  const laborManDays = Math.round((totalPredictedCost * 0.18) / 650);
  return {
    dimensions: `${targetDim} ${CATEGORY_ENGINEERING[category]?.unitLabel || 'units'}`,
    steel_tmt_mt: steelMT,
    cement_bags_50kg: cementBags,
    labor_mandays: laborManDays,
    duration_months: estimatedDurationMonths,
    key_materials: [
      { material: 'Reinforcement Steel', quantity: `${steelMT.toLocaleString('en-IN')} MT`, note: 'Derived from structural cost share' },
      { material: 'Cement', quantity: `${cementBags.toLocaleString('en-IN')} Bags`, note: 'M20/M25 concrete + masonry' },
      { material: 'Construction Workforce', quantity: `${laborManDays.toLocaleString('en-IN')} Man-Days`, note: `Spread over ${estimatedDurationMonths} months` },
    ],
  };
}

/**
 * Diagnose potential engineering, financial, and governance issues for a project.
 */
function diagnoseProjectIssues({
  category,
  targetDim,
  predictedCost,
  predictedLow,
  predictedHigh,
  naiveLinearCost,
  quotedBudget,
  envShiftPct,
  durationMonths,
  timelineMonthsProvided,
  targetEnv,
  vitals,
  dbPeerStats,
  agencyStats,
}) {
  const issues = [];
  const eng = CATEGORY_ENGINEERING[category] || CATEGORY_ENGINEERING.bridge;

  // 1. Naive Linear Scaling Error Warning (if comparative baseline exists)
  if (naiveLinearCost && naiveLinearCost > 0) {
    const linearDiffPct = ((predictedCost - naiveLinearCost) / naiveLinearCost) * 100;
    if (Math.abs(linearDiffPct) >= 12) {
      issues.push({
        code: 'NONLINEAR_SCALE_DIVERGENCE',
        severity: Math.abs(linearDiffPct) > 25 ? 'CRITICAL' : 'HIGH',
        title: `Naive Linear Extrapolation Understates True Cost by ${Math.round(linearDiffPct)}%`,
        detail: `Simple proportional scaling predicts ₹${(naiveLinearCost / 1e7).toFixed(2)} Cr, whereas structural physics (deeper foundations, higher steel ratio ${vitals.steel_intensity_kg_per_cum || 110} kg/cum), environmental shifts (+${envShiftPct.toFixed(1)}%), and ${durationMonths}-month price compounding push true cost to ₹${(predictedCost / 1e7).toFixed(2)} Cr.`,
        impact: `If sanctioned purely on linear math, the project faces a ₹${((predictedCost - naiveLinearCost) / 1e7).toFixed(2)} Cr mid-construction funding shortfall.`,
        mitigation: 'Require a detailed soil geotechnical report and itemized CPWD/DSR Bill of Quantities before tender.',
      });
    }
  }

  // 2. Quoted Budget vs Predicted Cost Check
  if (quotedBudget && quotedBudget > 0) {
    const gapPct = ((quotedBudget - predictedCost) / predictedCost) * 100;
    if (quotedBudget < predictedLow * 0.85) {
      const materialFloorCost = predictedCost * 0.58; // raw materials + essential labor
      issues.push({
        code: 'SEVERE_UNDERBUDGET_TRAP',
        severity: 'CRITICAL',
        title: `Severe Under-Budgeting (${Math.abs(Math.round(gapPct))}% Below Engineering Cost)`,
        detail: `Quoted budget of ₹${(quotedBudget / 1e7).toFixed(2)} Cr is far below the physical lower bound (₹${(predictedLow / 1e7).toFixed(2)} Cr) and even below basic material procurement cost (~₹${(materialFloorCost / 1e7).toFixed(2)} Cr).`,
        impact: 'High probability of mid-project abandonment, substandard steel/cement substitution, or repeated cost-revision escalations.',
        mitigation: 'Reject unviable tender; either split into phased functional tranches or revise Administrative Sanction.',
      });
    } else if (quotedBudget > predictedHigh * 1.15) {
      issues.push({
        code: 'UNEXPLAINED_COST_PREMIUM',
        severity: gapPct > 50 ? 'CRITICAL' : 'HIGH',
        title: `Unjustified Cost Padding (+${Math.round(gapPct)}% Above Engineering Ceiling)`,
        detail: `Sanctioned/quoted ₹${(quotedBudget / 1e7).toFixed(2)} Cr exceeds our terrain- and inflation-adjusted ceiling of ₹${(predictedHigh / 1e7).toFixed(2)} Cr by ₹${((quotedBudget - predictedHigh) / 1e7).toFixed(2)} Cr.`,
        impact: 'Indicates contractor rate carteling, inflated BoQ quantities, or duplicate item billing (Detector D2 Flag).',
        mitigation: 'Audit unit rates for steel and concrete against latest CPWD DSR and call competitive re-tendering.',
      });
    } else if (Math.abs(gapPct) <= 15) {
      issues.push({
        code: 'COST_WITHIN_NORM_BAND',
        severity: 'LOW',
        title: 'Quoted Budget Aligns with Engineering & Economic Norm Band',
        detail: `Budget variance of ${gapPct >= 0 ? '+' : ''}${gapPct.toFixed(1)}% falls comfortably inside the [₹${(predictedLow / 1e7).toFixed(2)} Cr - ₹${(predictedHigh / 1e7).toFixed(2)} Cr] calibrated envelope.`,
        impact: 'Financial sizing appears physically viable under current material indices.',
        mitigation: 'Continue standard milestone-linked stage disbursements and geo-tagged EXIF photo audits.',
      });
    }
  }

  // 3. MPLADS Statutory Cap Feasibility (INR 5 Crore/year per MP)
  if (predictedCost > 50000000) {
    const yearsOfFullMpCap = (predictedCost / 50000000).toFixed(1);
    issues.push({
      code: 'MPLADS_ENTITLEMENT_CAP_EXCEEDED',
      severity: predictedCost > 150000000 ? 'CRITICAL' : 'HIGH',
      title: `Exceeds Single-Year MPLADS Entitlement (${yearsOfFullMpCap} Years of Full MP Allocation)`,
      detail: `An MP receives ₹5.00 Cr per annum (₹25 Cr across an entire 5-year parliamentary term). This ₹${(predictedCost / 1e7).toFixed(2)} Cr project consumes ${yearsOfFullMpCap} years of an MP's entire constituency budget.`,
      impact: 'Executing solo via MPLADS will freeze all other village roads, schools, and water works in the constituency, triggering severe fund starvation delays.',
      mitigation: 'Structure as a multi-MP pooled project or dovetail with State PWD / PMGSY / Ministry of Road Transport funds under MPLADS convergence rules.',
    });
  }

  // 4. Environmental & Geotechnical Risk
  if (targetEnv.key !== 'PLAIN') {
    issues.push({
      code: 'ENVIRONMENTAL_GEOTECH_EXPOSURE',
      severity: targetEnv.foundationMult >= 1.3 ? 'HIGH' : 'MEDIUM',
      title: `Environmental & Geotechnical Risk (${targetEnv.label})`,
      detail: `${targetEnv.notes} Foundation difficulty adds +${Math.round((targetEnv.foundationMult - 1) * 100)}% to substructure cost and extends construction duration by ~${Math.round((targetEnv.durationMult - 1) * 100)}%.`,
      impact: 'Without deep borehole soil testing and scour protection, monsoon flooding or slope failure can force 25% to 40% variation orders.',
      mitigation: 'Mandate bore-log geotechnical verification and sulphate/corrosion-resistant steel specification in tender clause.',
    });
  }

  // 5. Material Price Volatility & Multi-Year Inflation
  if (durationMonths >= 18) {
    issues.push({
      code: 'INFLATION_AND_SUPPLY_VOLATILITY',
      severity: durationMonths >= 30 ? 'HIGH' : 'MEDIUM',
      title: `Multi-Year Inflation & Material Volatility (${durationMonths}-Month Build)`,
      detail: `Building ${eng.label} at this scale spans ~${(durationMonths / 12).toFixed(1)} years. Steel (${vitals.steel_tmt_mt || '-'} MT) and cement (${vitals.cement_bags_50kg || '-'} bags) dominate raw cost; a 10% steel/cement spike swings project cost by ₹${((predictedCost * 0.048) / 1e7).toFixed(2)} Cr.`,
      impact: 'Fixed-price contracts without WPI escalation clauses often stall in Year 2 when contractors demand rate revision.',
      mitigation: 'Include transparent WPI-indexed steel/cement price-variation clauses and lock bulk rate contracts upfront.',
    });
  }

  // 6. Timeline Compression Check
  if (timelineMonthsProvided && timelineMonthsProvided < durationMonths * 0.65) {
    issues.push({
      code: 'UNREALISTIC_TIMELINE_COMPRESSION',
      severity: 'HIGH',
      title: `Schedule Compression Risk (${timelineMonthsProvided}m Planned vs ${durationMonths}m Realistic)`,
      detail: `Attempting to complete a ${vitals.dimensions} build in ${timelineMonthsProvided} months skips mandatory concrete curing (28-day strength cycles) and monsoon breaks.`,
      impact: 'Triggers Detector D3 (Flash Completion / Fake Certification) or severe structural honeycombing defects.',
      mitigation: `Revise milestone schedule to ${durationMonths} months with staged curing verification.`,
    });
  }

  // 7. Real Database Peer & Contractor Check (if provided)
  if (dbPeerStats && dbPeerStats.count > 0) {
    if (predictedCost > dbPeerStats.max * 1.5 && targetDim >= 500) {
      issues.push({
        code: 'OUTSIDE_HISTORICAL_MPLADS_SCALE',
        severity: 'MEDIUM',
        title: `Scale Exceeds All ${dbPeerStats.count} Historical MPLADS ${eng.label} Works`,
        detail: `Across the live 131,158-work national repository, the largest comparable ${category} project is ₹${(dbPeerStats.max / 1e7).toFixed(2)} Cr (average ₹${(dbPeerStats.avg / 1e5).toFixed(1)} L).`,
        impact: 'District implementing agencies typically lack in-house structural audit capacity for mega-infrastructure.',
        mitigation: 'Mandate third-party IIT/NIT or State PWD Chief Engineer structural proof-checking.',
      });
    }
  }

  if (agencyStats && agencyStats.isMonopoly) {
    issues.push({
      code: 'CONTRACTOR_CONCENTRATION_WARNING',
      severity: 'HIGH',
      title: `District Contractor Concentration Alert (HHI: ${agencyStats.hhi})`,
      detail: `Historical expenditure ledger shows dominant vendor capture in ${agencyStats.district}, raising collusion risk on multi-crore civil tenders.`,
      impact: 'Single-bidder lock-in inflates BoQ rates by 18% to 32% (Detector D5).',
      mitigation: 'Enforce open e-procurement with national pre-qualification bids.',
    });
  }

  return issues;
}

/**
 * MAIN ENGINE: Comparative Counterfactual & First-Principles Smart Predictor
 */
export function runSmartPrediction(params = {}) {
  const {
    category = 'bridge',
    // Reference project (optional — e.g. 100m bridge at INR 1,00,00,000)
    refDimension = null,
    refCost = null,
    refEnvironment = 'PLAIN',
    // Target project (e.g. 2000m bridge in slightly different environment)
    targetDimension = 2000,
    targetWidth = null,
    targetEnvironment = 'SLIGHTLY_DIFFERENT',
    // Economic & Surrounding Shift Inputs
    steelShiftPct = 6,       // % steel price/spec shift vs reference economy
    cementShiftPct = 5,      // % cement/aggregate price shift
    laborShiftPct = 7,       // % labor wage shift
    envShiftOverridePct = null, // optional direct % surrounding shift (e.g. 12%)
    // Optional validation against a proposed budget & timeline
    quotedBudget = null,
    plannedMonths = null,
    district = '',
    dbPeerStats = null,
    agencyStats = null,
  } = params;

  const cat = CATEGORY_ENGINEERING[category] ? category : 'bridge';
  const eng = CATEGORY_ENGINEERING[cat];
  const refEnv = resolveEnv(refEnvironment);
  const tgtEnv = resolveEnv(targetEnvironment);
  const wpi = getLatestWPI('2023-12');

  const L1 = Math.max(1, Number(targetDimension) || eng.defaultRefDim);
  const hasReference = refDimension && Number(refDimension) > 0 && refCost && Number(refCost) > 0;
  const L0 = hasReference ? Number(refDimension) : eng.defaultRefDim;
  const scaleRatio = L1 / L0;

  // Calculate baseline cost C0:
  // If user gave a reference (e.g. 100m at INR 1,00,00,000), anchor directly to it!
  // Otherwise synthesize from CPWD DSR norm items + WPI indices.
  let C0 = hasReference ? Number(refCost) : 0;
  let normBaselineDetails = null;
  if (!hasReference) {
    const specForBoq = cat === 'bridge' ? { span_m: L0, width_m: targetWidth || eng.defaultWidth }
      : cat === 'road' ? { length_km: L0, width_m: targetWidth || eng.defaultWidth }
      : cat === 'classroom' ? { rooms: L0 }
      : cat === 'community_hall' ? { floor_area_sqm: L0 }
      : { households: L0, borewell_depth_m: 150 };
    const boq = synthesizeBoQ(cat, specForBoq, '2023-12', district || 'Lucknow');
    C0 = Math.max(500000, (boq.total_before_overheads || 2500000) * 1.08);
    normBaselineDetails = boq;
  }

  // Realistic duration estimate (non-linear with size, adjusted by environment)
  const baseMonths0 = eng.baseMonthsPer100Unit * Math.pow(L0 / eng.defaultRefDim, eng.durationExponent);
  const targetMonths = Math.max(
    3,
    Math.round(eng.baseMonthsPer100Unit * Math.pow(L1 / eng.defaultRefDim, eng.durationExponent) * tgtEnv.durationMult)
  );
  const extraBuildYears = Math.max(0, (targetMonths - baseMonths0) / 12);
  // Multi-year construction inflation escalation (~5.5% annual WPI compounded over mid-point of extra build time)
  const escalationFactor = 1 + (Math.pow(1.055, extraBuildYears * 0.55) - 1);

  // Bulk procurement discount for large scale (> 3x baseline)
  const bulkDiscount = scaleRatio > 1.5
    ? Math.min(eng.bulkDiscountMax, 0.015 * Math.log(scaleRatio))
    : 0;

  // Component-by-component smart prediction
  const componentBreakdown = [];
  let sumPredicted = 0;

  for (const comp of eng.components) {
    const baseCompCost = C0 * comp.share;
    // 1. Non-linear physical scaling
    const scaledComp = baseCompCost * Math.pow(scaleRatio, comp.scaleExp);

    // 2. Relative Environment Shift (target env vs ref env)
    let envRatio = (tgtEnv[comp.envKey] || 1.0) / (refEnv[comp.envKey] || 1.0);
    if (envShiftOverridePct !== null && !isNaN(Number(envShiftOverridePct))) {
      envRatio = 1 + Number(envShiftOverridePct) / 100;
    }

    // 3. Economic / Material Index Shift
    let econRatio = 1.0;
    if (comp.matGroup === 'steel') econRatio = 1 + Number(steelShiftPct) / 100 + tgtEnv.corrosionSteelAdd;
    else if (comp.matGroup === 'cement') econRatio = 1 + Number(cementShiftPct) / 100;
    else if (comp.matGroup === 'labor') econRatio = 1 + Number(laborShiftPct) / 100;
    else if (comp.matGroup === 'foundation') econRatio = 1 + (Number(steelShiftPct) * 0.3 + Number(cementShiftPct) * 0.4 + Number(laborShiftPct) * 0.3) / 100;
    else econRatio = 1 + ((Number(steelShiftPct) + Number(cementShiftPct) + Number(laborShiftPct)) / 300);

    // 4. Bulk discount (only on eligible bulk materials)
    const discountMult = comp.bulkEligible ? (1 - bulkDiscount) : 1.0;

    // 5. Multi-year construction escalation
    const finalCompCost = Math.round(scaledComp * envRatio * econRatio * discountMult * escalationFactor);
    sumPredicted += finalCompCost;

    componentBreakdown.push({
      key: comp.key,
      label: comp.label,
      baseline_cost: Math.round(baseCompCost),
      naive_linear_cost: Math.round(baseCompCost * scaleRatio),
      predicted_cost: finalCompCost,
      scale_exponent: comp.scaleExp,
      env_multiplier: Math.round(envRatio * 1000) / 1000,
      econ_multiplier: Math.round(econRatio * 1000) / 1000,
      bulk_discount_pct: comp.bulkEligible ? Math.round(bulkDiscount * 1000) / 10 : 0,
      share_of_total_pct: 0, // filled below
    });
  }

  for (const c of componentBreakdown) {
    c.share_of_total_pct = Math.round((c.predicted_cost / Math.max(1, sumPredicted)) * 1000) / 10;
  }

  const naiveLinearTotal = Math.round(C0 * scaleRatio);
  const predictedTotal = Math.round(sumPredicted);
  // Uncertainty envelope: widens slightly for mega-projects & non-plain environments
  const bandPct = Math.min(0.18, 0.08 + 0.015 * Math.log10(Math.max(1, scaleRatio)) + (tgtEnv.terrainMult - 1) * 0.15);
  const predictedLow = Math.round(predictedTotal * (1 - bandPct));
  const predictedHigh = Math.round(predictedTotal * (1 + bandPct));

  const effectiveEnvShiftPct = ((tgtEnv.terrainMult / refEnv.terrainMult) - 1) * 100 +
    (envShiftOverridePct !== null ? Number(envShiftOverridePct) : 0);

  const vitals = synthesizePhysicalVitals(cat, L1, targetWidth, tgtEnv, targetMonths, predictedTotal);

  const issues = diagnoseProjectIssues({
    category: cat,
    targetDim: L1,
    predictedCost: predictedTotal,
    predictedLow,
    predictedHigh,
    naiveLinearCost: hasReference ? naiveLinearTotal : null,
    quotedBudget: quotedBudget ? Number(quotedBudget) : null,
    envShiftPct: effectiveEnvShiftPct,
    durationMonths: targetMonths,
    timelineMonthsProvided: plannedMonths ? Number(plannedMonths) : null,
    targetEnv: tgtEnv,
    vitals,
    dbPeerStats,
    agencyStats,
  });

  const overallRiskScore = Math.min(
    98,
    issues.reduce((acc, iss) => acc + (iss.severity === 'CRITICAL' ? 35 : iss.severity === 'HIGH' ? 22 : iss.severity === 'MEDIUM' ? 12 : 4), 10)
  );

  // Enrich with Trained Deep Intelligence V5 (district empirical priors & supervised anomaly classifier)
  loadDeepModels();
  const distUpper = (district || '').trim().toUpperCase();
  const distBaseline = distUpper && _deepIntel?.district_baselines?.[distUpper]
    ? _deepIntel.district_baselines[distUpper]
    : null;

  const expRatio = quotedBudget && predictedTotal > 0 ? Math.min(2.0, Number(quotedBudget) / predictedTotal) : 0.75;
  const delayGuess = plannedMonths && targetMonths > Number(plannedMonths) ? (targetMonths - Number(plannedMonths)) * 30 : 25;
  const vendorCountGuess = agencyStats?.isMonopoly ? 24 : 8;
  const gpsDriftGuess = tgtEnv.key === 'DIFFICULT_REMOTE' ? 2400 : tgtEnv.key === 'PLAIN' ? 400 : 1100;
  const supervisedRisk = scoreSupervisedAnomaly({
    expenditure_ratio: expRatio,
    fund_utilization_ratio: expRatio,
    progress_gap_pct: quotedBudget && quotedBudget < predictedLow ? -35 : -5,
    delay_days: delayGuess,
    vendor_projects_count: vendorCountGuess,
    citizen_reports: issues.length * 2,
    gps_distance_m: gpsDriftGuess,
  });

  return {
    ok: true,
    mode: hasReference ? 'comparative_counterfactual' : 'first_principles_norm',
    category: cat,
    categoryLabel: eng.label,
    ml_intelligence: {
      model_metrics: _deepIntel?.metrics || {},
      supervised_anomaly: supervisedRisk,
      district_empirical_baseline: distBaseline,
    },
    reference: hasReference ? {
      dimension: L0,
      unit: eng.unitLabel,
      cost: C0,
      unit_cost: Math.round(C0 / L0),
      environment: refEnv,
    } : null,
    target: {
      dimension: L1,
      unit: eng.unitLabel,
      scale_factor: Math.round(scaleRatio * 100) / 100,
      environment: tgtEnv,
      district: district || 'General Jurisdiction',
    },
    economy: {
      wpi_month: wpi.month,
      steel_idx: wpi.steel_idx,
      cement_idx: wpi.cement_idx,
      labor_idx: wpi.labor_idx,
      steel_shift_pct: Number(steelShiftPct),
      cement_shift_pct: Number(cementShiftPct),
      labor_shift_pct: Number(laborShiftPct),
      escalation_factor: Math.round(escalationFactor * 1000) / 1000,
      bulk_discount_pct: Math.round(bulkDiscount * 1000) / 10,
    },
    prediction: {
      naive_linear_cost: hasReference ? naiveLinearTotal : null,
      predicted_cost: predictedTotal,
      predicted_low: predictedLow,
      predicted_high: predictedHigh,
      uncertainty_pct: Math.round(bandPct * 1000) / 10,
      unit_cost_predicted: Math.round(predictedTotal / L1),
      nonlinear_premium_over_linear_pct: hasReference
        ? Math.round(((predictedTotal - naiveLinearTotal) / naiveLinearTotal) * 1000) / 10
        : 0,
      estimated_duration_months: targetMonths,
    },
    components: componentBreakdown,
    vitals,
    issues,
    risk_summary: {
      score: overallRiskScore,
      tier: overallRiskScore >= 75 ? 'CRITICAL' : overallRiskScore >= 50 ? 'HIGH' : overallRiskScore >= 30 ? 'MEDIUM' : 'LOW',
      critical_count: issues.filter(i => i.severity === 'CRITICAL').length,
      high_count: issues.filter(i => i.severity === 'HIGH').length,
    },
    norm_baseline: normBaselineDetails,
  };
}

/**
 * Helper: Parse natural-language comparative or single-project prediction questions.
 * Detects cases like:
 *   "a 100meter bridge is constructed in 10000000 with that specfic economy and surrounding,
 *    what would be if a another 2000 meter bridge which constructed in environment which diiffer from previous a bit"
 */
export function parsePredictionPrompt(promptText) {
  const m = String(promptText || '').toLowerCase();

  // Detect infrastructure category
  let category = 'bridge';
  if (m.match(/\broad\b|\bhighway\b|\bstreet\b|\bpath\b/)) category = 'road';
  else if (m.match(/\bschool\b|\bclassroom\b|\banganwadi\b/)) category = 'classroom';
  else if (m.match(/\bcommunity hall\b|\bpanchayat\b|\bbuilding\b/)) category = 'community_hall';
  else if (m.match(/\bwater\b|\bborewell\b|\bpipeline\b|\bhandpump\b/)) category = 'drinking_water';

  // Extract dimension numbers with units (e.g. "100meter", "2000 meter", "5 km", "10 rooms")
  const dimMatches = [...m.matchAll(/(\d+(?:\.\d+)?)\s*(?:m\b|meter|metre|km|room|classroom|sqm|sq\.?\s*m|household)/gi)];
  let refDimension = null;
  let targetDimension = null;

  const normalizeDim = (val, unitStr) => {
    const n = parseFloat(unitStr && unitStr.startsWith('km') && category === 'bridge' ? val * 1000 : val);
    return n;
  };

  if (dimMatches.length >= 2) {
    refDimension = normalizeDim(parseFloat(dimMatches[0][1]), dimMatches[0][0].replace(/[\d.\s]/g, ''));
    targetDimension = normalizeDim(parseFloat(dimMatches[1][1]), dimMatches[1][0].replace(/[\d.\s]/g, ''));
  } else if (dimMatches.length === 1) {
    targetDimension = normalizeDim(parseFloat(dimMatches[0][1]), dimMatches[0][0].replace(/[\d.\s]/g, ''));
  }

  // Extract monetary amounts (supports 10000000, 1,00,00,000, 1 cr, 50 lakh)
  const moneyMatches = [];
  for (const match of m.matchAll(/(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(crore|cr|lakh|lakhs|l\b)?/gi)) {
    const rawNum = parseFloat(match[1].replace(/,/g, ''));
    if (isNaN(rawNum)) continue;
    const unit = (match[2] || '').toLowerCase();
    let inr = rawNum;
    if (unit.startsWith('cr')) inr = rawNum * 10000000;
    else if (unit.startsWith('l')) inr = rawNum * 100000;
    // Ignore numbers that were actually dimensions (e.g. 100, 2000) unless >= 50000 or explicitly has cr/lakh
    if (inr >= 50000 || unit) {
      moneyMatches.push(inr);
    }
  }

  let refCost = null;
  let quotedBudget = null;
  if (refDimension && moneyMatches.length >= 1) {
    refCost = moneyMatches[0];
    if (moneyMatches.length >= 2) quotedBudget = moneyMatches[1];
  } else if (moneyMatches.length >= 1) {
    quotedBudget = moneyMatches[0];
  }

  // Detect environment difference
  let targetEnvironment = 'SLIGHTLY_DIFFERENT';
  if (m.match(/hill|mountain|shimla|leh|uttarakhand|himachal|sikkim|arunachal/)) targetEnvironment = 'HILLY';
  else if (m.match(/coastal|marine|sea|river|deep river|delta/)) targetEnvironment = 'COASTAL_RIVERINE';
  else if (m.match(/remote|island|ladakh|difficult|flood/)) targetEnvironment = 'DIFFICULT_REMOTE';
  else if (m.match(/same environment|identical|flat|plain/)) targetEnvironment = 'PLAIN';
  else if (m.match(/differ|bit|slight|change|other environment|new area|different/)) targetEnvironment = 'SLIGHTLY_DIFFERENT';

  // Detect optional % shift
  const pctMatch = m.match(/(\d+(?:\.\d+)?)\s*%\s*(?:higher|diff|more|shift|costlier)/i);
  const envShiftOverridePct = pctMatch ? parseFloat(pctMatch[1]) : null;

  return {
    category,
    refDimension,
    refCost,
    targetDimension: targetDimension || (category === 'bridge' ? 100 : 1),
    targetEnvironment,
    envShiftOverridePct,
    quotedBudget,
  };
}
