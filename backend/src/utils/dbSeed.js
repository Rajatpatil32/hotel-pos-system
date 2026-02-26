require('dotenv').config();
const bcrypt = require('bcryptjs');
const { query, testConnection, pool } = require('../config/database');
const { logger } = require('./logger');

const USERS = [
  { name: 'System Admin',  email: 'admin@hotel.com',   password: 'Admin@123',   role: 'admin'   },
  { name: 'Floor Manager', email: 'manager@hotel.com', password: 'Manager@123', role: 'manager' },
  { name: 'Cashier 1',     email: 'cashier@hotel.com', password: 'Cashier@123', role: 'cashier' },
];

async function seed() {
  await testConnection();
  logger.info('Seeding users…');

  for (const u of USERS) {
    const hash = await bcrypt.hash(u.password, 10);
    await query(
      `INSERT INTO users (name, email, password, role)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (email) DO UPDATE SET password = $3, name = $1`,
      [u.name, u.email, hash, u.role]
    );
    logger.info(`  ✓ ${u.role}: ${u.email} / ${u.password}`);
  }

  logger.info('✅ Seed complete');
  await pool.end();
}

seed().catch(err => {
  logger.error('Seed failed:', err);
  process.exit(1);
});
