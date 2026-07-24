require('dotenv').config();
const { signSuperToken } = require('./src/middleware/auth');
const http = require('http');

const token = signSuperToken({ id: 'd3646625-4f3d-4c06-8018-566ad06c700d', email: 'super@hotel.com' });
const tenantId = '00000000-0000-0000-0000-000000000001';

function testEndpoint(path) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: 'localhost',
      port: 4000,
      path: path,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        console.log(`GET ${path} -> Status ${res.statusCode}:`, body);
        resolve({ status: res.statusCode, body: JSON.parse(body) });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function runTests() {
  console.log('Testing Super Admin API Endpoints...');
  await testEndpoint('/api/super/stats');
  await testEndpoint('/api/super/tenants');
  await testEndpoint(`/api/super/tenants/${tenantId}`);
  await testEndpoint(`/api/super/tenants/${tenantId}/users`);
  await testEndpoint(`/api/super/billing?tenant_id=${tenantId}`);
  console.log('All Super Admin API tests finished!');
}

runTests();
