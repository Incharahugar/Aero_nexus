# AeroNexus — Functional, Integration & Deployment Testing Report

This document summarizes actual verified test results for Milestone 5 Tasks **5.2** and **5.3**, explicitly distinguishing **live runtime tests**, **mocked/simulated tests**, **static checks**, and **blocked items**. No test outputs, URLs, or external deliveries are fabricated.

For the full raw test log of Task 5.2, see [`evidence/milestone-5-2/TEST_REPORT.md`](evidence/milestone-5-2/TEST_REPORT.md).

---

## 5.2.1 — Authentication & Airport Selection (`PARTIALLY PASSED`)

- **Live Express tests (`PASS`)**:
  - `GET /api/airports` → `200`, `dataSource: "sqlite"`, 6 airports (`DXB`, `FRA`, `HND`, `JFK`, `LHR`, `SIN`)
  - `GET /api/airports/<CODE>` → `200` for all 6 hubs
  - `GET /api/flights?airportId=<APT_ID>` → exact linked flights (`DXB`: 4, `FRA`: 2, `HND`: 2, `JFK`: 3, `LHR`: 4, `SIN`: 3)
  - `GET /api/gates` → `200`, 6 airport-linked gates
  - `GET /api/reports/analytics?airportId=<APT_ID>` → `200` for all 6 hubs
  - Invalid airport IDs (`ZZZ`, `INVALID!`, `../etc`) → `404 NOT_FOUND`
- **Flask Auth & RBAC (`BLOCKED` for live run; `PASS` static)**:
  - `backend/routes/auth.py`, `backend/auth/decorators.py`, and `backend/auth/security.py` passed `ast.parse` and manual review (scrypt hashing, dummy-hash timing guard, rate limiting, `token_version` revocation, CSRF checks, `@roles_required`).
  - Live Flask pytest execution (`cd backend && pytest tests/test_auth_and_db.py -v`) is **BLOCKED** in this container because `flask`/`pytest` are not installed. Express preview has no `/api/auth/*` routes (`404`).

## 5.2.2 — Disruption Detection & Simulation (`PASSED` with notes)

- **Live Express tests (`PASS`)**:
  - `GET /api/simulations` lists 7 scenarios (`DELAY_SPIKE`, `WEATHER_HOLD`, `GATE_OUTAGE`, `CANCEL_FLIGHT`, `DIVERT_FLIGHT`, `AIRPORT_DISRUPTION`, `CUSTOM`).
  - Valid simulations created across `WEATHER` (`HIGH`), `TECHNICAL` (`CRITICAL`), `SECURITY` (`MEDIUM`), `RUNWAY` (`LOW`), and `AIRPORT_DISRUPTION` (`APT-FRA-003` affecting `FLT-1002`, `FLT-1003`).
  - Invalid inputs (non-object JSON, unknown scenario/flight/airport/gate, negative/huge delay, invalid enum/severity, short reason) returned clean `400`/`404` responses.
  - Simulated disruptions appeared in `/api/disruptions`, `/api/dashboard/overview` (`counts.disruptions` / `activeDisruptions`), and `/api/notifications`.
- **Notes**: `OPERATIONAL` is not a supported `disruptionType` enum (`400 VALIDATION_ERROR`). Repeated simulations on the same flight are permitted without deduplication. Express preview holds simulation mutations in memory; SQLite (`backend/instance/aeronexus.db`) stayed unchanged at 4 disruptions / 9 flights (Flask persists to DB).

## 5.2.3 — Six-Agent Execution & Recovery Quality (`PASSED`)

