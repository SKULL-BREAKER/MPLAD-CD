'use client';

import { useState } from 'react';
import Link from 'next/link';
import EvidenceUploadForm from '../../components/EvidenceUploadForm';
import {
  explainDetection,
  extractAlertDetectors,
  fmtInr,
  normalizeDetectorCode,
  normalizeRiskScore,
  parseJsonSafe,
  sanitizeAlertText,
} from '../../../lib/modules/alertExplain';

const SEV_STYLE = {
  CRITICAL: { color: '#B91C1C', bg: 'rgba(185, 28, 28, 0.08)', border: 'rgba(185, 28, 28, 0.28)' },
  HIGH:     { color: '#B45309', bg: 'rgba(180, 83, 9, 0.08)',  border: 'rgba(180, 83, 9, 0.28)' },
  MEDIUM:   { color: '#8C6410', bg: 'rgba(212, 175, 55, 0.14)', border: 'rgba(212, 175, 55, 0.35)' },
  LOW:      { color: '#1D6F72', bg: 'rgba(29, 111, 114, 0.08)', border: 'rgba(29, 111, 114, 0.25)' },
};

function fmtDate(val) {
  if (!val) return 'Not Recorded';
  return String(val).slice(0, 10);
}

function KVRow({ label, value, highlight }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 12px', padding: '8px 0', borderBottom: '1px solid rgba(42, 58, 49, 0.08)', fontSize: '0.84rem' }}>
      <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>{label}</span>
      <span style={{ color: highlight || 'var(--text-main)', fontWeight: highlight ? 700 : 600, textAlign: 'right', maxWidth: '100%', wordBreak: 'break-word' }}>
        {value}
      </span>
    </div>
  );
}

