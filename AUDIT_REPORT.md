# AgriMap Repository — Technical Audit & Test Report

**Audit date:** 2026-11-26  
**Scope:** `/home/winst/agri-map` — Frontend (`client-agri-map`), Django geospatial/AI backend (`server-agri-map-django`), Node.js finance backend (`node-agri-map-server`), deployment/CI configuration.  
**Baseline spec:** `doc.md` — AgriMap API v2, cross-checked with `AgriMap-Postman.json`, `AgriMap-Complete-API-Collection.json`, `README.md`, `server-agri-map-django/README.md`, `render.yaml`, `.github/workflows/ci.yml`.  
**Method:** static inspection + execution of the repository's own check/test/build commands. **No tracked source file was modified.** Dependencies were installed into ignored directories and a temporary Python venv/SQLite DB outside the repository (`/tmp/opencode/`).

---

## 1. Executive Summary & Deployment Readiness Score

### Deployment Readiness Score: **18 / 100 — DO NOT DEPLOY**

| Area | Score | Rationale |
|---|---:|---|
| Django geospatial/AI | 62/100 | Solid auth, field/farmer/co-op CRUD, ownership checks, throttles, 207 passing tests. Core scientific promises (real carbon calculation, soil classifier, cloud masking, boundary/degradation detection) are stubs or read-only DB lookups. |
| Node finance backend | 12/100 | The process started by `npm start` / Render / Docker is a mock (`server.js`) with only `/`, `/health`, `/api`, and fake register/login. **Every documented finance endpoint returns 404.** No DB connection is ever opened. |
| Frontend | 28/100 | Production build succeeds, but auth context is entirely commented out, protected routes are passthrough, multiple finance pages import non-existent exports, two routed pages crash, and there are no real tests. |
| DevOps / CI / deployment | 20/100 | CI masks every failure with `continue-on-error` / `|| echo`, Render is missing a mandatory production env var, health checks lie, Docker port mapping is wrong, and three incompatible sets of base URLs are documented. |

### What works right now

- Django starts cleanly: `manage.py check` passes, migrations are complete (`makemigrations --check` = no changes), and **135 app tests + 72 smoke tests pass**.
- Django implements JWT registration/login/refresh/logout, per-user field ownership and cooperative sharing, rate limiting, idempotency middleware, audit logging, request IDs, per-user GET caching, OpenAPI schema and Swagger UI.
- Django's crop recommendation and crop-area classifiers load real bundled RandomForest assets locally; NDVI/EVI computation from stored bands works.
- The React production build succeeds (`572 modules transformed`, ~223 kB gzip JS).
- The Node process starts and answers `/health` with HTTP 200 — but the response hardcodes `mongodb: "✅ Connected"`, so this is a false positive.

### Blockers preventing production deployment

1. **Node.js runs the wrong application.** `package.json:7` → `node server.js`; the full Express app in `app.js` is never started by npm, Docker, `run.sh`, or Render. Runtime probes confirm `/api/loans`, `/api/carbon-credits`, `/api/wallet`, `/api/payments`, `/api/subscriptions/*` all return **404**.
2. **No finance functionality exists at runtime.** Even if `app.js` were started, the loan/carbon-credit/wallet/payment routers are one-line stubs (`{message: "Loans route"}`), and `Loan`/`Payment`/`Transaction`/`CarbonCredit` models are never imported. There is no audit-log collection and no wallet transaction logic.
3. **JWT interoperability is broken.** Django signs with `SECRET_KEY` and emits `user_id`/`token_type` claims; Node verifies with a separate `JWT_SECRET` and reads `decoded.id` then looks up a Mongo user. Render generates Django's `SECRET_KEY` and leaves Node's `JWT_SECRET` un-synced. Spec claim "Django issues, Node validates" is not implemented.
4. **The Node → Django carbon call does not exist.** `src/services/djangoService.js` is never imported, calls `/analysis/vegetation/<cooperativeId>` (parameter mismatch), sends `Bearer <DJANGO_API_KEY>` (no Django API-key auth exists), and has no retry/cold-start handling.
5. **Production Django cannot boot with the checked-in Render config.** `render.yaml` has no `REDIS_URL`; `settings/base.py:125-127` raises `ImproperlyConfigured: Refusing LocMemCache with DEBUG=False: set REDIS_URL.` Verified by running `manage.py check --settings=...production` → exit 1.
6. **Frontend auth and finance flows are non-functional.** `AuthContext.jsx` is 100% commented out, `ProtectedRoute` is a passthrough and never used, `api.js` attaches no bearer token, and several routed/unrouted pages call exports that do not exist. `/heatmap` and the admin dashboard throw at runtime.
7. **CI cannot catch any of the above.** All four GitHub Actions jobs use `continue-on-error: true`; lint/build/test steps are suffixed with `|| echo "..."`; there is no ESLint config, so lint always fails locally, and CI ignores it.
8. **Core AI promises are not backed by pipelines.** Satellite fetch falls back to fixed stub bands without credentials; "process" only computes NDVI/EVI from stored means (no cloud masking, band extraction or async job); soil composition, boundaries, degradation and carbon are read-only DB lookups or fixed estimates; carbon values are client-supplied.

### Documentation quality

