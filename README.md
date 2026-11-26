# AgriMap

AI-powered agricultural mapping and soil intelligence platform that turns free Sentinel-2 satellite imagery into crop detection, NDVI/EVI vegetation health, soil proxies and carbon estimates — then converts those insights into green financing for smallholder farmers and cooperatives.

## v2 architecture

AgriMap is a dual-backend monorepo. Django owns identity and all geospatial/AI computation; Node owns money.

| Service | Stack | Local port | Responsibility |
|---|---|---|---|
| `client-agri-map` | React + Vite | `3000` dev, `4173` in Docker | UI, maps, dashboard, finance pages |
| `server-agri-map-django` | Django + DRF + PostGIS | `8000` | **Sole JWT issuer**; auth, farmers/cooperatives, fields, satellite, analysis, carbon |
| `node-agri-map-server` | Node.js + Express | `5000` | Finance only: wallet, loans, carbon credits, Paystack payments/M-PESA |
| PostgreSQL (PostGIS) | `postgis/postgis` | `5432` | Django data |
| MongoDB | `mongo:7` | `27017` | Node finance data |
| Redis | `redis:7-alpine` | `6379` | Django production cache; Node USD→KES rate cache |

### Authentication — one source of truth

- Log in / register / refresh / log out **only against Django**: `/api/auth/{register,login,refresh,logout,me}/`.
- Django access tokens are HS256-signed with `SECRET_KEY` and carry `user_id`, `email`, `role` and `cooperative_ids`.
- Node verifies the same token with `JWT_SECRET` (must be **exactly** Django's `SECRET_KEY`) and populates `req.user`. There is no local password store in Node.
- The frontend keeps one Django client (`VITE_DJANGO_API_URL`) and one Node client (`VITE_NODE_API_URL`), attaches the bearer token, and retries once after a 401 refresh. `VITE_API_URL` is a legacy alias for older pages and points at Django.
- All Django endpoints end in `/`; Node finance endpoints do not.

### Finance — Paystack Kenya + Open Exchange Rates

- Deposits and repayments create Paystack charges in **KES** (api amounts are shillings, Paystack amounts are kobo). Successful charges credit the wallet via the webhook.
- Loan disbursements use Paystack M-PESA transfers; Kenyan numbers such as `0712345678` are normalized to `+254712345678`.
- `POST /api/webhooks/paystack` verifies `x-paystack-signature` with HMAC-SHA512 and is idempotent per event key. Handle `charge.success`, `transfer.success` and `transfer.failed`.
- USD→KES comes from Open Exchange Rates (`OPEN_EXCHANGE_RATES_APP_ID`), cached 12 hours in Redis/memory. Without an app id or on failure it uses `FALLBACK_USD_TO_KES_RATE=130.00`. Carbon value = `carbon_tons × CARBON_PRICE_PER_TON_USD × usdToKes`.

## Local development

Copy the example env files first (all `.env` files are gitignored):

```bash
cp client-agri-map/.env.example client-agri-map/.env
cp server-agri-map-django/.env.example server-agri-map-django/.env
cp node-agri-map-server/.env.example node-agri-map-server/.env
# Keep SECRET_KEY (Django .env) and JWT_SECRET (Node .env) identical for local JWT verification.
```

### Docker Compose (recommended)

```bash
docker compose up --build
```

| URL | Service |
|---|---|
| http://localhost:4173 | React client |
| http://localhost:8000/api | Django API (`/api/health/`) |
| http://localhost:5000/health | Node finance API |
| http://localhost:5432 | PostGIS |
| http://localhost:27017 | MongoDB |
| http://localhost:6379 | Redis |

### Individual services

```bash
cd client-agri-map && npm ci && npm run dev        # http://localhost:3000
cd server-agri-map-django && python -m pip install -r requirements.txt \
  && python manage.py migrate && python manage.py runserver   # http://localhost:8000
cd node-agri-map-server && npm ci --legacy-peer-deps && npm run dev  # http://localhost:5000
```

### Checks

```bash
cd server-agri-map-django && python manage.py check && python manage.py test
cd node-agri-map-server && npm test
cd client-agri-map && npm run lint && npm run build && npm run test:e2e
```

`npm run test:e2e` builds the client, starts `vite preview` on port 4173 and runs the Playwright smoke suite in `e2e/smoke.spec.js` (public routes, anonymous redirect, authenticated pages with mocked APIs). Install browsers once with `npx playwright install chromium`.

## Deployment

### Render

Deploy the repo with the `render.yaml` Blueprint. It creates `agrimap-django-api` (Python, port 8000), `agrimap-node-api` (Node, `PORT=5000`), `agrimap-client` (static) and a Postgres database. Add a Render/Upstash Redis instance and set `REDIS_URL` on both APIs.

Set the secret values in the Render dashboard (no secrets in the repo):

| Service | Variables |
|---|---|
| `agrimap-django-api` | `SECRET_KEY`, `DATABASE_URL` (from Blueprint), `REDIS_URL`, `SENTINEL_CLIENT_ID`, `SENTINEL_CLIENT_SECRET` |
| `agrimap-node-api` | `JWT_SECRET` (**identical to Django `SECRET_KEY`**), `MONGODB_URI`, `REDIS_URL`, `PAYSTACK_SECRET_KEY`, `OPEN_EXCHANGE_RATES_APP_ID` |
| `agrimap-client` | `VITE_PAYSTACK_PUBLIC_KEY` |

Non-secret values (`DEBUG=False`, `ALLOWED_HOSTS`, CORS origins, API URLs, carbon price, FX fallback, webhook base URL) are already in `render.yaml`. See `TEAM_HANDOFF.md` for the full variable-by-variable checklist.

In Paystack, enable Kenya (card + M-PESA) and register this webhook URL:

```
https://agrimap-node-api.onrender.com/api/webhooks/paystack
```

### Vercel

Import the repo with root directory `client-agri-map`, framework preset **Vite**, build command `npm run build`, output directory `dist`. Set these build-time environment variables:

```
VITE_DJANGO_API_URL=https://agrimap-django-api.onrender.com/api
VITE_NODE_API_URL=https://agrimap-node-api.onrender.com/api
VITE_PAYSTACK_PUBLIC_KEY=<Paystack public key>
```

`client-agri-map/vercel.json` rewrites deep links to `/index.html` so client-side routes work on both `agri-map-one.vercel.app` and `agri-map-jade.vercel.app`. Both origins are whitelisted in the Render CORS settings; add any new Vercel preview domain to `CORS_ALLOWED_ORIGINS` (Django) and `CORS_ORIGIN` (Node) before QA.

## CI

`.github/workflows/ci.yml` runs on push/PR: frontend lint + build + Playwright smoke suite, Node tests, Django check/migrations/tests, then Docker builds for all three services. No `continue-on-error` or `|| echo` masking remains.

## Documentation

- `doc.md` — v2 endpoint contract
- `AUDIT_REPORT.md` — original findings and score
- `REMEDIATION_REPORT.md` — remediation details and verification results
- `TEAM_HANDOFF.md` — role-based backlog and deployment checklist
