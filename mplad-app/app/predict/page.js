'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ChartIcon,
  AlertIcon,
  CheckIcon,
  SearchIcon,
  WrenchIcon,
  InfoIcon,
  RoadsIcon,
} from '../components/Icons';

function fmtCurrency(n) {
  if (n === null || n === undefined || isNaN(n)) return '₹0';
  const val = Number(n);
  if (val >= 1e7) return `₹${(val / 1e7).toFixed(2)} Cr`;
  if (val >= 1e5) return `₹${(val / 1e5).toFixed(1)} L`;
  return `₹${Math.round(val).toLocaleString('en-IN')}`;
}

const PRESETS = [
  {
    id: 'bridge_2000m',
    label: 'Bridge Scaling: 100m (₹1 Cr) to 2,000m',
    desc: 'Compare a 100m plain bridge at ₹1 Cr against a 2,000m crossing in an altered environment',
    params: {
      mode: 'comparative',
      category: 'bridge',
      refDimension: 100,
      refCost: 10000000,
      refEnvironment: 'PLAIN',
      targetDimension: 2000,
      targetEnvironment: 'SLIGHTLY_DIFFERENT',
      steelShiftPct: 6,
      cementShiftPct: 5,
      laborShiftPct: 7,
      quotedBudget: 200000000,
      plannedMonths: 24,
      district: 'KAUSHAMBI',
    },
  },
  {
    id: 'road_hilly',
    label: 'Highway Scaling: 2 km Plain to 15 km Hilly',
    desc: 'Forecast mountain road aggregates, retaining walls, and bitumen haulage escalation',
    params: {
      mode: 'comparative',
      category: 'road',
      refDimension: 2,
      refCost: 6500000,
      refEnvironment: 'PLAIN',
      targetDimension: 15,
      targetEnvironment: 'HILLY',
      steelShiftPct: 5,
      cementShiftPct: 8,
      laborShiftPct: 9,
      quotedBudget: 52000000,
      plannedMonths: 14,
      district: 'PURI',
    },
  },
  {
    id: 'school_campus',
    label: 'Education Block: 2 Classrooms to 16-Room Wing',
    desc: 'Evaluate structural reinforcement, cement tonnage, and multi-year material exposure',
    params: {
      mode: 'comparative',
      category: 'classroom',
      refDimension: 2,
      refCost: 1800000,
      refEnvironment: 'PLAIN',
      targetDimension: 16,
      targetEnvironment: 'SLIGHTLY_DIFFERENT',
      steelShiftPct: 4,
      cementShiftPct: 4,
      laborShiftPct: 6,
      quotedBudget: 16500000,
      plannedMonths: 18,
      district: 'VARANASI',
    },
  },
];

const SEV_STYLE = {
  CRITICAL: { bg: 'rgba(197, 90, 90, 0.10)', border: 'rgba(197, 90, 90, 0.35)', text: '#991B1B', badge: '#C55A5A' },
  HIGH:     { bg: 'rgba(217, 119, 70, 0.10)', border: 'rgba(217, 119, 70, 0.35)', text: '#9A3412', badge: '#D97746' },
  MEDIUM:   { bg: 'rgba(196, 143, 55, 0.10)', border: 'rgba(196, 143, 55, 0.35)', text: '#92400E', badge: '#C48F37' },
  LOW:      { bg: 'rgba(21, 128, 61, 0.10)',  border: 'rgba(21, 128, 61, 0.30)',  text: '#166534', badge: '#15803D' },
};