`server-agri-map-django/README.md` is materially stale: it claims `AllowAny` auth, no auth routes, a shared `open-access` writer, no ownership filtering, no-op cooperative admin checks, and different ML confidences. The current code implements `IsAuthenticated` + JWT, eight auth routes, ownership filtering, role checks, and different fallback confidences. Treat the README as historical, not authoritative. `doc.md` also uses paths without trailing slashes and dev ports 8000/5000 that disagree with the actual 8002/3001 used by `docker-compose.yml` and `.env.example`.

---

## 2. Endpoint & Feature Matrix

Legend: **Implemented** = working route with real logic/persistence · **Stubbed/Mocked** = route exists but returns fixed/mock data or no real computation · **Broken** = route exists but fails at runtime (missing import, wrong entry point, etc.) · **Missing** = no route.

### 2.1 Django backend (`server-agri-map-django`)

Root URL config: `server_agri_map_django/urls.py:7-20`. All DRF paths carry a trailing slash; `doc.md` omits it (slashless POSTs are not reliably redirected).

| Spec v2 endpoint (doc.md) | Actual route / view | Status | Notes & evidence |
|---|---|---|---|
| `POST /farmers/register` | `POST /api/farmers/register/` → `farmers/views.py:15-29` | **Implemented** | Requires auth; creates profile for `request.user` (not open access). |
| `GET /farmers/me` | `GET /api/farmers/me/` → `farmers/views.py:32-37` | **Implemented** | `get_or_create`; PUT/PATCH also supported. |
| `POST /cooperatives` | `POST /api/farmers/cooperatives/` → `farmers/views.py:40-49` | **Implemented (path mismatch)** | No top-level `/api/cooperatives/` exists. |
| `GET /cooperatives/:id` | `GET /api/farmers/cooperatives/<pk>/` → `farmers/views.py:52-54` | **Implemented (path mismatch)** | Returns computed `member_count`. |
| `POST /fields` | `POST /api/fields/` → `fields/views.py:46-60` | **Implemented** | Validates dict/type/coordinate count; centroid is bounding-box midpoint; `area_ha` caller-supplied. |
| `GET /fields` | `GET /api/fields/` → `fields/views.py:53-57` | **Implemented** | `?bbox=w,s,e,n` filter (`fields/views.py:28-43`), paginated 50, owner/shared filtering (`:14-25`). |
| `GET /fields/:id` | `GET /api/fields/<pk>/` → `fields/views.py:63-67` | **Implemented** | 404 for non-owned/non-shared fields. |
| `POST /satellite/fetch` | `POST /api/satellite/fetch/` → `satellite/views.py:67-106`; `satellite/services.py:70-166` | **Stubbed/Mocked** | Real Sentinel Hub L2A path exists but is only used when credentials are set; otherwise fixed bands (`B02=.15, B03=.22, B04=.31, B08=.68`), fake source URL, `source: "stub"`. Any runtime error also falls back to stub. Returned `date` is `date.today()`, not scene acquisition date (`:150`). |
| `POST /satellite/process` | `POST /api/satellite/process/` → `satellite/views.py:116-137`; `satellite/services.py:169-211` | **Stubbed/Mocked** | Computes NDVI/EVI from stored mean bands only. **No cloud masking, no band extraction, no feature engineering, no Celery/async**; job is created directly as `status="completed"`. |
| `GET /analysis/vegetation/:field_id` | `GET /api/analysis/vegetation/<id>/` → `analysis/views.py:40-72` | **Implemented** | DB read of newest NDVI/EVI; empty list valid. |
| `GET /analysis/crop-type/:field_id` | `GET`/`POST /api/analysis/crop-type/<id>/` → `analysis/views.py:112-120`; `ml/services.py:118-174` | **Implemented (real model with stub fallback)** | Loads RandomForest when joblib assets are valid; otherwise saved prediction or `apple`/0.45. |
| `GET /analysis/boundaries/:field_id` | `GET /api/analysis/boundaries/<id>/` → `analysis/views.py:217-231` | **Stubbed/Mocked** | Read-only DB lookup of `BoundaryDetection`; no detection algorithm anywhere. |
| `GET /analysis/soil/:field_id` | `GET /api/analysis/soil/<id>/` → **same `SoilCompositionView`** (`analysis/urls.py:9`) | **Broken contract** | Returns ML soil-type prediction (`prediction`/`confidence`/`reliability_level`), **not** the documented `{nitrogen_proxy, moisture_index, degradation_risk}`. That payload lives at `/api/soil/<field_id>/`. Soil model is always a stub (`Loamy`, 0.35; `ml/services.py:216-221`). |
| `GET /analysis/trends/:field_id` | `GET /api/analysis/trends/<id>/` → `analysis/views.py:240-259` | **Implemented (fragile)** | `trend = declining` iff last NDVI < first NDVI; no curve fitting. Null NDVI can cause 500 (`:250`). |
| `GET /analysis/degradation/:field_id` | `GET /api/analysis/degradation/<id>/` → `analysis/views.py:268-283` | **Stubbed/Mocked** | Read-only DB lookup; no degradation detection pipeline. |
| `GET /carbon/:field_id` | `GET /api/carbon/<field_id>/` → `carbon/views.py:66-87` | **Stubbed/Mocked** | Returns newest row; **no calculation**. Values are supplied by the client via `POST /api/carbon/<id>/create/` (`:96-124`). Stats endpoint hardcodes `sold: 0` (`:33`). |
| `GET /reports/field/:field_id` | `GET /api/reports/field/<id>/` → `reports/views.py:22-59` | **Implemented (partial contract)** | Aggregates saved rows or returns null sections; no generation endpoint and no `risk insights` section. |
| `GET /health` | `GET /api/health/` → `server_agri_map_django/views.py:10-29` | **Implemented** | `status=ok|degraded`, DB connectivity check, `version: "1.0.0"` (spec says v2). Also `/api/ready/`. |
| Auth (extra, spec-implied) | `/api/auth/register|login|refresh|logout|me|users|forgot-password|reset-password/` → `accounts/urls.py:5-13` | **Implemented** | SimpleJWT pair + blacklist. `accounts/views.py:54-67,70-93`. Password-reset token echoed in response when `DEBUG=True` (`:167-168`). |
| Postman extras | `/api/fields/geojson/`, `/api/satellite/images|jobs`, `/api/carbon/<id>/create/`, `/api/soil/<id>/`, `/api/analysis/crop-area|soil-composition/`, `/api/schema/`, `/api/docs/` | **Implemented** | Present in both Postman collections and code. |

