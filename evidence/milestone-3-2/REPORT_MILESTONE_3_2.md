# AeroNexus – Milestone 3.2: Six-Agent LangGraph Pipeline

**Project:** AeroNexus Intelligent Airport Disruption Management and Recovery System (Remixed Working Copy)  
**Milestone:** 3.2 (Subtasks 3.2.1 – 3.2.5)  
**Verification Date:** 2026-12-23  
**Runtime Verification Environment:** Google AI Studio Preview (Node.js/Express + `@langchain/langgraph` + live Gemini Interactions API) + Python AST verification of Flask/LangGraph backend

---

## 1. Executive Summary

Milestone 3.2 implements a **six-agent sequential LangGraph pipeline** across both the **Flask/Python backend** (`backend/agents/` + `backend/routes/pipeline.py` using `langgraph.graph.StateGraph`) and the **Express/TypeScript preview backend** (`server/langgraphPipeline.ts` using `@langchain/langgraph` `StateGraph` + `Annotation.Root`), paired with a new **AI Pipeline** view (`src/components/PipelineView.tsx`) integrated directly into the existing AeroNexus navigation shell.

All five required subtasks are implemented:

| Subtask | Deliverable | Status |
| :--- | :--- | :--- |
| **3.2.1** | Flight Delay Agent & Passenger Agent | Implemented (Flask + Express) & Live-Tested (Express) |
| **3.2.2** | Gate Agent & Baggage Agent | Implemented (Flask + Express) & Live-Tested (Express) |
| **3.2.3** | Crew Agent | Implemented (Flask + Express) & Live-Tested (Express) |
| **3.2.4** | Resolution Agent (conflict detection, prioritization, optional Gemini synthesis, recommendation-only) | Implemented (Flask + Express) & Live-Tested (Express + Gemini) |
| **3.2.5** | LangGraph Sequential Execution (`START → flight_delay → passenger → gate → baggage → crew → resolution → END`) | Implemented (Flask + Express) & Live-Tested (Express) |

---

## 2. Architecture & Shared LangGraph State

Both backends compile a real LangGraph `StateGraph` with strict sequential edges:

```
START
  └─> flight_delay_agent
        └─> passenger_agent
              └─> gate_agent
                    └─> baggage_agent
                          └─> crew_agent
                                └─> resolution_agent
                                      └─> END
```

### Shared State Schema
- **Python:** `PipelineState(TypedDict)` in `backend/agents/state.py`
- **TypeScript:** `PipelineStateAnnotation = Annotation.Root(...)` in `server/langgraphPipeline.ts`

Key shared state fields:
- `runId` — Unique execution identifier (e.g., `WF-B8056C1A`)
- `input` — Scope configuration (`flightId`, `disruptionId`, `useGeminiSummary`)
- `operationalData` — Live snapshot of airports, flights, passengers, bookings, gates, baggage, crew, disruptions, recovery plans, and detection thresholds
- `executionOrder` — Actual runtime execution trace appended by each node
- `agentStatuses` — Per-agent `status` (`COMPLETED` / `FAILED`), `startedAt`, `completedAt`, `durationMs`, and optional `error`
- `flightDelayOutput`, `passengerOutput`, `gateOutput`, `baggageOutput`, `crewOutput`, `resolutionOutput` — Structured per-agent outputs passed downstream
- `errors` — Structured non-fatal agent errors (supports `PARTIAL_FAILURE` reporting)
- `status`, `startedAt`, `completedAt`

> **Persistence Note:** The last **25** pipeline runs are retained in bounded server memory (`OrderedDict` in Flask, bounded array in Express) for the active server session.

---

## 3. Six-Agent Responsibilities

1. **Flight Delay Agent (`flight_delay_agent`)**
   - Scans scheduled/estimated departure and arrival times against active detection thresholds.
   - Identifies `DELAYED`, `CANCELLED`, `DIVERTED`, and disruption-linked flights.
   - Aligns severity classification (`LOW` / `MEDIUM` / `HIGH` / `CRITICAL`) with AeroNexus's shared classifier and linked disruptions.
   - Produces structured findings and slot/turnaround/aircraft-swap recommendations.

2. **Passenger Agent (`passenger_agent`)**
   - Consumes `disruptedFlightIds` from the Flight Delay Agent.
   - Matches active (non-cancelled) bookings and passenger profiles to disrupted flights.
   - Tags impact levels and recommends rebooking outreach, fee waivers, vouchers, and SMS/email updates for checked-in/boarded passengers.

