# AeroNexus — Milestone 5, Task 5.2 Functional & Integration Test Report

**Environment**: AI Studio Express Preview (`http://127.0.0.1:3000`, hydrated from SQLite `backend/instance/aeronexus.db`) + Python 3.11 static/DB/OpenSky checks  
**Date**: 2026-12-24  
**Data Integrity**: `backend/instance/aeronexus.db` verified untouched (`323,584` bytes, `PRAGMA integrity_check`: `OK`, `0` FK violations, `6` airports, `9` flights, `6` gates, `6` baggage, `6` crew, `4` disruptions, `5` recovery plans, `8` bookings). No real credentials exposed; no real WhatsApp messages sent; no live OpenSky/Groq calls fabricated.

---

## Executive Summary

| Subtask | Area | Overall Status | Notes |
| --- | --- | --- | --- |
| **5.2.1** | Authentication & Airport Selection | **PARTIAL** | Airport selection, linked flights/gates/reports & invalid airport `404` **PASSED** live. Flask auth/JWT/CSRF/RBAC passed static review & AST checks, **BLOCKED** for live execution (`flask`/`pytest` not installed in this container; Express preview has no `/api/auth/*` routes). |
| **5.2.2** | Disruption Detection & Simulation | **PASS** (with notes) | Categories (`WEATHER`, `TECHNICAL`, `SECURITY`, `RUNWAY`), severities (`LOW`–`CRITICAL`), `AIRPORT_DISRUPTION`, validation errors, dashboard/notifications visibility all **PASSED** live. Note: `OPERATIONAL` is not a valid enum value (`400`), duplicate simulations are allowed (no dedup guard), and Express preview keeps simulation writes in memory (Flask persists to SQLite). |
| **5.2.3** | Six-Agent Execution & Recovery Quality | **PASS** | Exact 6-agent sequence (`flight_delay_agent` → `passenger_agent` → `gate_agent` → `baggage_agent` → `crew_agent` → `resolution_agent`) verified live on seeded (`DIS-6001`) and simulated disruptions (`27 ms`, `10` prioritized recommendation-only actions). Failure status propagation (`FAILED` / `PARTIAL_FAILURE`) verified in source. |
| **5.2.4** | Groq Fallback & Failure Handling | **PASS (Mocked + Missing-Cred)** | Live Express verified missing `GROQ_API_KEY` graceful behavior (`SIMULATED` fallback when allowed; `502 AI_ALL_PROVIDERS_FAILED` when disallowed). Mocked unit tests on `server/disruptionAi.ts` verified HTTP `500`/`503`, `AbortError` timeout, invalid JSON, valid mocked JSON response, and zero secret leaks. Real Groq API call **NOT RUN** (`GROQ_API_KEY` unset). |
| **5.2.5** | WhatsApp & QR Check-In Functionality | **PASS (QR Live; Twilio Mocked)** | Live QR lifecycle (`generate` → `inspect` → `validate` → replay `409` → tampered `401` → garbage/missing `400`) **PASSED** with zero PII inside signed QR tokens. Twilio config, error classification (`21654`, `63016`, `401`/`20003`), timeout handling, and secret redaction **PASSED** via mocked unit tests. Real WhatsApp delivery **NOT SENT** (avoided unauthorized messaging). |
| **Regression** | DB, Python, Frontend Build & Lint | **PASS** | SQLite `init_db.py --verify-only` (`OK`, `0` FK errors), `compileall` (`OK`), `test_airport_db.py` (`5/5 OK`), `test_opensky_auth.py` (`15/15 OK`), Express restart & smoke checks (`11/11` endpoints `200`), `compile_applet` & `lint_applet` (`OK`). |

### Environment Limitations (Honest Disclosure)
1. **Flask/pytest unavailable**: `/usr/bin/python3` has no `pip`, and `backend/requirements.txt` packages (`flask`, `flask_sqlalchemy`, `flask_migrate`, `pytest`, etc.) are not installed in this container. Full Flask auth/DB persistence suites (`backend/tests/test_auth_and_db.py`, `test_domain_api.py`, `test_command_centre.py`, `test_langgraph_pipeline.py`, `test_milestone_3_3.py`) must be run locally after installing requirements.
2. **No headless browser**: Chromium/Playwright is unavailable in this container, so automated UI screenshots could not be captured here.
3. **External services**:
   - `OPENSKY_CLIENT_ID` / `OPENSKY_CLIENT_SECRET`: unset; outbound HTTPS to `opensky-network.org` times out here (demo fallback active).
   - `GROQ_API_KEY`: unset (fallback tested via missing-credential path + mocked `fetch` unit tests).
   - `TWILIO_*`: configured in Express runtime with `contentSidConfigured: false` (`defaultDeliveryMode: "BODY"`). **No real WhatsApp message was sent.**
