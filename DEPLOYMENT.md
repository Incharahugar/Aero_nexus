# AeroNexus — Beginner-Friendly Deployment Guide (Ngrok & Webhooks)

This step-by-step guide shows how to run AeroNexus locally, expose it safely over HTTPS using **Ngrok**, connect the frontend to the backend, configure **Twilio WhatsApp webhooks**, and verify everything with safe health checks.

> **Safety reminder**: Never commit `.env` or `backend/.env`, never share real tokens in screenshots, and never prefix any secret with `VITE_`.

---

## Step 1: Install Required Dependencies

### A. Node.js (Frontend & Express Preview Server)
- Install **Node.js 20+** from https://nodejs.org
- From the project root folder:
  ```bash
  npm install
  ```

### B. Python (Standalone Flask Backend — Port 5000)
- Install **Python 3.11+** from https://www.python.org
- Create a virtual environment and install `backend/requirements.txt`:

**Linux / macOS:**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

**Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

*(Optional)* For PostgreSQL or Gunicorn production serving, uncomment `psycopg[binary]` and/or `gunicorn` in `backend/requirements.txt` and run `pip install -r requirements.txt` again.

---

## Step 2: Configure Environment Variables Safely

1. Run the safe environment preparation script (creates `backend/.env` if missing, auto-generates a strong random `SECRET_KEY`, and **never** overwrites existing values):
   ```bash
   python3 backend/scripts/prepare_env.py
   ```
   *(Windows: `python backend\scripts\prepare_env.py`)*

2. Check readiness anytime without revealing secrets:
   ```bash
   python3 backend/scripts/prepare_env.py --check-only
   ```

3. For the optional Node/Express server (`port 3000`), copy `.env.example` to `.env` if needed.

| Variable | Where | Required? | Purpose |
| --- | --- | --- | --- |
| `FLASK_HOST` / `FLASK_PORT` | `backend/.env` | No | Defaults to `127.0.0.1` / `5000` |
| `SECRET_KEY` | `backend/.env` | Yes (prod) | Auto-generated 64-char hex by `prepare_env.py` |
| `DATABASE_URL` | Both | No | Empty = SQLite `backend/instance/aeronexus.db` |
| `NGROK_AUTHTOKEN` | `backend/.env` | For Ngrok | Genuine token from https://dashboard.ngrok.com/get-started/your-authtoken |
| `NGROK_PUBLIC_URL` | Both | For Ngrok | Your real `https://...` URL from Ngrok (no trailing slash) |
| `APP_URL` / `PASSENGER_PUBLIC_APP_URL` | `.env` / `backend/.env` | No | Base URL for QR & rebooking links (`NGROK_PUBLIC_URL` takes priority automatically) |
| `VITE_OPENSKY_API_BASE_URL` | Root `.env` | No | Empty = same-origin `/api/*`; set `http://127.0.0.1:5000` (or your Ngrok URL) for standalone Flask |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_WHATSAPP_FROM` | Both | No | Optional Twilio WhatsApp (`SIMULATED` mode if unset) |
| `TWILIO_WEBHOOK_ENFORCE_SIGNATURE` | Both | No | Defaults to `true` (enforces HMAC-SHA1 `X-Twilio-Signature`) |
| `OPENSKY_CLIENT_ID` / `OPENSKY_CLIENT_SECRET` | Both | No | Optional OpenSky OAuth2 (demo fallback active if unset) |
| `GEMINI_API_KEY` / `GROQ_API_KEY` | Both | No | Primary Gemini & optional Groq fallback AI providers |

---

## Step 3: Initialize & Verify the Database (Safe & Repeatable)

```bash
python3 backend/scripts/init_db.py
python3 backend/scripts/init_db.py --verify-only
```

This applies any missing tables (`backend/migrations_sql/001_initial_schema.sql`), seeds the 6 hub airports (`JFK`, `LHR`, `FRA`, `DXB`, `SIN`, `HND`) only if absent, and never drops existing data.

---

## Step 4: Start the Backend Locally (Terminal 1)

### Option A — Standalone Flask Backend (Port 5000)

**Linux / macOS:**
```bash
# Development mode (127.0.0.1:5000, debug=False)
bash backend/scripts/start_backend.sh

