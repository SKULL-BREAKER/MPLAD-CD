import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import db from '../../../../lib/db';

export async function POST(req) {
  try {
    const { name, email, password, role, district_id } = await req.json();

    if (!name || !email || !password) {
      return NextResponse.json({ error: 'Full name, official email address, and password are required.' }, { status: 400 });
    }

    if (password.length < 6) {
      return NextResponse.json({ error: 'Password must comprise at least 6 characters.' }, { status: 400 });
    }

    const emailFormatted = email.toLowerCase().trim();
    const normalizedRole = (role || 'OFFICER').toUpperCase().trim();
    if (!['OFFICER', 'ADMIN'].includes(normalizedRole)) {
      return NextResponse.json(
        { error: 'Public registration is restricted to Officer and Central Administrator roles.' },
        { status: 403 }
      );
    }

    const existingUser = await db.user.findFirst({
      where: { email: emailFormatted },
    });

    if (existingUser) {
      return NextResponse.json({ error: 'An account with this email already exists. Please sign in instead.' }, { status: 409 });
    }

    const password_hash = await bcrypt.hash(password, 10);
    const userId = 'USR-' + Math.random().toString(36).substring(2, 10).toUpperCase();
    
    // Assign a valid constituency/district from the master database
    let assignedDistrict = district_id ? district_id.trim().toUpperCase() : null;
    if (!assignedDistrict && normalizedRole === 'OFFICER') {
      assignedDistrict = 'KAUSHAMBI'; // Default benchmark constituency with 2,584 real projects
    }

    const newUser = await db.user.create({
      data: {
        id: userId,
        name: name.trim(),
        email: emailFormatted,
        password_hash,
        role: normalizedRole,
        district_id: assignedDistrict,
        created_at: new Date().toISOString(),
      },
    });

    return NextResponse.json({
      success: true,
      user: {
        id: newUser.id,
        email: newUser.email,
        name: newUser.name,
        role: newUser.role,
        district_id: newUser.district_id,
      },
    });
  } catch (error) {
    console.error('Signup error:', error);
    return NextResponse.json({ error: `Server error: ${error?.message || error?.code || 'unknown'}` }, { status: 500 });
  }
}
