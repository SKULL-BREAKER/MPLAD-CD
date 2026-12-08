const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.join(__dirname, '..', 'demo.db');
const db = new Database(dbPath);

async function testAuth() {
  console.log('Testing authentication against database...');

  const tests = [
    { email: 'officer@mplads.gov.in', password: 'officer123', expectedRole: 'OFFICER' },
    { email: 'mp@mplads.gov.in', password: 'mp123', expectedRole: 'MP' },
    { email: 'admin@mplads.gov.in', password: 'admin123', expectedRole: 'ADMIN' },
    { email: 'officer@mplads.gov.in', password: 'wrongpassword', expectFail: true },
  ];

  for (const t of tests) {
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(t.email);
    if (!user) {
      console.log(`FAIL: User ${t.email} not found`);
      continue;
    }
    const match = await bcrypt.compare(t.password, user.password_hash);
    if (t.expectFail) {
      if (!match) console.log(`PASS: Wrong password correctly rejected for ${t.email}`);
      else console.log(`FAIL: Wrong password should have been rejected for ${t.email}`);
    } else {
      if (match && user.role === t.expectedRole) {
        console.log(`PASS: Authenticated ${t.email} as ${user.role} (District: ${user.district_id})`);
      } else {
        console.log(`FAIL: Authentication failed for ${t.email}`);
      }
    }
  }

  db.close();
}

testAuth().catch(console.error);