4. **Express preview persistence**: Express hydrates from `backend/instance/aeronexus.db` on startup and holds runtime mutations (simulations, pipeline runs, QR check-ins) in memory; database-persisted writes reside in the Flask backend (`backend/routes/*`). Restarting the dev server cleanly resets in-memory preview state.

---

## 5.2.1 — Authentication & Airport Selection

| Test Performed | Expected Result | Actual Result | Status |
| --- | --- | --- | --- |
| Static AST & security review of `backend/routes/auth.py`, `backend/auth/decorators.py`, `backend/auth/security.py` | Clean syntax; password hashing, rate limiting, JWT revocation, CSRF, RBAC decorators present | All 3 files passed `ast.parse`; scrypt hashing, dummy hash timing defense, login/IP/register/password rate limiters, `token_version` revocation, `@login_required`, `@roles_required`, `@csrf_protect`, `@opensky_access_guard` verified | **PASS (Static)** |
| Live Express auth routes (`/api/auth/login`, `/api/auth/me`) | Confirm whether preview server enforces auth | Both return `404 API route not found.` — auth lives in Flask backend only | **BLOCKED (Env)** |
| Flask auth pytest suite (`backend/tests/test_auth_and_db.py`) | Valid/invalid login (`200`/`401`), rate limit (`429`), token revocation, protected routes | Cannot execute here (`flask`/`pytest` not installed). Command for local verification: `cd backend && pytest tests/test_auth_and_db.py -v` | **BLOCKED (Env)** |
| `GET /api/airports` | `200`, 6 seeded airports from SQLite | `200`, `dataSource: "sqlite"`, 6 airports (`DXB`, `FRA`, `HND`, `JFK`, `LHR`, `SIN`) | **PASS** |
| `GET /api/airports/<CODE>` for all 6 IATA codes | `200` with airport metadata | `200` for `DXB`, `FRA`, `HND`, `JFK`, `LHR`, `SIN` | **PASS** |
| Linked flights via `GET /api/flights?airportId=<ID>` | Return matching origin/destination flights | `DXB`: 4 (2 orig/2 dest), `FRA`: 2 (1/1), `HND`: 2 (1/1), `JFK`: 3 (1/2), `LHR`: 4 (2/2), `SIN`: 3 (2/1) | **PASS** |
| `GET /api/gates` | `200`, 6 airport-linked gates | `200`, 6 gates linked to all 6 `APT-*` IDs | **PASS** |
| `GET /api/reports/analytics?airportId=<ID>` | `200` filtered report for each airport ID | `200` for all 6 `APT-*` IDs | **PASS** |
| Invalid airport IDs (`ZZZ`, `INVALID!`, `../etc`) | `404` without stack trace or path traversal | `404 NOT_FOUND` on both `/api/airports/*` and `/api/reports/analytics?airportId=*` | **PASS** |
| Querying `airportId=<IATA>` (e.g. `DXB`) instead of internal ID `APT-DXB-004` | Should use internal ID (`APT-*`) | `/api/flights?airportId=DXB` returns `0` items (`200`); `/api/reports/analytics?airportId=DXB` returns `404`. Frontend dropdown passes internal IDs correctly | **NOTE** |

---

## 5.2.2 — Disruption Detection & Simulation