- **Live Express tests (`PASS`)**:
  - `POST /api/pipeline/run` on seeded `DIS-6001` (`WF-55343114`, `27 ms`, `langgraph-js`) and simulated disruption (`WF-DFC1875E`) executed exact order:
    `flight_delay_agent` → `passenger_agent` → `gate_agent` → `baggage_agent` → `crew_agent` → `resolution_agent`.
  - All 6 agent outputs returned `200` with domain findings; final recommendation returned `overallPriority: "CRITICAL"`, `executionMode: "RECOMMENDATION_ONLY"`, and 10 prioritized actions.
  - Invalid disruption/flight/run IDs returned `404`; invalid JSON array and unknown agent returned `400`.
- **Failure handling (`PASS` static)**: Catch blocks across all 6 nodes record `status: 'FAILED'` and aggregate run status to `'PARTIAL_FAILURE'` when `totalErrors > 0` (or `'FAILED'` if resolution throws).

## 5.2.4 — Groq Fallback & Failure Handling (`PASSED` — Mocked + Missing-Key)

- **Live Express checks (`PASS`)**:
  - `GET /api/ai/providers` → Gemini primary (`gemini-helium`, `configured: true`) and Groq fallback (`llama-3.3-70b-versatile`, `configured: false`, `missingEnvVars: ["GROQ_API_KEY"]`).
  - `GROQ_API_KEY` absent from shell env and empty in `backend/.env`.
  - With `simulatePrimaryFailure: true` and `allowSimulatedFallback: true`: `200`, `mode: "SIMULATED"`, `fallbackUsed: true`.
  - With `allowSimulatedFallback: false`: `502 AI_ALL_PROVIDERS_FAILED` without crashing.
  - UI (`PassengerCommsView.tsx`) displays amber **`SIMULATED TEST MODE`** and **`Missing: GROQ_API_KEY`** warning.
- **Mocked unit tests (`PASS` — NOT real Groq calls)**:
  - HTTP `500`, `AbortError` timeout, invalid JSON, empty `choices`, schema-invalid JSON → all caught as `502` (`groq:FAILED` / `groq:TIMEOUT`), 0 secret leaks in errors or logs.
  - HTTP `503` + `allowSimulatedFallback: true` → deterministic `SIMULATED` fallback.
  - Valid mocked JSON response → parsed as `provider: "groq"`, `fallbackUsed: true`, `groq:SUCCESS`.
- **Real Groq API call**: **NOT RUN** (`GROQ_API_KEY` unset).

## 5.2.5 — WhatsApp & QR Check-In (`PASSED` — QR Live; Twilio Mocked)

- **WhatsApp / Twilio**:
  - Live `GET /api/communications/whatsapp/status` → `200`, `configured: true`, `configValid: true`, `contentSidConfigured: false`, `defaultDeliveryMode: "BODY"`, `messagesSentCount: 0`, 0 secrets leaked.
  - **Mocked** unit tests (`PASS`): missing credentials, malformed SIDs/token/ContentSID, E.164 phone validation, error classification (`21654`, `63016`, `401`/`20003`, `AbortError` timeout), mocked `201 QUEUED`, and `redactTwilioSecrets` scrubbing.
  - **Real WhatsApp delivery**: **NOT SENT** (avoided unauthorized messaging).
- **QR Check-In (Live Express)**:
  - Generated QR for `BKG-3007` (`201`, PNG data URL, 48h expiry). Signed token contains only `jti`, `purpose`, `bookingId`, `passengerId`, `flightId`, `bookingReference`, `iat`, `exp` — **zero sensitive PII**.
  - Inspect (`200`, `canCheckIn: true`), first validate (`200`, `travelStatus: "CHECKED_IN"`), replay validate (`409 ALREADY_CHECKED_IN`), tampered signature (`401 INVALID_SIGNATURE`), garbage (`401 INVALID_SIGNATURE`), missing token (`400 INVALID_TOKEN`), unknown booking (`404 NOT_FOUND`).
  - Expired token rejection (`401 TOKEN_EXPIRED`) verified statically in both `server/passengerComms.ts:865` and `backend/routes/communications.py:478`.
  - Express preview updates check-in status in runtime memory; Flask backend commits `booking.travel_status = TravelStatus.CHECKED_IN` to SQLite/DB.

