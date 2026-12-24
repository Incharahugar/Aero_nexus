# AeroNexus — Aviation Operations & Disruption Recovery Platform

AeroNexus is a full-stack aviation operations command centre for monitoring global hubs, tracking flights (with live OpenSky OAuth2 support and explicit demo fallback), simulating disruptions, running a six-agent recovery workflow, generating AI-assisted recovery recommendations (Gemini primary with optional Groq fallback), coordinating passenger WhatsApp alerts (Twilio), and validating signed QR check-in and rebooking tokens.

## Key Features

- **Operations Dashboard & Airport Hub Selection**: Monitors 6 seeded hub airports (`JFK`, `LHR`, `FRA`, `DXB`, `SIN`, `HND`), linked flights, gates, baggage, crew, active disruptions, recovery plans, and operational history.
- **Live Flight Map**: Integrates with OpenSky Network OAuth2 client-credentials flow via backend proxy routes, clearly displaying **`DEMO FALLBACK ACTIVE – NOT LIVE`** whenever credentials or live telemetry are unavailable.
- **Disruption Detection & Simulation**: Supports `DELAY_SPIKE`, `WEATHER_HOLD`, `GATE_OUTAGE`, `CANCEL_FLIGHT`, `DIVERT_FLIGHT`, `AIRPORT_DISRUPTION`, and `CUSTOM` simulations across categories (`WEATHER`, `TECHNICAL`, `SECURITY`, `RUNWAY`, `AIR_TRAFFIC`, `OTHER`) and severities (`LOW`–`CRITICAL`).
- **Six-Agent Recovery Pipeline**: Executes `flight_delay_agent` → `passenger_agent` → `gate_agent` → `baggage_agent` → `crew_agent` → `resolution_agent` in deterministic sequence, outputting prioritized `RECOMMENDATION_ONLY` recovery actions.
- **AI Provider Fallback**: Uses Google Gemini (`gemini-helium`) as primary provider and optional Groq Cloud (`llama-3.3-70b-versatile`) as automatic fallback, with explicit `SIMULATED` deterministic fallback when keys are missing or unavailable.
- **Passenger Communications & QR Check-In**: Integrates Twilio WhatsApp (Body & Content Template modes, HMAC-SHA1 webhook verification) and HMAC-SHA256 signed QR check-in / rebooking tokens with replay, tamper, and expiry protection.
- **Reports & Analytics**: Operational reporting dashboard displaying live disruption records and recovery action plan outcomes, with airport/date filtering, multi-section CSV export, JSON export, and browser-native PDF export (`Print / Save PDF`).
- **Authentication & RBAC (Flask Backend)**: scrypt password hashing, login/IP rate limiting, HttpOnly session cookies, CSRF protection, revocable HS256 JWT tokens, and `ADMIN` / `OPERATOR` / `VIEWER` roles.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4, Lucide icons |
| Preview / Full-Stack Server | Node.js, Express 4, `tsx`, `@google/genai`, `@langchain/langgraph`, `qrcode` |
| Standalone Backend | Python 3.11+, Flask, Flask-SQLAlchemy, Flask-Migrate, Alembic, PyJWT, `langgraph`, `qrcode`, `requests`, `python-dotenv`, `waitress` (Windows WSGI), `gunicorn` (Linux WSGI) |
| Database | SQLite (`backend/instance/aeronexus.db`, default) or PostgreSQL via `DATABASE_URL` |
| External Integrations (Optional) | OpenSky Network OAuth2, Google Gemini, Groq Cloud, Twilio WhatsApp, Ngrok HTTPS tunnel |

## Project Structure

- `src/` — React frontend views (`OverviewView`, `LiveFlightMap`, `PipelineView`, `PassengerCommsView`, `ReportsAnalyticsView`, `DisruptionAiPanel`, `AuthModal`, etc.)
- `server.ts`, `server/` — Express API server (port `3000`) hydrating from SQLite with `/api/*` routes, AI fallback, OpenSky proxy, LangGraph JS pipeline, WhatsApp & QR services, and Twilio webhooks
- `backend/` — Standalone Python Flask backend (port `5000`), SQLAlchemy models, migrations (`backend/migrations_sql/`), auth/RBAC, OpenSky proxy, Flask tests, and helper scripts (`init_db.py`, `prepare_env.py`, `start_ngrok.py`)
- `evidence/milestone-5-2/TEST_REPORT.md` — Detailed Milestone 5.2 verification evidence report

## Local Installation & Startup

### 1. Frontend & Express Server (Port 3000)

```bash
npm install
cp .env.example .env
# Edit .env with any optional credentials (never commit .env)
npm run dev
```

Production build & lint:

```bash
npm run build
npm run lint
```

### 2. Standalone Flask Backend (Port 5000)

See [`backend/README.md`](backend/README.md) and [`DEPLOYMENT.md`](DEPLOYMENT.md) for full instructions.

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python3 scripts/prepare_env.py
python3 scripts/init_db.py
python3 app.py
```

By default, Flask runs on `http://127.0.0.1:5000` (`debug=False`). For production WSGI serving:

```bash
# Windows (Waitress WSGI — pure Python):
powershell -ExecutionPolicy Bypass -File .\scripts\start_backend.ps1 -Prod
# or
waitress-serve --listen=127.0.0.1:5000 app:app

# Linux / macOS (Gunicorn WSGI):
bash scripts/start_backend.sh --prod
# or
gunicorn -w 2 -b 0.0.0.0:5000 "app:app"
```

## Documentation Index

- [`DEPLOYMENT.md`](DEPLOYMENT.md) — Environment variables, Ngrok token setup, public deployment, Waitress/Gunicorn serving, Twilio webhooks, troubleshooting
- [`TESTING.md`](TESTING.md) — Milestone 5.2 and 5.3 test coverage, actual results, mocked vs. live tests, limitations
- [`SYSTEM_ARCHITECTURE.md`](SYSTEM_ARCHITECTURE.md) — Frontend/backend architecture, database schema, six-agent pipeline, integrations
- [`OPERATIONAL_REPORT.md`](OPERATIONAL_REPORT.md) — Hub status, recovery workflow, communications, deployment status, completion summary
- [`evidence/milestone-5-3/EVIDENCE_GUIDE.md`](evidence/milestone-5-3/EVIDENCE_GUIDE.md) — Milestone 5.3 evidence guide, exact Windows commands, and screenshot checklist
- [`evidence/milestone-5-2/TEST_REPORT.md`](evidence/milestone-5-2/TEST_REPORT.md) — Granular test log and SkillWallet screenshot checklist for Milestone 5.2
