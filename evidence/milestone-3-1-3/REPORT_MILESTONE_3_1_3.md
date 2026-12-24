# AeroNexus – Milestone 3.1.3: Dashboard and REST API Endpoints

## 1. Implementation Overview

SkillWallet Subtask 3.1.3 adds the **Airport Command Centre Dashboard** and consolidated **JSON REST API endpoints** for operational data, disruption simulations, AI agent execution, and notification management inside the existing **AeroNexus** codebase.

All existing features, database tables, authentication (`PyJWT` + HttpOnly cookies + CSRF protection + RBAC), OpenSky OAuth2 integration, and Disruption Engine rules were preserved. Both backends share the same REST API contract:

- **Flask Backend (`backend/`, port 5000):** Persistent SQLAlchemy/SQLite implementation with JWT authentication, CSRF protection on cookie sessions, RBAC (`VIEWER` read-only, `OPERATOR` mutate, `ADMIN` delete), and pytest coverage (`backend/tests/test_command_centre.py`).
- **Express Preview Backend (`server.ts` + `server/commandCentre.ts`, port 3000):** Live runtime implementation used inside the AI Studio preview environment, seeded from `src/db/seed.ts` and connected directly to the real detection engine and Gemini AI (`gemini-helium`) service.

---

## 2. Airport Command Centre Dashboard Features (`src/components/OverviewView.tsx`)

- **Live Operational Health Indicator:** Displays overall status (`Normal`, `Delayed`, `Disrupted`, `Critical`), active data source (`Flask SQLite API` or `Express Runtime API`), last updated UTC timestamp, and a **Refresh API** button.
- **Loading, Empty & Error States:** Explicit loading indicator, empty-state messaging when records are absent, and alert banner with **Retry** on API errors.
- **Summary Metrics Strip:** Live counts for Airports, Flights, Gates, Active Disruptions, Recovery Plans, Passengers, Bookings, and Unread Alerts.
- **Airport Operational Status Grid:** Per-airport rollups covering flights, delayed flights, available/total gates, active disruptions, and health badge.
- **Disruption Simulation Panel:** Allows triggering `DELAY_SPIKE`, `WEATHER_HOLD`, `GATE_OUTAGE`, `CANCEL_FLIGHT`, or `DIVERT_FLIGHT` scenarios with flight, delay, and reason parameters, immediately displaying the API result and refreshing the dashboard.
- **AI Agent Execution Panel:** Lists configured agents from `GET /api/agents` and executes `disruption-detection-agent`, `gemini-recovery-advisor` (real Gemini analysis), or `notification-dispatch-agent` via `POST /api/agents/execute`.
- **Active Disruptions & Recovery Plans Feed:** Displays unresolved disruptions with severity dots and linked recovery plans.
- **Operational Notifications Panel:** Filter (`All` / `Unread`), create alert inline, mark individual alert read, acknowledge, mark all read, and delete (admin/preview).
- **Gate Status & Flight/Booking Previews:** Live gate cards, flight operations table, recent bookings table, and entity-relationship model link.

---

## 3. REST API Endpoints and Purposes

| Area | Method & Path | Purpose | Flask RBAC |
| --- | --- | --- | --- |
| Operational Data | `GET /api/dashboard/overview` | Consolidated dashboard snapshot with overall status, airport rollups, flights, gates, disruptions, recovery plans, notifications, counts, and breakdowns | VIEWER, OPERATOR, ADMIN |
| Operational Data | `GET /api/dashboard/summary` | Counts (including notifications/unread), status breakdowns, and recent operational history | VIEWER, OPERATOR, ADMIN |
| Operational Data | `GET /api/airports`, `/api/flights`, `/api/gates`, `/api/disruptions`, `/api/recovery-plans`, `/api/operational-history` | Structured JSON retrieval for domain entities (with filtering on Flask and status/severity filters on Express) | VIEWER, OPERATOR, ADMIN |
| Simulation | `GET /api/simulations` | Lists supported simulation scenarios and simulation run history | VIEWER, OPERATOR, ADMIN |
| Simulation | `POST /api/simulations/trigger` | Triggers a disruption simulation, updates affected flight/gate state, creates disruption + detection history + unread notification, returns JSON result | OPERATOR, ADMIN |
| AI Agents | `GET /api/agents` | Returns catalog of available AeroNexus agents and configuration status | VIEWER, OPERATOR, ADMIN |
| AI Agents | `POST /api/agents/execute` | Executes `disruption-detection-agent`, `gemini-recovery-advisor` (real Gemini `gemini-helium` Interactions API — returns HTTP 503 if unconfigured), or `notification-dispatch-agent` | OPERATOR, ADMIN |
| Notifications | `GET /api/notifications` | Retrieves notifications (supports `status`, `severity`, `category`, `limit`) with `unreadCount` and `totalCount` | VIEWER, OPERATOR, ADMIN |
| Notifications | `POST /api/notifications` | Creates a validated operational notification | OPERATOR, ADMIN |
| Notifications | `PATCH /api/notifications/:id` | Updates notification status (`UNREAD`, `READ`, `ACKNOWLEDGED`) and `readAt` timestamp | OPERATOR, ADMIN |
| Notifications | `POST /api/notifications/mark-all-read` | Marks all unread notifications as `READ` | OPERATOR, ADMIN |
| Notifications | `DELETE /api/notifications/:id` | Deletes a notification | ADMIN |