export default function SmartPredictorPage() {
  const [activeMode, setActiveMode] = useState('comparative'); // 'comparative' | 'live_work'
  const [form, setForm] = useState(PRESETS[0].params);
  const [workIdInput, setWorkIdInput] = useState('226015');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const runPrediction = async (overridePayload = null) => {
    setLoading(true);
    setError('');
    try {
      const payload = overridePayload || (
        activeMode === 'live_work'
          ? { workId: workIdInput.trim() }
          : {
              category: form.category,
              refDimension: Number(form.refDimension),
              refCost: Number(form.refCost),
              refEnvironment: form.refEnvironment,
              targetDimension: Number(form.targetDimension),
              targetEnvironment: form.targetEnvironment,
              steelShiftPct: Number(form.steelShiftPct),
              cementShiftPct: Number(form.cementShiftPct),
              laborShiftPct: Number(form.laborShiftPct),
              quotedBudget: form.quotedBudget ? Number(form.quotedBudget) : null,
              plannedMonths: form.plannedMonths ? Number(form.plannedMonths) : null,
              district: form.district || '',
            }
      );

      const res = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) {
        setError(data.error || 'Prediction computation could not be completed.');
      } else {
        setResult(data);
      }
    } catch (err) {
      setError('Unable to reach prediction engine. Please ensure the local server is active.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runPrediction(PRESETS[0].params);
  }, []);

  const applyPreset = (preset) => {
    setActiveMode('comparative');
    setForm(preset.params);
    runPrediction(preset.params);
  };

  const pred = result?.prediction;
  const vitals = result?.vitals;

  return (
    <main className="main-content" style={{ maxWidth: 1280, margin: '0 auto', padding: 'clamp(16px, 3vw, 28px) clamp(12px, 3vw, 20px) 60px' }}>
      <style>{`
        .sp-grid { display: grid; grid-template-columns: 380px 1fr; gap: 22px; align-items: start; }
        .sp-kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
        .sp-preset-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px; }
        .sp-two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        .sp-three-col { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        .sp-input { width: 100%; padding: 9px 12px; border: 1px solid rgba(42,58,49,0.18); border-radius: 8px; background: #FFFFFF; color: #2A3A31; font-size: 0.86rem; outline: none; min-width: 0; }
        .sp-input:focus { border-color: #D4AF37; }
        .sp-label { display: block; font-size: 0.75rem; font-weight: 700; color: #5E7065; margin-bottom: 4px; text-transform: uppercase; letter-spacing: 0.4px; }
        @media (max-width: 980px) {
          .sp-grid { grid-template-columns: 1fr; }
          .sp-kpi-grid { grid-template-columns: repeat(2, 1fr); }
          .sp-preset-grid { grid-template-columns: 1fr; }
        }
        @media (max-width: 540px) {
          .sp-kpi-grid { grid-template-columns: 1fr; }
        }
        @media (max-width: 420px) {
          .sp-two-col, .sp-three-col { grid-template-columns: 1fr; }
        }
      `}</style>

      {/* Header */}
      <header style={{ marginBottom: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
          <ChartIcon size={24} color="#2A3A31" />
          <span style={{ fontSize: '0.75rem', fontWeight: 800, letterSpacing: '1px', textTransform: 'uppercase', color: '#D4AF37', background: '#2A3A31', padding: '3px 10px', borderRadius: 6 }}>
            Non-Linear Engineering Intelligence
          </span>
        </div>
        <h1 style={{ fontSize: 'clamp(1.35rem, 4.5vw, 1.85rem)', fontWeight: 900, color: '#2A3A31', margin: '0 0 6px', letterSpacing: '-0.02em' }}>
          Smart Infrastructure & Material Predictor
        </h1>
        <p style={{ color: '#5E7065', fontSize: '0.92rem', maxWidth: 860, lineHeight: 1.55 }}>
          Synthesizes structural scaling laws, steel and cement price indices, environmental terrain multipliers, and live database benchmarks to forecast realistic project cost and diagnose hidden execution risks before funds are released.
        </p>
      </header>

      {/* Scenario Presets */}
      <div className="sp-preset-grid">
        {PRESETS.map(p => (
          <button
            key={p.id}
            type="button"
            onClick={() => applyPreset(p)}
            style={{
              textAlign: 'left',
              padding: '14px 16px',
              background: '#FDFBF7',
              border: '1px solid rgba(42, 58, 49, 0.14)',
              borderLeft: '4px solid #D4AF37',
              borderRadius: 12,
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 800, fontSize: '0.86rem', color: '#2A3A31', marginBottom: 4 }}>{p.label}</div>
            <div style={{ fontSize: '0.76rem', color: '#5E7065', lineHeight: 1.4 }}>{p.desc}</div>
          </button>
        ))}
      </div>

      <div className="sp-grid">
        {/* Left Control Panel */}
        <section className="glass-card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
            <button
              type="button"
              onClick={() => setActiveMode('comparative')}
              style={{
                flex: 1, padding: '8px 10px', borderRadius: 8, fontWeight: 700, fontSize: '0.8rem', border: '1px solid rgba(42,58,49,0.18)',
                background: activeMode === 'comparative' ? '#2A3A31' : '#FFFFFF',
                color: activeMode === 'comparative' ? '#D4AF37' : '#2A3A31',
              }}
            >
              Counterfactual Scaling
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('live_work')}
              style={{
                flex: 1, padding: '8px 10px', borderRadius: 8, fontWeight: 700, fontSize: '0.8rem', border: '1px solid rgba(42,58,49,0.18)',
                background: activeMode === 'live_work' ? '#2A3A31' : '#FFFFFF',
                color: activeMode === 'live_work' ? '#D4AF37' : '#2A3A31',
              }}
            >
              Audit Live Work ID
            </button>
          </div>

          {activeMode === 'live_work' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="sp-label">MPLADS Work Identifier</label>
                <input
                  className="sp-input"
                  value={workIdInput}
                  onChange={e => setWorkIdInput(e.target.value)}
                  placeholder="e.g. 226015, 134703, 164720"
                />
              </div>
              <div style={{ fontSize: '0.78rem', color: '#5E7065', lineHeight: 1.5 }}>
                Sample Bridge Works in Live DB: <strong>#226015</strong> (Dumi River Hanging Bridge), <strong>#226207</strong> (Culvert Bridge), <strong>#164720</strong> (Mandapalli Bridge Road), <strong>#134703</strong> (Madhavaram Road).
              </div>
              <button
                type="button"
                onClick={() => runPrediction()}
                disabled={loading}
                style={{
                  width: '100%', padding: '11px', background: '#2A3A31', color: '#FDFBF7',
                  border: 'none', borderRadius: 10, fontWeight: 700, fontSize: '0.9rem',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                }}
              >
                <SearchIcon size={16} color="#D4AF37" />
                <span>{loading ? 'Analyzing Vitals...' : 'Run Live Forensic Prediction'}</span>
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label className="sp-label">Infrastructure Asset Class</label>
                <select className="sp-input" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                  <option value="bridge">Bridge / River Crossing (meters)</option>
                  <option value="road">Road / Highway (km)</option>
                  <option value="classroom">School Classrooms (rooms)</option>
                  <option value="community_hall">Community Hall (sqm)</option>
                  <option value="drinking_water">Drinking Water Supply (households)</option>
                </select>
              </div>

              <div style={{ padding: '10px 12px', background: 'rgba(42,58,49,0.04)', borderRadius: 10, border: '1px solid rgba(42,58,49,0.08)' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#2A3A31', marginBottom: 8 }}>1. Reference Baseline Asset</div>
                <div className="sp-two-col">
                  <div>
                    <label className="sp-label">Ref Size</label>
                    <input type="number" className="sp-input" value={form.refDimension} onChange={e => setForm({ ...form, refDimension: e.target.value })} />
                  </div>
                  <div>
                    <label className="sp-label">Ref Cost (INR)</label>
                    <input type="number" className="sp-input" value={form.refCost} onChange={e => setForm({ ...form, refCost: e.target.value })} />
                  </div>
                </div>
                <div style={{ marginTop: 8 }}>
                  <label className="sp-label">Reference Environment</label>
                  <select className="sp-input" value={form.refEnvironment} onChange={e => setForm({ ...form, refEnvironment: e.target.value })}>
                    <option value="PLAIN">Standard Plain Terrain (1.00x)</option>
                    <option value="SLIGHTLY_DIFFERENT">Moderately Altered / Alluvial (1.12x)</option>
                    <option value="COASTAL_RIVERINE">Major Riverine / Coastal (1.22x)</option>
                    <option value="HILLY">Hilly / High Gradient (1.25x)</option>
                  </select>
                </div>
              </div>

              <div style={{ padding: '10px 12px', background: 'rgba(212,175,55,0.08)', borderRadius: 10, border: '1px solid rgba(212,175,55,0.28)' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#2A3A31', marginBottom: 8 }}>2. Target Project Specification</div>
                <div className="sp-two-col">
                  <div>
                    <label className="sp-label">Target Size</label>
                    <input type="number" className="sp-input" value={form.targetDimension} onChange={e => setForm({ ...form, targetDimension: e.target.value })} />
                  </div>
                  <div>
                    <label className="sp-label">District (Optional)</label>
                    <input type="text" className="sp-input" value={form.district} onChange={e => setForm({ ...form, district: e.target.value })} placeholder="e.g. KAUSHAMBI" />
                  </div>
                </div>
                <div style={{ marginTop: 8 }}>
                  <label className="sp-label">Target Environment & Surroundings</label>
                  <select className="sp-input" value={form.targetEnvironment} onChange={e => setForm({ ...form, targetEnvironment: e.target.value })}>
                    <option value="PLAIN">Identical Plain Terrain (1.00x)</option>
                    <option value="SLIGHTLY_DIFFERENT">Differs a Bit (Alluvial / Semi-Undulating)</option>
                    <option value="COASTAL_RIVERINE">Major Riverine / Coastal Marine</option>
                    <option value="HILLY">Hilly / Mountainous Terrain</option>
                    <option value="DIFFICULT_REMOTE">Difficult / Remote / Flood Zone</option>
                  </select>
                </div>
              </div>

              <div className="sp-three-col">
                <div>
                  <label className="sp-label">Steel Shift %</label>
                  <input type="number" className="sp-input" value={form.steelShiftPct} onChange={e => setForm({ ...form, steelShiftPct: e.target.value })} />
                </div>
                <div>
                  <label className="sp-label">Cement %</label>
                  <input type="number" className="sp-input" value={form.cementShiftPct} onChange={e => setForm({ ...form, cementShiftPct: e.target.value })} />
                </div>
                <div>
                  <label className="sp-label">Labor %</label>
                  <input type="number" className="sp-input" value={form.laborShiftPct} onChange={e => setForm({ ...form, laborShiftPct: e.target.value })} />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="sp-label">Quoted Budget (INR)</label>
                  <input type="number" className="sp-input" value={form.quotedBudget} onChange={e => setForm({ ...form, quotedBudget: e.target.value })} placeholder="e.g. 200000000" />
                </div>
                <div>
                  <label className="sp-label">Planned Months</label>
                  <input type="number" className="sp-input" value={form.plannedMonths} onChange={e => setForm({ ...form, plannedMonths: e.target.value })} placeholder="e.g. 24" />
                </div>
              </div>

              <button
                type="button"
                onClick={() => runPrediction()}
                disabled={loading}
                style={{
                  width: '100%', padding: '12px', background: '#2A3A31', color: '#FDFBF7',
                  border: 'none', borderRadius: 10, fontWeight: 700, fontSize: '0.92rem', marginTop: 4,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                }}
              >
                <WrenchIcon size={16} color="#D4AF37" />
                <span>{loading ? 'Analyzing Engineering Vitals...' : 'Predict Cost, Materials & Issues'}</span>
              </button>
            </div>
          )}

          {error && (
            <div style={{ marginTop: 14, padding: 12, background: 'rgba(197,90,90,0.1)', border: '1px solid rgba(197,90,90,0.3)', borderRadius: 8, color: '#991B1B', fontSize: '0.82rem' }}>
              {error}
            </div>
          )}
        </section>

        {/* Right Analytics Output */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {result && pred && (
            <>
              {/* Live Work Metadata if auditing DB record */}
              {result.work && (
                <div className="glass-card" style={{ padding: '16px 20px', borderLeft: '4px solid #15803D' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#15803D', textTransform: 'uppercase' }}>
                        Live Database Project #{result.work.id} - {result.work.district} ({result.work.state || 'India'})
                      </div>
                      <h2 style={{ fontSize: '1.08rem', fontWeight: 800, color: '#2A3A31', margin: '4px 0' }}>{result.work.title}</h2>
                      <div style={{ fontSize: '0.8rem', color: '#5E7065' }}>
                        MP: {result.work.mp || 'N/A'} | Agency: {result.work.agency || 'Collectorate'} | Status: <strong>{result.work.status}</strong>
                      </div>
                    </div>
                    <Link href={`/work/${result.work.id}`} style={{ padding: '7px 14px', background: '#2A3A31', color: '#D4AF37', borderRadius: 8, fontSize: '0.78rem', fontWeight: 700 }}>
                      Open Full Record
                    </Link>
                  </div>
                </div>
              )}

              {/* Top KPI Cards */}
              <div className="sp-kpi-grid">
                <div className="stat-card">
                  <div className="stat-label">Smart Engineering Prediction</div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#2A3A31', margin: '6px 0 2px' }}>
                    {fmtCurrency(pred.predicted_cost)}
                  </div>
                  <div className="stat-sub">
                    Band: {fmtCurrency(pred.predicted_low)} to {fmtCurrency(pred.predicted_high)}
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-label">{pred.naive_linear_cost ? 'Naive Linear Trap' : 'Per-Unit Rate'}</div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 900, color: pred.naive_linear_cost ? '#C48F37' : '#2A3A31', margin: '6px 0 2px' }}>
                    {pred.naive_linear_cost ? fmtCurrency(pred.naive_linear_cost) : fmtCurrency(pred.unit_cost_predicted)}
                  </div>
                  <div className="stat-sub">
                    {pred.naive_linear_cost
                      ? `Non-linear delta: +${pred.nonlinear_premium_over_linear_pct}%`
                      : `Per ${result.target.unit}`}
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-label">Realistic Build Timeline</div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#15803D', margin: '6px 0 2px' }}>
                    {pred.estimated_duration_months} mo
                  </div>
                  <div className="stat-sub">
                    Escalation: {result.economy.escalation_factor}x | Bulk save: -{result.economy.bulk_discount_pct}%
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-label">Predicted Risk Score</div>
                  <div style={{
                    fontSize: '1.65rem', fontWeight: 900, margin: '6px 0 2px',
                    color: result.risk_summary.score >= 70 ? '#C55A5A' : result.risk_summary.score >= 45 ? '#C48F37' : '#15803D',
                  }}>
                    {result.risk_summary.score} / 100
                  </div>
                  <div className="stat-sub">
                    Tier: {result.risk_summary.tier} ({result.issues.length} findings)
                  </div>
                </div>
              </div>

              {/* Trained ZUDO AI V5 Deep Intelligence Strip */}
              {result.ml_intelligence?.supervised_anomaly && (
                <div className="glass-card" style={{ padding: '14px 18px', borderLeft: '4px solid #2A3A31', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#5E7065', textTransform: 'uppercase' }}>
                      Trained Supervised Anomaly Classifier ({result.ml_intelligence.supervised_anomaly.model_version})
                    </div>
                    <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#2A3A31', marginTop: 2 }}>
                      ML Anomaly Probability: <span style={{ color: result.ml_intelligence.supervised_anomaly.probability_pct >= 50 ? '#C55A5A' : '#15803D' }}>
                        {result.ml_intelligence.supervised_anomaly.probability_pct}%
                      </span> (ROC-AUC {result.ml_intelligence.supervised_anomaly.roc_auc})
                    </div>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#5E7065', textAlign: 'right' }}>
                    Deep Stack Cost Val Median Error: <strong>{result.ml_intelligence.model_metrics?.deep_median_ape || 26.07}%</strong> (Log-R2: {result.ml_intelligence.model_metrics?.deep_log_r2 || 0.57})
                  </div>
                </div>
              )}

              {/* Predicted Project Issues */}
              <div className="glass-card" style={{ padding: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                  <AlertIcon size={18} color="#C55A5A" />
                  <h2 style={{ fontSize: '1rem', fontWeight: 800, color: '#2A3A31', margin: 0 }}>
                    Predicted Engineering, Economic & Governance Issues ({result.issues.length})
                  </h2>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {result.issues.map((iss, idx) => {
                    const st = SEV_STYLE[iss.severity] || SEV_STYLE.MEDIUM;
                    return (
                      <div key={idx} style={{ padding: '12px 14px', background: st.bg, border: `1px solid ${st.border}`, borderRadius: 10 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                          <span style={{ fontWeight: 800, fontSize: '0.88rem', color: st.text }}>{iss.title}</span>
                          <span style={{ fontSize: '0.68rem', fontWeight: 800, background: st.badge, color: '#FFFFFF', padding: '2px 8px', borderRadius: 99 }}>
                            {iss.severity}
                          </span>
                        </div>
                        <p style={{ fontSize: '0.82rem', color: '#2A3A31', lineHeight: 1.5, margin: '0 0 6px' }}>{iss.detail}</p>
                        <div style={{ fontSize: '0.77rem', color: '#5E7065', lineHeight: 1.45 }}>
                          <strong>Impact:</strong> {iss.impact} <br />
                          <strong>Mitigation:</strong> {iss.mitigation}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Structural Component Cost Breakdown */}
              <div className="glass-card" style={{ padding: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <RoadsIcon size={18} color="#2A3A31" />
                  <h2 style={{ fontSize: '1rem', fontWeight: 800, color: '#2A3A31', margin: 0 }}>
                    Component-by-Component Engineering Cost Analysis
                  </h2>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Component</th>
                        {result.reference && <th>Naive Linear</th>}
                        <th>Smart Predicted</th>
                        <th>Physics Exponent</th>
                        <th>Env / Econ Factor</th>
                        <th>Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.components.map(c => (
                        <tr key={c.key}>
                          <td style={{ fontWeight: 700, color: '#2A3A31' }}>{c.label}</td>
                          {result.reference && <td>{fmtCurrency(c.naive_linear_cost)}</td>}
                          <td style={{ fontWeight: 800, color: '#15803D' }}>{fmtCurrency(c.predicted_cost)}</td>
                          <td>L^{c.scale_exponent}</td>
                          <td>{c.env_multiplier}x env / {c.econ_multiplier}x econ</td>
                          <td>{c.share_of_total_pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Synthesized Material & Workforce Vitals */}
              {vitals && (
                <div className="glass-card" style={{ padding: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <CheckIcon size={18} color="#15803D" />
                    <h2 style={{ fontSize: '1rem', fontWeight: 800, color: '#2A3A31', margin: 0 }}>
                      Synthesized Physical Materials & Vitals ({vitals.dimensions})
                    </h2>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Material / Vital</th>
                          <th>Predicted Requirement</th>
                          <th>Engineering & Environmental Basis</th>
                        </tr>
                      </thead>
                      <tbody>
                        {vitals.key_materials.map((m, idx) => (
                          <tr key={idx}>
                            <td style={{ fontWeight: 700 }}>{m.material}</td>
                            <td style={{ fontWeight: 800, color: '#2A3A31' }}>{m.quantity}</td>
                            <td style={{ color: '#5E7065' }}>{m.note}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Live Database Grounding */}
              {result.dbPeerStats && (
                <div className="glass-card" style={{ padding: 18 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <InfoIcon size={17} color="#2A3A31" />
                    <h3 style={{ fontSize: '0.92rem', fontWeight: 800, color: '#2A3A31', margin: 0 }}>
                      Live National Database Grounding ({result.dbPeerStats.count.toLocaleString('en-IN')} Real {result.categoryLabel} Works)
                    </h3>
                  </div>
                  <p style={{ fontSize: '0.82rem', color: '#5E7065', margin: '0 0 10px' }}>
                    Historical sanctioned amounts across MPLADS range from <strong>{fmtCurrency(result.dbPeerStats.min)}</strong> to <strong>{fmtCurrency(result.dbPeerStats.max)}</strong>, with an average of <strong>{fmtCurrency(result.dbPeerStats.avg)}</strong>.
                  </p>
                  {result.dbPeerStats.samples?.length > 0 && (
                    <div style={{ overflowX: 'auto' }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Work ID</th>
                            <th>Title</th>
                            <th>District</th>
                            <th>Sanctioned</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.dbPeerStats.samples.map(s => (
                            <tr key={s.id}>
                              <td><Link href={`/work/${s.id}`} style={{ color: '#15803D', fontWeight: 700 }}>#{s.id}</Link></td>
                              <td>{s.title}</td>
                              <td>{s.district}</td>
                              <td style={{ fontWeight: 700 }}>{fmtCurrency(s.sanctioned_amount)}</td>
                              <td>{s.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
