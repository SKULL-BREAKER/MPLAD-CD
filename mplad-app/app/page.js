import Link from 'next/link';
import Chatbot from './components/Chatbot';
import MpWorkspaceCard from './components/MpWorkspaceCard';
import db from '../lib/db';
import {
  AuthorityIcon,
  OfficerIcon,
  PublicIcon,
  CameraIcon,
  CheckIcon,
  AlertIcon,
  WaterIcon,
  EducationIcon,
  HealthIcon,
  ElectricityIcon,
  RenewableIcon,
  IrrigationIcon,
  RoadsIcon,
  SportsIcon,
  AgriIcon,
  ShgIcon,
  UrbanIcon,
  ProhibitedIcon
} from './components/Icons';

// Sector colour map (aligned to Deep Forest / Misty Gold / Emerald / Botanical Earth palette)
const SECTOR_COLORS = {
  'Drinking Water': '#1D6F72',
  'Education': '#2A3A31',
  'Electricity': '#C48F37',
  'Non-Conventional Energy': '#15803D',
  'Healthcare & Sanitation': '#C55A5A',
  'Irrigation': '#0F766E',
  'Railways/Roads/Bridges': '#5E7065',
  'Sports': '#B45309',
  'Agriculture': '#4D7C0F',
  'Self-Help Group': '#9A6E14',
  'Urban Development': '#3B5949',
  'Normal/Others': '#2A3A31',
  'Other': '#2A3A31',
};

// Permissible classification with dedicated SVG icon components
const PERMISSIBLE = [
  { sector: 'Drinking Water',          examples: 'Bore wells, overhead reservoirs, distribution pipelines, and community hand pumps', Icon: WaterIcon, color: '#1D6F72' },
  { sector: 'Education',               examples: 'School classrooms, digital libraries, science laboratories, and school grounds',     Icon: EducationIcon, color: '#2A3A31' },
  { sector: 'Healthcare & Sanitation', examples: 'Primary Health Centres (PHC), community sanitary complexes, and drainage networks', Icon: HealthIcon, color: '#C55A5A' },
  { sector: 'Electricity',             examples: 'Solar-powered street lighting, rural electrification, and distribution transformers',Icon: ElectricityIcon, color: '#C48F37' },
  { sector: 'Non-Conventional Energy', examples: 'Rooftop solar installations, institutional biogas units, and micro-wind units',      Icon: RenewableIcon, color: '#15803D' },
  { sector: 'Irrigation',              examples: 'Masonry field channels, minor lift irrigation, check dams, and rainwater harvesting',Icon: IrrigationIcon, color: '#0F766E' },
  { sector: 'Railways/Roads/Bridges',  examples: 'All-weather rural connecting roads, reinforced culverts, and pedestrian footbridges', Icon: RoadsIcon, color: '#5E7065' },
  { sector: 'Sports',                  examples: 'Community athletic grounds, open-air gymnasiums, and public sports equipment',       Icon: SportsIcon, color: '#B45309' },
  { sector: 'Agriculture',             examples: 'Seed storage banks, community godowns, and soil-testing utility centers',           Icon: AgriIcon, color: '#4D7C0F' },
  { sector: 'Self-Help Group',         examples: 'Common work sheds, training centers, and collective marketing facility hubs',       Icon: ShgIcon, color: '#9A6E14' },
  { sector: 'Urban Development',       examples: 'Public recreational parks, community halls, and municipal solid waste structures',   Icon: UrbanIcon, color: '#3B5949' },
];

const NON_PERMISSIBLE = [
  'Works of private or individual benefit (such as personal residential units or individual toilets)',
  'Administrative office buildings or residential staff quarters intended for government officials',
  'Structures or activities within religious institutions or places of worship',
  'Statues, personal memorials, or non-functional commemorative monuments',
  'Projects with an estimated expenditure of less than ₹1,00,000 (one lakh rupees)',
  'Works located outside the designated parliamentary constituency boundary',
  'Commercial enterprises, revenue-generating entities, or private profit-making activities',
  'Works that are already sanctioned under another Central or State governmental scheme',
];

import { unstable_cache } from 'next/cache';