# Production WSGI mode (Gunicorn WSGI on port 5000)
bash backend/scripts/start_backend.sh --prod
```

**Windows (PowerShell):**
```powershell
# Development mode (127.0.0.1:5000, debug=False)
powershell -ExecutionPolicy Bypass -File .\backend\scripts\start_backend.ps1

# Production WSGI mode (Waitress WSGI — pure Python, no Gunicorn required):
powershell -ExecutionPolicy Bypass -File .\backend\scripts\start_backend.ps1 -Prod

# Or directly with Waitress CLI from backend directory:
cd backend
python -m waitress --listen=127.0.0.1:5000 app:app
```

### Option B — Full-Stack Express Preview Server (Port 3000)
```bash
npm run build
npm run start
```

Verify locally before opening any public tunnel:
```bash
curl -sS http://127.0.0.1:5000/api/health   # Flask
# or
curl -sS http://127.0.0.1:3000/api/health   # Express
```
Expected: HTTP `200` with `"database": "connected"` (and `"ok": true`).

---

## Step 5: Configure Ngrok & Start the Public HTTPS Tunnel (Terminal 2)

1. Install Ngrok from https://ngrok.com/download and confirm `ngrok version` works.
2. Copy your genuine authtoken from https://dashboard.ngrok.com/get-started/your-authtoken.
3. Add it to `backend/.env` (**never commit this file**):
   ```env
   NGROK_AUTHTOKEN=your_genuine_token_without_spaces
   ```
4. Validate your configuration safely (token value is **never** printed):
   - Linux/macOS: `python3 backend/scripts/start_ngrok.py --check-only`
   - Windows: `powershell -ExecutionPolicy Bypass -File .\backend\scripts\start_ngrok.ps1 -CheckOnly`
5. Start the HTTPS tunnel forwarding to Flask (`5000`) or Express (`3000`):
   - Linux/macOS: `python3 backend/scripts/start_ngrok.py --port 5000`
   - Windows: `powershell -ExecutionPolicy Bypass -File .\backend\scripts\start_ngrok.ps1 -Port 5000`
6. Copy the real `https://...` forwarding URL printed by Ngrok (also viewable at `http://127.0.0.1:4040`).
7. **To stop the tunnel safely**, press **`Ctrl+C`** in Terminal 2.

---

## Step 6: Wire the Public URL & Frontend-to-Backend Communication

Paste your real Ngrok HTTPS URL (no trailing slash) into `backend/.env` (and root `.env` if running Express):
```env
NGROK_PUBLIC_URL=https://<your-real-ngrok-subdomain>.ngrok-free.app
```
What AeroNexus configures automatically when `NGROK_PUBLIC_URL` is set:
- **Flask CORS (`backend/config.py`)**: adds your `NGROK_PUBLIC_URL` origin explicitly (never wildcard `*`).
- **QR check-in & rebooking links (`backend/config.py`, `server/passengerComms.ts`)**: automatically prioritize `NGROK_PUBLIC_URL`.
- **Twilio webhook signature check**: includes `NGROK_PUBLIC_URL` when computing the expected HMAC-SHA1 signature.

If running the React frontend separately against the Flask backend, set the **public non-secret** URL in root `.env` and restart Vite:
```env
VITE_OPENSKY_API_BASE_URL=https://<your-real-ngrok-subdomain>.ngrok-free.app
```
Restart your backend after changing `.env`.

---

## Step 7: Configure Twilio WhatsApp Webhooks

In Twilio Console (**Messaging → Try it out → Send a WhatsApp message → Sandbox settings** or your approved sender):
- **When a message comes in (`HTTP POST`)**:
  `https://<your-real-ngrok-subdomain>.ngrok-free.app/api/communications/whatsapp/webhook`
