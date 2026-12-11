import { Fragment } from 'react';
import db from '../../lib/db';
import { updateExecutionState } from '../../lib/modules/execution';
import { revalidatePath } from 'next/cache';
import Chatbot from '../components/Chatbot';
import EvidenceUploadForm from '../components/EvidenceUploadForm';
import { cookies } from 'next/headers';
import { verifyToken } from '../../lib/auth';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getServerSession } from 'next-auth';
import { authOptions } from '../../lib/authOptions';
import { buildAlertSummary, explainDetection, sanitizeAlertText, fmtInr } from '../../lib/modules/alertExplain';

// Canonical state transition chain
const NEXT_STATE = {
  SANCTIONED: 'IN-EXECUTION',
  'IN-EXECUTION': 'COMPLETED',
  COMPLETED: 'UTILISED',
};

const STATE_META = {
  SANCTIONED: { label: 'Sanctioned', color: '#15803D', icon: '', tagClass: 'sanctioned' },
  'IN-EXECUTION': { label: 'In Execution', color: '#9A6E14', icon: '', tagClass: 'executing' },
  COMPLETED: { label: 'Completed', color: '#2A3A31', icon: '', tagClass: 'completed' },
  UTILISED: { label: 'Utilised', color: '#15803D', icon: '', tagClass: 'utilised' },
};

const SECTOR_COLORS = {
  'Drinking Water': '#1D6F72', 'Education': '#2A3A31', 'Electricity': '#C48F37',
  'Non-Conventional Energy': '#15803D', 'Healthcare & Sanitation': '#C55A5A',
  'Irrigation': '#0F766E', 'Railways/Roads/Bridges': '#5E7065', 'Sports': '#B45309',
  'Agriculture': '#4D7C0F', 'Self-Help Group': '#9A6E14', 'Urban Development': '#3B5949',
  'Normal/Others': '#2A3A31', 'Other': '#2A3A31',
};

// ── Server Actions ─────────────────────────────────────────────────────────────
async function handleUpdateState(formData) {
  'use server';
  const work_id = formData.get('work_id')?.toString();
  const current_state = formData.get('current_state')?.toString();
  if (!work_id || !current_state) return;
  const nextState = NEXT_STATE[current_state];
  if (!nextState) return;
  try {
    await updateExecutionState(work_id, nextState);
  } catch (e) {
    console.error('[State Update Error]', e.message);
  }
  revalidatePath('/officer');
}

const formatEvidence = (jsonStr) => {
  if (!jsonStr) return 'No details available.';
  try {
    const obj = JSON.parse(jsonStr);
    if (obj.message) return obj.message;
    if (obj.scPct !== undefined) return `Target: ${obj.target}%, Current: ${obj.scPct}%, Deficit: ₹${(obj.deficit || 0).toLocaleString('en-IN')}`;
    if (obj.stPct !== undefined) return `Target: ${obj.target}%, Current: ${obj.stPct}%, Deficit: ₹${(obj.deficit || 0).toLocaleString('en-IN')}`;
    if (obj.matched_with) return `Duplicate candidate: ${obj.matched_with} (${(obj.similarity * 100).toFixed(1)}% match)`;

    return Object.entries(obj)
      .filter(([k, v]) => typeof v !== 'object')
      .map(([k, v]) => {
        let val = v;
        if (typeof v === 'number' && !Number.isInteger(v)) val = v.toFixed(2);
        return `${k.replace(/_/g, ' ')}: ${val}`;
      })
      .join(' · ');
  } catch (e) {
    return jsonStr.substring(0, 100) + '...';
  }
};

