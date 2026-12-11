import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import db from '../../../../lib/db';
import { authOptions } from '../../../../lib/authOptions';
import { verifyToken } from '../../../../lib/auth';
import { appendEvidence } from '../../../../lib/modules/execution';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
};
const EXT_ALLOWED = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif']);
const PHASE_ALLOWED = new Set(['BEFORE_START', 'IN_PROGRESS', 'COMPLETED_ASSET', 'SITE_PHOTO']);

async function resolveCaptureIdentity(requested) {
  const session = await getServerSession(authOptions).catch(() => null);
  if (session?.user) {
    const isStaff = session.user.role === 'OFFICER' || session.user.role === 'ADMIN';
    return {
      source: isStaff && requested === 'OFFICER' ? 'OFFICER' : 'PUBLIC',
      userId: session.user.id || null,
    };
  }
  const cookieStore = await cookies();
  const token = cookieStore.get('officer_token')?.value;
  if (token) {
    const payload = await verifyToken(token).catch(() => null);
    if (payload) {
      return {
        source: requested === 'OFFICER' ? 'OFFICER' : 'PUBLIC',
        userId: payload.id || null,
      };
    }
  }
  return { source: 'PUBLIC', userId: null };
}

export async function POST(request) {
  try {
    const formData = await request.formData();
    const workId = String(formData.get('work_id') || '').trim();
    const mediaType = String(formData.get('media_type') || 'PHOTO').trim().toUpperCase();
    const requestedAuthority = String(formData.get('authority') || 'PUBLIC').trim().toUpperCase();
    const coordSourceRaw = String(formData.get('coord_source') || '').trim();
    const phaseRaw = String(formData.get('phase_label') || 'SITE_PHOTO').trim().toUpperCase();
    const phaseLabel = PHASE_ALLOWED.has(phaseRaw) ? phaseRaw : 'SITE_PHOTO';

    const rawLat = formData.get('latitude');
    const rawLng = formData.get('longitude');
    const hasLat = rawLat !== null && String(rawLat).trim() !== '';
    const hasLng = rawLng !== null && String(rawLng).trim() !== '';
    const lat = hasLat ? Number(rawLat) : null;
    const lng = hasLng ? Number(rawLng) : null;

    if (hasLat !== hasLng) {
      return NextResponse.json({ ok: false, error: 'Both latitude and longitude are required when providing coordinates.' }, { status: 400 });
    }
    if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
      return NextResponse.json({ ok: false, error: 'Latitude must be between -90 and 90.' }, { status: 400 });
    }
    if (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
      return NextResponse.json({ ok: false, error: 'Longitude must be between -180 and 180.' }, { status: 400 });
    }

    const file = formData.get('evidence_photo');

    if (!workId || !SAFE_ID_RE.test(workId)) {
      return NextResponse.json({ ok: false, error: 'Valid work_id is required.' }, { status: 400 });
    }
    if (!file || typeof file === 'string' || !file.size || file.size <= 0) {
      return NextResponse.json({ ok: false, error: 'Please capture or select a photo before submitting.' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ ok: false, error: 'Photo exceeds maximum size of 10 MB.' }, { status: 413 });
    }

    const mime = String(file.type || '').toLowerCase();
    const nameExt = String(file.name || '').split('.').pop()?.toLowerCase();
    let ext = MIME_TO_EXT[mime] || null;
    if (!ext && mime.startsWith('image/')) ext = 'jpg';
    if (!ext && !mime && nameExt && EXT_ALLOWED.has(nameExt)) ext = nameExt === 'jpeg' ? 'jpg' : nameExt;
    if (!ext) {
      return NextResponse.json({ ok: false, error: 'Only image files (JPG, PNG, WEBP, GIF) are allowed.' }, { status: 400 });
    }

    const { source: captureSource, userId } = await resolveCaptureIdentity(requestedAuthority);
    const hasCoords = lat !== null && lng !== null;
    const isAutoGps = coordSourceRaw.includes('EXIF') || coordSourceRaw.includes('Device GPS');
    const geoMatch = hasCoords ? (isAutoGps ? 1 : 0.5) : 0;
    const trustScore = hasCoords
      ? (isAutoGps ? (captureSource === 'OFFICER' ? 95 : 85) : 60)
      : (captureSource === 'OFFICER' ? 50 : 35);

    if (workId === 'DEMO-WORK-ID') {
      return NextResponse.json({
        ok: true,
        demo: true,
        evidence: {
          id: `DEMO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          work_id: workId,
          lat,
          lon: lng,
          capture_source: captureSource,
          geo_match: geoMatch,
          phase_label: phaseLabel,
          trust_score: trustScore,
          status: hasCoords ? 'submitted' : 'pending_gps',
          image_path: null,
          created_at: new Date().toISOString(),
        },
      });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploadDir = path.join(process.cwd(), 'public', 'uploads', workId);
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    const filename = `${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const filePath = path.join(uploadDir, filename);
    fs.writeFileSync(filePath, buffer);
    const imagePath = `/uploads/${workId}/${filename}`;

    let record = await appendEvidence(
      workId,
      mediaType === 'VIDEO' ? 'VIDEO' : 'PHOTO',
      lat,
      lng,
      captureSource,
      imagePath,
      { geo_match: geoMatch, trust_score: trustScore, phase_label: phaseLabel }
    );

    if (userId && record?.id) {
      record = await db.evidenceSubmission.update({
        where: { id: record.id },
        data: { user_id: userId },
      }).catch(() => record);
    }

    try {
      revalidatePath('/public');
      revalidatePath('/officer');
      revalidatePath('/assets');
      revalidatePath(`/work/${workId}`);
    } catch {}

    return NextResponse.json({ ok: true, evidence: record }, { status: 201 });
  } catch (err) {
    console.error('[api/evidence/upload] Error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to save evidence upload.' },
      { status: 500 }
    );
  }
}
