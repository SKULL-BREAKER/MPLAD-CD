import Link from 'next/link';
import { getServerSession } from 'next-auth';
import db from '../../../lib/db';
import { authOptions } from '../../../lib/authOptions';
import { parseJsonSafe } from '../../../lib/modules/alertExplain';
import WorkDetailsClient from './WorkDetailsClient';

export const dynamic = 'force-dynamic';

export default async function WorkDetailsPage({ params, searchParams }) {
  const { id } = await params;
  const resolvedSearch = searchParams ? await searchParams : {};
  const focusedAlertId = resolvedSearch?.alert ? String(resolvedSearch.alert) : null;

  const [work, rawExtraRows, session] = await Promise.all([
    db.work.findUnique({ where: { id } }),
    db.$queryRaw`SELECT official_sector, pfms_code FROM works WHERE id = ${id} LIMIT 1`.catch(() => []),
    getServerSession(authOptions).catch(() => null),
  ]);

  if (!work) {
    return (
      <main className="main-content" style={{ maxWidth: 800, margin: '40px auto', padding: '0 24px' }}>
        <div className="glass-card" style={{ padding: 36, textAlign: 'center', background: '#FDFBF7' }}>
          <h2 style={{ color: '#1E2D24', marginTop: 0 }}>Work Record Not Found</h2>
          <p style={{ color: 'var(--text-muted)' }}>No MPLADS work with ID #{id} exists in the database.</p>
          <Link href="/" style={{ display: 'inline-block', marginTop: 12, padding: '10px 18px', borderRadius: 10, background: '#1E2D24', color: '#D4AF37', fontWeight: 700, textDecoration: 'none' }}>
            Return Home
          </Link>
        </div>
      </main>
    );
  }

  const extraWork = Array.isArray(rawExtraRows) && rawExtraRows.length > 0 ? rawExtraRows[0] : null;

  const [
    mp,
    district,
    agency,
    risk,
    detections,
    alerts,
    fraudLabels,
    workSpec,
    costEstimates,
    fundFlows,
    districtFlags,
    evidence,
    updates,
    auditActions,
    comments,
  ] = await Promise.all([
    work.mp_id ? db.mp.findUnique({ where: { id: work.mp_id } }).catch(() => null) : Promise.resolve(null),
    work.district_id ? db.district.findUnique({ where: { id: work.district_id } }).catch(() => null) : Promise.resolve(null),
    work.agency_id ? db.agency.findUnique({ where: { id: work.agency_id } }).catch(() => null) : Promise.resolve(null),
    db.workRisk.findUnique({ where: { work_id: work.id } }).catch(() => null),
    db.detectionResult.findMany({ where: { work_id: work.id }, orderBy: { score: 'desc' } }).catch(() => []),
    db.alert.findMany({ where: { work_id: work.id }, orderBy: { created_at: 'desc' } }).catch(() => []),
    db.fraudLabel.findMany({ where: { work_id: work.id } }).catch(() => []),
    db.workSpec.findUnique({ where: { work_id: work.id } }).catch(() => null),
    db.costEstimate.findMany({ where: { work_id: work.id }, orderBy: { created_at: 'desc' } }).catch(() => []),
    work.mp_id ? db.fundFlow.findMany({ where: { mp_id: work.mp_id }, orderBy: { fy: 'desc' } }).catch(() => []) : Promise.resolve([]),
    work.district_id ? db.districtFlag.findMany({ where: { district_id: work.district_id } }).catch(() => []) : Promise.resolve([]),
    db.evidenceSubmission.findMany({ where: { work_id: work.id }, orderBy: { created_at: 'desc' } }).catch(() => []),
    db.workUpdate.findMany({ where: { work_id: work.id }, orderBy: { at: 'desc' } }).catch(() => []),
    db.auditAction.findMany({ where: { work_id: work.id }, orderBy: { at: 'desc' } }).catch(() => []),
    db.comment.findMany({ where: { work_id: work.id }, orderBy: { created_at: 'desc' } }).catch(() => []),
  ]);

  // Fetch related duplicate/clustered works referenced inside detector JSON
  const relatedWorkIdSet = new Set();
  for (const d of detections) {
    const ev = parseJsonSafe(d.evidence_json);
    if (!ev) continue;
    if (ev.duplicate_work_id) relatedWorkIdSet.add(String(ev.duplicate_work_id));
    if (ev.matched_with) relatedWorkIdSet.add(String(ev.matched_with));
    if (Array.isArray(ev.cluster_members)) ev.cluster_members.forEach(m => m && relatedWorkIdSet.add(String(m)));
    if (Array.isArray(ev.matched_works)) ev.matched_works.forEach(m => m && relatedWorkIdSet.add(String(m)));
  }
  relatedWorkIdSet.delete(work.id);

  const [relatedWorks, vendorRows, pfmsRows] = await Promise.all([
    relatedWorkIdSet.size > 0
      ? db.work.findMany({
          where: { id: { in: [...relatedWorkIdSet] } },
          select: { id: true, title: true, district_id: true, sanctioned_amount: true, status: true },
        }).catch(() => [])
      : Promise.resolve([]),
    agency?.name
      ? db.$queryRaw`SELECT vendor_name, contracts_count, districts_count, total_amount, risk_score, risk_tier FROM vendor_risk_profiles WHERE UPPER(vendor_name) = UPPER(${agency.name}) LIMIT 1`.catch(() => [])
      : Promise.resolve([]),
    mp?.constituency
      ? db.$queryRaw`SELECT id, vendor_name, work_description, amount, expenditure_date, payment_status FROM expenditures WHERE UPPER(constituency) = UPPER(${mp.constituency}) LIMIT 50`.catch(() => [])
      : Promise.resolve([]),
  ]);

  const relatedWorksMap = Object.fromEntries(relatedWorks.map(rw => [rw.id, rw]));
  const rawVendor = Array.isArray(vendorRows) && vendorRows.length > 0 ? vendorRows[0] : null;
  const vendorProfile = rawVendor
    ? {
        vendor_name: String(rawVendor.vendor_name || ''),
        contracts_count: Number(rawVendor.contracts_count || 0),
        districts_count: Number(rawVendor.districts_count || 0),
        total_amount: Number(rawVendor.total_amount || 0),
        risk_score: Number(rawVendor.risk_score || 0),
        risk_tier: String(rawVendor.risk_tier || 'LOW'),
      }
    : null;

  // Filter constituency expenditures lightly for keyword overlap with work title
  const workKeywords = String(work.title || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(w => w.length >= 5 && !['construction', 'village', 'mandal', 'constituency', 'district'].includes(w));
  const pfmsExpenditures = Array.isArray(pfmsRows)
    ? pfmsRows
        .filter(row => {
          if (!workKeywords.length) return false;
          const desc = String(row.work_description || '').toLowerCase();
          return workKeywords.some(k => desc.includes(k));
        })
        .slice(0, 10)
        .map(row => ({
          id: Number(row.id || 0),
          vendor_name: String(row.vendor_name || ''),
          work_description: String(row.work_description || ''),
          amount: Number(row.amount || 0),
          expenditure_date: String(row.expenditure_date || ''),
          payment_status: String(row.payment_status || ''),
        }))
    : [];

  return (
    <WorkDetailsClient
      work={work}
      extraWork={extraWork}
      mp={mp}
      district={district}
      agency={agency}
      vendorProfile={vendorProfile}
      risk={risk}
      detections={detections}
      initialAlerts={alerts}
      fraudLabels={fraudLabels}
      workSpec={workSpec}
      costEstimates={costEstimates}
      fundFlows={fundFlows}
      districtFlags={districtFlags}
      evidence={evidence}
      updates={updates}
      initialAuditActions={auditActions}
      comments={comments}
      relatedWorksMap={relatedWorksMap}
      pfmsExpenditures={pfmsExpenditures}
      focusedAlertId={focusedAlertId}
      viewerRole={session?.user?.role || null}
    />
  );
}
