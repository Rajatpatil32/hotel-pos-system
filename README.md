# 🏨 Grand Palace — Hotel POS MVP

Full-stack Hotel POS system: React + Node.js/Express + PostgreSQL.

---

## 📁 Project Structure

```
hotel-pos/
├── backend/                    Express.js API
│   ├── src/
│   │   ├── config/database.js  PostgreSQL connection pool
│   │   ├── controllers/        Business logic (auth, menu, orders, billing, rooms, reports)
│   │   ├── middleware/         JWT auth, RBAC, input validation
│   │   ├── routes/index.js     All API routes
│   │   └── utils/              Logger, helpers, DB seed
│   ├── .env.example
│   └── package.json
├── frontend/                   React 18 SPA
│   ├── src/
│   │   ├── App.jsx             Shell + routing
│   │   ├── index.jsx           Entry point
│   │   ├── context/            Auth + Toast context
│   │   ├── pages/
│   │   │   ├── admin/          Dashboard, Orders, Menu, Rooms, Reports, Staff, Login
│   │   │   └── customer/       QR menu + live order status
│   │   ├── components/shared/  Badge, Modal, Spinner, Field, Clock, etc.
│   │   ├── utils/api.js        Typed API client
│   │   └── styles/global.css   Design system (Luxury Dark gold theme)
│   └── package.json
└── database/schema.sql         Full PostgreSQL schema + seed data
```

---

## ⚡ Quick Start

### 1. PostgreSQL Setup

```sql
CREATE DATABASE hotel_pos;
-- Then run:
psql -d hotel_pos -f database/schema.sql
```

### 2. Backend

```bash
cd backend
cp .env.example .env          # edit DB credentials + JWT_SECRET
npm install
npm run db:seed               # creates 3 default accounts
npm run dev                   # → http://localhost:4000
```

### 3. Frontend

```bash
cd frontend
npm install
npm start                     # → http://localhost:3000
```

---

## 🔐 Default Accounts

| Role    | Email                 | Password     |
|---------|-----------------------|--------------|
| Admin   | admin@hotel.com       | Admin@123    |
| Manager | manager@hotel.com     | Manager@123  |
| Cashier | cashier@hotel.com     | Cashier@123  |

---

## 📱 Customer QR Menu

- **URL:** `http://your-domain/?mode=customer&table=T2`
- **Room service:** `?mode=customer&room=101`
- No login required — public access
- Live order status polling every 5 seconds

Generate QR codes pointing to these URLs and place on each table/room.

---

## 🌐 API Endpoints

### Auth
| Method | Path | Role |
|--------|------|------|
| POST | `/api/auth/login` | Public |
| GET  | `/api/auth/me` | Any |
| GET  | `/api/auth/users` | Admin/Manager |
| POST | `/api/auth/users` | Admin |
| PATCH | `/api/auth/users/:id/toggle` | Admin |

### Menu
| Method | Path | Role |
|--------|------|------|
| GET  | `/api/menu/public` | Public |
| GET  | `/api/menu/categories` | Any |
| POST | `/api/menu/categories` | Admin/Manager |
| GET  | `/api/menu/items` | Any |
| POST | `/api/menu/items` | Admin/Manager |
| PATCH | `/api/menu/items/:id` | Admin/Manager |
| PATCH | `/api/menu/items/:id/stock` | Admin/Manager |
| DELETE | `/api/menu/items/:id` | Admin/Manager |
| GET  | `/api/menu/low-stock` | Admin/Manager |

### Orders
| Method | Path | Role |
|--------|------|------|
| POST | `/api/orders/public` | Public (QR) |
| POST | `/api/orders` | Any authenticated |
| GET  | `/api/orders` | Admin/Manager/Cashier |
| GET  | `/api/orders/:id` | Any |
| GET  | `/api/orders/:id/public` | Public (QR status) |
| PATCH | `/api/orders/:id/status` | Admin/Manager |

### Billing
| Method | Path | Role |
|--------|------|------|
| POST | `/api/billing/orders/:id/payment` | Admin/Manager/Cashier |
| GET  | `/api/billing/orders/:id/invoice` | Any |
| GET  | `/api/billing/rooms/:id/ledger` | Admin/Manager/Cashier |
| POST | `/api/billing/rooms/:id/settle` | Admin/Manager/Cashier |

