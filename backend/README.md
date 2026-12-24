# AeroNexus Local Flask Backend

This local Python Flask service powers **Milestone 3 Task 3.1 (Phase 1)** — SQLAlchemy database foundation, authentication, signed HTTP-only session cookies, CSRF protection, and role-based access control (`ADMIN`, `OPERATOR`, `VIEWER`) — alongside the existing **OpenSky Network OAuth2** proxy routes.

## Security Guarantees

- Loads secrets and database settings strictly from `backend/.env` (or process environment).
- Hashes user passwords with Werkzeug `scrypt` and never returns `password_hash` in API responses.
- Issues HS256 **JWT Bearer access tokens** (`accessToken`, verified against `RevokedToken` and `token_version` so logout, password change, role change, and deactivation immediately invalidate tokens) alongside signed `HttpOnly`, `SameSite=Lax` session cookies with `X-CSRF-Token` checks for cookie-authenticated mutations.
- Throttles repeated failed logins (per IP+email and global IP cap), registrations, and password changes with HTTP `429` and `Retry-After`.
- Restricts self-registration to the least-privileged `VIEWER` role and validates `BOOTSTRAP_ADMIN_PASSWORD` strength.
- Reads `OPENSKY_CLIENT_ID`, `OPENSKY_CLIENT_SECRET`, and `GEMINI_API_KEY` server-side only (never returned to the browser).
- Restricts CORS to explicit origins from `CORS_ORIGINS` with `supports_credentials=True` and allows `Authorization` headers (never wildcard `*`).

## 0. Automated Setup & Verification (Windows — Recommended)

From the project root in VS Code PowerShell, run the one-command script to create `backend\.venv`, install `requirements.txt`, safely create `backend\.env` with a generated `SECRET_KEY` (without overwriting existing values), initialize the SQLite database, verify idempotent seeding, and run all Phase 1 tests:

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\verify_phase1.ps1
```

Optional switches:

- `-SkipInstall`: skip `pip install` when re-running tests.
- `-StartServer`: automatically launch Flask on `http://127.0.0.1:5000` after tests pass.

To launch Flask later:

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\start_backend.ps1
```

You can also run these from VS Code via **Terminal → Run Task...** using the included `.vscode/tasks.json` definitions.

## 1. Clean Environment Installation (Manual Setup)

Open a terminal at the project root (`Python 3.11+` recommended), create an isolated virtual environment inside `backend/`, and install every required package from `backend/requirements.txt`:

### Windows (PowerShell)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m pip check
Copy-Item .env.example .env
```

### macOS / Linux

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m pip check
cp .env.example .env
```

> `backend/requirements.txt` pins all direct backend and test imports (`Flask`, `Werkzeug`, `flask-cors`, `SQLAlchemy`, `Flask-SQLAlchemy`, `Flask-Migrate`, `alembic`, `python-dotenv`, `PyJWT`, `requests`, `langgraph`, `qrcode`, and `pytest`). `qrcode` uses pure-SVG output (`SvgPathImage`), so Pillow is not required.

Verify the core imports resolve inside your activated environment:

```bash
python -c "import flask, flask_sqlalchemy, flask_migrate, sqlalchemy, alembic, werkzeug, dotenv, jwt, requests, langgraph, qrcode, pytest; print('All backend imports OK')"
```

## 2. Configure `backend/.env`

Generate a strong `SECRET_KEY`:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

Update `backend/.env` with your values (never commit `backend/.env`):

```env
FLASK_ENV=development
SECRET_KEY=paste_generated_64_hex_char_key
# Optional: leave blank to use default SQLite file backend/instance/aeronexus.db
DATABASE_URL=

# Optional: create an initial ADMIN user during `flask --app app seed-db`
BOOTSTRAP_ADMIN_NAME=AeroNexus Admin
BOOTSTRAP_ADMIN_EMAIL=admin@aeronexus.local
BOOTSTRAP_ADMIN_PASSWORD=ReplaceWithStrongPassword123

# Optional: require OPERATOR or ADMIN login on /api/opensky/* routes
AUTH_REQUIRE_LOGIN_FOR_OPENSKY=false

# Existing OpenSky Milestone 1 credentials
OPENSKY_CLIENT_ID=your_real_client_id
OPENSKY_CLIENT_SECRET=your_real_client_secret

# Gemini API key for server-side POST /api/ai/analyze-disruption
GEMINI_API_KEY=your_gemini_api_key
```

## 3. Initialize and Seed the SQLite Database

With the virtual environment activated inside `backend/`:

```bash
flask --app app init-db
flask --app app seed-db
```

In environments without Flask installed yet, the standard-library initializer applies the idempotent SQL migration (`backend/migrations_sql/001_initial_schema.sql`), seeds all 6 demo airports (`JFK`, `LHR`, `FRA`, `DXB`, `SIN`, `HND`) and linked records, and verifies integrity without dropping tables or deleting existing data:

```bash
python3 backend/scripts/init_db.py
python3 backend/scripts/init_db.py --verify-only
```

Expected output: creates all AeroNexus tables (users, 10 domain entities, `disruption_flights`, `detection_thresholds`, `detection_history`, `notifications`, `revoked_tokens`, `whatsapp_messages`, `passenger_tokens`) in `backend/instance/aeronexus.db`, seeds the sample dataset idempotently (6 airports, 9 flights, 6 passengers, 8 bookings, 6 gates, 6 baggage items, 6 crew members, 4 disruptions, 5 recovery plans, 6 operational history entries, 1 default threshold row, 3 notifications), and creates the optional bootstrap `ADMIN` account if `BOOTSTRAP_ADMIN_*` variables are set.

Re-running `flask --app app seed-db` or `python3 backend/scripts/init_db.py` is safe and inserts `0` duplicates.

## 4. Run the Flask Backend

For local development:

```bash
python app.py
```

By default, Flask listens on `http://127.0.0.1:5000` (`debug=False`).