**Security posture (Django):** `IsAuthenticated` + `JWTAuthentication` + `SessionAuthentication` (`settings/base.py:142-149`); throttles anon 100/h, user 1000/h, satellite 30/h, ML 60/h, auth 20/h (`:157-168`); CORS allowlist (`:103-107`; Render overrides to only the Vercel origin at `render.yaml:62-63`); 2 MB body / 1000 fields / 5000 points limits (`:133-139`). GeoJSON validator (`fields/models.py:19-30`) does **not** check coordinate numeric types, lon/lat ranges, ring closure, nesting, or `GeometryCollection.geometries` — and rejects a valid standard `GeometryCollection` because it lacks `coordinates`. `idempotency.py:22-23,50` keys on user+path+header only (not body) and caches 200s, so replaying a key with a different body returns the first result — including token-bearing login responses. `SatelliteImageListCreateView` does not verify field ownership on create (`satellite/views.py:25-30`).

### 2.2 Node.js backend (`node-agri-map-server`)

**Runtime reality:** `npm start` / Render / Docker / `run.sh` all launch `server.js`, which mounts **only** `/`, `/health`, `/api`, and mock `POST /api/auth/register|login` (`server.js:38-97`). `app.js` (which mounts the route modules) is dead code at runtime and never listens. Verified by starting `npm start` on port 3124 and probing:

```
/health                200 {"status":"OK",...,"mongodb":"✅ Connected",...}
/api                   200 {"success":true,"message":"AgriMap API v2.0",...}
/api/loans             404 {"success":false,"message":"Route not found",...}
/api/carbon-credits    404 ...
/api/wallet            404 ...
/api/payments          404 ...
/api/subscriptions/plans 404 ...
/api/ai/models         404 ...
```

| Spec v2 endpoint (doc.md) | Actual route / view | Status | Notes & evidence |
|---|---|---|---|
| `POST /loans/apply` | none (`src/routes/loanRoutes.js:5` only `GET /` stub) | **Missing** | Running server 404s. `Loan` model unused. |
| `GET /loans/:id` | none | **Missing** | No `/:id` handler anywhere. |
| `GET /carbon-credits` | `src/routes/carbonCreditRoutes.js:5` → `{message:"Carbon credits route"}` (only in unstarted `app.js:84`) | **Stubbed/Mocked** | Running server 404s; no data/model. |
| `POST /carbon-credits/tokenize` | none | **Missing** | Doc claims it calls Django `/carbon/:field_id`; no such call exists anywhere in the package. |
| `POST /carbon-credits/sell` | none | **Missing** | No route. |
| `POST /payments/disburse` | none (`paymentRoutes.js:5` stub only) | **Missing** | `Payment`/`Transaction` models unused. |
| `POST /payments/repay` | none | **Missing** | No route. |
| `GET /wallet` | `walletRoutes.js:5` → `{message:"Wallet route"}` (unstarted) | **Stubbed/Mocked** | Running server 404s; `Wallet` used only by auth controller. |
| `GET /wallet/transactions` | none | **Missing** | Wallet router has only `GET /`. |
| `GET /health` | `server.js:38-48` | **Broken (false positive)** | Hardcodes `mongodb: "✅ Connected"` (`:44`) and `redis: "⚠️ Optional"` (`:45`); no DB ping. Render uses this path (`render.yaml:13`). `app.js:65-79` variant only checks env-var presence. `/api/health` is 404. |
| Auth (extra) | `/api/auth/register|login` → `server.js:66-97` | **Stubbed/Mocked** | Returns `token: "mock_token_" + Date.now()`; logs full request body including credentials. Full auth router exists only in `app.js:82`. |
| Chatbot / AI / subscriptions / webhooks / Django-compat stubs | `app.js:87-97` | **Stubbed/Mocked** | Not started; AI returns `isMock: true`; Django-compat routes duplicate geospatial endpoints in Node, violating the architectural split. |
| Paystack / blockchain HTTP | none | **Missing** | Env vars exist but no route/service uses them; `blockchainService.js` is never imported and `web3` is not declared in `package.json`. |

**Additional Node defects (verified statically):**

