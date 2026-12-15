param(
  [switch]$Watch,
  [switch]$Silent
)

# -Watch : run from Scheduled Task, never opens a browser
# -Silent: start if needed but do not open a browser

$ErrorActionPreference = 'SilentlyContinue'

$Root     = Split-Path -Parent $PSScriptRoot
$Port     = 5173
$Url      = "http://127.0.0.1:$Port/"
$LogDir   = Join-Path $Root 'logs'
$GuardLog = Join-Path $LogDir 'dev-guard.log'
$DevLog   = Join-Path $LogDir 'dev.log'
$LockPath = Join-Path $LogDir 'dev-guard.lock'

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-Log([string]$Message) {
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Add-Content -Path $GuardLog -Value $line -Encoding UTF8
  if (-not $Watch) { Write-Host $Message }
}

function Test-Healthy {
  try {
    $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
    return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500)
  } catch {
    return $false
  }
}

function Get-Listener {
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if (-not $conn) { return $null }
  return Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
}

function Start-DevServer {
  $runner = Join-Path $PSScriptRoot 'run-dev.cmd'
  if ((Test-Path $DevLog) -and (Get-Item $DevLog).Length -gt 5MB) {
    Move-Item -Force $DevLog "$DevLog.old"
  }
  Start-Process -FilePath $env:ComSpec -ArgumentList '/c', "`"$runner`"" `
    -WorkingDirectory $Root -WindowStyle Hidden | Out-Null
}

function Wait-Healthy([int]$Seconds) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Healthy) { return $true }
    Start-Sleep -Seconds 1
  }
  return (Test-Healthy)
}

if (Test-Healthy) {
  Write-Log "OK: dev server is healthy at $Url"
} else {
  $listener = Get-Listener
  if ($listener) {
    if ($listener.ProcessName -eq 'node') {
      Write-Log "No response, restarting stale node process (PID $($listener.Id))"
      Stop-Process -Id $listener.Id -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 1000
    } else {
      Write-Log "Port $Port is used by $($listener.ProcessName) (PID $($listener.Id)); not touching it"
      exit 1
    }
  }

  $lock = $null
  try {
    $lock = [System.IO.File]::Open($LockPath, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
  } catch {
    Write-Log 'Another start is in progress; waiting for it'
  }

  if ($lock) {
    try {
      if (-not (Test-Healthy)) {
        Write-Log 'Starting npm run dev'
        Start-DevServer
      }
      if (Wait-Healthy 90) {
        Write-Log "OK: dev server is ready at $Url"
      } else {
        Write-Log "Timed out waiting for dev server; see $DevLog"
      }
    } finally {
      $lock.Dispose()
    }
  } else {
    if (Wait-Healthy 90) {
      Write-Log "OK: dev server is ready at $Url"
    } else {
      Write-Log "Timed out waiting for dev server; see $DevLog"
    }
  }
}

if (-not $Watch -and -not $Silent) {
  Start-Process $Url
}
