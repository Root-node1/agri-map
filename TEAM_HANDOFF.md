# AgriMap Team Handoff — v2

This is the working state after the dual-backend remediation. `README.md` is the quick start; this file is the owner's checklist. Original findings are in `AUDIT_REPORT.md`; verification evidence is in `REMEDIATION_REPORT.md`.

## 1. Architecture & auth summary

| Service | Directory | Port | Owns |
|---|---|---|---|
| React client | `client-agri-map/` | `3000` dev / `4173` Docker | UI and routing |
| Django API | `server-agri-map-django/` | `8000` | Auth, farmers/cooperatives, fields, satellite, analysis, carbon |
| Node API | `node-agri-map-server/` | `5000` | Wallet, loans, carbon credits, Paystack/M-PESA payments |
| Postgres + PostGIS | `docker-compose.yml` | `5432` | Django data |
| MongoDB | `docker-compose.yml` | `27017` | Finance data |
| Redis | `docker-compose.yml` | `6379` | Django production cache + 12h FX cache |

**Django is the only JWT issuer.** `/api/auth/register/`, `/api/auth/login/`, `/api/auth/refresh/` and `/api/auth/logout/` live in Django. Access tokens are HS256-signed with `SECRET_KEY` and contain `user_id`, `email`, `role`, `cooperative_ids`. `accounts/tokens.py` attaches those claims; `accounts/views.py` issues the token.

**Node only validates.** `src/middleware/auth.js` verifies the bearer token with `JWT_SECRET` and sets `req.user = { id: decoded.user_id, email, role, cooperative_ids }`. There is no password hash or Mongo `User` collection in Node. `JWT_SECRET` must be the *exact same string* as Django's `SECRET_KEY`.

**Frontend uses two axios clients** from `client-agri-map/src/services/api.js`: `VITE_DJANGO_API_URL` for auth/geo, `VITE_NODE_API_URL` for finance. Both attach the bearer token; a 401 triggers one refresh and replay. Django paths require trailing slashes; Node paths do not.

**Money flow.** Carbon credits are tokenized from Django's `GET /api/carbon/<field_id>/` value using `carbon_tons × CARBON_PRICE_PER_TON_USD × USD→KES`. The FX rate comes from Open Exchange Rates, cached 12h in Redis/memory, falling back to `FALLBACK_USD_TO_KES_RATE=130.00`. Deposits/repayments are KES Paystack charges; disbursements are M-PESA transfers (`0712345678` → `+254712345678`). Webhooks are HMAC-SHA512 verified and idempotent through the unique `AuditLog.eventKey` index.

## 2. Local setup & ports

```bash
cd /home/winst/agri-map
cp client-agri-map/.env.example client-agri-map/.env
cp server-agri-map-django/.env.example server-agri-map-django/.env
cp node-agri-map-server/.env.example node-agri-map-server/.env
# Make JWT_SECRET (Node .env) == SECRET_KEY (Django .env).
docker compose up --build
```

Docker URLs: client `http://localhost:4173`, Django `http://localhost:8000/api`, Node `http://localhost:5000/health`, Postgres `5432`, MongoDB `27017`, Redis `6379`.

Without Docker, run Vite on `3000`, Django with `python manage.py runserver` on `8000`, and Node with `npm run dev` on `5000`.

Checks (all must be green before a PR):

```bash
cd server-agri-map-django
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test                      # 142 tests

cd ../../node-agri-map-server
npm test                                   # 22 tests, node:test

cd ../client-agri-map
npm run lint                               # 0 errors
npm run build                              # must succeed
npx playwright install chromium             # once per machine
npm run test:e2e                           # 3 Playwright smoke tests
```

The E2E suite is `client-agri-map/e2e/smoke.spec.js`; it checks public routes, anonymous redirects from protected routes, and authenticated dashboard/wallet/finance pages with mocked APIs and zero console errors. `playwright.config.js` starts `vite preview` on `4173` automatically. Local `.env` files, SQLite databases, `playwright-report/` and `test-results/` are gitignored.

## 3. Role-based backlog

### ML / Geospatial engineers

- Replace the NDVI/EVI proxy formula in `server-agri-map-django/carbon/views.py` (`max(mean, 0) × area_ha × 10 × 0.47`, confidence `0.5 + 0.05n`) with a trained regional crop/biomass model. Keep the response shape used by Node tokenization (`carbon_tons`) and preserve the ownership check.
- Replace the stubbed Sentinel-2 bands in `server-agri-map-django/satellite/services.py` with live Sentinel Hub requests. Real fetches already store the catalog scene acquisition date; keep that behaviour and the `date.today()` fallback only for catalogs without a date.
- Add validation/calibration against measured biomass for Kenyan smallholder plots; record methodology in the `CarbonSequestration` row so the UI can show provenance.

### Backend developers

