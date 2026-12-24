<#
.SYNOPSIS
  Validates NGROK_AUTHTOKEN and launches a safe Ngrok HTTPS tunnel for AeroNexus (Windows PowerShell).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\backend\scripts\start_ngrok.ps1 -CheckOnly
  powershell -ExecutionPolicy Bypass -File .\backend\scripts\start_ngrok.ps1 -Port 5000
#>

[CmdletBinding()]
param(
  [int]$Port = 5000,
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Split-Path -Parent $ScriptDir
$VenvPython = Join-Path $BackendDir '.venv\Scripts\python.exe'
$PythonExe = if (Test-Path $VenvPython) { $VenvPython } else { 'python' }
$NgrokScript = Join-Path $ScriptDir 'start_ngrok.py'

$ArgsList = @($NgrokScript, '--port', "$Port")
if ($CheckOnly) {
  $ArgsList += '--check-only'
}

& $PythonExe @ArgsList
exit $LASTEXITCODE