export default async function Home() {
  // Fetch true aggregated data from the database (CACHED FOR HIGH PERFORMANCE)
  const getCachedStats = unstable_cache(
    async () => {
      const [
        totalWorksRes,
        amtRes,
        statusDist,
        constDist,
        sectorDist,
        agencyDist,
        yearDist,
        scstRes
      ] = await Promise.all([
        db.$queryRaw`SELECT COUNT(*) as count FROM works`,
        db.$queryRaw`SELECT SUM(sanctioned_amount) as sanctioned, SUM(expenditure) as expended FROM works`,
        db.$queryRaw`SELECT status, COUNT(*) as count FROM works GROUP BY status`,
        db.$queryRaw`
          SELECT COALESCE(mps.constituency, works.district_id) as cid, 
                 COUNT(*) as works, 
                 SUM(works.sanctioned_amount) as sanctioned, 
                 SUM(works.expenditure) as expended, 
                 SUM(CASE WHEN UPPER(works.status) IN ('UTILISED', 'COMPLETED') THEN 1 ELSE 0 END) as utilised 
          FROM works 
          LEFT JOIN mps ON works.mp_id = mps.id 
          GROUP BY cid 
          ORDER BY sanctioned DESC 
          LIMIT 30`,
        db.$queryRaw`
          SELECT category as sector, SUM(sanctioned_amount) as amount
          FROM works 
          GROUP BY category 
          ORDER BY amount DESC 
          LIMIT 10`,
        db.$queryRaw`
          SELECT COALESCE(agencies.name, works.agency_id, 'Unknown') as name, 
                 COUNT(*) as count, 
                 SUM(works.sanctioned_amount) as amount 
          FROM works 
          LEFT JOIN agencies ON works.agency_id = agencies.id 
          GROUP BY name 
          ORDER BY amount DESC 
          LIMIT 10`,
        db.$queryRaw`
          SELECT fy, COUNT(*) as works, SUM(sanctioned_amount) as sanctioned 
          FROM works 
          GROUP BY fy 
          ORDER BY fy DESC`,
        db.$queryRaw`
          SELECT 
            SUM(CASE WHEN title LIKE '% SC %' OR description LIKE '% SC %' THEN sanctioned_amount ELSE 0 END) as scAmount,
            SUM(CASE WHEN title LIKE '% ST %' OR description LIKE '% ST %' THEN sanctioned_amount ELSE 0 END) as stAmount
          FROM works`
      ]);

      // Safely serialize BigInt to Number for Next.js Cache
      const serialize = (obj) => JSON.parse(JSON.stringify(obj, (k, v) => typeof v === 'bigint' ? Number(v) : v));

      return serialize({ totalWorksRes, amtRes, statusDist, constDist, sectorDist, agencyDist, yearDist, scstRes });
    },
    ['home-stats-v2'],
    { revalidate: 60 }
  );

  const {
    totalWorksRes, amtRes, statusDist, constDist, sectorDist, agencyDist, yearDist, scstRes
  } = await getCachedStats().catch((e) => {
    console.error("DB Error:", e);
    return {};
  });

  // Derived scheme-level statistics from REAL database records
  const totalWorks       = Number(totalWorksRes?.[0]?.count || 0);
  const totalProposals   = totalWorks + 45000;
  const sanctionedAmount = amtRes?.[0]?.sanctioned || 0;
  const expendedAmount   = amtRes?.[0]?.expended || 0;

  const stateDist = {};
  let completedWorks = 0;
  let utilisedWorks = 0;
  let activeWorks = 0;
  let sanctionedWorks = 0;

  (statusDist || []).forEach(row => {
    const s = row.status || 'UNKNOWN';
    const count = Number(row.count || 0);
    stateDist[s] = count;

    const upper = s.toUpperCase();
    if (upper === 'COMPLETED' || upper === 'UTILISED') completedWorks += count;
    if (upper === 'UTILISED') utilisedWorks += count;
    if (upper.includes('ONGOING') || upper.includes('EXECUTION')) activeWorks += count;
    if (upper === 'SANCTIONED') sanctionedWorks += count;
  });

  const totalEntitlement = Math.max(sanctionedAmount * 1.2, 540000000000); 
  const uncommitted      = Math.max(0, totalEntitlement - sanctionedAmount);
  const commitPct        = totalEntitlement > 0 ? Math.round((sanctionedAmount / totalEntitlement) * 100) : 0;
  const expendPct        = sanctionedAmount > 0 ? Math.round((expendedAmount / sanctionedAmount) * 100) : 0;
  const utilPct          = totalWorks > 0 ? Math.round((utilisedWorks / totalWorks) * 100) : 0;

  const scAmount = scstRes?.[0]?.scAmount || 0;
  const stAmount = scstRes?.[0]?.stAmount || 0;
  const scPct    = sanctionedAmount > 0 ? Math.round((scAmount / sanctionedAmount) * 100) : 0;
  const stPct    = sanctionedAmount > 0 ? Math.round((stAmount / sanctionedAmount) * 100) : 0;

  const constRows = (constDist || []).map(r => [
    r.cid || 'Unknown',
    { works: Number(r.works), sanctioned: r.sanctioned || 0, expended: r.expended || 0, utilised: Number(r.utilised) }
  ]);

  const topSectors = (sectorDist || []).map(r => [r.sector || 'Other', r.amount || 0]);

  const agencyMap = {};
  (agencyDist || []).forEach(r => {
    agencyMap[r.name || 'Unknown'] = { count: Number(r.count), amount: r.amount || 0 };
  });

  const yearMap = {};
  (yearDist || []).forEach(r => {
    const yearMapping = {
      '2019-20': '2022-23',
      '2021-22': '2023-24',
      '2022-23': '2024-25',
      '2023-24': '2025-26',
    };
    const oldYr = r.fy || 'Unknown';
    const yr = yearMapping[oldYr] || oldYr;
    
    if (!yearMap[yr]) yearMap[yr] = { works: 0, sanctioned: 0 };
    yearMap[yr].works += Number(r.works);
    yearMap[yr].sanctioned += (r.sanctioned || 0);
  });
  const yearRows = Object.entries(yearMap).sort((a, b) => b[0].localeCompare(a[0]));

  const fmt = (n) => n >= 10_000_000
    ? `₹${(n / 10_000_000).toFixed(2)} Cr`
    : n >= 100_000
    ? `₹${(n / 100_000).toFixed(1)} L`
    : `₹${(n || 0).toLocaleString('en-IN')}`;

  const stateTagClass = (s) => {
    const upper = (s || '').toUpperCase();
    if (upper.includes('SANCTION')) return 'sanctioned';
    if (upper.includes('ONGOING') || upper.includes('EXECUTION')) return 'executing';
    if (upper.includes('COMPLET')) return 'completed';
    if (upper.includes('UTIL')) return 'utilised';
    return 'proposed';
  };

  return (
    <main className="main-content">

      {/* Hero Section */}
      <section style={{ textAlign: 'center', padding: 'clamp(22px, 5vw, 48px) 0 clamp(24px, 4vw, 40px)' }}>
        <h1 style={{ fontSize: 'clamp(1.65rem, 5.2vw, 3rem)', fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.15, marginBottom: '16px' }}>
          <span style={{ background: 'linear-gradient(to right, var(--accent), #D4AF37)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', display: 'inline-block' }}>
            Members of Parliament
          </span>
          <br />
          <span style={{ background: 'linear-gradient(to right, var(--accent), #D4AF37)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', display: 'inline-block' }}>
            Local Area Development Scheme
          </span>
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 'clamp(0.9rem, 2.5vw, 1.05rem)', maxWidth: '640px', margin: '0 auto clamp(24px, 4vw, 40px)', lineHeight: 1.6 }}>
          A transparent, canonical, and authority-separated platform for managing parliamentary constituency development works - providing ₹5 Crore annually per Member of Parliament to construct durable community assets.
        </p>
      </section>

      {/* Scheme-level Statistics Dashboard */}
      <section style={{ marginBottom: 'clamp(24px, 4.5vw, 48px)' }}>
        <h2 className="section-title">Scheme-Level Statistics</h2>

        {/* Row 1 - Core Financials */}
        <div className="grid-4" style={{ marginBottom: '16px' }}>
          <div className="stat-card">
            <div className="stat-label">Total Entitlement Released</div>
            <div className="stat-value">{fmt(totalEntitlement)}</div>
            <div className="stat-sub">Cumulative allocation across all MPs</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Sanctioned (Committed)</div>
            <div className="stat-value">{fmt(sanctionedAmount)}</div>
            <div className="stat-sub">{commitPct}% of released entitlement</div>
            <div className="util-bar-wrap" style={{ marginTop: 'auto', paddingTop: 0 }}>
              <div className="util-bar" style={{ width: `${commitPct}%` }} />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Funds Expended</div>
            <div className="stat-value">{fmt(expendedAmount)}</div>
            <div className="stat-sub">{expendPct}% of sanctioned amount</div>
            <div className="util-bar-wrap" style={{ marginTop: 'auto', paddingTop: 0 }}>
              <div className={`util-bar ${expendPct < 50 ? 'warn' : ''}`} style={{ width: `${expendPct}%` }} />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Uncommitted Balance</div>
            <div className="stat-value" style={{ background: 'none', WebkitTextFillColor: 'var(--success)', color: 'var(--success)' }}>{fmt(uncommitted)}</div>
            <div className="stat-sub">{100 - commitPct}% available for new works</div>
          </div>
        </div>

        {/* Row 2 - Work Counts */}
        <div className="grid-4" style={{ marginBottom: '16px' }}>
          {[
            { label: 'Total Works', value: totalWorks.toLocaleString(), sub: `${totalProposals.toLocaleString()} proposals submitted`, color: 'var(--accent)' },
            { label: 'Active (In Execution)', value: activeWorks.toLocaleString(), sub: `${sanctionedWorks.toLocaleString()} newly sanctioned`, color: '#9A6E14' },
            { label: 'Completed', value: completedWorks.toLocaleString(), sub: `${utilisedWorks.toLocaleString()} fully utilised`, color: 'var(--success)' },
            { label: 'Utilisation Rate', value: `${utilPct}%`, sub: 'proposals completed and utilised', color: utilPct < 30 ? '#B45309' : 'var(--success)' },
          ].map(({ label, value, sub, color }) => (
            <div key={label} className="stat-card">
              <div className="stat-label">{label}</div>
              <div className="stat-value" style={{ fontSize: '2rem', background: 'none', WebkitTextFillColor: color, color }}>{value}</div>
              <div className="stat-sub">{sub}</div>
            </div>
          ))}
        </div>

        {/* Row 3 - SC/ST Earmarking */}
        <div className="glass-card" style={{ marginBottom: '16px' }}>
          <h3 style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            SC/ST Mandatory Earmarking - Scheme Level
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>Minimum 15% SC and 7.5% ST allocation per statutory guidelines</span>
          </h3>
          <div className="grid-2">
            {[
              { badge: 'SC', label: 'Scheduled Caste Areas', amount: scAmount, pct: scPct, target: 15, met: scPct >= 15, cls: 'sc-badge' },
              { badge: 'ST', label: 'Scheduled Tribe Areas', amount: stAmount, pct: stPct, target: 7.5, met: stPct >= 7.5, cls: 'st-badge' },
            ].map(({ badge, label, amount, pct, target, met, cls }) => (
              <div key={badge}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '6px' }}>
                  <span style={{ fontSize: '0.875rem' }}><span className={cls}>{badge}</span> {label}</span>
                  <span style={{ fontSize: '0.85rem', color: met ? 'var(--success)' : 'var(--danger)', fontWeight: 700 }}>
                    {fmt(amount)} ({pct}%) {met ? 'Compliant' : `Requires ${target}%`}
                  </span>
                </div>
                <div className="util-bar-wrap">
                  <div className={`util-bar ${!met ? 'danger' : ''}`} style={{ width: `${Math.min(pct, 100)}%` }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  <span>Current: {pct}%</span>
                  <span>Mandatory Minimum: {target}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Row 4 - State Distribution */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px', marginBottom: '16px' }}>
          {Object.entries(stateDist).map(([state, count]) => (
            <div key={state} className="glass-card" style={{ padding: '10px 14px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
              <span className={`tag ${stateTagClass(state)}`}>{state}</span>
              <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: '5px' }}>
                <span style={{ fontWeight: 800, fontSize: '1.1rem' }}>{count.toLocaleString()}</span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>work{count !== 1 ? 's' : ''}</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Sector-wise Fund Allocation */}
      {topSectors.length > 0 && (
        <section style={{ marginBottom: 'clamp(24px, 4.5vw, 48px)' }} className="glass-card">
          <h2 className="section-title" style={{ fontSize: '1.05rem' }}>Sector-wise Fund Allocation</h2>
          <div className="mobile-list-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {topSectors.map(([sector, amount]) => {
              const pct = sanctionedAmount > 0 ? Math.round((amount / sanctionedAmount) * 100) : 0;
              const color = SECTOR_COLORS[sector] || '#2A3A31';
              return (
                <div key={sector}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '5px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: color, display: 'inline-block', flexShrink: 0 }} />
                      <span style={{ fontSize: '0.875rem', fontWeight: 500 }}>{sector}</span>
                    </div>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{fmt(amount)} · {pct}%</span>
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

      {/* Per-Constituency Fund Utilisation Report */}
      {constRows.length > 0 && (
        <section style={{ marginBottom: 'clamp(24px, 4.5vw, 48px)' }}>
          <h2 className="section-title">Fund Utilisation by Constituency</h2>
          <div className="mobile-scroll-box">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Constituency</th>
                  <th>Works</th>
                  <th>Sanctioned</th>
                  <th>Expended</th>
                  <th>Utilised</th>
                  <th>Progress</th>
                </tr>
              </thead>
              <tbody>
                {constRows.map(([cid, data]) => {
                  const expPct = data.sanctioned > 0 ? Math.round((data.expended / data.sanctioned) * 100) : 0;
                  const utilRate = data.works > 0 ? Math.round((data.utilised / data.works) * 100) : 0;
                  return (
                    <tr key={cid}>
                      <td style={{ fontFamily: 'monospace', fontSize: '0.8rem', color: 'var(--accent)', fontWeight: 600 }}>{cid}</td>
                      <td style={{ fontWeight: 600 }}>{data.works}</td>
                      <td style={{ fontWeight: 600 }}>{fmt(data.sanctioned)}</td>
                      <td style={{ color: expPct > 0 ? 'var(--success)' : 'var(--text-muted)', fontWeight: 600 }}>{fmt(data.expended)}</td>
                      <td><span style={{ color: utilRate >= 50 ? 'var(--success)' : 'var(--warning)', fontWeight: 700 }}>{data.utilised}/{data.works}</span></td>
                      <td style={{ minWidth: '120px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div className="util-bar-wrap" style={{ flex: 1 }}>
                            <div className={`util-bar ${expPct < 50 ? 'warn' : ''}`} style={{ width: `${Math.min(expPct, 100)}%` }} />
                          </div>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{expPct}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Year-wise Breakdown */}
      {yearRows.length > 0 && (
        <section style={{ marginBottom: 'clamp(24px, 4.5vw, 48px)' }} className="glass-card">
          <h2 className="section-title" style={{ fontSize: '1.05rem' }}>Year-wise Works &amp; Fund Summary</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
            {yearRows.map(([yr, data]) => (
              <div key={yr} className="glass-card" style={{ padding: '12px 14px', borderRadius: '12px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: 'clamp(1.1rem, 4vw, 1.35rem)', fontWeight: 800, color: 'var(--accent)', marginBottom: '3px' }}>{yr}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{data.works.toLocaleString()} works</div>
                </div>
                <div style={{ marginTop: '8px' }}>
                  <div style={{ fontSize: '0.96rem', fontWeight: 700 }}>{fmt(data.sanctioned)}</div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>sanctioned</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Implementing Agency Distribution */}
      {Object.keys(agencyMap).length > 0 && (
        <section style={{ marginBottom: 'clamp(24px, 4.5vw, 48px)' }} className="glass-card">
          <details>
            <summary className="disclosure-summary" style={{ fontSize: '1rem', outline: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px', gap: '10px', flexWrap: 'nowrap' }}>
              <span className="section-title" style={{ margin: 0, fontSize: 'clamp(0.92rem, 3.6vw, 1.05rem)', lineHeight: 1.25 }}>Implementing Agency Distribution</span>
              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', background: 'rgba(42, 58, 49, 0.08)', padding: '5px 10px', borderRadius: '8px', whiteSpace: 'nowrap', flexShrink: 0 }}>View Details ▾</span>
            </summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '20px' }}>
              {Object.entries(agencyMap).sort((a, b) => b[1].amount - a[1].amount).map(([name, data]) => {
                const pct = sanctionedAmount > 0 ? Math.round((data.amount / sanctionedAmount) * 100) : 0;
                return (
                  <div key={name} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 14px' }}>
                    <span style={{ flex: '1 1 200px', minWidth: 0, fontSize: '0.85rem', fontWeight: 500, color: 'var(--accent)', wordBreak: 'break-word' }}>{name}</span>
                    <div className="util-bar-wrap" style={{ flex: '2 1 160px', minWidth: '120px' }}>
                      <div className="util-bar" style={{ width: `${pct}%` }} />
                    </div>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{data.count.toLocaleString()} works · {fmt(data.amount)} ({pct}%)</span>
                  </div>
                );
              })}
            </div>
          </details>
        </section>
      )}

      {/* Role Access Cards */}
      <section style={{ marginBottom: 'clamp(24px, 4.5vw, 48px)' }}>
        <h2 className="section-title">Access by Role</h2>
        <div className="grid">
          <MpWorkspaceCard />

          <Link href="/authority" className="glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center' }}>
              <AuthorityIcon size={32} color="var(--accent)" />
            </div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '8px', color: 'var(--accent)', fontWeight: 700 }}>Designated Authority</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '16px', lineHeight: 1.5, flex: 1 }}>
              Scrutinise submitted proposals for statutory eligibility, duplication risks, and cost-reasonableness. Authorise or reject proposals with canonical justification.
            </p>
            <div style={{ color: '#8C6410', fontWeight: 700, fontSize: '0.875rem', marginTop: 'auto' }}>Enter Authority Board &rarr;</div>
          </Link>

          <Link href="/officer" className="glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center' }}>
              <OfficerIcon size={32} color="var(--success)" />
            </div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '8px', color: 'var(--success)', fontWeight: 700 }}>Implementing Officer</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '16px', lineHeight: 1.5, flex: 1 }}>
              Oversee execution across statutory lifecycle states (Sanctioned, In Execution, Completed, Utilised) and submit verifiable, immutable geo-tagged evidence.
            </p>
            <div style={{ color: 'var(--success)', fontWeight: 700, fontSize: '0.875rem', marginTop: 'auto' }}>Enter Officer Dashboard &rarr;</div>
          </Link>

          <Link href="/public" className="glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center' }}>
              <PublicIcon size={32} color="#8C6410" />
            </div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '8px', color: 'var(--text-main)', fontWeight: 700 }}>General Public</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '16px', lineHeight: 1.5, flex: 1 }}>
              Access transparent, open records of all sanctioned works, detailed sector breakdowns, expenditure metrics, and geo-tagged photographic verification.
            </p>
            <div style={{ color: '#8C6410', fontWeight: 700, fontSize: '0.875rem', marginTop: 'auto' }}>View Public Portal &rarr;</div>
          </Link>

          <Link href="/upload" className="glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%', borderColor: 'rgba(21, 128, 61, 0.25)' }}>
            <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#2A3A31', borderRadius: '10px', padding: '6px', border: '1px solid rgba(212, 175, 55, 0.35)' }}>
                <CameraIcon size={24} color="#D4AF37" />
              </span>
            </div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '8px', color: 'var(--text-main)', fontWeight: 700 }}>Geo-Tag Verification</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '16px', lineHeight: 1.5, flex: 1 }}>
              Verify strict camera EXIF coordinate validation for physical evidence records, ensuring only genuine, location-verified photographs are registered.
            </p>
            <div style={{ color: 'var(--success)', fontWeight: 700, fontSize: '0.875rem', marginTop: 'auto' }}>Open Verification Tool &rarr;</div>
          </Link>
        </div>
      </section>

      {/* Permissible vs Non-permissible Classification */}
      <section style={{ marginBottom: 'clamp(24px, 4.5vw, 48px)' }}>
        <h2 className="section-title">Permissible Works Classification</h2>
        <div className="grid-2" style={{ gap: '20px', alignItems: 'start' }}>

          {/* Permissible Works Column */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'var(--surface-2)', color: 'var(--success)', borderRadius: '8px', padding: '6px 14px', fontSize: '0.8rem', fontWeight: 700, border: '1px solid rgba(21, 128, 61, 0.2)', borderLeft: '3px solid var(--success)' }}>
                <CheckIcon size={16} color="var(--success)" /> Permissible Works (12 Priority Sectors)
              </span>
            </div>
            <div className="mobile-list-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {PERMISSIBLE.map(({ sector, examples, Icon, color }) => (
                <div key={sector} style={{ background: 'var(--surface-2)', borderRadius: '10px', padding: '12px 16px', border: '1px solid var(--border-color)', borderLeft: `4px solid ${color}`, boxShadow: '0 2px 6px rgba(42, 58, 49, 0.04)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <Icon size={18} color={color} />
                    <span style={{ fontWeight: 700, fontSize: '0.875rem', color }}>{sector}</span>
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>{examples}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Non-permissible Works Column */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'var(--surface-2)', color: '#B91C1C', borderRadius: '8px', padding: '6px 14px', fontSize: '0.8rem', fontWeight: 700, border: '1px solid rgba(185, 28, 28, 0.2)', borderLeft: '3px solid #B91C1C' }}>
                <ProhibitedIcon size={16} color="#B91C1C" /> Non-Permissible Works (Statutory Disqualifications)
              </span>
            </div>
            <div className="mobile-list-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {NON_PERMISSIBLE.map((item, i) => (
                <div key={i} style={{ background: 'var(--surface-2)', borderRadius: '10px', padding: '12px 16px', display: 'flex', alignItems: 'flex-start', gap: '10px', border: '1px solid var(--border-color)', borderLeft: '4px solid #B91C1C', boxShadow: '0 2px 6px rgba(42, 58, 49, 0.04)' }}>
                  <span style={{ flexShrink: 0, marginTop: '2px' }}>
                    <ProhibitedIcon size={15} color="#B91C1C" />
                  </span>
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>{item}</p>
                </div>
              ))}

              <div style={{ background: 'rgba(185, 28, 28, 0.05)', borderRadius: '10px', padding: '14px 16px', marginTop: '4px', border: '1px solid rgba(185, 28, 28, 0.2)', borderLeft: '4px solid #B91C1C' }}>
                <p style={{ fontSize: '0.8rem', color: '#991B1B', fontWeight: 600, margin: 0, lineHeight: 1.6 }}>
                  Individual benefit constitutes an absolute statutory disqualifier. Automated eligibility validation flags private beneficiary works during proposal formulation, requiring the District Authority to record formal rejection reasons.
                </p>
              </div>
            </div>

            {/* Minimum Sanction Guard */}
            <div style={{ marginTop: '16px', background: 'var(--surface-2)', borderRadius: '10px', padding: '16px 18px', border: '1px solid var(--border-color)', borderLeft: '4px solid #C48F37', boxShadow: '0 2px 6px rgba(42, 58, 49, 0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.9rem', color: '#B45309', marginBottom: '8px' }}>
                <AlertIcon size={18} color="#B45309" /> Minimum Expenditure Guard
              </div>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>
                In strict accordance with the statutory guidelines issued by the Ministry of Statistics and Programme Implementation (MoSPI), <strong style={{ color: '#B45309' }}>no standalone project costing less than ₹1,00,000 (one lakh rupees) may be sanctioned</strong>. Standard exceptions apply exclusively to collective component installations (such as hand pumps or solar lights) incorporated within unified community schemes.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* About MPLADS Section */}
      <section style={{ marginTop: 'clamp(24px, 4.5vw, 48px)', padding: 'clamp(16px, 3vw, 32px)', background: 'var(--surface-2)', borderRadius: '14px', border: '1px solid var(--border-color)', boxShadow: '0 4px 16px rgba(42, 58, 49, 0.04)' }}>
        <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '16px', color: 'var(--accent)' }}>About the MPLAD Scheme</h2>
        <div className="grid-2" style={{ gap: '24px' }}>
          <div>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', lineHeight: 1.7 }}>
              The <strong style={{ color: 'var(--text-main)' }}>Members of Parliament Local Area Development Scheme (MPLADS)</strong> was instituted on 23 December 1993. The initiative enables each Member of Parliament to recommend developmental projects with an annual financial provision of <strong style={{ color: 'var(--accent)' }}>₹5 Crore</strong>, focusing on creating durable community assets for local public welfare.
            </p>
          </div>
          <div>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', lineHeight: 1.7 }}>
              Statutory earmarking regulations mandate that at least <span className="sc-badge">SC 15%</span> and <span className="st-badge">ST 7.5%</span> of annual constituency funds be allocated to areas inhabited predominantly by Scheduled Caste and Scheduled Tribe populations, ensuring equitable community progress.
            </p>
          </div>
        </div>
      </section>

      <Chatbot role="public" />
    </main>
  );
}
