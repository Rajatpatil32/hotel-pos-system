require('dotenv').config();
const bcrypt = require('bcryptjs');
const { query, testConnection, pool } = require('./src/config/database');
const { logger } = require('./src/utils/logger');

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

async function seedDemoData() {
  await testConnection();
  logger.info('🚀 Starting Hotel POS Comprehensive Demo Data Seeding...');

  // 1. Ensure Tenant
  await query(
    `INSERT INTO tenants (id, name, slug, plan, is_active, feature_rooms, feature_orders, feature_reports)
     VALUES ($1, 'Grand Palace Hotel & Resort', 'hotel', 'pro', true, true, true, true)
     ON CONFLICT (id) DO UPDATE SET 
       name = 'Grand Palace Hotel & Resort',
       slug = 'hotel',
       plan = 'pro',
       is_active = true`,
    [DEFAULT_TENANT_ID]
  );
  logger.info('  ✓ Default Tenant "Grand Palace Hotel & Resort" verified');

  // 2. Super Admin
  const superPassHash = await bcrypt.hash('SuperAdmin@123', 10);
  await query(
    `INSERT INTO super_admins (name, email, password, is_active)
     VALUES ('Super Admin', 'super@hotel.com', $1, true)
     ON CONFLICT (email) DO UPDATE SET password = $1, is_active = true`,
    [superPassHash]
  );
  logger.info('  ✓ Super Admin: super@hotel.com / SuperAdmin@123');

  // 3. Staff Members in staff table
  const staffMembers = [
    { name: 'Ramesh Kumar', role: 'Housekeeping', phone: '9876543210' },
    { name: 'Priya Sharma', role: 'Front Desk', phone: '9876543211' },
    { name: 'Anil Gupta', role: 'Room Service', phone: '9876543212' },
    { name: 'Sunita Patel', role: 'Housekeeping', phone: '9876543213' },
    { name: 'Deepak Singh', role: 'Maintenance', phone: '9876543214' },
    { name: 'Kavya Menon', role: 'Chef / Kitchen', phone: '9876543215' }
  ];

  const staffIds = {};
  for (const s of staffMembers) {
    const res = await query(
      `INSERT INTO staff (tenant_id, name, role, phone_number, whatsapp_number, is_active)
       VALUES ($1, $2, $3, $4, $4, true)
       RETURNING id`,
      [DEFAULT_TENANT_ID, s.name, s.role, s.phone]
    );
    staffIds[s.name] = res.rows[0]?.id;
  }
  logger.info('  ✓ Staff members seeded');

  // 4. User Accounts (Admin, Manager, Cashier, Staff)
  const defaultPass = await bcrypt.hash('admin123', 10);
  const managerPass = await bcrypt.hash('manager123', 10);
  const cashierPass = await bcrypt.hash('cashier123', 10);
  const staffPass   = await bcrypt.hash('staff123', 10);

  const users = [
    { name: 'Rajesh Verma (Owner)', email: 'admin@hotel.com', pass: defaultPass, role: 'admin', staff_id: null },
    { name: 'Sanjay Dutt (Manager)', email: 'manager@hotel.com', pass: managerPass, role: 'manager', staff_id: null },
    { name: 'Amit Roy (Billing)', email: 'cashier@hotel.com', pass: cashierPass, role: 'cashier', staff_id: null },
    { name: 'Ramesh Kumar (Staff)', email: 'staff@hotel.com', pass: staffPass, role: 'staff', staff_id: staffIds['Ramesh Kumar'] || null }
  ];

  for (const u of users) {
    await query(
      `INSERT INTO users (name, email, password, role, tenant_id, is_active, staff_id)
       VALUES ($1, $2, $3, $4, $5, true, $6)
       ON CONFLICT (email) DO UPDATE SET password = $3, role = $4, name = $1, is_active = true, staff_id = $6`,
      [u.name, u.email, u.pass, u.role, DEFAULT_TENANT_ID, u.staff_id]
    );
    logger.info(`  ✓ User (${u.role}): ${u.email}`);
  }

  // 5. Rooms Setup
  const roomsData = [
    { room_number: '101', floor: 1, type: 'standard', rate: 2500, status: 'occupied', guest: 'Rahul Sharma', phone: '9811223344', inDays: 0, outDays: 2 },
    { room_number: '102', floor: 1, type: 'standard', rate: 2500, status: 'vacant', guest: null, phone: null, inDays: 0, outDays: 0 },
    { room_number: '103', floor: 1, type: 'deluxe',   rate: 4500, status: 'occupied', guest: 'Priya Mehra', phone: '9822334455', inDays: -1, outDays: 3 },
    { room_number: '201', floor: 2, type: 'deluxe',   rate: 4500, status: 'occupied', guest: 'Vikram Malhotra', phone: '9833445566', inDays: 0, outDays: 4 },
    { room_number: '202', floor: 2, type: 'deluxe',   rate: 4500, status: 'maintenance', guest: null, phone: null, inDays: 0, outDays: 0 },
    { room_number: '203', floor: 2, type: 'suite',    rate: 8500, status: 'vacant', guest: null, phone: null, inDays: 0, outDays: 0 },
    { room_number: '301', floor: 3, type: 'suite',    rate: 8500, status: 'occupied', guest: 'Aman Deep', phone: '9844556677', inDays: -2, outDays: 1 },
    { room_number: '302', floor: 3, type: 'suite',    rate: 8500, status: 'vacant', guest: null, phone: null, inDays: 0, outDays: 0 }
  ];

  const roomIds = {};
  for (const r of roomsData) {
    const qrToken = `room_${r.room_number.toLowerCase()}_token`;
    const checkIn = r.inDays !== 0 || r.guest ? new Date(Date.now() + r.inDays * 86400000).toISOString().split('T')[0] : null;
    const checkOut = r.outDays !== 0 || r.guest ? new Date(Date.now() + r.outDays * 86400000).toISOString().split('T')[0] : null;

    const res = await query(
      `INSERT INTO rooms (tenant_id, room_number, floor, room_type, rate_per_night, status, guest_name, guest_phone, check_in_date, check_out_date, qr_token)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (room_number) DO UPDATE SET 
         status = $6, guest_name = $7, guest_phone = $8, check_in_date = $9, check_out_date = $10, rate_per_night = $5, qr_token = $11
       RETURNING id`,
      [DEFAULT_TENANT_ID, r.room_number, r.floor, r.type, r.rate, r.status, r.guest, r.phone, checkIn, checkOut, qrToken]
    );
    roomIds[r.room_number] = res.rows[0]?.id;
  }
  logger.info('  ✓ Rooms (101-302) seeded with guest stays');

  // 6. Restaurant Tables
  const tablesData = [
    { num: 'T1', cap: 2, loc: 'indoor',  status: 'occupied' },
    { num: 'T2', cap: 4, loc: 'indoor',  status: 'available' },
    { num: 'T3', cap: 4, loc: 'indoor',  status: 'available' },
    { num: 'T4', cap: 6, loc: 'indoor',  status: 'occupied' },
    { num: 'T5', cap: 4, loc: 'outdoor', status: 'available' },
    { num: 'T6', cap: 4, loc: 'outdoor', status: 'reserved' },
    { num: 'T7', cap: 2, loc: 'bar',     status: 'available' },
    { num: 'T8', cap: 8, loc: 'private', status: 'available' }
  ];

  const tableIds = {};
  for (const t of tablesData) {
    const res = await query(
      `INSERT INTO restaurant_tables (tenant_id, table_number, capacity, location, status)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (table_number) DO UPDATE SET status = $5, capacity = $3, location = $4
       RETURNING id`,
      [DEFAULT_TENANT_ID, t.num, t.cap, t.loc, t.status]
    );
    tableIds[t.num] = res.rows[0]?.id;
  }
  logger.info('  ✓ Restaurant Tables (T1-T8) seeded');

  // 7. Categories & Menu Items
  const categoriesData = [
    { name: 'Breakfast', order: 1 },
    { name: 'Starters', order: 2 },
    { name: 'Main Course', order: 3 },
    { name: 'Beverages', order: 4 },
    { name: 'Desserts', order: 5 },
    { name: 'Room Service 24×7', order: 6 }
  ];

  const categoryIds = {};
  for (const c of categoriesData) {
    const res = await query(
      `INSERT INTO categories (tenant_id, name, description, sort_order, is_active)
       VALUES ($1, $2, $3, $4, true)
       ON CONFLICT (name) DO UPDATE SET sort_order = $4, is_active = true
       RETURNING id`,
      [DEFAULT_TENANT_ID, c.name, c.name, c.order]
    );
    categoryIds[c.name] = res.rows[0]?.id;
  }

  const itemsData = [
    // Breakfast
    { cat: 'Breakfast', name: 'Continental Breakfast', desc: 'Toast, eggs to order, fresh juice & butter', price: 350, gst: 5, stock: 50 },
    { cat: 'Breakfast', name: 'Full English Breakfast', desc: 'Sausages, bacon, eggs, baked beans & toast', price: 480, gst: 5, stock: 30 },
    { cat: 'Breakfast', name: 'Masala Dosa with Sambar', desc: 'Crispy rice crepe with spiced potato filling', price: 180, gst: 5, stock: 60 },
    { cat: 'Breakfast', name: 'Pancakes Stack', desc: 'Fluffy buttermilk pancakes with maple syrup', price: 260, gst: 5, stock: 40 },
    // Starters
    { cat: 'Starters', name: 'Paneer Tikka', desc: 'Char-grilled cottage cheese cubes with mint chutney', price: 320, gst: 5, stock: 45 },
    { cat: 'Starters', name: 'Chicken 65', desc: 'Crispy deep fried spicy chicken bites', price: 380, gst: 5, stock: 35 },
    { cat: 'Starters', name: 'Veg Spring Rolls', desc: 'Crispy rolls stuffed with julienned vegetables', price: 240, gst: 5, stock: 50 },
    { cat: 'Starters', name: 'Soup of the Day', desc: 'Chef special tomato basil or hot & sour soup', price: 160, gst: 5, stock: 40 },
    { cat: 'Starters', name: 'Crispy Corn Salt & Pepper', desc: 'Golden fried corn tossed with capsicum & peppers', price: 220, gst: 5, stock: 40 },
    // Mains
    { cat: 'Main Course', name: 'Butter Chicken', desc: 'Tender chicken pieces in rich tomato butter gravy', price: 440, gst: 5, stock: 50 },
    { cat: 'Main Course', name: 'Paneer Butter Masala', desc: 'Soft cottage cheese in aromatic onion tomato gravy', price: 360, gst: 5, stock: 50 },
    { cat: 'Main Course', name: 'Hyderabadi Chicken Biryani', desc: 'Fragrant long-grain basmati with succulent chicken', price: 420, gst: 5, stock: 35 },
    { cat: 'Main Course', name: 'Dal Makhani & Naan', desc: 'Slow cooked black lentils served with garlic naan', price: 320, gst: 5, stock: 60 },
    { cat: 'Main Course', name: 'Veg Fried Rice & Manchurian', desc: 'Indo-Chinese wok rice with veggie dumplings', price: 310, gst: 5, stock: 45 },
    // Beverages
    { cat: 'Beverages', name: 'Masala Chai', desc: 'Freshly brewed ginger cardamom tea', price: 60, gst: 12, stock: 100 },
    { cat: 'Beverages', name: 'Cold Coffee with Ice Cream', desc: 'Thick iced coffee blend topped with vanilla scoop', price: 180, gst: 12, stock: 80 },
    { cat: 'Beverages', name: 'Fresh Lime Soda', desc: 'Chilled refreshing lime soda (sweet/salted)', price: 90, gst: 12, stock: 90 },
    { cat: 'Beverages', name: 'Mango Lassi', desc: 'Creamy yogurt mango drink with nuts', price: 140, gst: 12, stock: 70 },
    // Desserts
    { cat: 'Desserts', name: 'Gulab Jamun (2 pcs)', desc: 'Warm milk dumplings soaked in cardamom sugar syrup', price: 140, gst: 5, stock: 40 },
    { cat: 'Desserts', name: 'Chocolate Lava Cake', desc: 'Warm molten chocolate cake served with vanilla ice cream', price: 250, gst: 5, stock: 30 },
    { cat: 'Desserts', name: 'Rasmalai (2 pcs)', desc: 'Soft cottage cheese discs in saffron sweetened milk', price: 160, gst: 5, stock: 35 },
    // Room Service
    { cat: 'Room Service 24×7', name: 'Midnight Snack Box', desc: 'Club sandwich, potato wafers & canned beverage', price: 380, gst: 5, stock: 25 },
    { cat: 'Room Service 24×7', name: 'Club Sandwich (Non-Veg)', desc: 'Triple layer sandwich with chicken, bacon & cheese', price: 350, gst: 5, stock: 30 }
  ];

  const itemMap = {};
  for (const item of itemsData) {
    const catId = categoryIds[item.cat];
    if (!catId) continue;
    const res = await query(
      `INSERT INTO menu_items (tenant_id, category_id, name, description, price, gst_percentage, stock_quantity, is_available)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true)
       RETURNING id, name, price, gst_percentage`,
      [DEFAULT_TENANT_ID, catId, item.name, item.desc, item.price, item.gst, item.stock]
    );
    if (res.rows[0]) itemMap[item.name] = res.rows[0];
  }
  logger.info('  ✓ 20+ Menu Items seeded');

  // 8. Sample Orders & Order Items
  const sampleOrders = [
    {
      num: 'ORD-1001', type: 'dine-in', table: tableIds['T1'], room: null, status: 'preparing', payStatus: 'pending',
      items: [ { name: 'Paneer Tikka', qty: 1 }, { name: 'Dal Makhani & Naan', qty: 1 }, { name: 'Fresh Lime Soda', qty: 2 } ]
    },
    {
      num: 'ORD-1002', type: 'room-service', table: null, room: roomIds['103'], status: 'delivered', payStatus: 'room_charge',
      items: [ { name: 'Butter Chicken', qty: 1 }, { name: 'Hyderabadi Chicken Biryani', qty: 1 }, { name: 'Mango Lassi', qty: 2 } ]
    },
    {
      num: 'ORD-1003', type: 'dine-in', table: tableIds['T4'], room: null, status: 'new', payStatus: 'pending',
      items: [ { name: 'Veg Spring Rolls', qty: 2 }, { name: 'Veg Fried Rice & Manchurian', qty: 2 }, { name: 'Cold Coffee with Ice Cream', qty: 2 } ]
    },
    {
      num: 'ORD-1004', type: 'takeaway', table: null, room: null, status: 'completed', payStatus: 'paid',
      items: [ { name: 'Continental Breakfast', qty: 2 }, { name: 'Masala Chai', qty: 2 } ]
    }
  ];

  for (const o of sampleOrders) {
    let subtotal = 0;
    let taxTotal = 0;

    // Calculate totals
    const preparedItems = o.items.map(i => {
      const dbItem = itemMap[i.name] || Object.values(itemMap)[0];
      const itemSub = Number(dbItem.price) * i.qty;
      const itemTax = (itemSub * Number(dbItem.gst_percentage)) / 100;
      subtotal += itemSub;
      taxTotal += itemTax;
      return {
        id: dbItem.id,
        name: dbItem.name,
        price: dbItem.price,
        gst: dbItem.gst_percentage,
        qty: i.qty,
        itemSub,
        itemTax
      };
    });

    const totalAmount = subtotal + taxTotal;

    const ordRes = await query(
      `INSERT INTO orders (tenant_id, order_number, order_type, table_id, room_id, status, payment_status, subtotal, tax_amount, total_amount, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
       ON CONFLICT (order_number) DO UPDATE SET status = $6, payment_status = $7
       RETURNING id`,
      [DEFAULT_TENANT_ID, o.num, o.type, o.table, o.room, o.status, o.payStatus, subtotal, taxTotal, totalAmount]
    );

    const orderId = ordRes.rows[0]?.id;
    if (orderId) {
      for (const item of preparedItems) {
        await query(
          `INSERT INTO order_items (order_id, menu_item_id, item_name, quantity, unit_price, gst_percent, subtotal, tax_amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [orderId, item.id, item.name, item.qty, item.price, item.gst, item.itemSub, item.itemTax]
        );
      }

      if (o.payStatus === 'paid') {
        await query(
          `INSERT INTO payments (tenant_id, order_id, payment_mode, amount, paid_at)
           VALUES ($1, $2, 'upi', $3, NOW())`,
          [DEFAULT_TENANT_ID, orderId, totalAmount]
        );
      }
    }
  }
  logger.info('  ✓ Live Orders & Payments seeded');

  // 9. Staff Tasks & Room Requests
  if (roomIds['101'] && staffIds['Ramesh Kumar']) {
    await query(
      `INSERT INTO room_tasks (tenant_id, room_id, assigned_staff_id, task_type, title, description, priority, status)
       VALUES 
         ($1, $2, $3, 'cleaning', 'Deep Clean Room 101', 'Change bedsheets, sanitize bathroom and restock amenities', 'high', 'in_progress'),
         ($1, $4, $3, 'inspection', 'Inspect Room 202', 'Check AC repair work and electrical sockets', 'normal', 'pending')`,
      [DEFAULT_TENANT_ID, roomIds['101'], staffIds['Ramesh Kumar'], roomIds['202']]
    );
  }

  if (roomIds['103']) {
    await query(
      `INSERT INTO room_requests (tenant_id, room_id, category, priority, title, description, status, raised_by)
       VALUES ($1, $2, 'amenities', 'normal', 'Extra Towels Needed', 'Guest requested 2 extra bath towels', 'open', 'Priya Mehra')`,
      [DEFAULT_TENANT_ID, roomIds['103']]
    );
  }
  logger.info('  ✓ Staff Tasks & Room Requests seeded');

  // 10. Billing Records for Super Admin
  await query(
    `INSERT INTO billing_records (tenant_id, amount, plan, period_from, period_to, status, payment_ref, notes)
     VALUES ($1, 2499.00, 'pro', CURRENT_DATE - INTERVAL '15 days', CURRENT_DATE + INTERVAL '15 days', 'paid', 'INV-2026-001', 'Monthly subscription')`,
    [DEFAULT_TENANT_ID]
  );
  logger.info('  ✓ Billing Records seeded');

  logger.info('🎉 DEMO DATA SEEDING COMPLETED SUCCESSFULLY!');
  logger.info('----------------------------------------------------');
  logger.info('Role Logins for Demo:');
  logger.info('  • Super Admin : super@hotel.com   / SuperAdmin@123');
  logger.info('  • Hotel Admin : admin@hotel.com   / admin123');
  logger.info('  • Manager     : manager@hotel.com / manager123');
  logger.info('  • Cashier     : cashier@hotel.com / cashier123');
  logger.info('  • Staff       : staff@hotel.com   / staff123');
  logger.info('----------------------------------------------------');

  await pool.end();
}

seedDemoData().catch(err => {
  logger.error('Seed demo failed:', err);
  process.exit(1);
});