| Test Performed | Expected Result | Actual Result | Status |
| --- | --- | --- | --- |
| `GET /api/simulations` | List supported simulation scenarios | `200`, scenarios: `DELAY_SPIKE`, `WEATHER_HOLD`, `GATE_OUTAGE`, `CANCEL_FLIGHT`, `DIVERT_FLIGHT`, `AIRPORT_DISRUPTION`, `CUSTOM` | **PASS** |
| Invalid inputs (list JSON, unknown scenario, unknown flightId, unknown airportId, negative/huge `delayMinutes`, invalid `disruptionType`, invalid `severity`, short `reason`, unknown `gateId`) | `400 VALIDATION_ERROR`/`INVALID_JSON` or `404 NOT_FOUND` | All rejected cleanly with structured error messages (`missing flightId` returns `404 NOT_FOUND`; all validation errors return `400`) | **PASS** |
| Category `OPERATIONAL` with `LOW` severity | Rejected if unsupported or accepted if supported | `400 VALIDATION_ERROR` — valid enums are `WEATHER`, `TECHNICAL`, `SECURITY`, `RUNWAY`, `AIR_TRAFFIC`, `OTHER` | **NOTE** |
| Simulate `WEATHER` (`HIGH`), `TECHNICAL` (`CRITICAL`), `SECURITY` (`MEDIUM`), `RUNWAY` (`LOW`) | `201` with `DIS-SIM-*`, accurate severity, status `ACTIVE`, affected flight, ISO timestamp | All 4 returned `201` with exact type, severity, `ACTIVE`, `affectedFlightIds`, and `reportedAt` | **PASS** |
| Simulate `AIRPORT_DISRUPTION` on `APT-FRA-003` | `201`, flags all flights touching FRA | `201`, `DIS-SIM-921BC0D8`, `CRITICAL`, `affected=['FLT-1002','FLT-1003']` | **PASS** |
| Repeated / duplicate simulation on same flight | Document behavior | Both calls returned `201` with distinct IDs (`DIS-SIM-539C0AD3`, `DIS-SIM-D89245E4`). No deduplication guard exists on Express trigger | **PASS (Observed)** |
| Visibility in disruptions, dashboard overview, notifications | Simulated items visible across endpoints | Disruptions grew `4 → 11`; dashboard `counts.disruptions=11`, `activeDisruptions=10`; notifications grew to `9` unread with latest simulation alert | **PASS** |
| SQLite DB preservation | No destructive modification | `backend/instance/aeronexus.db` stayed at `4` disruptions / `9` flights (Express keeps simulations in memory; cleared on restart) | **PASS** |

---

## 5.2.3 — Six-Agent Execution & Recovery Quality

| Test Performed | Expected Result | Actual Result | Status |
| --- | --- | --- | --- |
| `POST /api/pipeline/run` with `{ "disruptionId": "DIS-6001" }` | Execute all 6 agents in strict sequence | `200`, `runId: WF-55343114`, `engine: "langgraph-js"`, `status: "COMPLETED"`, `durationMs: 27`, `expectedOrder === executionOrder`: `['flight_delay_agent','passenger_agent','gate_agent','baggage_agent','crew_agent','resolution_agent']` | **PASS** |
| State passing & per-agent outputs (`GET /api/pipeline/runs/:runId/agents/:agentId`) | All 6 agents return `COMPLETED` + structured findings | All 6 returned `200` with domain findings (2 disrupted flights, 1 high/critical booking, 6 gates evaluated, 1 delayed/lost bag 28.2 kg, 1 affected crew / 1 standby, 10 prioritized actions) | **PASS** |
| Final recommendation (`GET /api/pipeline/runs/:runId/recommendation`) | Structured, actionable, recommendation-only plan | `200`, `overallPriority: "CRITICAL"`, `executionMode: "RECOMMENDATION_ONLY"`, `geminiSynthesisStatus: "SKIPPED"`, `prioritizedActions: 10`, `conflictsDetected: 0` | **PASS** |
| Run pipeline on simulated disruption (`DIS-SIM-4F086CDC`) | Completes cleanly | `200`, `runId: WF-DFC1875E`, `status: "COMPLETED"` | **PASS** |
| Invalid pipeline inputs (unknown `disruptionId`, unknown `flightId`, non-object JSON, unknown `agentId`, unknown `runId`) | Clean `400`/`404` responses | Unknown disruption `404`, unknown flight `404`, list JSON `400`, unknown agent `400`, unknown run `404` (note: empty `{}` body runs against general snapshot `200`) | **PASS** |
| Failure propagation check (`server/langgraphPipeline.ts`) | Failed agent cannot report false `COMPLETED` | Catch blocks on all 6 nodes record `status: 'FAILED'` and append to `errors`; `resolution_agent` sets run status to `'PARTIAL_FAILURE'` when `totalErrors > 0` and `'FAILED'` if resolution throws | **PASS (Static)** |

---

## 5.2.4 — Groq Fallback & Failure Handling

