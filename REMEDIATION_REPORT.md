# AgriMap Remediation & Verification Report

**Status:** all automated checks pass. The repo is code-complete for the v2 dual-backend architecture; live third-party credentials (Mongo, Redis, Paystack, Sentinel Hub, Open Exchange Rates) are still required at deploy time. The original findings remain in `AUDIT_REPORT.md`.

## What changed

### Phase 1 — Django (auth + geospatial source of truth)
- `accounts/tokens.py` (new): `AgriRefreshToken` adds `user_id`, `email`, `role`, `cooperative_ids` claims; refresh rotation preserves them. HS256 signing with `SECRET_KEY` is unchanged.
- `accounts/views.py`: issues the custom token from register/login.
- `server_agri_map_django/settings/base.py`: documents the SimpleJWT 5.x token wiring.
- `server_agri_map_django/urls.py`: `/api/cooperatives/` and `/api/cooperatives/<pk>/` aliases (member routes remain under `/api/farmers/cooperatives/...`).
- `carbon/views.py`: server-side NDVI/EVI + area calculation persists `ndvi_based` `CarbonSequestration` rows; ownership checks and 404 envelope preserved.
- `satellite/services.py`: real Sentinel fetches store the catalog scene acquisition date.
- Tests added in `accounts/tests.py`, `farmers/tests.py`, `carbon/tests.py`, `satellite/tests.py`.

### Phase 2 — Node.js (finance only)
- `app.js` is now the only entry point (`package.json`, Docker, `run.sh`, Render all use it); `server.js` archived as `server.js.mock`.
- `/health` reflects real `mongoose.connection.readyState` (200 connected / 503 degraded).
- `src/middleware/auth.js` verifies Django HS256 JWTs with `JWT_SECRET` and maps claims to `req.user`; local password auth and Mongo `User` lookups removed.
- New services: `src/services/fxService.js` (Open Exchange Rates, 12h Redis/memory cache, 130 KES fallback), `src/services/paystackService.js` (KES charges, M-PESA recipients/transfers, HMAC-SHA512), plus `walletService.js`, `auditService.js`, `utils/money.js`.
- Finance routes restored: wallet, carbon credits (tokenize/sell), loans, payments (deposit/repay/disburse), idempotent Paystack webhook. New `AuditLog` model with unique `eventKey`.
- Real test suite in `tests/` using `node:test`, no new runtime dependencies.

### Phase 3 — Frontend (auth + finance wiring)
- `src/services/api.js`: one Django client and one Node client with bearer headers, one-shot 401 refresh, trailing slashes, unwrap helpers, and all missing exports (`authAPI`, `aiAPI`, `subscriptionAPI`, finance APIs). `djangoApi.js`/`nodeApi.js` are thin compatibility shims.
- `src/contexts/AuthContext.jsx` and `src/components/auth/ProtectedRoute.jsx` activated; Django-only login/register/logout/reset. `UserContext` callbacks memoized to prevent a hydration loop.
- `src/App.jsx`: login/register/forgot routes, protected dashboard/farm/AI/finance/wallet/settings routes. Navbar logout now clears the Django session.
- `src/pages/auth/Register.jsx` (new); non-functional social login removed from `Login.jsx`.
- Finance pages connected to real Node/Django APIs; Paystack redirect and `?payment=success` refresh in `WalletDashboard.jsx`; M-PESA phone/amount form in `LoanDashboard.jsx`.
- Crashes fixed: `HeatmapView`/`FieldDetail` now use the corrected `nutrientHeatmap()` data; `AdminDashboard` uses `authAPI.users()` instead of an undefined `token`; broken navigation links and `i18n.js` syntax error fixed. Demo fixtures completed in `demoData.js`.

### Phase 4 — DevOps
- `docker-compose.yml`: Django `8000`, Node `5000`, client `4173:80`, plus Mongo and Redis services; shared local secret.
- `Dockerfile.node` exposes `5000`; `Dockerfile.client` no longer masks build failure; `Dockerfile.django` install failure no longer masked; `.dockerignore` no longer excludes `*.joblib`; `startup.sh`/`run.sh` use port `8000`/`app.js`.
- `render.yaml`: both services use the same secret, `REDIS_URL` added to Django, CORS whitelists the client URLs, Node uses `PORT=5000`, and a static client service with SPA rewrites added.
- `.github/workflows/ci.yml`: all `continue-on-error` and `|| echo` masks removed; real lint/build/tests and Docker builds.
- `.env.example` files and `doc.md` aligned to ports `8000`/`5000` and the Render service names.