3. **Gate Agent (`gate_agent`)**
   - Consumes `disruptedFlightIds` from the Flight Delay Agent.
   - Flags `MAINTENANCE`/`CLOSED` gates and gates assigned to disrupted/cancelled flights.
   - Identifies `AVAILABLE` alternate gates at the same airport and recommends reassignment, gate release, or remote-stand boarding.

4. **Baggage Agent (`baggage_agent`)**
   - Consumes `disruptedFlightIds` from the Flight Delay Agent.
   - Identifies baggage on disrupted flights plus any `DELAYED`/`LOST` handling exceptions.
   - Computes total impacted weight (kg) and recommends quarantine/re-tagging, tracing desk escalation, or manual transfer for `OVERSIZED`/`SPECIAL` items.

5. **Crew Agent (`crew_agent`)**
   - Consumes `disruptedFlightIds` from the Flight Delay Agent.
   - Identifies affected assigned crew, detects `ON_LEAVE`/`OFF_DUTY` assignment conflicts, and lists available `STANDBY`/unassigned reserve crew.
   - Recommends duty-time monitoring, conflict resolution, and reserve crew alerts.

6. **Resolution Agent (`resolution_agent`)**
   - Receives structured outputs from all 5 preceding agents.
   - Detects cross-agent conflicts (e.g., cancelled/diverted flights still holding gates, loaded/in-transit baggage on cancelled flights, unavailable gates with no alternatives, unavailable crew assigned).
   - Prioritizes recommended recovery actions (`CRITICAL` → `HIGH` → `MEDIUM` → `LOW`).
   - Enforces `executionMode: "RECOMMENDATION_ONLY"` — never claims recommended actions were auto-executed.
   - Optionally runs **real Gemini AI executive synthesis** (`gemini-helium`) when `useGeminiSummary: true`, recording an honest `geminiSynthesisStatus` (`COMPLETED`, `NOT_CONFIGURED`, `UNAVAILABLE`, or `SKIPPED`).

---

## 4. REST API Endpoints

Implemented identically in Flask (`backend/routes/pipeline.py` with auth/RBAC/CSRF) and Express (`server/langgraphPipeline.ts` for AI Studio preview):

| Method | Endpoint | Flask Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/pipeline/runs` | `VIEWER`, `OPERATOR`, `ADMIN` | List recent pipeline runs (up to 25) and expected 6-agent sequence |
| `POST` | `/api/pipeline/run` | `OPERATOR`, `ADMIN` + `@csrf_protect` | Execute the 6-agent LangGraph pipeline (`flightId`, `disruptionId`, `useGeminiSummary`) |
| `GET` | `/api/pipeline/runs/:runId` | `VIEWER`, `OPERATOR`, `ADMIN` | Retrieve full state, execution trace, all 6 agent outputs, and final resolution |
| `GET` | `/api/pipeline/runs/:runId/agents/:agentId` | `VIEWER`, `OPERATOR`, `ADMIN` | Retrieve status and output for one specific agent |
| `GET` | `/api/pipeline/runs/:runId/recommendation` | `VIEWER`, `OPERATOR`, `ADMIN` | Retrieve final Resolution Agent recommendation and execution order |

---

## 5. Frontend Integration

- Added typed pipeline methods and interfaces to `src/lib/backendApi.ts` (`backendApi.pipeline.*`).
- Created `src/components/PipelineView.tsx` reusing AeroNexus's existing slate/white/blue/mono design system:
  - Scope selector (`All Flights & Active Disruptions`, `Specific Flight`, `Specific Disruption`) + optional Gemini AI synthesis checkbox.
  - Role-aware run trigger (`OPERATOR`/`ADMIN` enforced when connected to Flask).
  - Run metadata strip (`runId`, `status`, `engine`, `durationMs`, `6/6 Exact Order` verification).
  - Interactive 6-stage sequential flow bar showing status, duration, and key metric for each agent.
  - Per-agent details table, recommendations list, `Refetch Agent` button (calls `/agents/:agentId`), and expandable Raw JSON viewer.
  - Final Resolution Agent card with `RECOMMENDATION_ONLY — not auto-executed` badge, impact counters, conflicts section, prioritized actions table, and Gemini AI executive synthesis panel.
  - Recent Pipeline Runs table for browsing stored runs.
- Wired the new `AI Pipeline` tab (`#/pipeline`) into `src/App.tsx`.

---

## 6. Genuine Test & Verification Results

### A. Build, TypeScript Lint & Python Syntax
- **`compile_applet` (Vite production build):** `PASSED`
- **`lint_applet` (`tsc --noEmit`):** `PASSED` (0 errors, including `@langchain/langgraph` types)
- **Python AST syntax check (`backend/**/*.py`):** **`36/36` files parsed cleanly**

