import db from '../../lib/db';
import Chatbot from '../components/Chatbot';
import PublicWorksList from './PublicWorksList';

// N2 Fix: Public view must only show works in active/completed states - not PROPOSED
const PUBLIC_VISIBLE_STATES = ['SANCTIONED', 'IN-EXECUTION', 'COMPLETED', 'UTILISED'];

const SECTOR_COLORS = {
  'Drinking Water': '#0EA5E9', 'Education': '#2A3A31', 'Electricity': '#C48F37',
  'Non-Conventional Energy': '#15803D', 'Healthcare & Sanitation': '#C55A5A',
  'Irrigation': '#14B8A6', 'Railways/Roads/Bridges': '#5E7065', 'Sports': '#D97746',
  'Agriculture': '#65A30D', 'Self-Help Group': '#A16207', 'Urban Development': '#2A3A31',
  'Normal/Others': '#2A3A31', 'Other': '#2A3A31',
};

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Public Portal - MPLADS Works Transparency',
  description: 'Read-only public view of all sanctioned MPLADS works with geo-tagged evidence and fund utilisation.',
};

import { unstable_cache } from 'next/cache';

export default async function PublicView() {
  const getCachedPublicWorks = unstable_cache(
    async () => {
      return await db.work.findMany({
        take: 48,
        where: { status: { in: ['SANCTIONED', 'IN-EXECUTION', 'COMPLETED', 'UTILISED', 'sanctioned', 'in-execution', 'completed', 'utilised'] } },
        orderBy: { id: 'asc' },
      });
    },
    ['public-works-only-v3'],
    { revalidate: 60 }
  );

  const cachedWorks = await getCachedPublicWorks().catch((e) => {
    console.error("DB Error:", e);
    return [];
  });
  const workIds = cachedWorks.map(w => w.id);
  const allEvidence = workIds.length > 0
    ? await db.evidenceSubmission.findMany({
        where: { work_id: { in: workIds } },
        orderBy: { created_at: 'desc' },
      }).catch(() => [])
    : [];

  const evidenceMap = {};
  allEvidence.forEach(e => {
    evidenceMap[e.work_id] = evidenceMap[e.work_id] || [];
    evidenceMap[e.work_id].push(e);
  });
  const works = cachedWorks.map(w => ({ ...w, evidence: evidenceMap[w.id] || [] }));

  const totalSanctioned = works.reduce((s, w) => s + (w.sanctioned_amount || 0), 0);
  const totalExpended = works.reduce((s, w) => s + (w.expenditure || 0), 0);
  const completedCount = works.filter(w => {
    const s = (w.status || '').toUpperCase();
    return s === 'COMPLETED' || s === 'UTILISED';
  }).length;
  const activeCount = works.filter(w => (w.status || '').toUpperCase() === 'IN-EXECUTION').length;
  const utilisedCount = works.filter(w => (w.status || '').toUpperCase() === 'UTILISED').length;

  // Sector-wise breakdown
  const sectorMap = {};
  works.forEach(w => {
    const s = w.category || 'Other';
    if (!sectorMap[s]) sectorMap[s] = { count: 0, amount: 0 };
    sectorMap[s].count++;
    sectorMap[s].amount += w.sanctioned_amount || 0;
  });
  const sectorBreakdown = Object.entries(sectorMap).sort((a, b) => b[1].amount - a[1].amount);

  const fmt = (n) => n >= 10_000_000 ? `₹${(n / 10_000_000).toFixed(1)} Cr`
    : n >= 100_000 ? `₹${(n / 100_000).toFixed(1)} L` : `₹${(n || 0).toLocaleString()}`;

  const stateTag = (s) => {
    const map = {
      'SANCTIONED': 'sanctioned', 'IN-EXECUTION': 'executing',
      'COMPLETED': 'completed', 'UTILISED': 'utilised',
    };
    return map[(s || '').toUpperCase()] || 'proposed';
  };

  return (
    <main className="main-content">
      {/* Header */}
      <header style={{ marginBottom: '32px' }}>
        <div style={{ display: 'inline-block', background: 'rgba(212,175,55,0.14)', border: '1px solid rgba(212,175,55,0.35)', borderRadius: '99px', padding: '5px 14px', fontSize: '0.78rem', color: 'var(--accent)', fontWeight: 600, marginBottom: '12px' }}>
          Transparency Portal · Public Access · Read-Only
        </div>
        <h1 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: '8px' }}>Public Works Portal</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', maxWidth: '600px' }}>
          Read-only transparency view of all sanctioned constituency works per MPLADS transparency guidelines.
          Citizens may view fund utilisation, work status, and geo-tagged evidence.
        </p>
      </header>

      {/* Live Stats */}
      <div className="grid-4" style={{ marginBottom: '32px' }}>
        <div className="stat-card">
          <div className="stat-label">Total Works</div>
          <div className="stat-value">{works.length}</div>
          <div className="stat-sub">{activeCount} in execution</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Funds Sanctioned</div>
          <div className="stat-value">{fmt(totalSanctioned)}</div>
          <div className="stat-sub">{fmt(totalExpended)} expended</div>
          {totalSanctioned > 0 && (
            <>
              <div className="util-bar-wrap" style={{ marginTop: '10px' }}>
                <div className="util-bar" style={{ width: `${Math.min(Math.round((totalExpended / totalSanctioned) * 100), 100)}%` }} />
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {Math.round((totalExpended / totalSanctioned) * 100)}% expended
              </div>
            </>
          )}
        </div>
        <div className="stat-card">
          <div className="stat-label">Completed</div>
          <div className="stat-value">{completedCount}</div>
          <div className="stat-sub">{utilisedCount} fully utilised</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Evidence Records</div>
          <div className="stat-value">{works.reduce((s, w) => s + w.evidence.length, 0)}</div>
          <div className="stat-sub">immutable geo-tagged</div>
        </div>
      </div>

      {/* Sector Breakdown */}
      {sectorBreakdown.length > 0 && (
        <section className="glass-card" style={{ marginBottom: '32px' }}>
          <h2 className="section-title" style={{ fontSize: '1rem' }}>Sector-wise Fund Utilisation</h2>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '16px' }}>
            Distribution of sanctioned funds across MPLADS priority sectors
          </p>
          <div className="mobile-list-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {sectorBreakdown.map(([sector, data]) => {
              const pct = totalSanctioned > 0 ? Math.round((data.amount / totalSanctioned) * 100) : 0;
              const color = SECTOR_COLORS[sector] || '#2A3A31';
              return (
                <div key={sector}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', marginBottom: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: color, display: 'inline-block', flexShrink: 0 }} />
                      <span style={{ fontSize: '0.875rem', fontWeight: 500 }}>{sector}</span>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{data.count} work{data.count !== 1 ? 's' : ''}</span>
                    </div>
                    <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>{fmt(data.amount)} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({pct}%)</span></span>
                  </div>
                  <div className="util-bar-wrap">
                    <div style={{ height: '100%', borderRadius: '99px', width: `${pct}%`, background: color, transition: 'width 0.6s ease' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Works List */}
      <PublicWorksList works={works} SECTOR_COLORS={SECTOR_COLORS} />

      <div style={{ marginTop: '40px', padding: '16px', background: 'rgba(42, 58, 49, 0.05)', borderRadius: '10px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
        This is a read-only transparency portal. For RTI queries about fund utilisation, contact the District Authority.
        All evidence records are immutable and geo-verified.
      </div>
      <Chatbot role="public" />
    </main>
  );
}