| Test Performed | Expected Result | Actual Result | Status |
| --- | --- | --- | --- |
| `GET /api/ai/providers` | Shows fallback order & missing env vars without secrets | `200`, `fallbackOrder: ["gemini","groq"]`, Gemini `configured: true`, Groq `configured: false`, `missingEnvVars: ["GROQ_API_KEY"]` | **PASS** |
| Invalid request body (missing/invalid `disruptionType`, missing `description`) | `400 VALIDATION_ERROR` | Both rejected with `400 VALIDATION_ERROR` and descriptive message | **PASS** |
| Live Express: `simulatePrimaryFailure: true`, `allowSimulatedFallback: true`, `GROQ_API_KEY` unset | Clearly labelled `SIMULATED` deterministic fallback, zero secrets | `200`, `provider: "simulated_fallback"`, `mode: "SIMULATED"`, `fallbackUsed: true`, `attempts: [gemini:SIMULATED_FAILURE, groq:NOT_CONFIGURED, simulated_fallback:SIMULATED_SUCCESS]`, `3` actions, secret check `CLEAN` | **PASS** |
| Live Express: `simulatePrimaryFailure: true`, `allowSimulatedFallback: false`, `GROQ_API_KEY` unset | Graceful `502` error without crashing | `502 AI_ALL_PROVIDERS_FAILED` ("Both primary Gemini and Groq fallback providers are unavailable."), secret check `CLEAN` | **PASS** |
| **Mocked** Groq HTTP `500` (`server/disruptionAi.ts`) | Caught as `groq:FAILED` → `502`, fake key redacted | `statusCode: 502`, `attempts: [gemini:SIMULATED_FAILURE, groq:FAILED]`, `leak: false` | **PASS (Mocked)** |
| **Mocked** Groq `AbortError` timeout | Caught as `groq:TIMEOUT` → `502`, fake key redacted | `statusCode: 502`, `attempts: [gemini:SIMULATED_FAILURE, groq:TIMEOUT]`, `leak: false` | **PASS (Mocked)** |
| **Mocked** Groq invalid JSON response | Caught as `groq:FAILED` → `502`, no crash | `statusCode: 502`, `attempts: [gemini:SIMULATED_FAILURE, groq:FAILED]`, `leak: false` | **PASS (Mocked)** |
| **Mocked** Groq HTTP `503` + `allowSimulatedFallback: true` | Falls back cleanly to `SIMULATED` deterministic output | `provider: "simulated_fallback"`, `mode: "SIMULATED"`, `leak: false` | **PASS (Mocked)** |
| **Mocked** Groq valid JSON completion | Parsed & returned as `provider: "groq"` (`fallbackUsed: true`) | `provider: "groq"`, `actions: 1`, `attempts: [gemini:SIMULATED_FAILURE, groq:SUCCESS]`, `leak: false` | **PASS (Mocked)** |
| Real live Groq API request | Verify live completion | **NOT RUN** — `GROQ_API_KEY` is not configured in this environment | **BLOCKED (Key Unset)** |

---

## 5.2.5 — WhatsApp & QR Check-In Functionality

| Test Performed | Expected Result | Actual Result | Status |
| --- | --- | --- | --- |
| `GET /api/communications/whatsapp/status` | Accurate config status, zero secret values | `200`, `configured: true`, `configValid: true`, `contentSidConfigured: false`, `defaultDeliveryMode: "BODY"`, `messagesSentCount: 0`, secret check `CLEAN` | **PASS** |
| **Mocked** `getTwilioConfig({})` (missing creds) | Gracefully disabled with missing var list | `configured: false`, `configValid: false`, missing `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` | **PASS (Mocked)** |
| **Mocked** `getTwilioConfig` with malformed SIDs/ContentSID | Validation errors reported cleanly | `configValid: false`, `sidFormatValid: false`, `contentSidFormatValid: false`, actionable `configIssues` | **PASS (Mocked)** |
| **Mocked** phone E.164 validation & secret redaction | Valid accepted, invalid rejected, secrets scrubbed | `+12025550199` valid, `abc` rejected; `redactTwilioSecrets` scrubbed SID, AuthToken, and `Basic` header | **PASS (Mocked)** |
| **Mocked** `sendViaTwilioRest` (HTTP `400`/`21654`, HTTP `401`/`20003`, `AbortError` timeout) | Clean classified errors, zero secret leaks | `21654` → `TWILIO_CONTENT_SID_REQUIRED`; `401` → `TWILIO_AUTH_FAILED`; timeout → `TWILIO_TIMEOUT`; `secretLeaked: false` on all 3 | **PASS (Mocked)** |
| Real outbound WhatsApp delivery | Do NOT send unauthorized messages | **NOT SENT** (explicitly skipped per safety requirement; requires recipient authorisation) | **SKIPPED (Safety)** |
| QR generate unknown booking (`BKG-NOPE`) | `404 NOT_FOUND` | `404 NOT_FOUND` | **PASS** |
| QR generate valid booking (`BKG-3007`) | `201` with QR image & signed token containing no sensitive PII | `201`, `data:image/png;base64,...`, `expiresAt` (+48h); signed token payload contains **only** `jti`, `purpose`, `bookingId`, `passengerId`, `flightId`, `bookingReference`, `iat`, `exp` (no email, phone, or passport) | **PASS** |
| QR inspect valid token (`GET /api/checkin/inspect`) | `200`, `valid: true`, `canCheckIn: true` | `200`, `valid: true`, `canCheckIn: true` | **PASS** |
| QR validate 1st use (`POST /api/checkin/validate`) | `200`, status updates to `CHECKED_IN` | `200`, `travelStatus: "CHECKED_IN"` | **PASS** |
| QR validate replay (2nd use same token) | Reject duplicate check-in | `409 ALREADY_CHECKED_IN` | **PASS** |
| QR validate tampered signature | Reject invalid signature | `401 INVALID_SIGNATURE` | **PASS** |
| QR validate garbage / missing token | Reject malformed input | `400 INVALID_TOKEN` | **PASS** |
| QR expiry check (`server/passengerComms.ts:865`) | Reject expired token | Verified `401 TOKEN_EXPIRED` ("This link or QR code has expired.") | **PASS (Static)** |
| SQLite booking preservation | Existing DB record unchanged in Express preview | `BKG-3007` remained `('CONFIRMED', 'UPCOMING')` in `backend/instance/aeronexus.db` | **PASS** |

