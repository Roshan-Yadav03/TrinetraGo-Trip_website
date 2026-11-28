# TrinetraGo backend

Express API and SQLite database for the Frontend app. SQLite is powered by WebAssembly, so no native C++ build tools are needed.

## Setup

```powershell
Copy-Item .env.example .env
npm install
npm run dev
```

The API runs on `http://localhost:4000`. On first start it creates `data/trinetra.sqlite` and its tables automatically. The frontend proxies `/api/backend/*` to this API; restart Next.js after changing `BACKEND_URL`.

## Routes

- `GET /api/health` checks the API and database connection.
- `POST /api/auth/signup` creates an account with a scrypt-hashed password and starts an HTTP-only session.
- `POST /api/auth/login`, `GET /api/auth/me`, and `POST /api/auth/logout` manage user sessions.
- `GET /api/bookings` returns booking summaries; `GET /api/bookings/:id` reads a booking by ID.
- `GET /api/bookings/mine` returns the signed-in user's bookings (requires an auth session).
- `POST /api/bookings` creates a booking. Send `{ "type": "hotel|flight|train|cab", "details": {}, "customerEmail": "", "customerMobile": "" }`.
- `PATCH /api/bookings/:id/status` updates a booking status.
- `POST /api/payments/razorpay/orders` creates a Razorpay order.
- `POST /api/payments/razorpay/verify` verifies the Razorpay signature.

Add your Razorpay test keys to `Backend/.env` to enable checkout. Never put the secret key in a `NEXT_PUBLIC_` variable.
