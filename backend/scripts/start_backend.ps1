<#
.SYNOPSIS
  Starts the AeroNexus local Flask backend using backend\.venv (Windows PowerShell).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\backend\scripts\start_backend.ps1
#>

[CmdletBinding()]
param(
  [switch]$Prod
)

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Split-Path -Parent $ScriptDir
$VenvPython = Join-Path $BackendDir '.venv\Scripts\python.exe'
$PrepareEnvScript = Join-Path $ScriptDir 'prepare_env.py'

if (-not (Test-Path $VenvPython)) {
  Write-Host 'Virtual environment not found. Run setup first:' -ForegroundColor Yellow
  Write-Host '  powershell -ExecutionPolicy Bypass -File .\backend\scripts\verify_phase1.ps1'
  exit 1
}

Push-Location $BackendDir
try {
  & $VenvPython $PrepareEnvScript --check-only
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'Preparing backend\.env before startup...' -ForegroundColor Cyan
    & $VenvPython $PrepareEnvScript
    if ($LASTEXITCODE -ne 0) {
      exit $LASTEXITCODE
    }
  }
  Write-Host ''
  if ($Prod) {
    $WaitressSpec = & $VenvPython -c "import importlib.util, sys; sys.exit(0 if importlib.util.find_spec('waitress') else 1)"
    if ($LASTEXITCODE -ne 0) {
      Write-Host 'Waitress is not installed in .venv. Installing waitress...' -ForegroundColor Cyan
      & $VenvPython -m pip install "waitress>=3.0.0,<4.0.0"
    }
    Write-Host 'Starting AeroNexus Flask backend with Waitress WSGI on http://127.0.0.1:5000 (Ctrl+C to stop)...' -ForegroundColor Green
    & $VenvPython -m waitress --listen=127.0.0.1:5000 app:app
  } else {
    Write-Host 'Starting AeroNexus Flask backend (http://127.0.0.1:5000, Ctrl+C to stop)...' -ForegroundColor Green
    & $VenvPython app.py
  }
}
finally {
  Pop-Location
}
