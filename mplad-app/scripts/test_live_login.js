async function testLiveLogin() {
  console.log('Testing live HTTP NextAuth login...');

  // 1. Get CSRF token
  const csrfRes = await fetch('http://localhost:3000/api/auth/csrf');
  const csrfData = await csrfRes.json();
  const csrfToken = csrfData.csrfToken;
  const cookie = csrfRes.headers.get('set-cookie');
  console.log('CSRF Token received:', csrfToken ? 'YES' : 'NO');

  // 2. Attempt login
  const body = new URLSearchParams({
    csrfToken,
    email: 'officer@mplads.gov.in',
    password: 'officer123',
    redirect: 'false',
    callbackUrl: 'http://localhost:3000/officer',
    json: 'true',
  });

  const loginRes = await fetch('http://localhost:3000/api/auth/callback/credentials', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': cookie || '',
    },
    body: body.toString(),
  });

  console.log('Live login HTTP status:', loginRes.status);
  const data = await loginRes.json().catch(() => null);
  console.log('Live login response data:', data);

  // 3. Test wrong password
  const badBody = new URLSearchParams({
    csrfToken,
    email: 'officer@mplads.gov.in',
    password: 'wrong',
    redirect: 'false',
    json: 'true',
  });
  const badRes = await fetch('http://localhost:3000/api/auth/callback/credentials', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': cookie || '',
    },
    body: badBody.toString(),
  });
  console.log('Bad login HTTP status:', badRes.status);
  const badData = await badRes.json().catch(() => null);
  console.log('Bad login response data:', badData);
}

testLiveLogin().catch(console.error);
