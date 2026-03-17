-- Migration: PIN Session System for Table QR Authentication
-- Run this in Supabase SQL Editor

-- Add PIN/session columns to restaurant_tables
ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS pin_hash TEXT;
ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS pin_email TEXT;
ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS pin_phone TEXT;
ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS pin_session_token UUID;
ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS session_customer_name TEXT;