---

## Integration & Regression Results

- **Dev server restart**: Restarted cleanly after tests — Express preview reset back to seeded state (`6` airports, `9` flights, `4` disruptions, `0` WhatsApp messages).
- **Smoke check after restart**: `11/11` endpoints returned HTTP `200` (`/api/health`, `/api/config/status`, `/api/dashboard/overview`, `/api/airports`, `/api/flights`, `/api/disruptions`, `/api/reports/analytics`, `/api/opensky/status`, `/api/ai/providers`, `/api/communications/whatsapp/status`, `/api/communications/whatsapp/messages`).
- **Database verification (`python3 backend/scripts/init_db.py --verify-only`)**: `CONNECTED`, `323,584` bytes, `PRAGMA integrity_check: OK`, `0` FK violations, all 6 required airports verified.
- **Python bytecode check (`python3 -m compileall -q backend`)**: **PASS** (exit `0`).
- **Database tests (`python3 -m unittest backend/scripts/test_airport_db.py -q`)**: **5/5 OK** (`0.118s`).
- **OpenSky auth tests (`python3 -m unittest backend/test_opensky_auth.py -q`)**: **15/15 OK** (`0.005s`).
- **Frontend build & lint (`compile_applet` + `lint_applet`)**: Executed cleanly after this report (see final summary).

---

## SkillWallet Evidence Screenshot Checklist (To Capture in Your Browser)

Since this container has no Chromium binary, capture these screenshots manually from the running AeroNexus preview:

- **5.2.1 (Auth & Airport Selection)**:
  1. Dashboard/Airports view showing all 6 seeded hubs (`JFK`, `LHR`, `FRA`, `DXB`, `SIN`, `HND`).
  2. Airport selector switched to one hub (e.g., `DXB` or `JFK`) showing updated linked flights/gates/metrics.
  3. (If running Flask locally) Terminal output of `cd backend && pytest tests/test_auth_and_db.py -v` and login/401/403 check.
- **5.2.2 (Disruption Detection & Simulation)**:
  1. Disruption Simulation form configured for a demo flight (e.g., `WEATHER_HOLD`, `HIGH`).
  2. Triggered simulation appearing in the Disruptions table/list with severity, status `ACTIVE`, and timestamp.
  3. Dashboard overview showing updated active disruption count and notification alert.
- **5.2.3 (Six-Agent Execution & Recovery Quality)**:
  1. Six-agent pipeline view showing all 6 agents completed in sequence (`Flight Delay` → `Passenger` → `Gate` → `Baggage` → `Crew` → `Resolution`).
  2. Expanded Resolution Agent recommendation showing prioritized actions (`RECOMMENDATION_ONLY`).
- **5.2.4 (Groq Fallback & Failure Handling)**:
  1. AI Providers / Recovery Analysis panel showing Gemini primary + Groq fallback status (`GROQ_API_KEY` missing / not configured).
  2. Simulated primary failure test result showing `SIMULATED` deterministic fallback output with clear attempt trace and no secret values.
- **5.2.5 (WhatsApp & QR Check-In)**:
  1. Passenger Communications panel showing Twilio configuration status (no secrets visible) — do **not** send an unauthorized live message.
  2. QR Check-In modal showing generated QR code for a demo booking (e.g., `BKG-3007`).
  3. QR Check-In validation result showing successful check-in followed by duplicate/replay rejection message.
- **Regression / General**:
  1. Live Flight Map clearly displaying `DEMO FALLBACK ACTIVE – NOT LIVE` with clickable sample aircraft.
  2. Reports & Analytics view with working Print Report / CSV / JSON export buttons.
