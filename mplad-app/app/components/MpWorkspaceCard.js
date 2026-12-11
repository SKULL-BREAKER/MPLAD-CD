'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { MpIcon } from './Icons';

export default function MpWorkspaceCard() {
  const { data: session } = useSession();

  if (session?.user?.role !== 'MP') {
    return null;
  }

  return (
    <Link href="/mp" className="glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center' }}>
        <MpIcon size={32} color="var(--accent)" />
      </div>
      <h3 style={{ fontSize: '1.1rem', marginBottom: '8px', color: 'var(--accent)', fontWeight: 700 }}>Member of Parliament</h3>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '16px', lineHeight: 1.5, flex: 1 }}>
        Recommend and structure development proposals across the 12 canonical priority sectors. Monitor constituency entitlement balances and SC/ST allocation targets.
      </p>
      <div style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '0.875rem', marginTop: 'auto' }}>Enter MP Workspace &rarr;</div>
    </Link>
  );
}