### B. Live Express + `@langchain/langgraph` API Tests (`evidence/milestone-3-2/09_test_summary.txt`)
- **Result:** **`32/32 PASSED`**
- **Full-scope run (`WF-B8056C1A`, `52 ms`):**
  - `executionOrder`: `["flight_delay_agent", "passenger_agent", "gate_agent", "baggage_agent", "crew_agent", "resolution_agent"]`
  - `Flight Delay Agent`: Analyzed 9 flight(s); identified 4 disrupted flight(s).
  - `Passenger Agent`: Identified 3 impacted active booking(s) (1 HIGH/CRITICAL impact) across 4 disrupted flight(s).
  - `Gate Agent`: Evaluated 6 gate(s): 2 available, 1 maintenance/closed, 3 requiring attention.
  - `Baggage Agent`: Scanned 6 baggage item(s): 3 impacted (67.6 kg total, 1 DELAYED/LOST).
  - `Crew Agent`: Reviewed 6 crew member(s): 3 impacted, 0 scheduling conflict(s), 1 standby/unassigned.
  - `Resolution Agent`: `overallPriority: "CRITICAL"`, `executionMode: "RECOMMENDATION_ONLY"`, `12` prioritized action(s), `0` cross-agent conflict(s).
- **Disruption-scoped run with Gemini (`WF-D0DD967E`, `DIS-6001`, `useGeminiSummary: true`, `20458 ms`):**
  - `geminiSynthesisStatus`: **`COMPLETED`** (Model: `gemini-helium`, Risk Level: `HIGH`)
  - Real executive summary referenced flights `AN312` and `AN815`, 2 available gates, 2 constrained gates, 1 high-to-critical booking, 1 delayed 28.2 kg bag, and standby crew.
- **Flight-scoped run (`FLT-1001`):** Analyzed exactly `1` flight.
- **Error handling verified:**
  - Unknown `flightId` → HTTP `404`
  - Unknown `disruptionId` → HTTP `404`
  - Unknown `runId` → HTTP `404`
  - Invalid `agentId` → HTTP `400`
  - Non-object JSON body → HTTP `400`

### C. Pending Local Verification (Cannot Execute in AI Studio Container)
This container provides Node.js and Python stdlib only (`flask`, `pyjwt`, `langgraph`, and `pytest` are not installed here, and no headless browser is installed). Run locally in VS Code:

```powershell
# 1. Install updated Python dependencies (including langgraph)
.\backend\.venv\Scripts\python.exe -m pip install -r .\backend\requirements.txt

# 2. Run the Milestone 3.2 Flask LangGraph pytest suite
.\backend\.venv\Scripts\pytest.exe .\backend\tests\test_langgraph_pipeline.py -v

# 3. Verify existing Phase 1 / auth / DB checks
powershell -ExecutionPolicy Bypass -File .\backend\scripts\verify_phase1.ps1
```

---

## 7. Evidence Files (`evidence/milestone-3-2/`)

| File | Contents |
| :--- | :--- |
| `01_pipeline_full_run_response.json` | Full 6-agent sequential run (`WF-B8056C1A`) |
| `02_agent_flight_delay_output.json` | Individual Flight Delay Agent output |
| `03_agent_passenger_output.json` | Individual Passenger Agent output |
| `04_agent_gate_output.json` | Individual Gate Agent output |
| `05_agent_baggage_output.json` | Individual Baggage Agent output |
| `06_agent_crew_output.json` | Individual Crew Agent output |
| `07_agent_resolution_gemini_run.json` | Disruption-scoped run (`DIS-6001`) with live Gemini `gemini-helium` synthesis (`WF-D0DD967E`) |
| `08_pipeline_error_checks.json` | Genuine HTTP 400/404 validation error responses |
| `09_test_summary.txt` | Full 32/32 live test summary |
| `REPORT_MILESTONE_3_2.md` | This report |

### Manual Screenshot Checklist (Capture in Browser / VS Code)
1. **AI Pipeline tab (`#/pipeline`)** showing the 6-stage sequential bar with all 6 agents `COMPLETED` (`6/6 Exact Order`).
2. **Selected Agent Inspector** showing structured table + recommendations for at least Flight Delay Agent and Gate/Baggage/Crew Agent.
3. **Final Resolution Agent Card** displaying `RECOMMENDATION_ONLY`, prioritized actions table, and completed Gemini AI executive synthesis.
4. **VS Code Terminal** showing `pytest backend/tests/test_langgraph_pipeline.py -v` passing locally.
