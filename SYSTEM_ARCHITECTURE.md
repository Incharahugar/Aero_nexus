# AeroNexus — System Architecture

## 1. High-Level Architecture

AeroNexus supports two compatible backend runtimes serving the same REST API contract (`/api/*`) to a React + TypeScript SPA:

```text
┌──────────────────────────────────────────────────────────┐
│            React 19 + TypeScript + Vite SPA              │
│  Overview | Live Map | Disruptions | 6-Agent Pipeline |  │
│  Passenger Comms (WhatsApp & QR) | Reports & Analytics   │
└──────────────────────────┬───────────────────────────────┘
                           │ HTTPS / JSON (VITE_OPENSKY_API_BASE_URL optional)
            ┌──────────────┴──────────────┐
            ▼                             ▼
┌───────────────────────────┐   ┌───────────────────────────────┐
│ Express Preview Server    │   │ Standalone Flask Backend      │
│ (Node.js / port 3000)     │   │ (Python 3.11 / port 5000)     │
│ - Hydrates from SQLite    │   │ - SQLAlchemy + Flask-Migrate  │
│ - Runtime memory writes   │   │ - Full DB write persistence   │
│ - LangGraph JS 6-agent    │   │ - Auth/JWT/CSRF/RBAC          │
│ - OpenSky / AI / Twilio   │   │ - Waitress (Win) / Gunicorn   │
└─────────────┬─────────────┘   └───────────────┬───────────────┘
              └──────────────┬──────────────────┘
                             ▼
            ┌─────────────────────────────────┐
            │ SQLite (default) / PostgreSQL   │
            │ backend/instance/aeronexus.db   │
            └─────────────────────────────────┘
```

## 2. Frontend Modules (`src/`)

- `App.tsx` — Navigation shell, airport selection context, modal orchestration
- `OverviewView.tsx` — Operational KPIs, airport summary, disruptions & history feeds
- `LiveFlightMap.tsx`, `OpenSkyAuthPanel.tsx`, `OpenSkyStatesPanel.tsx` — Interactive radar map with explicit **`DEMO FALLBACK ACTIVE – NOT LIVE`** badge and aircraft inspection drawer
- `PipelineView.tsx` — Six-agent execution tracker, per-agent findings, and resolution plan viewer
- `DisruptionAiPanel.tsx` — Single-disruption AI analysis with Gemini → Groq fallback test toggle
- `PassengerCommsView.tsx` — Twilio status & warnings, WhatsApp dispatch UI, QR check-in generator/scanner, rebooking links
- `ReportsAnalyticsView.tsx` — Operational reports & analytics dashboard:
  - Disruption records table (severity badges, status, delay minutes, summary)
  - Recovery action plans & outcomes table (strategy badges, execution status, estimated recovery duration, assigned teams, impact assessment)
  - Interactive airport filters (`ALL`, `JFK`, `LHR`, `FRA`, `DXB`, `SIN`, `HND`) and date-range picker
  - Multi-section CSV export containing KPI summaries, full disruption records, and recovery action plans
  - Structured JSON export for auditing
  - Executive PDF export via browser print layout engine (`Print / Save PDF` with dedicated print stylesheet)

## 3. Database Structure (`backend/instance/aeronexus.db`)

Schema managed via `backend/migrations_sql/001_initial_schema.sql` (`schema_migrations` tracking) and SQLAlchemy models in `backend/models/`:

- **Core Operations**: `airports` (6 hubs), `flights` (9), `gates` (6), `baggage` (6), `crew` (6)
- **Disruption & Recovery**: `disruptions` (4), `recovery_plans` (5), `operational_history` (6), `disruption_thresholds` (1), `notifications` (3)
- **Passengers & Comms**: `passengers` (6), `bookings` (8), `whatsapp_messages`, `passenger_action_tokens`
- **Auth & Audit (Flask)**: `users`, `revoked_tokens` (plus migration/state metadata)

Foreign keys are enabled (`PRAGMA foreign_keys = ON`) with `0` integrity or FK violations verified.

## 4. Six-Agent Recovery Pipeline

Implemented in `server/langgraphPipeline.ts` (LangGraph JS) and `backend/routes/pipeline.py` (Python LangGraph):

1. **`flight_delay_agent`** — Analyzes disrupted flights against delay thresholds and classifies highest severity.
2. **`passenger_agent`** — Maps impacted active bookings and high/critical passenger impacts.
3. **`gate_agent`** — Audits gate availability, maintenance closures, and affected turnarounds.
4. **`baggage_agent`** — Scans baggage weight and flags `DELAYED`/`LOST` handling risks.
5. **`crew_agent`** — Reviews impacted crew assignments, scheduling conflicts, and standby availability.
6. **`resolution_agent`** — Aggregates findings, detects cross-agent conflicts, optionally invokes AI synthesis, and emits a prioritized `RECOMMENDATION_ONLY` recovery plan (never auto-executes mutations).

If any agent throws, its status is recorded as `FAILED` and the overall run status transitions to `PARTIAL_FAILURE` (or `FAILED` if `resolution_agent` fails).

## 5. External Integrations & Safety Boundaries

- **OpenSky Network OAuth2** (`server/openskyAuth.ts`, `backend/opensky_auth.py`): Backend-only client-credentials token exchange with endpoint allowlist validation. Falls back cleanly to static demo aircraft when credentials are missing or upstream times out.
- **Gemini Primary → Groq Fallback** (`server/disruptionAi.ts`, `backend/routes/ai.py`): Automatically tries Groq if Gemini fails/times out or simulation is requested; falls back to explicitly labelled `SIMULATED` deterministic output if permitted, or returns `502 AI_ALL_PROVIDERS_FAILED` without leaking keys.
- **Twilio WhatsApp & Webhooks** (`server/passengerComms.ts`, `backend/routes/communications.py`): Supports Body and Content Template modes, error classification (`21654`, `63016`, `20003`/401, timeout), secret redaction, and HMAC-SHA1 `X-Twilio-Signature` validation on `/api/communications/whatsapp/webhook` and `/status-callback`.
- **QR Check-In & Rebooking**: HMAC-SHA256 signed compact tokens containing only non-PII identifiers (`jti`, `purpose`, `bookingId`, `passengerId`, `flightId`, `bookingReference`, `iat`, `exp`). Server-side checks enforce signature validity, purpose match, expiration, and single-use replay rejection.
- **Ngrok Public Tunnel** (`backend/scripts/start_ngrok.py`): Reads `NGROK_AUTHTOKEN` from env/`backend/.env` only, validates format before launching `ngrok http http://127.0.0.1:<port>`, and passes the token via child environment only.