- Run Paystack Kenya end-to-end in sandbox, then promote keys: card charge (`charge.success`), M-PESA transfer (`transfer.success` / `transfer.failed`), duplicate-event replay, and wallet balance reconciliation. Verify the webhook signature flow with the real secret.
- Provision MongoDB Atlas and set `MONGODB_URI`; confirm the unique `AuditLog.eventKey` index exists (webhook idempotency depends on it).
- Provision Upstash or Render Redis and set `REDIS_URL` on both APIs. Django requires it when `DEBUG=False`; Node uses it to share the 12h FX cache across instances.
- Set `OPEN_EXCHANGE_RATES_APP_ID`; confirm the fallback path reports `130.00` only when the provider is unavailable.

### Frontend developers

- Code-split the ~965 kB Vite bundle with `React.lazy()` + `Suspense`, starting with the finance pages, chart-heavy AI pages and Leaflet map. Re-run `npm run build` and `npm run test:e2e` after each split.
- Do end-to-end QA on Vercel at `https://agri-map-one.vercel.app` and `https://agri-map-jade.vercel.app`: login/register, 401 refresh, deposit → Paystack → `/wallet?payment=success` refresh, M-PESA disbursement, tokenization, carbon sale, and deep-link reloads (covered by `vercel.json` rewrites).
- Any new Vercel domain must be added to `CORS_ALLOWED_ORIGINS` (Django) and `CORS_ORIGIN` (Node) before QA.

## 4. Deployment checklist

### Render (Blueprint `render.yaml`)

Create the Postgres database and a Redis instance, then deploy the Blueprint. Set `DEBUG=False`; `REDIS_URL` is mandatory for Django production settings.

**`agrimap-django-api`**

| Variable | Value |
|---|---|
| `SECRET_KEY` | Strong random value — **copy identically to Node `JWT_SECRET`** |
| `DATABASE_URL` | From `agrimap-postgres` (Blueprint injects it) |
| `REDIS_URL` | Render/Upstash Redis connection string |
| `DEBUG` | `False` |
| `ALLOWED_HOSTS` | `agrimap-django-api.onrender.com` |
| `CORS_ALLOWED_ORIGINS` | `https://agrimap-client.onrender.com,https://agri-map-one.vercel.app,https://agri-map-jade.vercel.app` |
| `PYTHON_VERSION` | `3.11.0` |
| `DJANGO_SETTINGS_MODULE` | `server_agri_map_django.settings.production` |
| `JWT_ACCESS_MINUTES` / `JWT_REFRESH_DAYS` | `60` / `7` |
| `SENTINEL_CLIENT_ID`, `SENTINEL_CLIENT_SECRET` | Live Sentinel Hub credentials |

**`agrimap-node-api`**

| Variable | Value |
|---|---|
| `JWT_SECRET` | **Exactly Django's `SECRET_KEY`** |
| `MONGODB_URI` | MongoDB Atlas connection string |
| `REDIS_URL` | Same Redis instance as Django (or a separate DB index) |
| `PORT` / `NODE_ENV` | `5000` / `production` |
| `DJANGO_API_URL` | `https://agrimap-django-api.onrender.com/api` |
| `CARBON_PRICE_PER_TON_USD` | `50` |
| `OPEN_EXCHANGE_RATES_APP_ID` | Open Exchange Rates app id |
| `FALLBACK_USD_TO_KES_RATE` | `130.00` |
| `PAYSTACK_SECRET_KEY` | Paystack Kenya secret key |
| `WEBHOOK_BASE_URL` | `https://agrimap-node-api.onrender.com/api/webhooks` |
| `CORS_ORIGIN` | `https://agrimap-client.onrender.com,https://agri-map-one.vercel.app,https://agri-map-jade.vercel.app` |
| `LOG_LEVEL` | `info` |

**`agrimap-client`** (build-time): `VITE_DJANGO_API_URL=https://agrimap-django-api.onrender.com/api`, `VITE_NODE_API_URL=https://agrimap-node-api.onrender.com/api`, `VITE_PAYSTACK_PUBLIC_KEY=<public key>`.

### Vercel

Root directory `client-agri-map`, preset Vite, build `npm run build`, output `dist`, with the three `VITE_*` variables above. `vercel.json` supplies the SPA rewrite.

### Paystack

Register the webhook in the Paystack dashboard (Settings → Webhooks):

```
https://agrimap-node-api.onrender.com/api/webhooks/paystack
```

Subscribe to `charge.success`, `transfer.success`, `transfer.failed`. Events are signed with `PAYSTACK_SECRET_KEY`; the Node route verifies HMAC-SHA512 over the raw body. Set the Paystack callback to `https://<client-domain>/wallet?payment=success`.

### Post-deploy smoke

1. `GET https://agrimap-django-api.onrender.com/api/health/` → 200.
2. `GET https://agrimap-node-api.onrender.com/health` → 200 with `mongodb: "connected"`.
3. Register/login on the deployed client, then call `GET /api/wallet` with the access token → `{success:true,data:{...}}`.
4. Trigger a sandbox deposit and confirm the wallet balance changes and a duplicate webhook event does not double-credit.
5. Check browser console on both Vercel domains for CORS or chunk-loading errors.
