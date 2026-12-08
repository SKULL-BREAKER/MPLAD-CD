const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.join(__dirname, '..', 'demo.db');
const db = new Database(dbPath);

async function seed() {
  console.log('Seeding canonical official accounts into demo.db...');

  const accounts = [
    {
      id: 'USR-OFFICER-01',
      name: 'Dr. Rajesh Sharma (District Magistrate & Field Officer)',
      email: 'officer@mplads.gov.in',
      password: 'officer123',
      role: 'OFFICER',
      district_id: 'KAUSHAMBI',
    },
    {
      id: 'USR-MP-01',
      name: 'Pushpendra Saroj (Member of Parliament)',
      email: 'mp@mplads.gov.in',
      password: 'mp123',
      role: 'MP',
      district_id: 'KAUSHAMBI',
    },
    {
      id: 'USR-ADMIN-01',
      name: 'Chief Oversight Officer (MoSPI Central Authority)',
      email: 'admin@mplads.gov.in',
      password: 'admin123',
      role: 'ADMIN',
      district_id: 'KAUSHAMBI',
    },
    {
      id: 'USR-OFFICER-VARANASI',
      name: 'District Planning Officer (Varanasi)',
      email: 'varanasi.officer@mplads.gov.in',
      password: 'officer123',
      role: 'OFFICER',
      district_id: 'VARANASI',
    },
  ];

  const stmt = db.prepare(`
    INSERT OR REPLACE INTO users (id, name, email, password_hash, role, district_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const acc of accounts) {
    const hash = await bcrypt.hash(acc.password, 10);
    const now = new Date().toISOString();
    stmt.run(acc.id, acc.name, acc.email, hash, acc.role, acc.district_id, now);
    console.log(`- Seeded: ${acc.email} | Role: ${acc.role} | District: ${acc.district_id}`);
  }

  const countRow = db.prepare('SELECT COUNT(*) as count FROM users').get();
  console.log(`Total active official user accounts: ${countRow.count}`);
  db.close();
}

seed().catch(console.error);
