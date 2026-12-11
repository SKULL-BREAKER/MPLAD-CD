import db from '../../lib/db';

const SECTOR_COLORS = {
  'Drinking Water': '#0EA5E9', 'Education': '#8B5CF6', 'Electricity': '#C48F37',
  'Non-Conventional Energy': '#10B981', 'Healthcare & Sanitation': '#C55A5A',
  'Irrigation': '#14B8A6', 'Railways/Roads/Bridges': '#6B7280', 'Sports': '#D97746',
  'Agriculture': '#84CC16', 'Self-Help Group': '#EC4899', 'Urban Development': '#62A4B0',
  'Other': '#94A3B8',
};

export const metadata = {
  title: 'Public Asset Register - MPLADS Portal',
  description: 'Durable community assets created under MPLADS - read-only public register of completed works.',
};

export default async function AssetRegister({ searchParams }) {
  // Await searchParams in Next.js 15+ if needed, but in 14 it's an object. 
  // For safety with both, we use an async wrapper or just read it directly if it's not a promise.
  const resolvedSearchParams = await searchParams;
  const q = resolvedSearchParams?.q || '';

  // Completed and Utilised works = public durable community assets
  const whereClause = { status: { in: ['COMPLETED', 'UTILISED', 'completed', 'utilised'] } };
  if (q) {
    whereClause.OR = [
      { id: { contains: q } },
      { category: { contains: q } },
      { area_type: { contains: q } },
      { village: { contains: q } },
    ];
  }

  const [assets, sectorAggRows] = await Promise.all([
    db.work.findMany({
      take: 30,
      where: whereClause,
      orderBy: { id: 'desc' },
    }).catch(() => []),
    !q
      ? db.$queryRaw`
          SELECT COALESCE(category, 'Other') as sector, COUNT(*) as count, SUM(COALESCE(sanctioned_amount, 0)) as amount
          FROM works
          WHERE status IN ('COMPLETED', 'UTILISED', 'completed', 'utilised')
          GROUP BY category
          ORDER BY count DESC
        `.catch(() => [])
      : Promise.resolve(null),
  ]);

  const assetIds = assets.map(a => a.id);
  const evidenceGroups = assetIds.length > 0
    ? await db.evidenceSubmission.groupBy({
      by: ['work_id'],
      where: { work_id: { in: assetIds } },
      _count: { _all: true },
    }).catch(() => [])
    : [];
  const evCountMap = Object.fromEntries(evidenceGroups.map(g => [g.work_id, g._count._all]));
  assets.forEach(a => { a.evidenceCount = evCountMap[a.id] || 0; });

  const inventory = [];

  let sectorSummary = [];
  if (sectorAggRows && sectorAggRows.length > 0) {
    sectorSummary = sectorAggRows.map(r => [r.sector || 'Other', { count: Number(r.count || 0), amount: Number(r.amount || 0) }]);
  } else {
    const sectorMap = {};
    assets.forEach(a => {
      const s = a.category || 'Other';
      if (!sectorMap[s]) sectorMap[s] = { count: 0, amount: 0 };
      sectorMap[s].count++;
      sectorMap[s].amount += a.sanctioned_amount || 0;
    });
    sectorSummary = Object.entries(sectorMap).sort((a, b) => b[1].count - a[1].count);
  }
  const totalAssetsCount = sectorSummary.reduce((s, [, d]) => s + d.count, 0);
  const totalAssetInvestment = sectorSummary.reduce((s, [, d]) => s + d.amount, 0);

  const fmt = (n) => n >= 10_000_000 ? `₹${(n / 10_000_000).toFixed(1)} Cr`
    : n >= 100_000 ? `₹${(n / 100_000).toFixed(1)} L` : `₹${n?.toLocaleString()}`;

  return (
    <main className="main-content">
      {/* Header */}
      <header style={{ marginBottom: '32px' }}>
        <div style={{ display: 'inline-block', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: '99px', padding: '5px 14px', fontSize: '0.78rem', color: 'var(--success)', fontWeight: 600, marginBottom: '12px' }}>
          Public Register · Read-Only
        </div>
        <h1 style={{ fontSize: 'clamp(1.45rem, 4.5vw, 2rem)', fontWeight: 800, marginBottom: '8px' }}>Community Asset Register</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', maxWidth: '600px' }}>
          Durable community assets created under MPLADS - completed and utilised works visible to the general public
          per transparency guidelines. All geo-tagged evidence is immutable.
        </p>
      </header>

      {/* Stats */}
      <div className="grid-4" style={{ marginBottom: '32px' }}>
        <div className="stat-card">
          <div className="stat-label">Total Assets</div>
          <div className="stat-value">{totalAssetsCount.toLocaleString()}</div>
          <div className="stat-sub">showing latest {assets.length} completed works</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Total Investment</div>
          <div className="stat-value">{fmt(totalAssetInvestment)}</div>
          <div className="stat-sub">sanctioned for completed assets</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Sectors Covered</div>
          <div className="stat-value">{sectorSummary.length}</div>
          <div className="stat-sub">distinct public utility categories</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Evidence Records</div>
          <div className="stat-value">{assets.reduce((s, a) => s + (a.evidenceCount || 0), 0)}</div>
          <div className="stat-sub">on displayed assets</div>
        </div>
      </div>

      {/* Sector Summary */}
      {sectorSummary.length > 0 && (
        <section className="glass-card" style={{ marginBottom: 'clamp(20px, 4vw, 32px)' }}>
          <h2 className="section-title" style={{ fontSize: '1rem' }}>Sector Distribution</h2>
          <div className="mobile-list-scroll" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: '10px' }}>
            {sectorSummary.map(([sector, data]) => {
              const color = SECTOR_COLORS[sector] || '#94A3B8';
              return (
                <div key={sector} style={{
                  background: `${color}12`, border: `1px solid ${color}25`, borderRadius: '10px',
                  padding: '12px 16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '4px', minHeight: '86px',
                }}>
                  <span className="sector-badge" style={{ color, background: 'transparent', padding: 0, fontSize: '0.78rem', marginBottom: '2px', whiteSpace: 'normal', lineHeight: 1.25 }}>
                    {sector}
                  </span>
                  <div>
                    <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>{data.count} assets</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{fmt(data.amount)}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Completed Works as Assets */}
      <section style={{ marginBottom: '40px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '14px', marginBottom: '16px' }}>
          <h2 className="section-title" style={{ margin: 0 }}>Completed Works</h2>
          <form method="GET" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', flex: '1 1 260px', maxWidth: '420px', width: '100%', alignItems: 'center' }}>
            <input
              type="text"
              name="q"
              defaultValue={q}
              placeholder="Search ID, Sector, Locality..."
              className="clay-input"
              style={{ flex: '1 1 180px', minWidth: 0 }}
            />
            <button type="submit" className="clay-btn" style={{ flexShrink: 0 }}>
              Search
            </button>
          </form>
        </div>

        {assets.length === 0 ? (
          <div className="alert alert-info">No completed works yet. Works appear here once they reach COMPLETED or UTILISED state.</div>
        ) : (
          <div className="mobile-scroll-box">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Work ID</th>
                  <th>Sector</th>
                  <th>Locality</th>
                  <th>Sanctioned</th>
                  <th>State</th>
                  <th>Evidence</th>
                  <th>Utilised</th>
                </tr>
              </thead>
              <tbody>
                {assets.map(a => {
                  const sector = a.category || 'Other';
                  const color = SECTOR_COLORS[sector] || '#94A3B8';
                  const isSC = a.area_type?.toUpperCase().includes('SC-');
                  const isST = a.area_type?.toUpperCase().includes('ST-');
                  return (
                    <tr key={a.id}>
                      <td style={{ fontFamily: 'monospace', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{a.id.slice(0, 14)}…</td>
                      <td>
                        <span className="sector-badge" style={{ color, background: `${color}15`, border: `1px solid ${color}25` }}>
                          {sector}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.85rem' }}>
                        {a.area_type || '-'}
                        {isSC && <span className="sc-badge" style={{ marginLeft: '6px' }}>SC</span>}
                        {isST && <span className="st-badge" style={{ marginLeft: '6px' }}>ST</span>}
                      </td>
                      <td style={{ fontWeight: 600 }}>{fmt(a.sanctioned_amount || 0)}</td>
                      <td><span className={`tag ${(a.status || '').toUpperCase() === 'UTILISED' ? 'utilised' : 'completed'}`}>{a.status}</span></td>
                      <td style={{ fontSize: '0.85rem' }}>
                        {a.evidenceCount > 0
                          ? <span style={{ color: 'var(--success)' }}>{a.evidenceCount} records</span>
                          : <span style={{ color: 'var(--text-muted)' }}>None</span>}
                      </td>
                      <td>{(a.status || '').toUpperCase() === 'UTILISED' ? <span style={{ color: 'var(--success)', fontWeight: 600 }}> Yes</span> : <span style={{ color: 'var(--text-muted)' }}>Pending</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Public Asset Inventory */}
      <section>
        <h2 className="section-title">Public Asset Inventory (Declared)</h2>
        {inventory.length === 0 ? (
          <div className="alert alert-info">No formally declared assets in inventory yet.</div>
        ) : (
          <div className="grid"></div>
        )}
      </section>

      <div style={{ marginTop: '40px', padding: '20px', background: 'rgba(42, 58, 49, 0.05)', borderRadius: '12px', fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.6 }}>
        <strong style={{ color: 'var(--text-main)' }}>Transparency Note:</strong> This register is a read-only public view.
        All data is derived from the immutable audit trail. Evidence records include geo-coordinates captured at time of verification.
        Works funded by SC/ST earmarked funds are tagged accordingly per MPLADS transparency guidelines.
      </div>
    </main>
  );
}
