import { NextResponse } from 'next/server';
import crypto from 'crypto';
import db from '../../../../lib/db';

export const dynamic = 'force-dynamic';

const clean = (s, max = 100) => String(s || '').trim().slice(0, max);
const validId = (id) => id && /^[A-Za-z0-9_-]{1,50}$/.test(id);

function formatComment(row) {
  return {
    id: row.id,
    author: row.user_id || 'Citizen',
    body: row.body,
    status: row.status || 'APPROVED',
    created_at: row.created_at,
  };
}

// POST /api/public/comments - citizen comment
export async function POST(request) {
  try {
    const body = await request.json();
    const { work_id, poster_name, comment_text } = body;

    if (!work_id || !poster_name?.trim() || !comment_text?.trim()) {
      return NextResponse.json({ error: 'work_id, poster_name, and comment_text are required' }, { status: 400 });
    }
    if (!validId(work_id)) {
      return NextResponse.json({ error: 'Invalid work_id format' }, { status: 400 });
    }
    if (String(comment_text).length > 1000) {
      return NextResponse.json({ error: 'Comment too long (max 1000 chars)' }, { status: 400 });
    }

    const work = await db.work.findUnique({ where: { id: work_id }, select: { id: true } });
    if (!work) {
      return NextResponse.json({ error: 'Work not found' }, { status: 404 });
    }

    const created = await db.comment.create({
      data: {
        id: `CMT-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        work_id,
        user_id: clean(poster_name),
        body: clean(comment_text, 1000),
        status: 'APPROVED',
        created_at: new Date().toISOString(),
      },
      select: { id: true, user_id: true, body: true, status: true, created_at: true },
    });

    return NextResponse.json({ ok: true, comment: formatComment(created) }, { status: 201 });
  } catch (err) {
    console.error('[comments POST]', err.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// GET /api/public/comments?work_id=xxx
export async function GET(request) {
  try {
    const work_id = new URL(request.url).searchParams.get('work_id');
    if (!work_id || !validId(work_id)) {
      return NextResponse.json({ error: 'Valid work_id is required' }, { status: 400 });
    }

    const rows = await db.comment.findMany({
      where: { work_id },
      orderBy: { created_at: 'desc' },
      take: 50,
      select: { id: true, user_id: true, body: true, status: true, created_at: true },
    });

    return NextResponse.json({ ok: true, comments: rows.map(formatComment) });
  } catch (err) {
    console.error('[comments GET]', err.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
