async function fullAuthTest() {
  console.log('='.repeat(55));
  console.log('RUNNING COMPREHENSIVE LOGIN & AUTHENTICATION TEST SUITE');
  console.log('='.repeat(55));

  const BASE = 'http://localhost:3000';

  // Test 1: Fetch Login Page HTML
  console.log('\n1. Testing GET /login...');
  const loginPageRes = await fetch(`${BASE}/login`);
  console.log(`   Status: ${loginPageRes.status}`);
  if (loginPageRes.status === 200) console.log('   PASS: /login renders with HTTP 200 OK');
  else console.log('   FAIL: /login did not return 200');

  // Test 2: Fetch Signup Page HTML
  console.log('\n2. Testing GET /signup...');
  const signupPageRes = await fetch(`${BASE}/signup`);
  console.log(`   Status: ${signupPageRes.status}`);
  if (signupPageRes.status === 200) console.log('   PASS: /signup renders with HTTP 200 OK');
  else console.log('   FAIL: /signup did not return 200');

  // Test 3: Test New User Registration via /api/auth/signup
  console.log('\n3. Testing POST /api/auth/signup (Registration)...');
  const testEmail = `test.officer.${Date.now()}@mplads.gov.in`;
  const signupRes = await fetch(`${BASE}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Verification Testing Officer',
      email: testEmail,
      password: 'password123',
      role: 'OFFICER',
      district_id: 'KAUSHAMBI',
    }),
  });
  const signupData = await signupRes.json();
  console.log(`   Status: ${signupRes.status}, Success: ${signupData.success}`);
  if (signupRes.status === 200 && signupData.success) {
    console.log(`   PASS: Created user ${signupData.user.email} with district ${signupData.user.district_id}`);
  } else {
    console.log(`   FAIL: Registration error:`, signupData);
  }

  // Test 4: Authenticate with New User Credentials
  console.log('\n4. Testing POST credentials login for newly created user...');
  const csrfRes = await fetch(`${BASE}/api/auth/csrf`);
  const { csrfToken } = await csrfRes.json();
  const setCookie = csrfRes.headers.get('set-cookie');

  const newLoginRes = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': setCookie || '',
    },
    body: new URLSearchParams({
      csrfToken,
      email: testEmail,
      password: 'password123',
      redirect: 'false',
      json: 'true',
    }).toString(),
  });
  const newLoginData = await newLoginRes.json();
  console.log(`   Status: ${newLoginRes.status}`);
  if (newLoginRes.status === 200) {
    console.log(`   PASS: New user successfully authenticated via NextAuth! Target: ${newLoginData.url}`);
  } else {
    console.log(`   FAIL: Login failed:`, newLoginData);
  }

  // Test 5: Verify Pre-seeded Canonical Accounts Login
  console.log('\n5. Testing Pre-seeded Canonical Accounts:');
  const accounts = [
    { label: 'District Officer (Kaushambi)', email: 'officer@mplads.gov.in', pass: 'officer123' },
    { label: 'Member of Parliament (P. Saroj)', email: 'mp@mplads.gov.in', pass: 'mp123' },
    { label: 'Central Authority (MoSPI)', email: 'admin@mplads.gov.in', pass: 'admin123' },
    { label: 'District Officer (Varanasi)', email: 'varanasi.officer@mplads.gov.in', pass: 'officer123' },
  ];

  for (const acc of accounts) {
    const res = await fetch(`${BASE}/api/auth/callback/credentials`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Cookie': setCookie || '',
      },
      body: new URLSearchParams({
        csrfToken,
        email: acc.email,
        password: acc.pass,
        redirect: 'false',
        json: 'true',
      }).toString(),
    });
    if (res.status === 200) {
      console.log(`   PASS: ${acc.label} (${acc.email}) -> Status 200 OK`);
    } else {
      console.log(`   FAIL: ${acc.label} (${acc.email}) -> Status ${res.status}`);
    }
  }

  // Test 6: Verify Invalid Credentials Rejection
  console.log('\n6. Testing Invalid Password Rejection...');
  const badRes = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': setCookie || '',
    },
    body: new URLSearchParams({
      csrfToken,
      email: 'officer@mplads.gov.in',
      password: 'incorrectPassword999',
      redirect: 'false',
      json: 'true',
    }).toString(),
  });
  if (badRes.status === 401) {
    console.log('   PASS: Incorrect password correctly rejected with HTTP 401 Unauthorized.');
  } else {
    console.log(`   FAIL: Expected 401, got ${badRes.status}`);
  }

  console.log('\n' + '='.repeat(55));
  console.log('ALL AUTHENTICATION INTEGRATION TESTS COMPLETED');
  console.log('='.repeat(55));
}

fullAuthTest().catch(console.error);