export default async function OfficerView() {
  let session = null;
  try { session = await getServerSession(authOptions); } catch { }

  let officer = null;
  if (session?.user && (session.user.role === 'OFFICER' || session.user.role === 'ADMIN')) {
    officer = {
      district_id: session.user.district_id || null,
      name: session.user.name || 'Field Officer',
      email: session.user.email,
      id: session.user.id,
      role: session.user.role,
    };
  } else {
    const cookieStore = await cookies();
    const token = cookieStore.get('officer_token')?.value;
    if (token) {
      officer = await verifyToken(token);
    }
  }

  if (!officer) redirect('/login');

  const districtWhere = officer.district_id ? { district_id: officer.district_id } : {};
  const officerStatuses = ['SANCTIONED', 'IN-EXECUTION', 'COMPLETED', 'sanctioned', 'in-execution', 'completed'];

  // Parallel indexed queries: counts via SQL + bounded active works + bounded open alerts
  const [works, statusCountRows, evidenceTotalRow, unresolvedFlags] = await Promise.all([
    db.work.findMany({
      take: 15,
      where: { status: { in: officerStatuses }, ...districtWhere },
      orderBy: { id: 'asc' },
    }),
    officer.district_id
      ? db.$queryRaw`
          SELECT UPPER(status) as st, COUNT(*) as cnt
          FROM works
          WHERE district_id = ${officer.district_id}
            AND status IN ('SANCTIONED', 'IN-EXECUTION', 'COMPLETED', 'UTILISED', 'sanctioned', 'in-execution', 'completed', 'utilised')
          GROUP BY UPPER(status)
        `.catch(() => [])
      : db.$queryRaw`
          SELECT UPPER(status) as st, COUNT(*) as cnt
          FROM works
          WHERE status IN ('SANCTIONED', 'IN-EXECUTION', 'COMPLETED', 'UTILISED', 'sanctioned', 'in-execution', 'completed', 'utilised')
          GROUP BY UPPER(status)
        `.catch(() => []),
    db.$queryRaw`SELECT COUNT(*) as cnt FROM evidence_submissions`.catch(() => [{ cnt: 0 }]),
    db.alert.findMany({
      where: { status: { not: 'RESOLVED' }, ...districtWhere },
      orderBy: { created_at: 'desc' },
      take: 15,
    }).catch(() => []),
  ]);

  const workIds = works.map(w => w.id);
  const alertWorkIds = [...new Set(unresolvedFlags.map(f => f.work_id).filter(Boolean))];
  const allDetWorkIds = [...new Set([...workIds, ...alertWorkIds])];

  // Scoped batch queries ONLY for displayed works & alerts (never full-table scans)
  const [detections, workRisks, allEvidence, alertWorks] = await Promise.all([
    allDetWorkIds.length > 0
      ? db.detectionResult.findMany({
        where: { work_id: { in: allDetWorkIds } },
        orderBy: { score: 'desc' },
      }).catch(() => [])
      : Promise.resolve([]),
    workIds.length > 0
      ? db.workRisk.findMany({
        where: { work_id: { in: workIds } },
      }).catch(() => [])
      : Promise.resolve([]),
    workIds.length > 0
      ? db.evidenceSubmission.findMany({
        where: { work_id: { in: workIds } },
        orderBy: { created_at: 'desc' },
      }).catch(() => [])
      : Promise.resolve([]),
    alertWorkIds.length > 0
      ? db.work.findMany({
        where: { id: { in: alertWorkIds } },
        select: { id: true, title: true, sanctioned_amount: true, category: true, status: true },
      }).catch(() => [])
      : Promise.resolve([]),
  ]);

  const detectionMap = {};
  detections.forEach(d => {
    detectionMap[d.work_id] = detectionMap[d.work_id] || [];
    detectionMap[d.work_id].push(d);
  });

  const riskMap = Object.fromEntries(workRisks.map(r => [r.work_id, r]));
  const evidenceMap = {};
  allEvidence.forEach(e => {
    evidenceMap[e.work_id] = evidenceMap[e.work_id] || [];
    evidenceMap[e.work_id].push(e);
  });

  works.forEach(w => {
    w.evidence = evidenceMap[w.id] || [];
    w.detections = detectionMap[w.id] || [];
    w.risk = riskMap[w.id] || null;
  });

  const alertWorkMap = Object.fromEntries(alertWorks.map(aw => [aw.id, aw]));

  // Calculate SLAs
  const now = new Date();
  const alertsWithSLA = unresolvedFlags.map(f => {
    const created = new Date(f.created_at);
    const slaDays = f.severity === 'CRITICAL' ? 3 : f.severity === 'HIGH' ? 7 : 14;
    const deadline = new Date(created.getTime() + slaDays * 24 * 60 * 60 * 1000);
    const msLeft = deadline - now;
    const daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24));
    const aw = f.work_id ? alertWorkMap[f.work_id] : null;
    const wDets = f.work_id ? (detectionMap[f.work_id] || []) : [];
    const summary = buildAlertSummary(f, wDets, aw);
    return {
      ...f,
      daysLeft,
      breached: daysLeft < 0,
      displayTitle: sanitizeAlertText(f.title),
      workTitle: aw?.title || null,
      workAmount: aw?.sanctioned_amount ?? null,
      summary,
    };
  }).sort((a, b) => a.daysLeft - b.daysLeft);

  // Summary counts across full district
  const counts = { SANCTIONED: 0, 'IN-EXECUTION': 0, COMPLETED: 0, UTILISED: 0 };
  statusCountRows.forEach(r => {
    counts[r.st] = Number(r.cnt || 0);
  });
  const totalEvidence = Number(evidenceTotalRow?.[0]?.cnt || 0);

  const fmt = (n) => n >= 100_000 ? `₹${(n / 100_000).toFixed(1)} L` : `₹${(n || 0).toLocaleString()}`;

  return (
    <main className="main-content">
      {/* Header */}
      <header style={{ marginBottom: '28px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: 'clamp(1.35rem, 4.5vw, 1.8rem)', fontWeight: 800, marginBottom: '6px' }}> {officer.name} Dashboard</h1>
          <p className="text-muted" style={{ fontSize: '0.9rem' }}>
            Surveillance & Execution Dashboard for District: {officer.district_id}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Link href="/officer/investigator" className="clay-btn" style={{ color: '#10B981', textDecoration: 'none', padding: '8px 16px', fontSize: '0.85rem', background: 'rgba(16, 185, 129, 0.1)' }}>Fraud Investigator</Link>
          <a href="/login" className="clay-btn" style={{ color: '#C55A5A', textDecoration: 'none', padding: '8px 16px', fontSize: '0.85rem' }}>Logout</a>
        </div>
      </header>

      {/* Pipeline Stats */}
      <div className="grid-4" style={{ marginBottom: '32px' }}>
        <div className="stat-card">
          <div className="stat-label">Newly Sanctioned</div>
          <div className="stat-value">{counts['SANCTIONED'] || 0}</div>
          <div className="stat-sub">ready to start execution</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">In Execution</div>
          <div className="stat-value">{counts['IN-EXECUTION'] || 0}</div>
          <div className="stat-sub">works currently active</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Ready to Utilise</div>
          <div className="stat-value">{counts['COMPLETED'] || 0}</div>
          <div className="stat-sub">completed, pending utilisation</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Evidence Records</div>
          <div className="stat-value">{totalEvidence}</div>
          <div className="stat-sub">immutable geo-tagged entries</div>
        </div>
      </div>

      {/* State Pipeline Visual */}
      <div className="glass-card" style={{ marginBottom: '32px', padding: '20px 24px' }}>
        <h3 style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '16px', letterSpacing: '0.5px' }}>
          CANONICAL STATE PIPELINE
        </h3>
        <div className="pipeline-strip" style={{ display: 'flex', alignItems: 'stretch', gap: '4px', overflowX: 'auto', paddingBottom: '2px' }}>
          {['SANCTIONED', 'IN-EXECUTION', 'COMPLETED', 'UTILISED'].map((state, i, arr) => {
            const meta = STATE_META[state];
            const count = counts[state] || 0;
            return (
              <Fragment key={state}>
                <div style={{
                  flex: '1 1 120px',
                  minWidth: '110px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minHeight: '72px',
                  textAlign: 'center',
                  padding: '10px 8px',
                  background: count > 0 ? `${meta.color}15` : 'rgba(42, 58, 49, 0.05)',
                  border: `1px solid ${count > 0 ? meta.color + '35' : 'rgba(42, 58, 49, 0.10)'}`,
                  borderRadius: '10px',
                }}>
                  <div style={{ fontSize: '0.76rem', fontWeight: 700, color: count > 0 ? meta.color : 'var(--text-muted)', lineHeight: 1.25 }}>
                    {meta.label}
                  </div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: count > 0 ? meta.color : 'var(--text-muted)', marginTop: '4px', lineHeight: 1.1 }}>
                    {count.toLocaleString()}
                  </div>
                </div>
                {i < arr.length - 1 && (
                  <div className="pipeline-arrow" style={{ display: 'flex', alignItems: 'center', color: 'var(--text-muted)', fontSize: '1rem', padding: '0 2px', flexShrink: 0 }}>›</div>
                )}
              </Fragment>
            );
          })}
        </div>
      </div>

      {/* Alert Inbox */}
      {alertsWithSLA.length > 0 && (
        <section
          className="glass-card"
          style={{
            marginBottom: '32px',
            padding: 'clamp(16px, 3vw, 24px)',
            border: '1.5px solid rgba(185, 28, 28, 0.28)',
            borderTop: '3px solid #B91C1C',
            borderRadius: '16px',
            background: 'var(--surface-2)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#B91C1C', margin: 0 }}>
              Action Required: Alert Inbox
            </h2>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#B91C1C', background: 'rgba(185, 28, 28, 0.08)', border: '1px solid rgba(185, 28, 28, 0.22)', padding: '4px 10px', borderRadius: '99px' }}>
              {alertsWithSLA.length} Open Alert{alertsWithSLA.length !== 1 ? 's' : ''}
            </span>
          </div>

          {alertsWithSLA.filter(a => a.severity === 'CRITICAL' || a.severity === 'HIGH').length > 0 && (
            <div
              className="custom-scrollbar"
              style={{
                maxHeight: '480px',
                overflowY: 'auto',
                padding: '14px',
                marginBottom: '16px',
                border: '1px solid rgba(42, 58, 49, 0.14)',
                borderRadius: '14px',
                background: 'rgba(42, 58, 49, 0.025)',
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 275px), 1fr))', gap: '16px', alignItems: 'stretch' }}>
                {alertsWithSLA.filter(a => a.severity === 'CRITICAL' || a.severity === 'HIGH').map(alert => (
                  <div
                    key={alert.id}
                    className="glass-card"
                    style={{
                      background: 'var(--surface-2)',
                      border: `1px solid ${alert.breached ? '#B91C1C' : 'var(--border-color)'}`,
                      borderRadius: '16px',
                      padding: '18px',
                      display: 'flex',
                      flexDirection: 'column',
                      height: '100%',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                      <span style={{ fontWeight: 800, fontSize: '0.84rem', color: alert.severity === 'CRITICAL' ? '#B91C1C' : '#B45309' }}>
                        {alert.severity} · {alert.summary?.primaryCode || 'ALERT'}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                        {alert.breached && (
                          <span style={{ background: '#7F1D1D', color: '#FDFBF7', fontSize: '0.62rem', padding: '3px 7px', borderRadius: '6px', fontWeight: 800, letterSpacing: '0.3px' }}>
                            SLA BREACHED
                          </span>
                        )}
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: alert.breached ? '#FDFBF7' : '#15803D', background: alert.breached ? '#B91C1C' : 'rgba(21,128,61,0.12)', padding: '3px 8px', borderRadius: '6px', border: alert.breached ? 'none' : '1px solid rgba(21,128,61,0.28)' }}>
                          {alert.breached ? `BREACHED BY ${Math.abs(alert.daysLeft)}d` : `${alert.daysLeft}d left`}
                        </span>
                      </div>
                    </div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#1E2D24', marginBottom: '4px' }}>
                      Work #{alert.work_id} {alert.workAmount ? `· ${fmtInr(alert.workAmount)}` : ''}
                    </div>
                    {alert.workTitle && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: '10px', lineHeight: 1.38, minHeight: '32px' }}>
                        {alert.workTitle.length > 90 ? `${alert.workTitle.slice(0, 90)}...` : alert.workTitle}
                      </div>
                    )}
                    <div style={{ flex: 1, fontSize: '0.76rem', background: 'rgba(42, 58, 49, 0.04)', padding: '10px 12px', borderRadius: '8px', color: '#1E2D24', lineHeight: 1.48, border: '1px solid rgba(42, 58, 49, 0.10)', marginBottom: '14px' }}>
                      <strong style={{ color: '#B91C1C', display: 'block', marginBottom: '4px' }}>{alert.summary?.headline || alert.displayTitle}</strong>
                      {alert.summary?.reasonSummary || formatEvidence(alert.evidence_json)}
                    </div>
                    <Link
                      href={`/work/${alert.work_id}?alert=${encodeURIComponent(alert.id)}`}
                      className="clay-btn"
                      style={{ width: '100%', marginTop: 'auto', padding: '10px 12px', fontSize: '0.78rem', fontWeight: 700, background: '#1E2D24', color: '#D4AF37', textDecoration: 'none', display: 'flex', justifyContent: 'center', alignItems: 'center', borderRadius: '10px' }}
                    >
                      Inspect Work &amp; Alert Reason ›
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          )}

          {alertsWithSLA.filter(a => a.severity === 'LOW' || a.severity === 'MEDIUM').length > 0 && (
            <details style={{ background: 'var(--surface-2)', padding: '16px', borderRadius: '16px', border: '1px solid var(--border-color)', cursor: 'pointer' }}>
              <summary style={{ fontWeight: 'bold', color: 'var(--text-main)', display: 'flex', alignItems: 'center', outline: 'none', fontSize: '1rem' }}>
                View Low / Medium Priority Alerts ({alertsWithSLA.filter(a => a.severity === 'LOW' || a.severity === 'MEDIUM').length})
              </summary>
              <div className="custom-scrollbar" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 275px), 1fr))', gap: '16px', alignItems: 'stretch', marginTop: '16px', cursor: 'default', maxHeight: '460px', overflowY: 'auto', padding: '4px 10px 8px 4px' }}>
                {alertsWithSLA.filter(a => a.severity === 'LOW' || a.severity === 'MEDIUM').map(alert => (
                  <div key={alert.id} className="glass-card" style={{ background: 'var(--surface-2)', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '18px', display: 'flex', flexDirection: 'column', height: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                      <span style={{ fontWeight: 800, fontSize: '0.84rem', color: alert.severity === 'MEDIUM' ? '#8C6410' : '#5E7065' }}>{alert.severity} · {alert.summary?.primaryCode || 'ALERT'}</span>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#15803D', background: 'rgba(21,128,61,0.12)', padding: '3px 8px', borderRadius: '6px', border: '1px solid rgba(21,128,61,0.28)' }}>
                        {alert.daysLeft}d left
                      </span>
                    </div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#1E2D24', marginBottom: '8px' }}>Work #{alert.work_id}</div>
                    <div style={{ flex: 1, fontSize: '0.76rem', background: 'rgba(42, 58, 49, 0.04)', padding: '10px 12px', borderRadius: '8px', color: '#1E2D24', lineHeight: 1.48, border: '1px solid rgba(42, 58, 49, 0.10)', marginBottom: '14px' }}>
                      <strong style={{ color: '#8C6410', display: 'block', marginBottom: '4px' }}>{alert.summary?.headline || alert.displayTitle}</strong>
                      {alert.summary?.reasonSummary || formatEvidence(alert.evidence_json)}
                    </div>
                    <Link
                      href={`/work/${alert.work_id}?alert=${encodeURIComponent(alert.id)}`}
                      className="clay-btn"
                      style={{ width: '100%', marginTop: 'auto', padding: '10px 12px', fontSize: '0.78rem', fontWeight: 700, background: '#1E2D24', color: '#D4AF37', textDecoration: 'none', display: 'flex', justifyContent: 'center', alignItems: 'center', borderRadius: '10px' }}
                    >
                      Inspect Work &amp; Alert Reason ›
                    </Link>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      )}

      {/* Works */}
      {works.length === 0 ? (
        <div className="alert alert-info">No active works assigned. Works appear here once they are sanctioned by the Authority.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {works.map(w => {
            const nextState = NEXT_STATE[w.status];
            const meta = STATE_META[w.status] || {};
            const nextMeta = nextState ? STATE_META[nextState] : null;
            const sector = w.category || 'Other';
            const color = SECTOR_COLORS[sector] || '#94A3B8';
            const isSC = w.area_type?.toUpperCase().includes('SC-');
            const isST = w.area_type?.toUpperCase().includes('ST-');
            const expendPct = w.sanctioned_amount > 0 ? Math.min(Math.round(((w.expenditure || 0) / w.sanctioned_amount) * 100), 100) : 0;

            return (
              <div key={w.id} className="glass-card">
                {/* Work header */}
                <Link href={`/work/${w.id}`} style={{ display: 'block', textDecoration: 'none', color: 'inherit', marginBottom: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
                    <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                        <span className="sector-badge" style={{ color, background: `${color}15`, border: `1px solid ${color}25` }}>
                          {sector}
                        </span>
                        <span className={`tag ${meta.tagClass}`}>{w.status}</span>
                        {isSC && <span className="sc-badge">SC</span>}
                        {isST && <span className="st-badge">ST</span>}
                      </div>
                      <div className="text-muted" style={{ fontSize: '0.85rem', marginBottom: '4px' }}>
                        Locality: {w.area_type}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                        Work #{w.id.slice(0, 10)}… · {w.fy}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {w.agency_id || 'Unknown Agency'}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div className="label">Sanctioned</div>
                      <div style={{ fontWeight: 800, fontSize: '1.1rem', color: 'var(--success)' }}>{fmt(w.sanctioned_amount)}</div>
                    </div>
                  </div>

                  {/* AI Monitoring Dashboard (Injected Risk Profile) */}
                  {w.risk && ['HIGH', 'CRITICAL'].includes(w.risk.tier?.toUpperCase()) && (
                    <div className="glass-card" style={{ background: 'var(--surface-2)', padding: '16px', marginBottom: '16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                        <strong style={{ color: w.risk.tier?.toUpperCase() === 'CRITICAL' ? '#C55A5A' : '#C48F37' }}>
                          AI Risk Assessment
                        </strong>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>(Score: {Number(w.risk.risk_score || 0).toFixed(2)})</span>
                        <span style={{ marginLeft: 'auto', background: w.risk.tier?.toUpperCase() === 'CRITICAL' ? '#C55A5A' : '#B45309', color: 'white', fontSize: '0.65rem', padding: '3px 9px', borderRadius: '8px', fontWeight: 800 }}>
                          {w.risk.tier} RISK
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {w.detections.map((d, i) => {
                          const exp = explainDetection(d.detector, d.evidence_json, w, d.score, d.tier);
                          return (
                            <div key={i} style={{ fontSize: '0.8rem', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                              <span style={{ color: '#B91C1C', fontWeight: 700, flexShrink: 0 }}>[{exp.code}]</span>
                              <span>{exp.clearReason}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Expenditure bar */}
                  <div style={{ marginBottom: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '5px' }}>
                      <span>Expended: {fmt(w.expenditure || 0)}</span>
                      <span>{expendPct}%</span>
                    </div>
                    <div className="util-bar-wrap">
                      <div className="util-bar" style={{ width: `${expendPct}%`, background: color }} />
                    </div>
                  </div>
                </Link>

                {/* Evidence already appended */}
                {w.evidence.length > 0 && (
                  <div className="glass-card" style={{ background: 'var(--surface-2)', padding: '16px', marginBottom: '16px' }}>
                    <div className="label" style={{ marginBottom: '12px' }}>Evidence ({w.evidence.length} record{w.evidence.length !== 1 ? 's' : ''})</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {w.evidence.map(e => (
                        <div key={e.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingBottom: '8px', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <div style={{ display: 'flex', gap: '10px', fontSize: '0.78rem', color: 'var(--text-muted)', alignItems: 'center', flexWrap: 'wrap' }}>
                            <span style={{ color: 'var(--accent)', fontWeight: 700 }}>PHOTO</span>
                            <span>{e.lat != null && e.lon != null ? `${Number(e.lat).toFixed(5)}, ${Number(e.lon).toFixed(5)}` : 'GPS Unverified'}</span>
                            <span style={{ background: e.capture_source === 'OFFICER' ? 'rgba(42,58,49,0.1)' : 'rgba(212,175,55,0.16)', color: e.capture_source === 'OFFICER' ? '#1E2D24' : '#8C6410', padding: '1px 6px', borderRadius: '3px', fontSize: '0.7rem', fontWeight: 700 }}>
                              {e.capture_source || 'PUBLIC'}
                            </span>
                            {e.phase_label && <span style={{ fontSize: '0.68rem', color: '#5E7065' }}>{e.phase_label.replace(/_/g, ' ')}</span>}
                            <span>{new Date(e.created_at || new Date()).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</span>
                          </div>
                          {e.image_path && (
                            <img src={e.image_path} alt="Evidence" style={{ width: '100%', maxWidth: '250px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.1)' }} />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '12px', borderTop: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {/* State transition */}
                    <form action={handleUpdateState} style={{ flex: '1 1 180px' }}>
                      <input type="hidden" name="work_id" value={w.id} />
                      <input type="hidden" name="current_state" value={w.status} />
                      <button
                        className="clay-btn clay-btn-primary"
                        disabled={!nextState}
                        style={{ width: '100%' }}
                      >
                        {nextState
                          ? `${nextMeta?.icon} Advance → ${nextMeta?.label}`
                          : ' Fully Utilised'}
                      </button>
                    </form>
                    <Link
                      href={`/work/${w.id}`}
                      className="clay-btn"
                      style={{ flex: '1 1 150px', background: '#FDFBF7', color: '#1E2D24', border: '1px solid rgba(42,58,49,0.2)', textDecoration: 'none' }}
                    >
                      View Work Dossier ›
                    </Link>
                  </div>

                  {/* Evidence upload disclosure */}
                  <details style={{ background: 'rgba(42,58,49,0.03)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '10px 12px' }}>
                    <summary className="disclosure-summary" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#1E2D24', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>Upload Photo / GPS Evidence</span>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Open Camera / File ▾</span>
                    </summary>
                    <div style={{ marginTop: '12px' }}>
                      <EvidenceUploadForm workId={w.id} authority="OFFICER" />
                    </div>
                  </details>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Info banner */}
      <div style={{ marginTop: '40px', padding: '16px 20px', background: 'rgba(42,58,49,0.06)', border: '1px solid rgba(42,58,49,0.16)', borderRadius: '12px', fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.7 }}>
        <strong style={{ color: 'var(--text-main)' }}>Architecture Rules:</strong> State transitions are strictly linear (SANCTIONED → IN-EXECUTION → COMPLETED → UTILISED).
        No skipping or reversal is permitted. Every transition appends an immutable audit entry.
        Evidence may be appended from SANCTIONED onward and is immutable at creation.
        PUBLIC-captured evidence is non-authoritative and creates no state change.
      </div>
      <Chatbot role="officer" />
    </main>
  );
}
