$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$exe = (Get-ChildItem (Join-Path $Root 'tools\*.exe') | Select-Object -First 1).FullName
if (-not $exe) { throw 'tray exe not found' }

$runValue = '"' + $exe + '" --hidden'
Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'aiEnglishTray' -Value $runValue

$name = [string][char]0x6253 + [string][char]0x5F00 + ' ai' + [string][char]0x82F1 + [string][char]0x8BED
$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop ($name + '.lnk')

$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut($lnkPath)
$s.TargetPath = $exe
$s.Arguments = ''
$s.WorkingDirectory = Split-Path $exe
$s.IconLocation = $exe + ',0'
$s.WindowStyle = 1
$s.Description = 'aiEnglish tray launcher'
$s.Save()

Write-Output ('autostart=' + (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'aiEnglishTray').aiEnglishTray)
Write-Output ('shortcut=' + $lnkPath)