### Rooms & Tables
| Method | Path | Role |
|--------|------|------|
| GET  | `/api/rooms` | Any |
| GET  | `/api/rooms/dues` | Admin/Manager |
| PATCH | `/api/rooms/:id/checkin` | Admin/Manager |
| PATCH | `/api/rooms/:id/checkout` | Admin/Manager |
| PATCH | `/api/rooms/:id/status` | Admin/Manager |
| GET  | `/api/tables` | Any |
| PATCH | `/api/tables/:id/status` | Admin/Manager |

### Reports
| Method | Path | Role |
|--------|------|------|
| GET  | `/api/reports/daily` | Admin/Manager |
| GET  | `/api/reports/items` | Admin/Manager |
| GET  | `/api/reports/gst` | Admin/Manager |
| GET  | `/api/reports/payments` | Admin/Manager |
| GET  | `/api/reports/room-dues` | Admin/Manager |
| GET  | `/api/reports/inventory` | Admin/Manager |

---

## 🏗️ Business Logic

- **Stock deduction:** Automatic when order → `completed` OR when payment recorded
- **Room charge:** Sets `payment_status = room_charge`, accumulates on ledger
- **Room ledger settle:** Pays all pending charges, deducts stock, checks out room
- **Vacant room guard:** Cannot create room-service order for vacant room
- **Stock guard:** Cannot order items with `stock_quantity = 0`
- **Table auto-management:** Dine-in marks table `occupied`; payment/cancel frees it
- **GST:** Per-item calculation, CGST + SGST breakdown on invoice

---

## 🔒 Security

- Passwords: bcrypt (10 rounds)
- Authentication: JWT Bearer tokens (8h expiry)
- RBAC: Admin > Manager > Cashier
- SQL injection: Parameterized queries only (`pg` pool)
- Input validation: express-validator on all routes
- Rate limiting: 300 req/15min global, 20/15min on login
- Security headers: helmet.js
- CORS: Restricted to FRONTEND_ORIGIN only
- Body size limit: 100KB max

---

## 🚀 Production Checklist

- [ ] Set strong `JWT_SECRET` (64+ random hex chars)
- [ ] Set `FRONTEND_ORIGIN` to your domain
- [ ] Replace in-memory seed with proper migration tool
- [ ] Add HTTPS (nginx reverse proxy or cloud LB)
- [ ] Set `DB_SSL=true` for hosted PostgreSQL
- [ ] Set `NODE_ENV=production`
- [ ] Configure log file transports (Winston)
- [ ] Set up database backups



----------------env-backend---------------
# Database
DATABASE_URL=postgresql://postgres.mxakuakhllvruqzctoqi:postgres123p@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres

# JWT
JWT_SECRET=cf06d954f71dd45075828c4f7ffb6cd73007af39ba65d821d31e6f9e77e3234fb87894ac1ef9dfe27a23cf9f159dc6fa471d9692928523ea3a6f385ff0c13788
JWT_EXPIRES=8h

# Server
PORT=4000
NODE_ENV=development
FRONTEND_ORIGIN=http://localhost:3000

# ── WhatsApp Cloud API (Meta / Facebook) ──────────────────────
# Get from: https://developers.facebook.com → Your App → WhatsApp → API Setup
WA_PHONE_ID=         # e.g. 123456789012345
WA_ACCESS_TOKEN=     # System user permanent token
WA_VERIFY_TOKEN=     # Your chosen secret for webhook verification

# Rate limiting
AUTH_RATE_LIMIT_MAX=30
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX=3000

HOTEL_SLUG=hotel
HOTEL_NAME=Grand Palace Hotel

# ── Email (Gmail SMTP for PIN delivery) ───────────────────────
# Use a Gmail account with an App Password (2FA must be enabled)
# Get App Password: Google Account → Security → App passwords
SMTP_USER=netra.robotics@gmail.com
SMTP_PASS=ytrb hoar qpgx tkzn



-----------------------------frontend----------------------

REACT_APP_HOTEL_SLUG=netfillip-tech
NODE_ENV=devlopment