export default function WorkDetailsClient({
  work,
  extraWork,
  mp,
  district,
  agency,
  vendorProfile,
  risk,
  detections,
  initialAlerts,
  fraudLabels,
  workSpec,
  costEstimates,
  fundFlows,
  districtFlags,
  evidence,
  updates,
  initialAuditActions,
  comments,
  relatedWorksMap,
  pfmsExpenditures,
  focusedAlertId,
  viewerRole,
}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [alerts, setAlerts] = useState(initialAlerts || []);
  const [auditActions, setAuditActions] = useState(initialAuditActions || []);
  const [liveEvidence, setLiveEvidence] = useState(evidence || []);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionFeedback, setActionFeedback] = useState(null);

  const canAudit = viewerRole === 'OFFICER' || viewerRole === 'ADMIN';
  const riskScorePct = normalizeRiskScore(risk?.risk_score);
  const riskTier = (risk?.tier || (riskScorePct >= 80 ? 'CRITICAL' : riskScorePct >= 60 ? 'HIGH' : riskScorePct >= 30 ? 'MEDIUM' : 'LOW')).toUpperCase();
  const riskStyle = SEV_STYLE[riskTier] || SEV_STYLE.MEDIUM;

  const financialProgress = work.sanctioned_amount > 0
    ? Math.min(100, Math.round(((work.expenditure || 0) / work.sanctioned_amount) * 100))
    : 0;
  const physicalProgress = work.physical_qty && work.physical_qty <= 100
    ? Math.round(work.physical_qty)
    : financialProgress;
  const unspentBalance = Math.max(0, (work.sanctioned_amount || 0) - (work.expenditure || 0));

  const primaryEstimate = costEstimates?.[0] || null;
  const estBreakdown = parseJsonSafe(primaryEstimate?.breakdown_json) || {};
  const specObj = parseJsonSafe(workSpec?.spec_json) || {};
  const costDelta = primaryEstimate?.expected_cost
    ? Math.round((work.sanctioned_amount || 0) - primaryEstimate.expected_cost)
    : null;
  const costDeltaPct = primaryEstimate?.expected_cost > 0
    ? Math.round((((work.sanctioned_amount || 0) - primaryEstimate.expected_cost) / primaryEstimate.expected_cost) * 100)
    : null;

  const statusUpper = (work.status || '').toUpperCase();
  const statusClass = statusUpper.includes('SANCTION') ? 'sanctioned'
    : statusUpper.includes('ONGOING') || statusUpper.includes('EXECUTION') ? 'executing'
    : statusUpper.includes('COMPLET') ? 'completed'
    : statusUpper.includes('UTIL') ? 'utilised'
    : 'proposed';

  const openAlerts = alerts.filter(a => a.status !== 'RESOLVED');
  const focusedAlert = focusedAlertId ? alerts.find(a => a.id === focusedAlertId) : null;

  // Build unified explanation cards combining all DetectionResult records + any unmatched Alert rows
  const detectionCards = (detections || []).map(d => ({
    key: `det-${d.detector}`,
    source: 'AI DETECTOR',
    ...explainDetection(d.detector, d.evidence_json, work, d.score, d.tier),
  }));

  const detectorCodeSet = new Set(detectionCards.map(c => c.code));
  const standaloneAlertCards = (alerts || [])
    .filter(a => {
      const dets = extractAlertDetectors(a);
      return dets.length === 0 || dets.some(d => !detectorCodeSet.has(d.code));
    })
    .map(a => {
      const dets = extractAlertDetectors(a);
      const primary = dets[0] || { code: normalizeDetectorCode(a.type), score: null };
      return {
        key: `alt-${a.id}`,
        source: `ALERT ${a.id}`,
        ...explainDetection(primary.code, a.evidence_json, work, primary.score, a.severity),
      };
    });

  const allReasonCards = [...detectionCards, ...standaloneAlertCards];
  const hasViolations = allReasonCards.length > 0 || alerts.length > 0 || riskScorePct > 0 || (fraudLabels?.length || 0) > 0;

  const isSC = (work.area_type || work.village || '').toUpperCase().includes('SC-');
  const isST = (work.area_type || work.village || '').toUpperCase().includes('ST-');

  async function submitAuditAction(action, specificAlertId = null) {
    setSubmitting(true);
    setActionFeedback(null);
    try {
      const res = await fetch(`/api/works/${encodeURIComponent(work.id)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, note, alertId: specificAlertId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setActionFeedback({ ok: false, text: data.error || 'Could not save action.' });
      } else {
        setAuditActions(prev => [data.auditAction, ...prev]);
        if (data.alerts) setAlerts(data.alerts);
        setNote('');
        setActionFeedback({ ok: true, text: `Recorded "${action.replace(/_/g, ' ')}" successfully.` });
      }
    } catch (e) {
      setActionFeedback({ ok: false, text: e.message || 'Network error while saving action.' });
    } finally {
      setSubmitting(false);
    }
  }

  const tabs = [
    { id: 'overview', label: 'Overview & Alert Reasons' },
    { id: 'specs',    label: 'Engineering & Cost Specs' },
    { id: 'evidence', label: `Evidence, Geo & Ledger (${(liveEvidence?.length || 0) + (pfmsExpenditures?.length || 0)})` },
    { id: 'audit',    label: `Audit Trail & Actions (${(auditActions?.length || 0) + (updates?.length || 0)})` },
  ];

  return (
    <main className="main-content" style={{ maxWidth: '1400px', margin: '0 auto' }}>
      <style>{`
        .wd-top-grid { display: grid; grid-template-columns: minmax(0, 1.8fr) minmax(290px, 1fr); gap: 20px; margin-bottom: 22px; }
        .wd-two-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 20px; }
        .wd-action-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        @media (max-width: 860px) {
          .wd-top-grid { grid-template-columns: 1fr; gap: 14px; }
        }
        @media (max-width: 440px) {
          .wd-action-grid { grid-template-columns: 1fr; }
        }
      `}</style>
      {/* Breadcrumb Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          <Link href="/" style={{ color: '#1E2D24', fontWeight: 700, textDecoration: 'none' }}>Home</Link>
          <span>/</span>
          <Link href="/public" style={{ color: '#1E2D24', fontWeight: 600, textDecoration: 'none' }}>Public Works</Link>
          <span>/</span>
          <span style={{ color: '#8C6410', fontWeight: 700 }}>Work #{work.id}</span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/monitor" style={{ padding: '6px 12px', borderRadius: 8, background: '#FDFBF7', border: '1px solid rgba(42, 58, 49, 0.16)', color: '#1E2D24', fontSize: '0.76rem', fontWeight: 700, textDecoration: 'none' }}>
            AI Monitor
          </Link>
          <Link href="/fraud" style={{ padding: '6px 12px', borderRadius: 8, background: '#FDFBF7', border: '1px solid rgba(42, 58, 49, 0.16)', color: '#1E2D24', fontSize: '0.76rem', fontWeight: 700, textDecoration: 'none' }}>
            Fraud Investigator
          </Link>
          {canAudit && (
            <Link href={`/officer/${work.id}/cost`} style={{ padding: '6px 12px', borderRadius: 8, background: '#1E2D24', color: '#D4AF37', fontSize: '0.76rem', fontWeight: 700, textDecoration: 'none' }}>
              Detailed Cost Breakdown (V3) ›
            </Link>
          )}
        </div>
      </div>

      {/* Top Header Grid: Identity + Financials + Risk */}
      <div className="wd-top-grid">
        <div className="glass-card" style={{ padding: '24px', background: '#FDFBF7', borderTop: '3px solid #D4AF37', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ background: '#1E2D24', color: '#D4AF37', padding: '3px 10px', borderRadius: 99, fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.4px' }}>
                WORK #{work.id}
              </span>
              <span className={`tag ${statusClass}`}>{work.status || 'PROPOSED'}</span>
              {work.fy && (
                <span style={{ background: 'rgba(42, 58, 49, 0.08)', color: '#1E2D24', padding: '3px 9px', borderRadius: 99, fontSize: '0.72rem', fontWeight: 700 }}>
                  FY {work.fy}
                </span>
              )}
              {isSC && <span className="sc-badge">SC Area</span>}
              {isST && <span className="st-badge">ST Area</span>}
            </div>
            {riskScorePct > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 12px', borderRadius: 99, background: riskStyle.bg, border: `1px solid ${riskStyle.border}` }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: riskStyle.color }}>
                  {riskTier} RISK · {riskScorePct}/100
                </span>
              </div>
            )}
          </div>

          <h1 style={{ fontSize: '1.32rem', fontWeight: 800, margin: 0, color: '#1E2D24', lineHeight: 1.38 }}>
            {work.title || `MPLADS Work #${work.id}`}
          </h1>

          {work.description && work.description.trim() && (
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
              {work.description}
            </p>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', paddingTop: 10, borderTop: '1px solid rgba(42, 58, 49, 0.10)', fontSize: '0.8rem' }}>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase' }}>District &amp; State</div>
              <div style={{ fontWeight: 700, color: '#1E2D24', marginTop: 2 }}>{district?.name || work.district_id || 'N/A'}{district?.state ? `, ${district.state}` : ''}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase' }}>Constituency / MP</div>
              <div style={{ fontWeight: 700, color: '#1E2D24', marginTop: 2 }}>{mp?.constituency || district?.name || 'N/A'}{mp?.name ? ` (${mp.name})` : ''}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase' }}>Sector</div>
              <div style={{ fontWeight: 700, color: '#1E2D24', marginTop: 2 }}>{extraWork?.official_sector || work.category || 'N/A'}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase' }}>Implementing Agency</div>
              <div style={{ fontWeight: 700, color: '#1E2D24', marginTop: 2 }}>{agency?.name || work.agency_id || 'N/A'}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase' }}>Sanctioned Date</div>
              <div style={{ fontWeight: 700, color: '#1E2D24', marginTop: 2 }}>{fmtDate(work.sanction_date)}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase' }}>Completion Date</div>
              <div style={{ fontWeight: 700, color: '#1E2D24', marginTop: 2 }}>{fmtDate(work.completion_date)}</div>
            </div>
          </div>
        </div>

        {/* Financial & Engineering Cost Card */}
        <div className="glass-card" style={{ padding: '24px', background: '#FDFBF7', borderTop: '3px solid #15803D', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 14 }}>
          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--text-muted)' }}>Financial Snapshot</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8 }}>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Sanctioned</span>
              <span style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1E2D24' }}>{fmtInr(work.sanctioned_amount)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 6 }}>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Expended</span>
              <span style={{ fontSize: '1.15rem', fontWeight: 700, color: '#15803D' }}>{fmtInr(work.expenditure)} ({financialProgress}%)</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 6 }}>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Unspent Balance</span>
              <span style={{ fontSize: '0.95rem', fontWeight: 700, color: '#8C6410' }}>{fmtInr(unspentBalance)}</span>
            </div>

            {primaryEstimate?.expected_cost && (
              <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, background: 'rgba(212, 175, 55, 0.12)', border: '1px solid rgba(212, 175, 55, 0.30)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', color: '#1E2D24', fontWeight: 700 }}>
                  <span>CPWD Engineering Norm</span>
                  <span>{fmtInr(primaryEstimate.expected_cost)}</span>
                </div>
                <div style={{ fontSize: '0.74rem', color: Math.abs(costDeltaPct || 0) > 35 ? '#B91C1C' : '#5E7065', fontWeight: 700, marginTop: 4 }}>
                  Variance: {costDelta >= 0 ? '+' : ''}{fmtInr(costDelta)} ({costDeltaPct >= 0 ? '+' : ''}{costDeltaPct}%)
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: 4 }}>
                <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Financial Progress</span>
                <span style={{ fontWeight: 700, color: '#15803D' }}>{financialProgress}%</span>
              </div>
              <div className="util-bar-wrap" style={{ height: 7, margin: 0 }}>
                <div className="util-bar" style={{ width: `${financialProgress}%`, background: '#15803D' }} />
              </div>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: 4 }}>
                <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Physical Progress</span>
                <span style={{ fontWeight: 700, color: '#1E2D24' }}>{physicalProgress}%</span>
              </div>
              <div className="util-bar-wrap" style={{ height: 7, margin: 0 }}>
                <div className="util-bar" style={{ width: `${physicalProgress}%`, background: '#8C6410' }} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* VIOLATION & ALERT REASON DOSSIER (Always highlighted right at the top for any alerted/flagged work) */}
      {hasViolations && (
        <section style={{ marginBottom: 24 }}>
          <div className="glass-card" style={{ padding: '22px 24px', background: '#FDFBF7', border: `1px solid ${riskStyle.border}`, borderLeft: `5px solid ${riskStyle.color}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: riskStyle.color, letterSpacing: '0.7px', textTransform: 'uppercase' }}>
                  Compliance Alert &amp; Violation Reason Dossier
                </div>
                <h2 style={{ margin: '4px 0 0', fontSize: '1.15rem', fontWeight: 800, color: '#1E2D24' }}>
                  Why Work #{work.id} Was Flagged ({allReasonCards.length} Active Signal{allReasonCards.length === 1 ? '' : 's'})
                </h2>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {focusedAlert && (
                  <span style={{ padding: '4px 10px', borderRadius: 8, background: '#1E2D24', color: '#D4AF37', fontSize: '0.74rem', fontWeight: 700 }}>
                    Opened from Notification: {focusedAlert.id}
                  </span>
                )}
                <span style={{ padding: '4px 10px', borderRadius: 8, background: openAlerts.length > 0 ? 'rgba(185, 28, 28, 0.10)' : 'rgba(21, 128, 61, 0.12)', color: openAlerts.length > 0 ? '#B91C1C' : '#15803D', fontSize: '0.74rem', fontWeight: 800 }}>
                  {openAlerts.length > 0 ? `${openAlerts.length} Open Alert${openAlerts.length === 1 ? '' : 's'}` : 'All Alerts Resolved'}
                </span>
              </div>
            </div>

            {/* Active Notification Records */}
            {alerts.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                {alerts.map(a => {
                  const sc = SEV_STYLE[a.severity] || SEV_STYLE.HIGH;
                  const isFocused = focusedAlertId && a.id === focusedAlertId;
                  return (
                    <div
                      key={a.id}
                      style={{
                        padding: '10px 14px',
                        borderRadius: 10,
                        background: isFocused ? 'rgba(212, 175, 55, 0.16)' : 'rgba(42, 58, 49, 0.04)',
                        border: isFocused ? '1.5px solid #D4AF37' : '1px solid rgba(42, 58, 49, 0.10)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <span style={{ padding: '2px 8px', borderRadius: 99, fontSize: '0.68rem', fontWeight: 800, background: sc.bg, color: sc.color, border: `1px solid ${sc.border}` }}>
                          {a.severity}
                        </span>
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#1E2D24' }}>
                          {sanitizeAlertText(a.title)}
                        </span>
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          Alert ID: {a.id} · District: {a.district_id || work.district_id}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.74rem' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Created: {fmtDate(a.created_at)}</span>
                        <span style={{ fontWeight: 800, color: a.status === 'RESOLVED' ? '#15803D' : '#B91C1C' }}>
                          {a.status || 'OPEN'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Plain-English Detector Explanations */}
            <div className="wd-two-grid" style={{ gap: 14 }}>
              {allReasonCards.map(card => {
                const sc = SEV_STYLE[card.severity] || SEV_STYLE.HIGH;
                return (
                  <div
                    key={card.key}
                    style={{
                      padding: '16px 18px',
                      borderRadius: 12,
                      background: '#FFFFFF',
                      border: `1px solid ${sc.border}`,
                      borderTop: `3px solid ${sc.color}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#FDFBF7', background: '#1E2D24', padding: '3px 9px', borderRadius: 6 }}>
                        {card.code} · {card.name}
                      </span>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        {card.scorePct !== null && (
                          <span style={{ fontSize: '0.72rem', fontWeight: 800, color: sc.color }}>
                            {card.scorePct}% Confidence
                          </span>
                        )}
                        <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 7px', borderRadius: 99, background: sc.bg, color: sc.color, border: `1px solid ${sc.border}` }}>
                          {card.severity}
                        </span>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.94rem', fontWeight: 800, color: sc.color, lineHeight: 1.35 }}>
                      {card.headline}
                    </div>

                    <p style={{ margin: 0, fontSize: '0.83rem', color: '#1E2D24', lineHeight: 1.58 }}>
                      {card.clearReason}
                    </p>

                    <div style={{ fontSize: '0.74rem', color: '#8C6410', fontWeight: 700, padding: '6px 10px', borderRadius: 6, background: 'rgba(212, 175, 55, 0.10)', border: '1px solid rgba(212, 175, 55, 0.25)' }}>
                      Rule Basis: {card.statutoryRule}
                    </div>

                    {card.keyMetrics?.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 8, paddingTop: 4 }}>
                        {card.keyMetrics.map((m, idx) => (
                          <div key={idx} style={{ padding: '7px 9px', borderRadius: 8, background: 'rgba(42, 58, 49, 0.04)', border: '1px solid rgba(42, 58, 49, 0.08)' }}>
                            <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', fontWeight: 600 }}>{m.label}</div>
                            <div style={{ fontSize: '0.78rem', color: '#1E2D24', fontWeight: 800, marginTop: 2 }}>{m.value}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Related / Duplicate Works Link */}
                    {card.relatedWorkIds?.length > 0 && (
                      <div style={{ paddingTop: 6, borderTop: '1px dashed rgba(42, 58, 49, 0.16)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                          Referenced Related Work Record(s)
                        </div>
                        {card.relatedWorkIds.map(relId => {
                          const rel = relatedWorksMap?.[relId];
                          return (
                            <Link
                              key={relId}
                              href={`/work/${relId}`}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 10,
                                padding: '8px 10px',
                                borderRadius: 8,
                                background: '#FDFBF7',
                                border: '1px solid #D4AF37',
                                textDecoration: 'none',
                                color: '#1E2D24',
                                fontSize: '0.76rem',
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 800 }}>Work #{relId}{rel?.district_id ? ` · ${rel.district_id}` : ''}{rel?.sanctioned_amount ? ` · ${fmtInr(rel.sanctioned_amount)}` : ''}</div>
                                {rel?.title && <div style={{ color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rel.title}</div>}
                              </div>
                              <span style={{ color: '#15803D', fontWeight: 800, flexShrink: 0 }}>Open ›</span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {fraudLabels?.length > 0 && (
              <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(42, 58, 49, 0.10)', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Audit Pattern Classifications:</span>
                {fraudLabels.map((fl, i) => (
                  <span key={i} style={{ padding: '3px 9px', borderRadius: 99, fontSize: '0.72rem', fontWeight: 700, background: 'rgba(42, 58, 49, 0.08)', color: '#1E2D24', border: '1px solid rgba(42, 58, 49, 0.16)' }}>
                    {fl.pattern} ({fl.label_class})
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Working Interactive Tabs */}
      <div style={{ display: 'flex', gap: '8px', borderBottom: '2px solid rgba(42, 58, 49, 0.12)', marginBottom: '22px', overflowX: 'auto', paddingBottom: 2 }}>
        {tabs.map(t => {
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              style={{
                padding: '10px 18px',
                border: 'none',
                borderBottom: isActive ? '3px solid #1E2D24' : '3px solid transparent',
                background: isActive ? '#FDFBF7' : 'transparent',
                color: isActive ? '#1E2D24' : 'var(--text-muted)',
                fontWeight: isActive ? 800 : 600,
                fontSize: '0.86rem',
                borderTopLeftRadius: 8,
                borderTopRightRadius: 8,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="wd-two-grid">
          <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>Complete Project Record</h3>
            <KVRow label="Work ID" value={`#${work.id}`} />
            <KVRow label="PFMS Code" value={extraWork?.pfms_code || 'Not Linked'} />
            <KVRow label="Official Sector" value={extraWork?.official_sector || work.category || 'N/A'} />
            <KVRow label="Category" value={work.category || 'N/A'} />
            <KVRow label="Financial Year" value={work.fy || 'N/A'} />
            <KVRow label="Current Status" value={work.status || 'PROPOSED'} highlight="#15803D" />
            <KVRow label="Area / Community Tag" value={work.area_type || 'General'} />
            <KVRow label="Village / Block" value={[work.village, work.block].filter(Boolean).join(', ') || 'Not Specified'} />
            <KVRow label="Physical Qty / Unit" value={work.physical_qty ? `${work.physical_qty} ${work.unit || ''}`.trim() : 'Not Specified'} />
            <KVRow label="Sanction Date" value={fmtDate(work.sanction_date)} />
            <KVRow label="Start Date" value={fmtDate(work.start_date)} />
            <KVRow label="Completion Date" value={fmtDate(work.completion_date)} />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
              <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>MP, Constituency &amp; Fund Flow</h3>
              <KVRow label="Member of Parliament" value={mp?.name || work.mp_id || 'N/A'} />
              <KVRow label="House / Party" value={[mp?.house, mp?.party].filter(Boolean).join(' · ') || 'N/A'} />
              <KVRow label="Constituency" value={mp?.constituency || district?.name || 'N/A'} />
              <KVRow label="District / State" value={[district?.name || work.district_id, district?.state || mp?.state].filter(Boolean).join(', ') || 'N/A'} />
              <KVRow label="District Terrain Factor" value={district?.terrain ? `${district.terrain}x` : '1.0x'} />
              {fundFlows?.length > 0 && (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid rgba(42, 58, 49, 0.10)' }}>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>MP Constituency Entitlements</div>
                  {fundFlows.slice(0, 3).map((ff, idx) => (
                    <div key={idx} style={{ fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', padding: '4px 0', color: '#1E2D24' }}>
                      <span style={{ fontWeight: 700 }}>{ff.fy} · {ff.district_id}</span>
                      <span>Released {fmtInr(ff.funds_released)} · Unspent {fmtInr(ff.unspent)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
              <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>Implementing Agency &amp; Risk</h3>
              <KVRow label="Agency Name" value={agency?.name || work.agency_id || 'N/A'} />
              <KVRow label="Agency ID" value={work.agency_id || 'N/A'} />
              <KVRow label="Agency Type" value={agency?.agency_type || 'N/A'} />
              <KVRow label="Home District" value={agency?.home_district || 'N/A'} />
              {vendorProfile && (
                <>
                  <KVRow label="Vendor Contracts / Districts" value={`${vendorProfile.contracts_count} contract(s) across ${vendorProfile.districts_count} district(s)`} />
                  <KVRow label="Vendor Historical Risk" value={`${vendorProfile.risk_tier || 'N/A'} (${vendorProfile.risk_score || 0})`} highlight="#B45309" />
                </>
              )}
              {districtFlags?.length > 0 && (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid rgba(42, 58, 49, 0.10)' }}>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>District-Level Flags ({districtFlags.length})</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {districtFlags.slice(0, 6).map((df, i) => (
                      <span key={i} style={{ padding: '3px 8px', borderRadius: 6, fontSize: '0.72rem', fontWeight: 700, background: 'rgba(180, 83, 9, 0.10)', color: '#B45309' }}>
                        {df.flag}: {df.value !== null && df.value !== undefined ? Number(df.value).toFixed(2) : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ENGINEERING SPECS & COST */}
      {activeTab === 'specs' && (
        <div className="wd-two-grid">
          <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>Inferred / Declared Technical Specs</h3>
            {Object.keys(specObj).length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>No technical specification record stored for this work.</p>
            ) : (
              <>
                <KVRow label="Spec Source" value={workSpec?.source || 'N/A'} />
                <KVRow label="Spec Confidence" value={workSpec?.confidence ? `${Math.round(workSpec.confidence * 100)}%` : 'N/A'} />
                {Object.entries(specObj).map(([k, v]) => (
                  <KVRow key={k} label={k.replace(/^_/, '').replace(/_/g, ' ')} value={typeof v === 'object' ? JSON.stringify(v) : String(v)} />
                ))}
              </>
            )}
          </div>

          <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>CPWD Engineering Cost Estimates ({costEstimates?.length || 0})</h3>
            {!costEstimates?.length ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>No automated engineering cost estimate recorded for this work.</p>
            ) : (
              costEstimates.map((ce, idx) => {
                const bd = parseJsonSafe(ce.breakdown_json) || {};
                const vitals = bd.vitals || {};
                return (
                  <div key={idx} style={{ padding: '12px 14px', borderRadius: 10, background: 'rgba(42, 58, 49, 0.04)', border: '1px solid rgba(42, 58, 49, 0.10)', marginBottom: 12 }}>
                    <KVRow label="Estimation Method" value={ce.method} />
                    <KVRow label="Expected Engineering Cost" value={fmtInr(ce.expected_cost)} highlight="#1E2D24" />
                    <KVRow label="Sanctioned vs Expected MAPE" value={ce.mape !== null && ce.mape !== undefined ? `${ce.mape}%` : 'N/A'} highlight={Number(ce.mape) > 40 ? '#B91C1C' : '#15803D'} />
                    {bd.wpi_steel && <KVRow label="WPI Indices (Steel / Cement / Labor)" value={`${bd.wpi_steel} / ${bd.wpi_cement} / ${bd.wpi_labor}`} />}
                    {bd.terrain_mult !== undefined && <KVRow label="Terrain Multiplier" value={`${bd.terrain_mult}x`} />}
                    {Object.entries(vitals).map(([vk, vv]) => (
                      <KVRow key={vk} label={`Material Vital: ${vk.replace(/_/g, ' ')}`} value={String(vv)} />
                    ))}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: EVIDENCE, GEO & PFMS LEDGER */}
      {activeTab === 'evidence' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="wd-two-grid">
            <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
              <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>Geolocation &amp; Site</h3>
              <KVRow label="Latitude / Longitude" value={work.lat && work.lon ? `${Number(work.lat).toFixed(5)}, ${Number(work.lon).toFixed(5)}` : 'Coordinates not captured'} />
              <KVRow label="Village" value={work.village || 'Not Recorded'} />
              <KVRow label="Block" value={work.block || 'Not Recorded'} />
              {work.lat && work.lon && (
                <a
                  href={`https://maps.google.com/?q=${work.lat},${work.lon}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ marginTop: 12, display: 'inline-block', padding: '8px 14px', borderRadius: 8, background: '#1E2D24', color: '#D4AF37', fontWeight: 700, fontSize: '0.78rem', textDecoration: 'none' }}
                >
                  Open Coordinates in Google Maps ›
                </a>
              )}
            </div>

            <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
              <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>Geo-Tagged Field Evidence ({liveEvidence?.length || 0})</h3>
              {!['PROPOSED', 'SCRUTINISED', 'DROPPED'].includes((work.status || '').toUpperCase()) && (
                <div style={{ marginBottom: 14, padding: '12px', borderRadius: 10, background: 'rgba(42, 58, 49, 0.04)', border: '1px solid rgba(42, 58, 49, 0.10)' }}>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#1E2D24', marginBottom: 8 }}>Capture or Upload New Field Evidence</div>
                  <EvidenceUploadForm
                    workId={work.id}
                    authority={canAudit ? 'OFFICER' : 'PUBLIC'}
                    onUploaded={(ev) => ev && setLiveEvidence(prev => [ev, ...prev])}
                  />
                </div>
              )}
              {!liveEvidence?.length ? (
                <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>No field verification photos uploaded yet for this work.</p>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
                  {liveEvidence.map((ev, idx) => (
                    <div key={ev.id || idx} style={{ borderRadius: 10, border: '1px solid rgba(42, 58, 49, 0.14)', overflow: 'hidden', background: '#FFFFFF' }}>
                      {ev.image_path && <img src={ev.image_path} alt="Work Evidence" style={{ width: '100%', height: 120, objectFit: 'cover' }} />}
                      <div style={{ padding: 8, fontSize: '0.72rem', color: '#1E2D24' }}>
                        <div style={{ fontWeight: 700 }}>{ev.capture_source || 'FIELD'} · {ev.phase_label || ev.status || 'SUBMITTED'}</div>
                        <div style={{ color: 'var(--text-muted)', fontSize: '0.68rem' }}>
                          {ev.lat != null && ev.lon != null
                            ? `${Number(ev.lat).toFixed(4)}, ${Number(ev.lon).toFixed(4)}`
                            : 'GPS Unverified'}
                        </div>
                        <div style={{ color: 'var(--text-muted)' }}>{fmtDate(ev.captured_at || ev.created_at)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>Related PFMS / Expenditure Vouchers in Constituency ({pfmsExpenditures?.length || 0})</h3>
            {!pfmsExpenditures?.length ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>No matching PFMS voucher rows linked for this work title/constituency.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th><th>Vendor</th><th>Work Description</th><th>Amount</th><th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pfmsExpenditures.map((ex, idx) => (
                      <tr key={idx}>
                        <td>{fmtDate(ex.expenditure_date)}</td>
                        <td style={{ fontWeight: 700 }}>{ex.vendor_name}</td>
                        <td>{ex.work_description}</td>
                        <td style={{ fontWeight: 700, color: '#15803D' }}>{fmtInr(ex.amount)}</td>
                        <td>{ex.payment_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {comments?.length > 0 && (
            <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
              <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>Citizen Observations ({comments.length})</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {comments.map((c, idx) => (
                  <div key={idx} style={{ padding: 12, borderRadius: 8, background: 'rgba(42, 58, 49, 0.04)', fontSize: '0.84rem' }}>
                    <div style={{ color: '#1E2D24' }}>{c.body}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 4 }}>{fmtDate(c.created_at)} · {c.status}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: AUDIT TRAIL & ACTIONS */}
      {activeTab === 'audit' && (
        <div className="wd-two-grid">
          <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>Officer &amp; Authority Action Log</h3>
            {auditActions.length === 0 && updates.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>No manual audit actions or state edits recorded yet for this work.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {auditActions.map((act, idx) => (
                  <div key={idx} style={{ padding: '10px 12px', borderRadius: 8, background: 'rgba(21, 128, 61, 0.06)', borderLeft: '3px solid #15803D' }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#1E2D24' }}>{act.action.replace(/_/g, ' ')}</div>
                    <div style={{ fontSize: '0.8rem', color: '#2A3A31', marginTop: 2 }}>{act.note}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 4 }}>{act.actor} · {fmtDate(act.at)}</div>
                  </div>
                ))}
                {updates.map((up, idx) => (
                  <div key={`up-${idx}`} style={{ padding: '10px 12px', borderRadius: 8, background: 'rgba(42, 58, 49, 0.04)', borderLeft: '3px solid #8C6410' }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#1E2D24' }}>{up.field} updated: {up.old_value} -&gt; {up.new_value}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 4 }}>{up.actor_id} · {fmtDate(up.at)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-card" style={{ padding: '22px', background: '#FDFBF7' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#1E2D24', margin: '0 0 12px' }}>Audit &amp; Resolution Controls</h3>
            {!canAudit ? (
              <div style={{ padding: 14, borderRadius: 10, background: 'rgba(42, 58, 49, 0.05)', fontSize: '0.84rem', color: '#2A3A31' }}>
                Sign in as a District Officer or Admin Authority to record investigation notes, verify compliance, or resolve active alerts on this work.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <textarea
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="Enter official inspection note, field verification finding, or justification..."
                  rows={3}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid rgba(42, 58, 49, 0.20)',
                    background: '#FFFFFF',
                    color: '#1E2D24',
                    fontSize: '0.84rem',
                    resize: 'vertical',
                  }}
                />
                {actionFeedback && (
                  <div style={{ padding: '8px 12px', borderRadius: 8, fontSize: '0.8rem', fontWeight: 700, background: actionFeedback.ok ? 'rgba(21,128,61,0.12)' : 'rgba(185,28,28,0.10)', color: actionFeedback.ok ? '#15803D' : '#B91C1C' }}>
                    {actionFeedback.text}
                  </div>
                )}
                <div className="wd-action-grid">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitAuditAction('VERIFY_WORK')}
                    style={{ padding: '10px 12px', borderRadius: 8, border: 'none', background: '#15803D', color: '#FDFBF7', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}
                  >
                    Verify &amp; Log Field Check
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitAuditAction('REQUEST_INFO')}
                    style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #8C6410', background: 'rgba(212, 175, 55, 0.14)', color: '#8C6410', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}
                  >
                    Request Clarification
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitAuditAction('MARK_INVESTIGATION')}
                    style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid rgba(185, 28, 28, 0.35)', background: 'rgba(185, 28, 28, 0.08)', color: '#B91C1C', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}
                  >
                    Escalate for Investigation
                  </button>
                  <button
                    type="button"
                    disabled={submitting || openAlerts.length === 0}
                    onClick={() => submitAuditAction('RESOLVE_ALERT', focusedAlert?.id || null)}
                    style={{ padding: '10px 12px', borderRadius: 8, border: 'none', background: openAlerts.length > 0 ? '#1E2D24' : 'rgba(42, 58, 49, 0.15)', color: openAlerts.length > 0 ? '#D4AF37' : '#5E7065', fontWeight: 700, fontSize: '0.8rem', cursor: openAlerts.length > 0 ? 'pointer' : 'not-allowed' }}
                  >
                    {openAlerts.length > 0 ? 'Resolve Open Alert(s)' : 'No Open Alerts'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