- `config/database.js:6` is the only `mongoose.connect` in the package and **nothing imports it**; `render.yaml:20` supplies `MONGODB_URI` but it is unused.
- `authController.js:136` calls `verifyToken()` without importing it → `ReferenceError` → 500 on refresh.
- `app.js:53` installs `express.raw()` for JSON before `express.json()` (`:56`), so all webhook handlers receive a Buffer and destructure `undefined`. Webhooks are unauthenticated and have no signature verification.
- `authController.js:10,25` accepts a client-supplied `role` including `admin`; Firebase endpoints (`firebaseRegister`/`firebaseLogin`, `:161-231`) fabricate a verified identity and accept any existing email.
- `jwt.js:18-24` verifies without an `algorithms` allow-list or token-type separation; access and refresh share one secret.
- `subscriptionController.js:139` throws on unknown plan; `:246-254` returns raw API keys.
- `express-validator` and `joi` are dependencies but never required; `apiKeyAuth.js` rate-limit bookkeeping is dead code; `Wallet.js:45,49` resets limits by day/month number without the year.
- `npm run train` points at `ai_scripts/train_models.py`, which does not exist (only `crop_detection.py` mock exists).

### 2.3 Frontend (`client-agri-map`)

The service-level split is correct in `src/services/`: `api.js`/`djangoApi.js` contain only geospatial/AI/farmer/report calls; `nodeApi.js` contains only loans, carbon credits, payments, wallet and chatbot. **The bindings themselves are largely broken.**

| Area | Status | Evidence |
|---|---|---|
| `src/services/api.js` (base `VITE_API_URL`, defaults `http://localhost:8000`) | **Implemented (no auth)** | All paths include `/api/` and trailing slash (`:44-112`). Explicit comment at `:12`: no Authorization header, no refresh. |
| `src/services/djangoApi.js` (`VITE_DJANGO_API_URL`) | **Implemented but unused** | Attaches `Bearer localStorage.token` (`:16-22`), but **no page imports this module**. Paths lack trailing slashes. |
| `src/services/nodeApi.js` (`VITE_NODE_API_URL`) | **Implemented but unused by finance pages** | Correct finance paths (`:25-61`) with bearer interceptor; finance pages import from the wrong module. |
| Auth state | **Broken** | `contexts/AuthContext.jsx:1-121` entirely commented out; `main.jsx:9-16` mounts only Theme/User providers. `UserContext` stores `agrimap_user` onboarding role only. No JWT storage, decode, expiry or refresh. `ProtectedRoute.jsx:3-6` is a passthrough and never imported. |
| Routing (`App.jsx:55-145`) | **Partial** | 17 routes; no lazy loading. `/login`, `/register`, `/wallet`, `/carbon`, `/chatbot`, `/ai/*`, `/finance/*`, `/subscriptions`, `/fields/:id/edit`, `/reports` are linked from pages but unrouted → fall through to `/`. |
| Field creation / map | **Broken contract** | `pages/farm/Fields.jsx:126-148` posts `{name, location, size, cropType}` with **no `geometry`**; optimistic row added even on failure. `components/ui/FieldMap.jsx:1-63` has no GeoJSON parse/upload/validation. **No GeoJSON upload anywhere in `src`.** `fieldAPI.getGeoJSON` is never called. |
| Satellite / AI pages | **Stubbed/Mocked** | `SatelliteAnalysis.jsx:16-19` hardcodes `field_id: 1`, no date range, never calls `process`; numbers hardcoded at `:49-77`. |
| Finance pages | **Broken** | `Loans.jsx:5,17` imports non-existent `loanAPI` from `services/api`; `CarbonMarketplace.jsx`/`Tokenization.jsx` use Django `carbonAPI` instead of `nodeApi.carbonCreditAPI`; `WalletDashboard.jsx:28,31` calls undefined `paymentAPI.initiate`/`walletAPI.deposit` and silently credits balance on failure; `Pricing.jsx`/`ApiKeys.jsx` import non-existent APIs. |
| Routed page crashes | **Broken** | `HeatmapView.jsx:18` calls `nutrientHeatmap` (an object) as a function → `TypeError`; `AdminDashboard.jsx:20` references undefined `token` → `ReferenceError`. |
| Other pages | **Stubbed/Mocked** | `NewField`, `FieldDetails`, `FieldReport`, `Settings`, `CooperativeRegister`, `CooperativeDetails` are text placeholders; dashboards use `setTimeout` + hardcoded stats; FarmerDashboard calls non-existent `carbonAPI.getStats()` so it always falls back to demo data. |
| Charts / forms / i18n | **Partial** | `react-hook-form`, `yup`, `recharts`, i18next runtime are installed but unused. `src/lib/i18n.js:73` has a syntax error (`"farm.title: "My Fields",`) but is unreachable from `main.jsx`. |
| Tests / lint | **Missing** | No `*.test.*` / `*.spec.*`, no Jest/Vitest/Playwright/Cypress config. No ESLint config → `npm run lint` exits 2. `npm test` = `lint && build`, so it always fails. |

### 2.4 Cross-service integration & contract

