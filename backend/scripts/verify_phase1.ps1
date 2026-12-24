<#
.SYNOPSIS
  One-command Phase 1 setup and verification for the AeroNexus Flask backend (Windows PowerShell).

.DESCRIPTION
  Automates:
    1. Python 3 detection and backend\.venv creation (if missing)
    2. Installing backend\requirements.txt (unless -SkipInstall is passed)
    3. Creating backend\.env safely and generating SECRET_KEY (never overwrites existing values)
    4. Running `flask --app app init-db` and verifying idempotent `seed-db` (runs twice)
    5. Running OpenSky unit tests (unittest) and Phase 1 Auth/DB tests (pytest)
    6. Optionally starting the Flask server when -StartServer is passed

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\backend\scripts\verify_phase1.ps1
  powershell -ExecutionPolicy Bypass -File .\backend\scripts\verify_phase1.ps1 -SkipInstall
  powershell -ExecutionPolicy Bypass -File .\backend\scripts\verify_phase1.ps1 -StartServer
#>

[CmdletBinding()]
param(
  [switch]$SkipInstall,
  [switch]$StartServer
)

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Split-Path -Parent $ScriptDir
$VenvDir = Join-Path $BackendDir '.venv'
$VenvPython = Join-Path $VenvDir 'Scripts\python.exe'
$RequirementsPath = Join-Path $BackendDir 'requirements.txt'
$PrepareEnvScript = Join-Path $ScriptDir 'prepare_env.py'

function Resolve-SystemPython {
  if (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3 --version *> $null
    if ($LASTEXITCODE -eq 0) {
      return @{ Exe = 'py'; Args = @('-3') }
    }
  }
  if (Get-Command python -ErrorAction SilentlyContinue) {
    & python --version *> $null
    if ($LASTEXITCODE -eq 0) {
      return @{ Exe = 'python'; Args = @() }
    }
  }
  throw 'Python 3 was not found on PATH. Install Python 3.11+ from https://www.python.org/downloads/ and check "Add python.exe to PATH".'
}

function Invoke-Step {
  param(
    [string]$Title,
    [scriptblock]$Action
  )
  Write-Host ''
  Write-Host "==> $Title" -ForegroundColor Cyan
  & $Action
  if ($LASTEXITCODE -ne 0) {
    throw "Step failed ($LASTEXITCODE): $Title"
  }
}

Push-Location $BackendDir
try {
  $SysPy = Resolve-SystemPython
  Write-Host "AeroNexus Phase 1 Automated Setup & Verification" -ForegroundColor Green
  Write-Host "Backend folder: $BackendDir"

  if (-not (Test-Path $VenvPython)) {
    Invoke-Step 'Creating virtual environment (backend\.venv)' {
      $argsList = @($SysPy.Args) + @('-m', 'venv', $VenvDir)
      & $SysPy.Exe @argsList
    }
  } else {
    Write-Host ''
    Write-Host '==> Virtual environment already exists (reusing backend\.venv)' -ForegroundColor Cyan
  }

  if (-not $SkipInstall) {
    Invoke-Step 'Installing Python dependencies from requirements.txt' {
      & $VenvPython -m pip install --upgrade pip
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
      & $VenvPython -m pip install -r $RequirementsPath
    }
  } else {
    Write-Host ''
    Write-Host '==> Skipping pip install (-SkipInstall specified)' -ForegroundColor Yellow
  }

  Invoke-Step 'Preparing backend\.env and verifying SECRET_KEY (values hidden)' {
    & $VenvPython $PrepareEnvScript
  }

  Invoke-Step 'Initializing database tables (flask --app app init-db)' {
    & $VenvPython -m flask --app app init-db
  }

  Invoke-Step 'Seeding sample database (run 1 of 2)' {
    & $VenvPython -m flask --app app seed-db
  }

  Invoke-Step 'Verifying seed idempotency (run 2 of 2 inserts 0 duplicates)' {
    & $VenvPython -c "import sys; from app import app; from seed import seed_database; ctx = app.app_context(); ctx.push(); counts = seed_database(); ctx.pop(); print('Second seed counts:', counts); nonzero = {k: v for k, v in counts.items() if v != 0}; sys.exit('ERROR: Non-idempotent seed counts: ' + str(nonzero) if nonzero else 0)"
  }

  Invoke-Step 'Running OpenSky OAuth2 unit tests (unittest)' {
    & $VenvPython -m unittest test_opensky_auth.py -v
  }

  Invoke-Step 'Running Phase 1 & Phase 2 Flask tests (pytest)' {
    & $VenvPython -m pytest tests -v
  }

  Write-Host ''
  Write-Host '============================================================' -ForegroundColor Green
  Write-Host 'PHASE 1 VERIFICATION PASSED' -ForegroundColor Green
  Write-Host '============================================================' -ForegroundColor Green
  Write-Host 'Manual step (only if needed): edit backend\.env to add your'
  Write-Host 'existing OpenSky credentials and optional BOOTSTRAP_ADMIN_*.'
  Write-Host 'If you added BOOTSTRAP_ADMIN_*, re-run: .\.venv\Scripts\python.exe -m flask --app app seed-db'

  if ($StartServer) {
    Write-Host ''
    Write-Host '==> Starting Flask backend on http://127.0.0.1:5000 (Ctrl+C to stop)' -ForegroundColor Cyan
    & $VenvPython app.py
  } else {
    Write-Host ''
    Write-Host 'To start Flask backend next, run:'
    Write-Host '  powershell -ExecutionPolicy Bypass -File .\backend\scripts\start_backend.ps1'
  }
}
catch {
  Write-Host ''
  Write-Host "FAILED: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
finally {
  Pop-Location
}