## Verification results

| Check | Command | Result |
|---|---|---|
| Django system check | `python manage.py check` | 0 issues |
| Django migrations | `python manage.py makemigrations --check --dry-run` | No changes detected |
| Django production settings | `REDIS_URL=redis://localhost:6379/0 SECRET_KEY=test DEBUG=False python manage.py check --settings=server_agri_map_django.settings.production` | 0 issues |
| Django tests | `python manage.py test` | **142 passed** / OK (170.9s) |
| Django smoke tests | `python manage.py test smoke_tests` | **72 passed** / OK (154.7s) |
| Node tests | `npm test` | **22 passed**, 0 failed (1.2s) |
| Frontend lint | `npm run lint` | 0 errors, 6 unused-variable warnings |
| Frontend build | `npm run build` | Built in 1.77s; one chunk-size warning (967 kB / 301 kB gzip) |
| Browser routes | Playwright against `vite preview` | Public routes render; protected routes redirect to `/login`; with mocked auth/API, `/heatmap`, `/wallet`, `/dashboard`, `/finance/loans`, `/finance/carbon`, `/finance/tokenization` all render; 0 console errors |
| Diff whitespace | `git diff --check` | clean |

`pytest` is not a project test runner: the Django venv has no `pytest` installed, and system `python3 -m pytest -q` collects no tests. `manage.py test` is the authoritative suite.

## Exact Render environment variables

**`agrimap-django-api`** (set these in the Render dashboard):
- `SECRET_KEY` — generate a strong value; **copy the exact same value into the Node service's `JWT_SECRET`**
- `DATABASE_URL` — from `agrimap-postgres` (Blueprint supplies it)
- `REDIS_URL` — Redis connection string (required when `DEBUG=False`)
- `DEBUG=False`
- `ALLOWED_HOSTS=agrimap-django-api.onrender.com`
- `CORS_ALLOWED_ORIGINS=https://agrimap-client.onrender.com,https://agri-map-one.vercel.app`
- `PYTHON_VERSION=3.11.0`, `DJANGO_SETTINGS_MODULE=server_agri_map_django.settings.production`
- `JWT_ACCESS_MINUTES=60`, `JWT_REFRESH_DAYS=7`
- `SENTINEL_CLIENT_ID`, `SENTINEL_CLIENT_SECRET` (sync: false)

**`agrimap-node-api`**:
- `JWT_SECRET` — **must equal Django `SECRET_KEY`**
- `MONGODB_URI`, `REDIS_URL`, `PAYSTACK_SECRET_KEY`, `OPEN_EXCHANGE_RATES_APP_ID` (sync: false)
- `PORT=5000`, `NODE_ENV=production`
- `DJANGO_API_URL=https://agrimap-django-api.onrender.com/api`
- `CARBON_PRICE_PER_TON_USD=50`, `FALLBACK_USD_TO_KES_RATE=130.00`
- `WEBHOOK_BASE_URL=https://agrimap-node-api.onrender.com/api/webhooks`
- `CORS_ORIGIN=https://agrimap-client.onrender.com,https://agri-map-one.vercel.app`
- `LOG_LEVEL=info`

**`agrimap-client`** (build-time):
- `VITE_DJANGO_API_URL=https://agrimap-django-api.onrender.com/api`
- `VITE_NODE_API_URL=https://agrimap-node-api.onrender.com/api`
- `VITE_PAYSTACK_PUBLIC_KEY` (sync: false)

Set the Paystack webhook URL to `https://agrimap-node-api.onrender.com/api/webhooks/paystack`.

## Known limits / risks
- No live Mongo, Redis, Django, Sentinel Hub, Paystack, or Open Exchange Rates calls were made; all external integrations were tested with mocks.
- Carbon tons use the specified NDVI/EVI proxy formula, not an agronomic model; scene date falls back to today if the catalog omits one.
- Webhook idempotency depends on the unique `AuditLog.eventKey` index in Mongo; do not drop it.
- The frontend bundle is ~967 kB (301 kB gzip); code-splitting would help but is not required for correctness.
- SimpleJWT 5.5.1 removed `TOKEN_CLASS`, so claims are attached by `accounts.tokens.AgriRefreshToken` in the auth views; refreshed tokens were explicitly tested.
