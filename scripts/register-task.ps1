$ErrorActionPreference = 'Stop'

$Root   = Split-Path -Parent $PSScriptRoot
$Script = Join-Path $PSScriptRoot 'dev-guard.ps1'
$Name   = 'ai-english-dev-guard'
$Exe    = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

$tr = '"' + $Exe + '" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $Script + '" -Watch'
& schtasks.exe /create /tn $Name /tr $tr /sc minute /mo 30 /f
if ($LASTEXITCODE -ne 0) {
  throw "schtasks /create failed with exit code $LASTEXITCODE"
}
& schtasks.exe /query /tn $Name /fo LIST
