-- ================================================================
-- HOTEL POS — Supabase Schema
-- Run this in Supabase SQL Editor: https://supabase.com/dashboard/project/[ref]/sql
-- Supabase has uuid-ossp enabled by default; uses gen_random_uuid() (pgcrypto)
-- ================================================================

-- Enable extensions (Supabase has these by default, but safe to re-run)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── USERS ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
    id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(150) NOT NULL UNIQUE,
    password      VARCHAR(255) NOT NULL,
    role          VARCHAR(20)  NOT NULL CHECK (role IN ('admin','manager','cashier')),
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role  ON users(role);

-- ── ROOMS ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS rooms (
    id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    room_number    VARCHAR(20) NOT NULL UNIQUE,
    floor          INTEGER,
    room_type      VARCHAR(50) NOT NULL DEFAULT 'standard',
    status         VARCHAR(20) NOT NULL DEFAULT 'vacant'
                       CHECK (status IN ('vacant','occupied','maintenance')),
    guest_name     VARCHAR(100),
    guest_phone    VARCHAR(20),
    check_in_date  DATE,
    check_out_date DATE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status);
CREATE INDEX IF NOT EXISTS idx_rooms_number ON rooms(room_number);

-- ── RESTAURANT TABLES ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS restaurant_tables (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    table_number VARCHAR(20) NOT NULL UNIQUE,
    capacity     INTEGER     NOT NULL DEFAULT 4,
    location     VARCHAR(50),
    status       VARCHAR(20) NOT NULL DEFAULT 'available'
                     CHECK (status IN ('available','occupied','reserved')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tables_status ON restaurant_tables(status);

-- ── CATEGORIES ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name        VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    sort_order  INTEGER      NOT NULL DEFAULT 0,
    is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_categories_active ON categories(is_active);

-- ── MENU ITEMS ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS menu_items (
    id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id    UUID          NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    name           VARCHAR(150)  NOT NULL,
    description    TEXT,
    price          NUMERIC(10,2) NOT NULL CHECK (price >= 0),
    gst_percentage NUMERIC(5,2)  NOT NULL DEFAULT 5.00 CHECK (gst_percentage >= 0 AND gst_percentage <= 100),
    stock_quantity INTEGER       NOT NULL DEFAULT 0    CHECK (stock_quantity >= 0),
    is_available   BOOLEAN       NOT NULL DEFAULT TRUE,
    image_url      TEXT,
    created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_menu_items_category  ON menu_items(category_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_available ON menu_items(is_available);
CREATE INDEX IF NOT EXISTS idx_menu_items_stock     ON menu_items(stock_quantity);

-- ── ORDERS ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS orders (
    id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number   VARCHAR(30)   NOT NULL UNIQUE,
    order_type     VARCHAR(20)   NOT NULL CHECK (order_type IN ('dine-in','room-service','takeaway')),
    table_id       UUID          REFERENCES restaurant_tables(id) ON DELETE SET NULL,
    room_id        UUID          REFERENCES rooms(id) ON DELETE SET NULL,
    status         VARCHAR(20)   NOT NULL DEFAULT 'new'
                       CHECK (status IN ('new','preparing','ready','delivered','completed','cancelled')),
    payment_status VARCHAR(20)   NOT NULL DEFAULT 'pending'
                       CHECK (payment_status IN ('pending','paid','room_charge','cancelled')),
    subtotal       NUMERIC(12,2) NOT NULL DEFAULT 0,
    tax_amount     NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount   NUMERIC(12,2) NOT NULL DEFAULT 0,
    notes          TEXT,
    created_by     UUID          REFERENCES users(id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_order_reference CHECK (
        (order_type='dine-in'      AND table_id IS NOT NULL) OR
        (order_type='room-service' AND room_id  IS NOT NULL) OR
        (order_type='takeaway')
    )
);
CREATE INDEX IF NOT EXISTS idx_orders_status         ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON orders(payment_status);
CREATE INDEX IF NOT EXISTS idx_orders_table          ON orders(table_id);
CREATE INDEX IF NOT EXISTS idx_orders_room           ON orders(room_id);
CREATE INDEX IF NOT EXISTS idx_orders_created_at     ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_number         ON orders(order_number);

-- ── ORDER ITEMS ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS order_items (
    id           UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id     UUID          NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id UUID          NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
    quantity     INTEGER       NOT NULL CHECK (quantity > 0),
    unit_price   NUMERIC(10,2) NOT NULL,
    gst_percent  NUMERIC(5,2)  NOT NULL,
    subtotal     NUMERIC(12,2) NOT NULL,
    tax_amount   NUMERIC(12,2) NOT NULL,
    item_name    VARCHAR(150)  NOT NULL,
    notes        TEXT,
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_menu  ON order_items(menu_item_id);

-- ── PAYMENTS ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS payments (
    id                    UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id              UUID          NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    payment_mode          VARCHAR(20)   NOT NULL CHECK (payment_mode IN ('cash','card','upi','room_charge')),
    amount                NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    transaction_reference VARCHAR(100),
    processed_by          UUID          REFERENCES users(id) ON DELETE SET NULL,
    paid_at               TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payments_order   ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_mode    ON payments(payment_mode);
CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at DESC);

-- ── INVENTORY LOG ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS inventory_log (
    id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    menu_item_id       UUID        NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    change_type        VARCHAR(20) NOT NULL CHECK (change_type IN ('deduction','addition','adjustment')),
    quantity           INTEGER     NOT NULL,
    stock_before       INTEGER     NOT NULL,
    stock_after        INTEGER     NOT NULL,
    reference_order_id UUID        REFERENCES orders(id) ON DELETE SET NULL,
    notes              TEXT,
    created_by         UUID        REFERENCES users(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inventory_log_item  ON inventory_log(menu_item_id);
CREATE INDEX IF NOT EXISTS idx_inventory_log_date  ON inventory_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_log_order ON inventory_log(reference_order_id);

-- ── AUTO-UPDATE TIMESTAMP TRIGGER ────────────────────────────
CREATE OR REPLACE FUNCTION trigger_set_timestamp()
RETURNS TRIGGER AS $$ BEGIN NEW.updated_at = NOW(); RETURN NEW; END; $$ LANGUAGE plpgsql;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_users_ts')  THEN CREATE TRIGGER trg_users_ts  BEFORE UPDATE ON users             FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp(); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_rooms_ts')  THEN CREATE TRIGGER trg_rooms_ts  BEFORE UPDATE ON rooms             FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp(); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_tables_ts') THEN CREATE TRIGGER trg_tables_ts BEFORE UPDATE ON restaurant_tables FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp(); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_menu_ts')   THEN CREATE TRIGGER trg_menu_ts   BEFORE UPDATE ON menu_items        FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp(); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_orders_ts') THEN CREATE TRIGGER trg_orders_ts BEFORE UPDATE ON orders            FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp(); END IF;
END $$;

-- ── ROW LEVEL SECURITY (Optional — disable if using service_role key) ──────────
-- Supabase enables RLS by default. Since we use our own JWT auth (not Supabase Auth),
-- we connect via the service_role key OR disable RLS on these tables.
-- To disable RLS (simplest for backend-only access via pg pool):
ALTER TABLE users             DISABLE ROW LEVEL SECURITY;
ALTER TABLE rooms             DISABLE ROW LEVEL SECURITY;
ALTER TABLE restaurant_tables DISABLE ROW LEVEL SECURITY;
ALTER TABLE categories        DISABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items        DISABLE ROW LEVEL SECURITY;
ALTER TABLE orders            DISABLE ROW LEVEL SECURITY;
ALTER TABLE order_items       DISABLE ROW LEVEL SECURITY;
ALTER TABLE payments          DISABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_log     DISABLE ROW LEVEL SECURITY;

-- ── SEED DATA ─────────────────────────────────────────────────
-- NOTE: Users are seeded via app (password hashing). Run: node src/utils/dbSeed.js
INSERT INTO rooms (room_number,floor,room_type) VALUES
  ('101',1,'standard'),('102',1,'standard'),('103',1,'deluxe'),
  ('201',2,'deluxe'),  ('202',2,'deluxe'),  ('203',2,'suite'),
  ('301',3,'suite'),   ('302',3,'suite')
ON CONFLICT (room_number) DO NOTHING;

UPDATE rooms SET status='occupied',guest_name='Rajesh Sharma',guest_phone='9876543210',
  check_in_date=CURRENT_DATE,check_out_date=CURRENT_DATE+3 WHERE room_number='201';

INSERT INTO restaurant_tables (table_number,capacity,location) VALUES
  ('T1',2,'indoor'),('T2',4,'indoor'),('T3',4,'indoor'),('T4',6,'indoor'),
  ('T5',4,'outdoor'),('T6',4,'outdoor'),('T7',2,'bar'),('T8',8,'private')
ON CONFLICT (table_number) DO NOTHING;

INSERT INTO categories (name,description,sort_order) VALUES
  ('Breakfast',         'Morning meals & drinks',1),
  ('Starters',          'Soups, salads, snacks', 2),
  ('Main Course',       'Mains & rice dishes',   3),
  ('Beverages',         'Hot & cold drinks',     4),
  ('Desserts',          'Sweet endings',         5),
  ('Room Service 24x7', 'Available anytime',     6)
ON CONFLICT (name) DO NOTHING;

INSERT INTO menu_items (category_id,name,description,price,gst_percentage,stock_quantity) VALUES
  ((SELECT id FROM categories WHERE name='Breakfast'),'Continental Breakfast','Toast, eggs, juice, butter',350,5,50),
  ((SELECT id FROM categories WHERE name='Breakfast'),'Full English','Eggs, bacon, sausage, beans',480,5,30),
  ((SELECT id FROM categories WHERE name='Breakfast'),'Masala Omelette','3-egg spiced omelette, toast',220,5,40),
  ((SELECT id FROM categories WHERE name='Breakfast'),'Pancakes Stack','Fluffy pancakes, maple syrup',280,5,35),
  ((SELECT id FROM categories WHERE name='Starters'),'Veg Spring Rolls','Crispy rolls, dipping sauce',240,5,25),
  ((SELECT id FROM categories WHERE name='Starters'),'Chicken Tikka','Tandoor marinated chicken',380,5,20),
  ((SELECT id FROM categories WHERE name='Starters'),'Paneer Tikka','Grilled cottage cheese',320,5,20),
  ((SELECT id FROM categories WHERE name='Starters'),'Nachos & Salsa','Tortilla chips, sour cream',280,5,30),
  ((SELECT id FROM categories WHERE name='Main Course'),'Butter Chicken','Classic North Indian curry',420,5,15),
  ((SELECT id FROM categories WHERE name='Main Course'),'Dal Makhani','Slow-cooked black lentils',320,5,20),
  ((SELECT id FROM categories WHERE name='Main Course'),'Grilled Fish','Catch of day, herb butter',580,5,10),
  ((SELECT id FROM categories WHERE name='Main Course'),'Veg Biryani','Fragrant basmati, saffron',350,5,15),
  ((SELECT id FROM categories WHERE name='Main Course'),'Club Sandwich','Triple decker chicken',380,5,20),
  ((SELECT id FROM categories WHERE name='Main Course'),'Margherita Pizza','Tomato, mozzarella, basil',420,5,15),
  ((SELECT id FROM categories WHERE name='Beverages'),'Fresh Lime Soda','Sweet or salted',120,12,100),
  ((SELECT id FROM categories WHERE name='Beverages'),'Cold Coffee','Blended iced coffee',180,12,80),
  ((SELECT id FROM categories WHERE name='Beverages'),'Masala Chai','Spiced milk tea',80,12,100),
  ((SELECT id FROM categories WHERE name='Beverages'),'Fresh Juice','Orange / Pineapple / Watermelon',160,12,60),
  ((SELECT id FROM categories WHERE name='Beverages'),'Mineral Water 1L','Chilled',60,12,200),
  ((SELECT id FROM categories WHERE name='Desserts'),'Gulab Jamun','2 pieces with rabri',160,5,30),
  ((SELECT id FROM categories WHERE name='Desserts'),'Chocolate Lava Cake','Warm fondant, vanilla ice cream',280,5,20),
  ((SELECT id FROM categories WHERE name='Desserts'),'Ice Cream','2 scoops, choice of flavour',180,5,40),
  ((SELECT id FROM categories WHERE name='Room Service 24x7'),'Midnight Snack Box','Sandwich, chips, juice',350,5,15),
  ((SELECT id FROM categories WHERE name='Room Service 24x7'),'Morning Wellness','Fruits, yogurt, green tea',280,5,20)
ON CONFLICT DO NOTHING;

-- ── Comments table ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS comments (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type VARCHAR(20)  NOT NULL CHECK (entity_type IN ('order','room')),
  entity_id   UUID         NOT NULL,
  user_id     UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name   VARCHAR(100) NOT NULL,
  body        TEXT         NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_comments_entity ON comments(entity_type, entity_id);
ALTER TABLE comments DISABLE ROW LEVEL SECURITY;