For production deployment on Linux/containers, install `gunicorn` (uncomment it in `backend/requirements.txt`) and serve the WSGI app with `FLASK_ENV=production` and a strong `SECRET_KEY`:

```bash
gunicorn -w 2 -b 0.0.0.0:5000 "app:app"
```

## 5. Run Automated Tests

Inside `backend/` with the virtual environment activated:

```bash
pytest tests -v
python -m unittest test_opensky_auth.py -v
python -m unittest scripts/test_airport_db.py -v
```

## 6. Switching to PostgreSQL Later

All SQLAlchemy models use portable types (`native_enum=False` with check constraints, `Numeric(5, 1)`, and dual SQLite/PostgreSQL partial unique index predicates). To switch to PostgreSQL without modifying models:

1. Uncomment `psycopg[binary]>=3.1.0,<4.0.0` in `backend/requirements.txt` and run `pip install -r requirements.txt`.
2. Set `DATABASE_URL=postgresql+psycopg://user:password@host:5432/aeronexus` in `backend/.env`.
3. Run `flask --app app init-db` and `flask --app app seed-db` (or use `flask --app app db init && flask --app app db migrate && flask --app app db upgrade` for Alembic migrations).

## 7. Connect the AeroNexus Frontend

In a second VS Code terminal at the project root:

- **Option A (UI setting):** Open **Disruption Engine → OpenSky Auth**, set **Backend API Base URL** to `http://127.0.0.1:5000`, and click **Save**. Refresh the page or click **Retry Connection** in the header **Local Mode** modal to sign in.
- **Option B (env var):** Add `VITE_OPENSKY_API_BASE_URL=http://127.0.0.1:5000` to the root `.env` file (non-secret URL only) and restart Vite.

## 8. Auth & Health Endpoints (Phase 1)

| Method | Endpoint | Access | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Safe DB `SELECT 1` status |
| `POST` | `/api/auth/register` | Public | Creates `VIEWER` account, hashes password, starts session |
| `POST` | `/api/auth/login` | Public | Rate-limited (`429`), rotates session, returns `csrfToken` |
| `GET` | `/api/auth/me` | Authenticated | Returns active user and `csrfToken` |
| `POST` | `/api/auth/logout` | Authenticated + CSRF | Clears session cookie |
| `POST` | `/api/auth/change-password` | Authenticated + CSRF | Verifies current password, rotates session & `csrfToken` |
| `GET` | `/api/auth/users` | `ADMIN` | Lists users safely (never exposes `password_hash`) |
| `PATCH` | `/api/auth/users/<id>` | `ADMIN` + CSRF | Updates `role` or `isActive` (blocks self-demotion/last admin) |
| `GET/POST` | `/api/opensky/*` | Configurable | Controlled by `AUTH_REQUIRE_LOGIN_FOR_OPENSKY` (`OPERATOR`/`ADMIN` when enabled) |

## 9. Domain CRUD, Dashboard & Engine Endpoints (Phase 2)

| Resource | Endpoints | Access Policy |
| --- | --- | --- |
| Dashboard | `GET /api/dashboard/summary` | `VIEWER`, `OPERATOR`, `ADMIN` |
| Airports | `GET /api/airports`, `GET/PUT/PATCH/DELETE /api/airports/<id>`, `POST /api/airports` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Flights | `GET /api/flights`, `GET/PUT/PATCH/DELETE /api/flights/<id>`, `POST /api/flights` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Passengers | `GET /api/passengers`, `GET/PUT/PATCH/DELETE /api/passengers/<id>`, `POST /api/passengers` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Bookings | `GET /api/bookings`, `GET/PUT/PATCH/DELETE /api/bookings/<id>`, `POST /api/bookings` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Gates | `GET /api/gates`, `GET/PUT/PATCH/DELETE /api/gates/<id>`, `POST /api/gates` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Baggage | `GET /api/baggage`, `GET/PUT/PATCH/DELETE /api/baggage/<id>`, `POST /api/baggage` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Crew | `GET /api/crew`, `GET/PUT/PATCH/DELETE /api/crew/<id>`, `POST /api/crew` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Disruptions | `GET /api/disruptions`, `GET/PUT/PATCH/DELETE /api/disruptions/<id>`, `POST /api/disruptions` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Recovery Plans | `GET /api/recovery-plans`, `GET/PUT/PATCH/DELETE /api/recovery-plans/<id>`, `POST /api/recovery-plans` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Operational History | `GET /api/operational-history`, `GET/PUT/PATCH/DELETE /api/operational-history/<id>`, `POST /api/operational-history` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` · Delete (+CSRF): `ADMIN` |
| Engine Thresholds | `GET /api/engine/thresholds`, `PUT/PATCH /api/engine/thresholds` | Read: all auth · Write (+CSRF): `OPERATOR`/`ADMIN` |
| Engine History | `GET /api/engine/history`, `DELETE /api/engine/history` | Read: all auth · Delete (+CSRF): `ADMIN` |
| Manual Disruption | `POST /api/engine/manual-disruption` | `OPERATOR`/`ADMIN` (+CSRF for cookie auth) |
| Detection Scan | `POST /api/engine/scan` | `OPERATOR`/`ADMIN` (+CSRF for cookie auth) |
| Gemini AI Analysis | `POST /api/ai/analyze-disruption` | Authenticated (`VIEWER`/`OPERATOR`/`ADMIN`; requires `GEMINI_API_KEY` in `backend/.env`) |

Run all Phase 1 & Phase 2 Flask tests locally with:

```bash
cd backend
pytest tests -v
```
