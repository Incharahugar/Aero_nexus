# SkillWallet Evidence Guide — Milestone 5, Task 5.3 (Public Deployment & Project Completion)

This evidence package documents everything completed and verified inside AI Studio for subtasks **5.3.1**, **5.3.2**, **5.3.3**, and **5.3.4**, clearly distinguishing verified results from manual local steps that cannot run inside this container.

> **Do not expose real credentials**: Keep `NGROK_AUTHTOKEN`, `TWILIO_AUTH_TOKEN`, `SECRET_KEY`, `OPENSKY_CLIENT_SECRET`, and `GROQ_API_KEY` hidden in every screenshot and log.

---

## Subtask 5.3.1 — Configure Ngrok and Authentication Token

**Status in AI Studio**: `PARTIALLY PASSED` (configuration, scripts, and validation complete; live Ngrok auth blocked because `ngrok` CLI and genuine `NGROK_AUTHTOKEN` are absent in this container)

### Completed Artifacts
- `.env.example` & `backend/.env.example`: document `NGROK_AUTHTOKEN`, `NGROK_PUBLIC_URL`, and `TWILIO_WEBHOOK_ENFORCE_SIGNATURE` (no real secrets).
- `backend/scripts/start_ngrok.py`: safe launcher/validator that reads `NGROK_AUTHTOKEN` from environment or `backend/.env` only, never prints/logs it, rejects missing/placeholder/whitespace/invalid tokens, and passes it via child-process env (never CLI args).
- `backend/scripts/start_ngrok.ps1`: Windows PowerShell wrapper.
- `backend/scripts/prepare_env.py`: reports redacted `NGROK_AUTHTOKEN` and `NGROK_PUBLIC_URL` readiness without exposing values.
- `server/envStatus.ts`: exposes safe status for `NGROK_AUTHTOKEN`, `NGROK_PUBLIC_URL`, and `TWILIO_WEBHOOK_ENFORCE_SIGNATURE` via `GET /api/config/status`.

### Verified Checks (AI Studio)
- `prepare_env.py --check-only`: verified redacted output with no secrets printed.
- `start_ngrok.py --check-only`:
  - Missing token → exit `1` with clear setup message
  - Placeholder token → exit `1` rejected
  - Whitespace/malformed token → exit `1` rejected
  - Valid-format mock token → token check passed (hidden), exit `1` reporting `ngrok` CLI not installed
  - Invalid port → exit `1` rejected

### Screenshot to Capture Locally for SkillWallet
1. Terminal running `python3 backend/scripts/start_ngrok.py --check-only` (or `.\backend\scripts\start_ngrok.ps1 -CheckOnly`) showing `Ngrok binary : FOUND` and `NGROK_AUTHTOKEN : VALID FORMAT (hidden)`.

---

## Subtask 5.3.2 — Execute Public Deployment

**Status in AI Studio**: `BLOCKED (Environment)` (Express preview runs on port `3000`; standalone Flask on port `5000` cannot start due to missing `flask`/`dotenv` packages, and `ngrok` binary is not installed in this container)

### Completed Artifacts
- `backend/scripts/start_backend.sh`: Linux/macOS launcher (dev `python3 app.py` and `--prod` Gunicorn WSGI on port `5000`).
- `backend/scripts/start_backend.ps1`: Windows PowerShell launcher (`127.0.0.1:5000`).
- `backend/config.py`: automatically adds a valid `NGROK_PUBLIC_URL` to explicit `CORS_ORIGINS` (never `*`) and uses it for `PASSENGER_PUBLIC_APP_URL`.
- `server/passengerComms.ts`: prioritizes `NGROK_PUBLIC_URL` over `APP_URL` for generated QR check-in and rebooking links.
- Zero existing credentials or database records altered (`backend/instance/aeronexus.db` verified untouched).

### Screenshot to Capture Locally for SkillWallet
1. Terminal 1 running Flask/Gunicorn backend (`http://127.0.0.1:5000/api/health` returning `200`).
2. Terminal 2 running `start_ngrok.py` showing the **real** active `https://...` forwarding URL pointing to `http://127.0.0.1:5000` (keep authtoken hidden).

---

## Subtask 5.3.3 — Verify Public Access and Webhook Communication

**Status in AI Studio**: `PARTIALLY PASSED` (local Express API, CORS/URL wiring, webhook endpoints, and HMAC-SHA1 verification passed; public Ngrok URL access & live Twilio webhook callback require your running local tunnel + authorized sandbox)

### Completed Artifacts
- Express routes (`server/passengerComms.ts`, with `express.urlencoded` in `server.ts`):
  - `POST /api/communications/whatsapp/webhook`
  - `POST /api/communications/whatsapp/status-callback`
- Flask routes (`backend/routes/communications.py`): matching HMAC-SHA1 `X-Twilio-Signature`-verified endpoints updating `WhatsAppMessage.delivery_status` in DB when `MessageSid` matches.

### Verified Checks (AI Studio)
- Live Express webhook rejection checks:
  - Missing `X-Twilio-Signature` → `403 MISSING_SIGNATURE`
  - Invalid `X-Twilio-Signature` → `403 INVALID_SIGNATURE`
  - Invalid JSON array body → `400 INVALID_PAYLOAD`
  - `GET /api/communications/whatsapp/webhook` → `404`
- Mocked HMAC-SHA1 unit tests:
  - Missing `TWILIO_AUTH_TOKEN` → `503 WEBHOOK_NOT_CONFIGURED`
  - Valid HMAC-SHA1 signature → `ok: true, verified: true`
  - Explicit enforcement disable (`false`) → `verified: false`
