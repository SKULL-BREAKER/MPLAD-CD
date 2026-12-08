async function debugSignup() {
  const res = await fetch('http://localhost:3000/signup');
  const text = await res.text();
  console.log('Status:', res.status);
  console.log('Text snippet:', text.slice(0, 1500));
}

debugSignup().catch(console.error);