| Concern | Finding |
|---|---|
| Node validates Django JWT | **Not implemented.** Django `SECRET_KEY` (`settings/base.py:9`) ≠ Node `JWT_SECRET` (`src/config/jwt.js:5`); Django claim `user_id` vs Node `decoded.id` (`src/middleware/auth.js:12-14`); Django tokens are 60 min/7 d vs Node 7 d/30 d; Django returns `{access, refresh}` (`accounts/views.py:30-37`) vs Node `{token, refreshToken}`. Django also requires a Django user row, Node a Mongo user row. |
| Node calls `GET /api/carbon/:field_id` | **Not implemented.** `src/services/djangoService.js:15-17` is the only Django client, is never imported, calls `/analysis/vegetation/${cooperativeId}`, sends `Bearer <DJANGO_API_KEY>` (no such auth in Django), and Django's carbon detail requires a real JWT + field ownership (`carbon/views.py:66-70`). |
| Render cold-start / unreachable Django | `djangoService.js:11` sets a 30 s timeout, `catch` rethrows (`:19-22`) — no retry, backoff, circuit breaker, 503 handling, or cached fallback. Irrelevant at present because the service is unused. |
| Env URL consistency | Three conflicting sets: `doc.md:55-61` (`localhost:8000/5000`, `agrimap-django.onrender.com`, `agrimap-node.onrender.com`), `.env.example` (`localhost:8002/3001`, `agri-map-v81v.onrender.com`), `render.yaml` service names (`agrimap-django-api`, `agrimap-node-api`). `node/.env.example:19` uses port 8000 (`Webhook` vars use port 5000) while Django actually runs on 8002. |
| Spec's "future webhook `/webhooks/carbon-verified`" | Webhook routes exist in the unstarted `app.js`; `WEBHOOK_BASE_URL` in `render.yaml` points to a path whose handlers are not mounted in the running server. |

---

## 3. Test & Build Results (exact outputs)

Environment: Python 3.14.4 (Django 6.1.3 installed from unpinned `requirements.txt`), Node 26.13.1 / npm 11.20.0, temp SQLite DB at `/tmp/opencode/audit_db.sqlite3`, `SECRET_KEY=audit-only-secret-key`, `OPEN_ACCESS_FALLBACK=False`, `REDIS_URL=''`. Sentinel credentials absent → stub imagery path.

### Django

| Command | Exit | Exact summary / root cause |
|---|---:|---|
| `python manage.py check` | 0 | `System check identified no issues (0 silenced).` |
| `python manage.py makemigrations --check --dry-run` | 0 | `No changes detected` — all models have migrations. |
| `python manage.py showmigrations` | 0 | All migrations listed `[ ]` on the fresh temp DB (not yet applied); startup script would apply them. |
| `python manage.py test` | 0 | `Ran 135 tests in 162.453s` / `OK` / `Destroying test database for alias 'default'...` |
| `python manage.py test smoke_tests` | 0 | `Found 72 test(s).` → `Ran 72 tests in 157.662s` / `OK`. **Not discovered by the default `manage.py test`** because the filename doesn't match `test*.py`. |
| `pytest` in project venv | 1 | `ModuleNotFoundError: No module named pytest` — `pytest` / `pytest-django` are NOT in `requirements.txt`. |
| system `python3 -m pytest -q` | 5 | `no tests ran in 0.04s` — default discovery matches no files (`tests.py` / `smoke_tests.py` are not `test_*.py`). |
| `manage.py check --settings=server_agri_map_django.settings.production` (no `REDIS_URL`) | 1 | `django.core.exceptions.ImproperlyConfigured: Refusing LocMemCache with DEBUG=False: set REDIS_URL.` (**deployment blocker**) |

Notable log lines during passing tests (expected, not failures): `Sentinel Hub credentials not configured — returning stub`, `Soil model unavailable — returning stub`, `No directory at: .../staticfiles/` warning, plus expected 400/401/404 audit lines.

ML model loading did succeed locally (`CropTypeView — crop=blackgram confidence=0.4700 reliability=Low source=model`, `CropArea — prediction=Maize ... source=model`). Caveat: bundled joblib assets report mixed sklearn versions (models/encoders 1.6.1, preprocessors 1.9.0), and root `.dockerignore:*.joblib` **excludes all model assets from Docker images**, so containerized deployments will silently use fallbacks.

### Node.js

| Command | Exit | Exact summary / root cause |
|---|---:|---|
| `npm ci --legacy-peer-deps` | 0 | `added 388 packages in 11s` (2 deprecation warnings; npm "install-scripts not approved" warnings). |
| `npm run` (script inventory) | — | Only `start`, `dev`, `ai-test`, `test`, `train`. **No lint, no typecheck, no build, no unit/integration test script.** |
| `npm test` (`node test-ai.js`) | 0 | `🧪 Testing AI Service...` → 6 checks each `✅ ... Passed` → `🎉 All AI Tests Passed!`. **Zero assertions** (`grep -nE 'assert|expect|throw|process.exit' test-ai.js` → no matches); every result has `"isMock": true`; the catch block only logs, so failures still exit 0. |
| Runtime `npm start` + HTTP probes | — | `/health` 200 (hardcoded DB status), `/api` 200, all documented finance endpoints 404. |
| Health/lint/typecheck | — | Not defined. |

### Frontend