- **Status callback URL (`HTTP POST`)**:
  `https://<your-real-ngrok-subdomain>.ngrok-free.app/api/communications/whatsapp/status-callback`
- Leave `TWILIO_WEBHOOK_ENFORCE_SIGNATURE=true` so forged or unsigned requests are rejected with HTTP `403`.

---

## Step 8: Safe Health-Check & Webhook Verification Commands

Replace `<NGROK_HOST>` with your real active Ngrok host:

```bash
# 1. Public health & safe config status (no secrets returned)
curl -sS https://<NGROK_HOST>/api/health
curl -sS https://<NGROK_HOST>/api/config/status

# 2. Core domain APIs
curl -sS https://<NGROK_HOST>/api/airports
curl -sS https://<NGROK_HOST>/api/flights
curl -sS https://<NGROK_HOST>/api/disruptions

# 3. Verify unsigned webhook requests are rejected (expect HTTP 403 MISSING_SIGNATURE)
curl -i -sS -X POST https://<NGROK_HOST>/api/communications/whatsapp/webhook \
  -d "MessageSid=SM11111111111111111111111111111111&Body=test"

# 4. Verify invalid method rejected (expect HTTP 404/405)
curl -i -sS https://<NGROK_HOST>/api/communications/whatsapp/webhook

# 5. Operational reports and analytics endpoints (Subtask 5.3.4)
curl -sS https://<NGROK_HOST>/api/reports/analytics
curl -sS https://<NGROK_HOST>/api/recovery-plans

# 6. Operational reports export in AeroNexus UI:
# Navigate to "Reports & Analytics" in the dashboard.
# - Filter by Airport (JFK, LHR, FRA, DXB, SIN, HND, or All) and date range.
# - View live Disruption Records table and Recovery Action Plans & Outcomes table.
# - Click "Export CSV" to download the complete disruption and recovery report dataset.
# - Click "Export JSON" for structured audit logs.
# - Click "Print / Save PDF" to produce an executive PDF report via the browser's print engine.
```

*(Note: Never send real WhatsApp messages to unauthorized phone numbers. Use your own verified Sandbox test phone or mocked tests.)*

---

## Step 9: Troubleshooting

| Issue | Fix |
| --- | --- |
| `NGROK_AUTHTOKEN is not set` / placeholder | Add your genuine token to `backend/.env` with no quotes or spaces. |
| `'ngrok' CLI is not installed` | Install from https://ngrok.com/download and confirm `ngrok version`. |
| `ModuleNotFoundError: No module named 'dotenv'` | Activate `backend/.venv` and run `pip install -r backend/requirements.txt`. |
| `403 MISSING_SIGNATURE` / `INVALID_SIGNATURE` | Expected for unsigned requests; for real Twilio calls, verify `NGROK_PUBLIC_URL` matches the exact Twilio Console URL (no trailing slash). |
| `503 WEBHOOK_NOT_CONFIGURED` | Set `TWILIO_AUTH_TOKEN` in server env when signature enforcement is `true`. |
| Frontend CORS error | Confirm `NGROK_PUBLIC_URL` (or `CORS_ORIGINS`) matches the exact browser origin and restart Flask. |
| `DEMO FALLBACK ACTIVE – NOT LIVE` on Flight Map | Expected when OpenSky credentials are missing or OpenSky is unreachable. |

---

## Current AI Studio Container Limitations

Inside Google AI Studio, the **Express preview runs on port `3000`**, while the **`ngrok` CLI binary**, **`NGROK_AUTHTOKEN`**, and **Python `flask`/`pip` packages** are not installed. Therefore, no real Ngrok tunnel or public Ngrok HTTPS URL can be launched inside this container—follow Steps 1–8 on your local machine or cloud host to start the tunnel and capture live SkillWallet screenshots.