All responses on these routes include `Cache-Control: no-store`.

---

## 4. Frontend and Backend Integration

- `src/lib/backendApi.ts` provides typed clients (`getDashboardOverview`, `simulations`, `agents`, `notifications`) that route to **Flask** (with in-memory `Authorization: Bearer` JWT and `X-CSRF-Token`) when authenticated, and fall back to the same-origin **Express** `/api/...` runtime when Flask is unavailable.
- `src/App.tsx` passes `isFlaskConnected`, `canMutate`, `canAdmin`, and `onBackendMutated` into `OverviewView`.
- Existing registration, login, logout revocation, protected routes, and all 10 relational CRUD modules remain intact.

---

## 5. Testing Performed and Actual Results

### Executed Live Against Express Runtime (`http://127.0.0.1:3000`)
- **Result: 24/24 checks PASSED** (see `evidence/milestone-3-1-3/08_test_summary.txt`).
- Operational data: `GET /api/dashboard/overview` (HTTP 200, `overallStatus=CRITICAL`, `Cache-Control: no-store`), plus `airports`, `flights`, `gates`, `disruptions`, `recovery-plans` (all HTTP 200).
- Simulation: `POST /api/simulations/trigger` (`WEATHER_HOLD` on `FLT-1002`, 80 min → HTTP 201, `SIM-8DFE5697`, severity `HIGH`) and `GET /api/simulations` (HTTP 200).
- Agents: `GET /api/agents` (HTTP 200, 3 agents), `disruption-detection-agent` (HTTP 200, 9 flights scanned), `gemini-recovery-advisor` (HTTP 200, live `gemini-helium` response, `riskLevel=HIGH`), `notification-dispatch-agent` (HTTP 200, 3 alerts dispatched).
- Notifications: `GET` (HTTP 200), `POST` (HTTP 201), `PATCH ACKNOWLEDGED` (HTTP 200), `mark-all-read` (HTTP 200, `unreadCount=0`), `DELETE` (HTTP 200).
- Error validation: Invalid scenario (400), missing flight (404), unknown agent (400), invalid notification status (400), missing notification ID (404), invalid notification body (400).

### Static & Build Checks
- **Production build (`compile_applet`):** PASSED.
- **TypeScript lint (`tsc --noEmit`):** PASSED (0 errors).
- **Python syntax (`ast.parse` on all 30 `backend/**/*.py` files):** PASSED (0 errors).

### Pending Local Verification (Flask / SQLite)
Python packages (`flask`, `pyjwt`, `pytest`) are not installed inside the AI Studio preview container. Run the following locally in VS Code PowerShell to verify Flask auth, RBAC, SQLite persistence, and the new `test_command_centre.py` suite:

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\verify_phase1.ps1
```

---

## 6. Evidence Files & Screenshot References

**Saved Genuine API Evidence (`evidence/milestone-3-1-3/`):**
- `01_operational_overview_response.json` — live `GET /api/dashboard/overview` response.
- `02_simulation_request_response.json` — live `POST /api/simulations/trigger` and `GET /api/simulations`.
- `03_agent_detection_request_response.json` — live `GET /api/agents` and `disruption-detection-agent` execution.
- `04_agent_gemini_request_response.json` — live `gemini-recovery-advisor` execution using `gemini-helium`.
- `05_agent_notification_dispatch_request_response.json` — live `notification-dispatch-agent` execution.
- `06_notifications_lifecycle.json` — full notifications CRUD lifecycle.
- `07_error_validation_responses.json` — HTTP 400/404 validation responses.
- `08_test_summary.txt` — complete 24/24 test pass log.

**Browser Screenshots (Capture Manually — Headless Browser Unavailable Here):**
Headless Chrome/Playwright is not installed in this container, so no screenshots were fabricated. Open the running AeroNexus app in your browser and capture:
1. `screenshot_01_command_centre_overview.png` — Airport Command Centre header, health badge, metrics strip, and airport status grid.
2. `screenshot_02_simulation_result.png` — Triggering a simulation and viewing the green confirmation result.
3. `screenshot_03_gemini_agent_result.png` — Executing `gemini-recovery-advisor` and viewing the risk summary and actions.
4. `screenshot_04_notifications_panel.png` — Notifications panel showing unread count, create form, and read/acknowledge controls.
5. `screenshot_05_flask_pytest_pass.png` — Local VS Code PowerShell output of `verify_phase1.ps1` passing.
