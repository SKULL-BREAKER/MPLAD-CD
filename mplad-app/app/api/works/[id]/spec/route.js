import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import db from '../../../../../lib/db';
import { verifyRequest } from '../../../../../lib/auth';
import { authOptions } from '../../../../../lib/authOptions';
import { inferSpec } from '../../../../../lib/modules/boqSynthesizer';

export const dynamic = 'force-dynamic';

async function resolveOfficerPayload(request) {
  const session = await getServerSession(authOptions).catch(() => null);
  if (session?.user?.role === 'OFFICER' || session?.user?.role === 'ADMIN') {
    return session.user;
  }
  const payload = await verifyRequest(request);
  if (payload && (payload.role === 'OFFICER' || payload.role === 'ADMIN')) {
    return payload;
  }
  return null;
}

/**
 * GET /api/works/[id]/spec
 * Returns work details plus stored or inferred parametric specification.
 */
export async function GET(request, { params }) {
  const { id } = await params;

  try {
    const [work, dbSpec, payload] = await Promise.all([
      db.work.findUnique({
        where: { id },
        select: {
          id: true,
          title: true,
          description: true,
          category: true,
          status: true,
          sanctioned_amount: true,
          fy: true,
          district_id: true,
          village: true,
          area_type: true,
        },
      }),
      db.workSpec.findUnique({ where: { work_id: id } }),
      resolveOfficerPayload(request),
    ]);

    if (!work) {
      return NextResponse.json({ error: 'Work not found' }, { status: 404 });
    }

    let parsedSpec = null;
    if (dbSpec?.spec_json) {
      try {
        parsedSpec = JSON.parse(dbSpec.spec_json);
      } catch {
        parsedSpec = null;
      }
    }

    const inferred = inferSpec(work.title || '', work.description || '');
    const category = parsedSpec?._category || inferred.category || null;
    const cleanVars = parsedSpec
      ? Object.fromEntries(Object.entries(parsedSpec).filter(([k]) => !k.startsWith('_')))
      : inferred.spec;

    const specSummary = {
      category,
      source: dbSpec?.source || 'inferred',
      confidence: dbSpec?.confidence ?? inferred.confidence,
      specJson: cleanVars,
    };

    return NextResponse.json({
      success: true,
      work: {
        ...work,
        workSpec: dbSpec ? { ...dbSpec, ...specSummary } : null,
      },
      spec: specSummary,
      isOfficer: !!payload,
    });
  } catch (err) {
    console.error('[works/spec GET]', err.message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/works/[id]/spec
 * Officer/Admin saves confirmed parametric spec for deterministic BoQ estimation.
 */
export async function POST(request, { params }) {
  const officer = await resolveOfficerPayload(request);
  if (!officer) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized - officer login required' },
      { status: 401 }
    );
  }

  const { id } = await params;

  try {
    const body = await request.json();
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    const rawSpec = body.spec;

    if (!category) {
      return NextResponse.json({ success: false, error: 'Work category is required.' }, { status: 400 });
    }
    if (!rawSpec || typeof rawSpec !== 'object' || Array.isArray(rawSpec)) {
      return NextResponse.json({ success: false, error: 'Valid spec variables object is required.' }, { status: 400 });
    }

    const work = await db.work.findUnique({ where: { id }, select: { id: true } });
    if (!work) {
      return NextResponse.json({ success: false, error: 'Work not found' }, { status: 404 });
    }

    const cleanSpec = {};
    for (const [k, v] of Object.entries(rawSpec)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype' || k.startsWith('_')) continue;
      const num = Number(v);
      cleanSpec[k] = Number.isFinite(num) && v !== '' && typeof v !== 'boolean' ? num : v;
    }
    cleanSpec._category = category;

    const saved = await db.workSpec.upsert({
      where: { work_id: id },
      update: {
        spec_json: JSON.stringify(cleanSpec),
        source: 'officer_confirmed',
        confidence: 1.0,
      },
      create: {
        work_id: id,
        spec_json: JSON.stringify(cleanSpec),
        source: 'officer_confirmed',
        confidence: 1.0,
      },
    });

    return NextResponse.json({
      success: true,
      work_id: id,
      spec: {
        category,
        source: saved.source,
        confidence: saved.confidence,
        specJson: Object.fromEntries(Object.entries(cleanSpec).filter(([k]) => !k.startsWith('_'))),
      },
    });
  } catch (err) {
    console.error('[works/spec POST]', err.message);
    return NextResponse.json({ success: false, error: 'Failed to save work specification' }, { status: 500 });
  }
}