- Local Express smoke checks: `10/10` core endpoints returned `200`.

### Screenshots to Capture Locally for SkillWallet
1. Browser showing AeroNexus loaded via your real `https://` Ngrok URL (or `/api/health` returning `200`).
2. Twilio Console Sandbox/Sender webhook fields pointing to `https://<your-ngrok-host>/api/communications/whatsapp/webhook` and `/status-callback`.
3. Authorized webhook request/response proof (or terminal showing `403` rejection on unsigned request + `200` on authorized test).

---

## Subtask 5.3.4 — Prepare Operational Reports and Project Documentation

**Status in AI Studio**: `PASSED`

### Completed Application Features & Verification
- **Reports & Analytics Dashboard (`src/components/ReportsAnalyticsView.tsx`)**:
  - Live **Disruption Records Table**: Displays seeded disruptions (`DIS-6001`, `DIS-6002`, `DIS-6003`, `DIS-6004`) with severity badges, resolution status, affected flights, delay minutes, and root-cause summaries.
  - Live **Recovery Action Plans & Outcomes Table**: Displays recovery plans (`REC-9001`, `REC-9002`, `REC-9003`, etc.) with strategy badges (`GATE_SWAP`, `CREW_CALLOUT`, `AIRCRAFT_SWAP`), execution status, estimated recovery duration, assigned operational teams, and passenger impact assessments.
  - Interactive **Airport & Date Range Filtering**: Filters by airport (`ALL`, `JFK`, `LHR`, `FRA`, `DXB`, `SIN`, `HND`) and date range, dynamically updating all metrics and table rows.
  - Multi-Section **CSV Export**: Downloads a CSV file with summary KPIs, full disruption records, and recovery action plans.
  - Structured **JSON Export**: Downloads complete analytics and audit payloads.
  - Native **PDF Export ("Print / Save PDF")**: Triggers browser print layout engine formatted with `@media print` CSS for clean executive PDF generation without navigational clutter.

### Completed Documentation Files
- `README.md` — Project overview, features, tech stack, installation, Windows Waitress & Linux Gunicorn commands
- `DEPLOYMENT.md` — Beginner-friendly guide: dependencies, env vars, Ngrok, Waitress/Gunicorn, Twilio webhooks, health checks, report verification, and troubleshooting
- `TESTING.md` — Complete Task 5.2 & 5.3 test summary (live vs. mocked vs. static vs. blocked)
- `SYSTEM_ARCHITECTURE.md` — Frontend/backend architecture, database schema, six-agent pipeline, and integration boundaries
- `OPERATIONAL_REPORT.md` — Hub overview, recovery workflow, communications, deployment status, limitations, and completion summary
- `evidence/milestone-5-2/TEST_REPORT.md` — Detailed Task 5.2 verification evidence
- `evidence/milestone-5-3/EVIDENCE_GUIDE.md` — This file

### Screenshots to Capture for SkillWallet
1. **Reports & Analytics View**: Browser view of AeroNexus dashboard on `Reports & Analytics`, showing the live Disruption Records table and Recovery Action Plans & Outcomes table with status badges.
2. **Export / PDF Preview**: Browser print preview dialog ("Save as PDF") or downloaded CSV file showing disruption and recovery records.
3. **Repository Documentation**: File explorer showing all root documentation files (`README.md`, `DEPLOYMENT.md`, `TESTING.md`, `SYSTEM_ARCHITECTURE.md`, `OPERATIONAL_REPORT.md`, and `evidence/milestone-5-3/`).

---

## Exact Commands to Execute Manually on Windows (PowerShell)

Run these commands in PowerShell on your local Windows machine to execute the full deployment and capture all required evidence:

```powershell
# 1. Clone/navigate to the project root
cd C:\path\to\AeroNexus

# 2. Set up and activate Python virtual environment
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# 3. Install backend dependencies (including waitress for Windows)
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m pip install "waitress>=3.0.0,<4.0.0"

# 4. Prepare backend/.env safely (generates SECRET_KEY; never overwrites existing tokens)
python scripts\prepare_env.py
python scripts\prepare_env.py --check-only

# 5. Initialize and verify SQLite database
python scripts\init_db.py
python scripts\init_db.py --verify-only

# 6. Verify Ngrok authtoken format safely (Terminal 1)
# Add your real token to backend\.env: NGROK_AUTHTOKEN=your_real_token
powershell -ExecutionPolicy Bypass -File .\scripts\start_ngrok.ps1 -CheckOnly

# 7. Start the Flask backend with Waitress WSGI on port 5000 (Terminal 1)
powershell -ExecutionPolicy Bypass -File .\scripts\start_backend.ps1 -Prod
# (or: python -m waitress --listen=127.0.0.1:5000 app:app)

# 8. Start Ngrok tunnel on port 5000 (Terminal 2)
powershell -ExecutionPolicy Bypass -File .\scripts\start_ngrok.ps1 -Port 5000

# 9. Verify backend health via the public Ngrok URL (Terminal 3)
curl.exe -sS https://<your-ngrok-subdomain>.ngrok-free.app/api/health
curl.exe -sS https://<your-ngrok-subdomain>.ngrok-free.app/api/config/status

# 10. Verify unsigned Twilio webhook rejection (Terminal 3 - expect HTTP 403)
curl.exe -i -sS -X POST https://<your-ngrok-subdomain>.ngrok-free.app/api/communications/whatsapp/webhook -d "MessageSid=SM11111111111111111111111111111111&Body=test"

# 11. Start frontend development server (Terminal 4, from project root)
cd ..
npm install
npm run dev
```
