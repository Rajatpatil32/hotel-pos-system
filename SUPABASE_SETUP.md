# Supabase Setup Guide — Hotel POS

## Step 1: Create a Supabase Project

1. Go to [https://supabase.com](https://supabase.com) → **New Project**
2. Choose a name (e.g. `hotel-pos`) and a strong database password
3. Pick your region closest to your location

---

## Step 2: Run the Schema in SQL Editor

1. In Supabase Dashboard → **SQL Editor** → **New Query**
2. Open `database/supabase_schema.sql` from this project
3. Paste the full contents and click **Run**

This creates all tables, indexes, triggers, and seed data (rooms, tables, menu items).

---

## Step 3: Get Your Connection String

In Supabase Dashboard:
→ **Project Settings** → **Database** → **Connection String**

Choose **URI** tab. Use the **Session mode** string (port **5432**) for full transaction support:

```
postgresql://postgres.[YOUR-PROJECT-REF]:[YOUR-PASSWORD]@aws-0-[region].pooler.supabase.com:5432/postgres
```

> ⚠️ Do NOT use port 6543 (Transaction mode) — it doesn't support `BEGIN/COMMIT` used by this app.

---

## Step 4: Configure .env

Open `backend/.env` and set:

```env
DATABASE_URL=postgresql://postgres.[YOUR-PROJECT-REF]:[YOUR-PASSWORD]@aws-0-[region].pooler.supabase.com:5432/postgres
```

Comment out or remove the `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` lines.

Also set a strong JWT secret:
```env
JWT_SECRET=your-64-char-random-secret-here
```
Generate one: `openssl rand -hex 64`

---

## Step 5: Seed Users

```bash
cd backend
npm install
node src/utils/dbSeed.js
```

Default credentials after seeding:
| Role    | Email              | Password   |
|---------|--------------------|------------|
| Admin   | admin@hotel.com    | admin123   |
| Manager | manager@hotel.com  | manager123 |
| Cashier | cashier@hotel.com  | cashier123 |

> ⚠️ Change passwords immediately via Staff Management after first login!

---

## Step 6: Start the App

```bash
# Terminal 1 — Backend
cd backend && npm run dev

# Terminal 2 — Frontend
cd frontend && npm start
```

Visit: [http://localhost:3000](http://localhost:3000)

---

## Row Level Security (RLS)

The schema disables RLS on all tables since this app uses its own JWT-based auth system (not Supabase Auth). The backend connects directly via the Postgres URL, bypassing Supabase's RLS.

If you want to enable RLS in future (for Supabase client-side access), re-enable it and add appropriate policies.

---

## Environment Variables Reference

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | Supabase Postgres connection string (Session mode, port 5432) |
| `JWT_SECRET` | Min 64-char secret for signing tokens |
| `JWT_EXPIRES` | Token expiry (default: `8h`) |
| `FRONTEND_ORIGIN` | CORS allowed origin (your frontend URL) |
| `HOTEL_NAME` | Appears on invoices |
| `HOTEL_ADDRESS` | Appears on invoices |
| `HOTEL_PHONE` | Appears on invoices |
| `HOTEL_GST_NUMBER` | GSTIN for tax invoices |