## 5.3 — Public Deployment & Webhook Security

- **5.3.1 Ngrok token validator (`backend/scripts/start_ngrok.py --check-only`)**:
  - Missing token → exit `1` with clear guidance.
  - Placeholder token → exit `1` rejected.
  - Malformed token with whitespace → exit `1` rejected.
  - Valid-format mock token → token check passed (hidden), exit `1` with clear message that `ngrok` CLI is not installed in this container.
  - Invalid port → exit `1` rejected.
- **5.3.2 Public Ngrok tunnel**: **BLOCKED** in this container (`ngrok` CLI not installed; `flask`/`dotenv` not installed to launch standalone port `5000`). No public Ngrok URL was generated or claimed.
- **5.3.3 Webhook signature verification**:
  - **Mocked unit tests (`PASS`)**: missing `TWILIO_AUTH_TOKEN` (`503`), missing `X-Twilio-Signature` (`403`), invalid signature (`403`), valid HMAC-SHA1 signature (`ok: true, verified: true`), explicit disable flag (`verified: false`).
  - **Live Express tests (`PASS`)**: `POST /api/communications/whatsapp/webhook` and `/status-callback` reject missing/invalid signatures (`403`), JSON arrays (`400`), and `GET` (`404`).
  - **Live public Twilio callback**: **BLOCKED / NOT RUN** (no live Ngrok tunnel and no authorized live webhook test).
- **5.3.4 Operational Reports & Documentation (`PASSED`)**:
  - **Live UI & Data Integration (`PASS`)**:
    - Disruption Records table: displays seeded disruptions (`DIS-6001`, `DIS-6002`, `DIS-6003`, `DIS-6004`) with severity badges, resolution status, affected flights, delay minutes, and root-cause summaries.
    - Recovery Action Plans & Outcomes table: displays recovery action plans (`REC-9001`, `REC-9002`, `REC-9003`, etc.) with strategy badges (`GATE_SWAP`, `CREW_CALLOUT`, `AIRCRAFT_SWAP`), execution status, estimated recovery duration, assigned operational teams, and passenger impact assessments.
    - Airport & Date Filtering: verifies filtering by hub (`ALL`, `JFK`, `LHR`, `FRA`, `DXB`, `SIN`, `HND`) dynamically narrows displayed records and recalculates summary KPIs.
  - **Export Capabilities (`PASS`)**:
    - **CSV Export**: generates multi-section CSV with KPI summary header, followed by `# DISRUPTION RECORDS` and `# RECOVERY ACTION PLANS & OUTCOMES` data rows.
    - **JSON Export**: generates structured export containing summary KPIs, disruption list, and recovery plan list.
    - **PDF Export ("Print / Save PDF")**: triggers browser print layout engine formatted with `@media print` CSS hiding navigation headers and button controls for clean executive PDF generation.
  - **Documentation Verified (`PASS`)**:
    - Updated `README.md`, `DEPLOYMENT.md` (with Windows Waitress WSGI instructions), `TESTING.md`, `SYSTEM_ARCHITECTURE.md`, `OPERATIONAL_REPORT.md`, and `evidence/milestone-5-3/EVIDENCE_GUIDE.md`.
- **Regression Checks (`PASS`)**:
  - `python3 backend/scripts/init_db.py --verify-only` → `CONNECTED`, `PRAGMA integrity_check: OK`, `0` FK violations, `6` airports.
  - `python3 -m compileall -q backend` → exit `0`.
  - `python3 -m unittest backend/scripts/test_airport_db.py -q` → **5/5 OK**.
  - `python3 -m unittest backend/test_opensky_auth.py -q` → **15/15 OK**.
  - `npm run build` (`compile_applet`) & `tsc --noEmit` (`lint_applet`) → **PASS** (verified zero compile or lint errors).