| Command | Exit | Exact summary / root cause |
|---|---:|---|
| `npm ci --no-audit --no-fund` | 0 | `added 378 packages in 44s`; warning: `Unknown project config "legacy-peers-deps"` — `.npmrc:1` uses the wrong key (`legacy-peer-deps`). |
| `npm run lint` | 2 | `ESLint: 10.11.0` → `ESLint couldn't find an eslint.config.* file.` No config in client or parent. |
| `npm run build` | 0 | `✓ 572 modules transformed.` `dist/index.html 0.45 kB`, `index-*.css 83.70 kB (gzip 21.12 kB)`, `index-*.js 721.64 kB (gzip 223.18 kB)`. Warning: chunks > 500 kB; no code splitting. Built in 1.90s. |
| `npm test` (`lint && build`) | 2 (implied) | Fails at the lint step; **no test framework exists**. |
| Unit / E2E | — | No `*.test.*`, `*.spec.*`, Playwright, Cypress, Vitest or Jest config in the repository. |

### CI behaviour

`.github/workflows/ci.yml` declares four jobs; **all four use `continue-on-error: true`**. Frontend step uses `npm run lint || echo "Lint skipped"` and `npm run build || echo "Build skipped"`; Node step uses `npm test || echo "⚠️ No tests defined yet"` and `curl ... || echo "⚠️ Health check skipped"`; Django runs only `manage.py test` (135 tests, not the 72 smoke tests) with `DEBUG=False` — but `settings/local.py:8` forces `DEBUG=True`, bypassing the Redis guard; Docker builds are `continue-on-error: true`. **The pipeline is green even when every check fails.**

---

## 4. Deployment Checklist

### 4.1 Required environment variables

**Django** (`render.yaml:41-63`, `server-agri-map-django/.env.example`)

| Variable | Required value / action |
|---|---|
| `SECRET_KEY` | Strong random value (Render `generateValue: true` is acceptable **only if Node is changed to verify via this key/JWKS**). |
| `DEBUG` | `False` in production (base default; local settings force True). |
| `DJANGO_SETTINGS_MODULE` | `server_agri_map_django.settings.production` (Render sets this; `wsgi.py:5`/`asgi.py:5` default to `local`). |
| `DATABASE_URL` | PostgreSQL connection string from managed DB. Note: `Field.geometry` is JSON, **not a PostGIS geometry column** despite `postgis/postgis` in `docker-compose.yml`; decide whether PostGIS is actually needed. |
| `REDIS_URL` | **MANDATORY** — currently absent from `render.yaml`; without it production import crashes. Used by cache, idempotency and throttles. |
| `ALLOWED_HOSTS` | Must include the real Render hostname (`render.yaml` pins `agrimap-django-api.onrender.com`; frontend docs use `agri-map-v81v.onrender.com`; doc.md uses `agrimap-django.onrender.com`). |
| `CORS_ALLOWED_ORIGINS` | Must include the actual Vercel origin; Render currently sets only `https://agri-map-one.vercel.app`. |
| `OPEN_ACCESS_FALLBACK` | Keep `False` (production forces it). |
| `SENTINEL_CLIENT_ID`, `SENTINEL_CLIENT_SECRET` | Required for real Sentinel-2 L2A imagery; otherwise fixed stub bands. Optional base/token URLs. |
| `JWT_ACCESS_MINUTES`, `JWT_REFRESH_DAYS`, `THROTTLE_*`, `VIEW_CACHE_SECONDS` | Set explicitly or accept defaults; validate against client expectations. |

**Node** (`render.yaml:11-37`, `node-agri-map-server/.env.example`)

| Variable | Required value / action |
|---|---|
| `PORT`, `NODE_ENV` | `3000`, `production`. |
| `MONGODB_URI` | Must be set **and actually used** — no entry point calls `connectDB()`. |
| `JWT_SECRET`, `JWT_EXPIRE`, `JWT_REFRESH_EXPIRE` | Must be aligned with Django's token issuer (prefer verifying Django JWTs with `SECRET_KEY` + `user_id` claim instead of a second independent secret). |
| `DJANGO_API_URL` | Full base incl. `/api`, e.g. `https://agrimap-django-api.onrender.com/api` — example wrongly uses port 8000. |
| `DJANGO_API_KEY` | Only useful if Django implements API-key auth; otherwise pass through the user's Django access token. |
| `BASE_URL` / `WEBHOOK_BASE_URL` | Current value `undefined/carbon-credit-minted` in logs because `BASE_URL` is not set (see runtime log). |
| `CORS_ORIGIN` | Render currently includes `http://localhost:3000` in production; restrict to Vercel + Django hosts. |
| `PAYSTACK_*`, `USE_PYTHON_AI`, `REDIS_*`, `ETHEREUM_*`, `PRIVATE_KEY`, `FIREBASE_PROJECT_ID` | Declared in `.env.example` but not in `render.yaml`; either implement/use them or remove them from the contract. |

**Frontend** (Vercel build-time variables, `client-agri-map/.env.example`)

- `VITE_API_URL` — host only, no `/api` suffix (`api.js:4` appends `/api/`; silently defaults to `http://localhost:8000`).
- `VITE_DJANGO_API_URL` — **must include `/api`**; currently unused by any page.
- `VITE_NODE_API_URL` — **must include `/api`**, e.g. `https://agrimap-node-api.onrender.com/api`.
- `VITE_GOOGLE_CLIENT_ID`, `VITE_PAYSTACK_PUBLIC_KEY` — placeholders never read by `src`.

### 4.2 Database / migrations

