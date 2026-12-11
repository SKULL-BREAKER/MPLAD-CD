import { NextResponse } from 'next/server';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import db from '../../../../lib/db';
import { rateLimit } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const validId = (id) => id && /^[A-Za-z0-9_-]{1,50}$/.test(id);
const EXT_MAP = { jpeg: 'jpg', jpg: 'jpg', png: 'png', webp: 'webp', gif: 'gif' };

function formatPhoto(row) {
  return {
    id: row.id,
    submitted_by: row.user_id || row.capture_source || 'Citizen',
    caption: row.phase_label || 'SITE_PHOTO',
    image_path: row.image_path || null,
    capture_source: row.capture_source || 'PUBLIC',
    lat: row.lat ?? null,
    lon: row.lon ?? null,
    trust_score: row.trust_score ?? 50,
    status: row.status || 'submitted',
    created_at: row.created_at,
  };
}

// POST /api/public/photos - upload citizen evidence photo (base64 data URL)
export async function POST(request) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

    const { allowed, resetIn } = rateLimit(`photo:${ip}`, 15, 600);
    if (!allowed) {
      return NextResponse.json({ error: `Too many uploads. Retry in ${resetIn}s.` }, { status: 429 });
    }

    const body = await request.json();
    const { work_id, poster_name, photo_data, caption } = body;

    if (!work_id || !poster_name?.trim() || !photo_data) {
      return NextResponse.json({ error: 'work_id, poster_name, and photo_data required' }, { status: 400 });
    }
    if (!validId(work_id)) {
      return NextResponse.json({ error: 'Invalid work_id format' }, { status: 400 });
    }

    const headerMatch = /^data:image\/(jpeg|jpg|png|webp|gif);base64,([\s\S]+)$/i.exec(String(photo_data).trim());
    if (!headerMatch) {
      return NextResponse.json({ error: 'photo_data must be a base64 image data URL (jpg, png, webp, gif)' }, { status: 400 });
    }

    const ext = EXT_MAP[headerMatch[1].toLowerCase()] || 'jpg';
    const b64Clean = headerMatch[2].replace(/\s+/g, '');
    const buffer = Buffer.from(b64Clean, 'base64');
    if (buffer.length === 0) {
      return NextResponse.json({ error: 'Empty image payload' }, { status: 400 });
    }
    if (buffer.length > MAX_BYTES) {
      return NextResponse.json({ error: 'Photo exceeds 5 MB limit' }, { status: 413 });
    }

    const work = await db.work.findUnique({ where: { id: work_id }, select: { id: true } });
    if (!work) {
      return NextResponse.json({ error: 'Work not found' }, { status: 404 });
    }

    const uploadDir = path.join(process.cwd(), 'public', 'uploads', work_id);
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    const filename = `${crypto.randomBytes(6).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(uploadDir, filename), buffer);
    const imagePath = `/uploads/${work_id}/${filename}`;
    const nowIso = new Date().toISOString();

    const created = await db.evidenceSubmission.create({
      data: {
        id: `E-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        work_id,
        user_id: String(poster_name).trim().slice(0, 100),
        image_path: imagePath,
        capture_source: 'PUBLIC',
        geo_match: 0,
        phase_label: caption ? String(caption).trim().slice(0, 60) : 'SITE_PHOTO',
        officer_verified: 0,
        trust_score: 50,
        status: 'submitted',
        captured_at: nowIso,
        created_at: nowIso,
      },
      select: {
        id: true, user_id: true, image_path: true, phase_label: true,
        capture_source: true, lat: true, lon: true, trust_score: true, status: true, created_at: true,
      },
    });

    return NextResponse.json({ ok: true, photo: formatPhoto(created) }, { status: 201 });
  } catch (err) {
    console.error('[photos POST]', err.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// GET /api/public/photos?work_id=xxx
export async function GET(request) {
  try {
    const work_id = new URL(request.url).searchParams.get('work_id');
    if (!work_id || !validId(work_id)) {
      return NextResponse.json({ error: 'Valid work_id is required' }, { status: 400 });
    }

    const rows = await db.evidenceSubmission.findMany({
      where: { work_id },
      orderBy: { created_at: 'desc' },
      take: 20,
      select: {
        id: true, user_id: true, image_path: true, phase_label: true,
        capture_source: true, lat: true, lon: true, trust_score: true, status: true, created_at: true,
      },
    });

    return NextResponse.json({ ok: true, photos: rows.map(formatPhoto) });
  } catch (err) {
    console.error('[photos GET]', err.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
