const axios = require('axios');
const BASE_URL = 'http://localhost:3000';

async function test() {
  console.log('=== System Test ===\n');
  
  // Login
  const login = await axios.post(`${BASE_URL}/auth/login`, { email: 'admin@novapay.com', password: 'admin123' });
  const token = login.data.token;
  console.log('✓ Login successful');

  // Create test account
  const acc = await axios.post(`${BASE_URL}/accounts`, { accountNumber: 'TEST01', accountType: 'checking' }, { headers: { Authorization: `Bearer ${token}` } });
  console.log('✓ Created account:', acc.data.id);

  // Health
  const health = await axios.get(`${BASE_URL}/health`);
  console.log('✓ Health:', health.data.status);

  // Metrics
  const metrics = await axios.get(`${BASE_URL}/metrics`);
  console.log('✓ Uptime:', Math.round(metrics.data.uptime), 'seconds');

  // Multi-currency
  for (const c of ['USD','EUR','GBP','BDT']) {
    await axios.post(`${BASE_URL}/accounts`, { accountNumber: `CUR_${c}`, accountType: 'checking', currency: c }, { headers: { Authorization: `Bearer ${token}` } });
  }
  console.log('✓ Multi-currency accounts created');

  console.log('\n=== All Tests Passed ===');
}

test().catch(console.error);