- Run `python manage.py migrate` (done by `startup.sh:4`); all model migrations exist and `makemigrations --check` is clean.
- PostgreSQL is configured; PostGIS is unnecessary with the current JSON geometry storage. If real spatial queries are planned, migrate to `django.contrib.gis` + a proper geometry column + a separate migration.
- Seed data is available via `python manage.py seed_data` but contains fixed weak passwords (`demo123`, `pass123`; `ml/management/commands/seed_data.py:32-39`) — never run in production.

### 4.3 CORS / Render / inter-service

1. Add `REDIS_URL` to the Django Render service, pointing at a Redis instance (or explicitly change the cache guard).
2. Align `ALLOWED_HOSTS` and `CORS_ALLOWED_ORIGINS` with the **actual** deployed hostnames; remove `localhost` from production Node CORS.
3. Change Node start command to a real app entry point, connect MongoDB on boot, and mount `/health` with a real DB ping. Render's `healthCheckPath: /health` currently accepts a hardcoded "Connected".
4. Implement the Django carbon call in Node with a real JWT, path `GET /api/carbon/<field_id>/`, timeout + bounded retry/backoff for Render cold starts, and explicit 404/503 handling.
5. Fix Docker port mappings: `Dockerfile.client` serves nginx on port 80 but `docker-compose.yml:6` maps `4173:4173`; `README.md` advertises `localhost:4173`. `Dockerfile.django` exposes 8000 while `startup.sh` binds 8002 (compose overrides to 8002).
6. Remove `*.joblib` from `.dockerignore` (or copy model assets explicitly) so containerized ML uses the trained models.
7. Pin dependency versions: `requirements.txt` uses `django>=4.2` and unpinned everything else (this audit installed Django 6.1.3 on Python 3.14); mixed sklearn version stamps in joblib assets are a load-compatibility risk.
8. Make CI truthful: remove `continue-on-error: true` and `|| echo` masks, add ESLint config, run `manage.py test smoke_tests`, and fail on real test/lint/build errors.
9. Secrets: no live secret was found in tracked source — only placeholders in `.env.example` files and a fake blockchain private key (`node/.env.example:23`). Keep `JWT_SECRET`/`SECRET_KEY`/`PRIVATE_KEY` in the platform secret stores.

---

## 5. Actionable Role-Based Task Breakdown

### ML / Geospatial Engineers

| Priority | Task | Evidence |
|---|---|---|
| P0 | Implement an actual carbon sequestration calculation (NDVI/biomass/soil-organic-carbon methodology with confidence), persisting `CarbonRecord` server-side. Today `GET /carbon/<id>` only reads client-supplied values. | `carbon/views.py:66-87,96-124` |
| P0 | Train/persist a soil classifier; `predict_soil()` unconditionally returns `Loamy` at 0.35. Reconcile the stale README's 0.60 claim. | `ml/services.py:216-221` |
| P0 | Add cloud masking, band extraction and feature engineering to satellite processing; make jobs asynchronous (`pending`/`processing`/`failed` currently never set). | `satellite/services.py:169-211`, `satellite/models.py:20-25` |
| P1 | Wire Sentinel credentials in deployment; verify real imagery path and use the scene acquisition date instead of `date.today()`. Avoid silent fallback to fixed stub bands in production. | `satellite/services.py:55-82,150` |
| P1 | Implement boundary detection and land-degradation detection (currently read-only DB lookups) and add a report-generation pipeline with risk insights. | `analysis/views.py:217-231,268-283`, `reports/views.py:22-59` |
| P1 | Fix ML asset packaging: remove `*.joblib` from `.dockerignore`, align sklearn versions (assets report 1.6.1 and 1.9.0), and add a startup self-check that fails loudly if models cannot load. | root `.dockerignore`, `ml/model_assets/` |
| P2 | Replace bounding-box midpoint centroid with a geodesic polygon centroid; compute `area_ha` server-side. | `fields/models.py:51-95` |

### Backend Developers — Django

| Priority | Task |
|---|---|
| P0 | Add `REDIS_URL` to Render config; verify production settings boot (`manage.py check --settings=...production`). |
| P0 | Strengthen GeoJSON validation: coordinate numeric/range checks, ring closure, nesting, `GeometryCollection.geometries`; keep accepting valid standard GeometryCollection. |
| P1 | Include request body (hashed) in the idempotency key and do not replay token-bearing 200 responses. |
| P1 | Guard nullable NDVI in trends (`:250`); verify field ownership when creating satellite images directly (`:25-30`); return a real scene date. |
| P1 | Fix contract mismatches: `/analysis/soil/:id` vs documented soil-health payload, `/cooperatives` alias, trailing-slash policy, serializer response shapes, `version: "1.0.0"` vs v2 spec, `sold: 0` in carbon stats. |
| P2 | Do not echo password-reset tokens when `DEBUG=True`; make logout fail on malformed tokens instead of always 200. |
| P2 | Update `server-agri-map-django/README.md` (it documents auth as disabled and ownership checks as absent). |
| P2 | Discover smoke tests in CI (`manage.py test smoke_tests`) and add `pytest`/`pytest-django` or remove the pytest expectation. |

### Backend Developers — Node.js

| Priority | Task |
|---|---|
| P0 | Replace `server.js` mock with the real app entry point; call `connectDB()` before listening; mount all finance routers. |
| P0 | Implement `POST /loans/apply`, `GET /loans/:id`, `GET /carbon-credits`, `POST /carbon-credits/tokenize|sell`, `POST /payments/disburse|repay`, `GET /wallet`, `GET /wallet/transactions` using `Loan`, `CarbonCredit`, `Payment`, `Transaction`, `Wallet` models with atomic wallet updates, idempotency and an audit-log collection. |
| P0 | Implement tokenization as specified: call Django `GET /api/carbon/:field_id` with a valid Django JWT, convert `carbon_tons` → credits, assign market value. Add timeout, retry/backoff and cold-start/503 handling. |
| P0 | Fix JWT compatibility: verify Django-issued tokens (shared key/JWKS, `user_id` claim, `token_type`, `algorithms: ['HS256']`) instead of independent `JWT_SECRET` + Mongo user lookup. Remove self-assigned `admin` role. |
| P1 | Fix `verifyToken` missing import in `refreshToken`; fix raw-Buffer webhook bodies and add signature verification; remove fabricated Firebase identity and unauthenticated chatbot webhook. |
| P1 | Replace hardcoded health with real MongoDB/Redis/Django checks; add helmet/rate limiting/validation to the running app (currently only in dead `app.js`); remove credential logging. |
| P1 | Add real unit/integration tests with assertions (Jest/Supertest); `npm test` currently runs an assertion-free mock script that always exits 0. |
| P2 | Remove or implement dead code: unused routers/index, `testRoutes.js` `/env`, `apiKeyAuth.js`, `blockchainService.js` (missing `web3`), `npm run train` pointing to a nonexistent script; set `WEBHOOK_BASE_URL`/`BASE_URL` consistently. |

### Frontend Developers

| Priority | Task |
|---|---|
| P0 | Restore a real auth context (login against Django `/api/auth/login`, store/refresh access token, expiry handling); mount `AuthProvider`; make `ProtectedRoute` actually protect routes; add bearer headers to `api.js`. |
| P0 | Fix broken imports/exports and route the finance/auth pages (`/login`, `/register`, `/wallet`, `/carbon`, `/chatbot`, `/ai/*`, `/finance/*`, `/subscriptions`, `/fields/:id/edit`). |
| P0 | Fix runtime crashes: `HeatmapView.jsx:18` calling an object as a function; `AdminDashboard.jsx:20` undefined `token`. |
| P1 | Send `geometry` from the field creation form; add a real GeoJSON file upload + validation control and use `fieldAPI.getGeoJSON` on the map. |
| P1 | Point finance pages at `nodeApi.js` (`loanAPI`, `carbonCreditAPI`, `paymentAPI`, `walletAPI`); remove hardcoded demo fallbacks that display or "credit" money on failure. |
| P1 | Wire real API data into SatelliteAnalysis (dynamic field id, date range, call `process`) and replace static dashboards/placeholders (`NewField`, `FieldReport`, cooperatives, settings). |
| P1 | Add an ESLint config so `npm run lint` and `npm test` can pass; add component tests and an E2E suite; code-split the 721 kB bundle. |
| P2 | Remove unused/broken dependencies and dead files (`useDashboard.js`, unrouted AI pages, `SettingsContext`/i18n), fix syntax error in `src/lib/i18n.js:73`, align `VITE_*` env names with actual hosts, and actually read `VITE_GOOGLE_CLIENT_ID`/`VITE_PAYSTACK_PUBLIC_KEY` or remove them. |

### DevOps / Lead

| Priority | Task |
|---|---|
| P0 | Add `REDIS_URL` to Render; correct start command for Node; verify both `/health` endpoints return truthful status before enabling deploy gating. |
| P0 | Make CI fail on real errors (remove `continue-on-error` and `|| echo` masks), add ESLint config and real frontend tests, run both Django suites. |
| P0 | Unify base URLs across `doc.md`, `.env.example`, `render.yaml` and Vercel config; document the actual deployed hostnames and ports. |
| P1 | Fix Docker nginx port mismatch (80 vs 4173) and `.dockerignore` excluding ML models; decide PostGIS-vs-JSON storage; pin dependency versions and scan the dependency tree (npm reported deprecated `glob@10.5.0`, `node-domexception`). |
| P1 | Define secrets policy: `SECRET_KEY`/`JWT_SECRET` relationship, webhook signing secrets, Paystack/blockchain keys; confirm no placeholder key can reach production. |
| P2 | Update architecture docs to match code (dual-backend split is correct at the service layer, but Node currently duplicates geospatial stubs and no Django→Node integration exists). |

---

## Appendix A — Audit caveats

- Django runtime checks used **SQLite**, not PostgreSQL/PostGIS; PostgreSQL-specific behaviour (e.g. JSONField semantics, migrations under concurrency) was not exercised.
- Python 3.14 / Django 6.1.3 were installed from the unpinned `requirements.txt`; production pins Python 3.11 in `render.yaml`, so behaviour may differ.
- No live Sentinel Hub credentials, Paystack keys, Firebase project, MongoDB or Redis instance were available; those integrations were inspected statically only.
- The frontend was built but not exercised in a browser; runtime crash claims are derived from verified source/data-shape mismatches.
- Generated artifacts from running checks (`client-agri-map/node_modules`, `client-agri-map/dist`, `node-agri-map-server/node_modules`, `/tmp/opencode/agrimap-venv`) are gitignored or outside the repository; `git status --short` remained clean and no tracked source file was changed.
