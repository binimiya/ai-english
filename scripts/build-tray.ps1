$ErrorActionPreference = 'Stop'

$Root  = Split-Path -Parent $PSScriptRoot
$Src   = Join-Path $PSScriptRoot 'tray\TrayApp.cs'
$Tools = Join-Path $Root 'tools'
$Ying  = [string][char]0x82F1
$Yu    = [string][char]0x8BED
$Tuo   = [string][char]0x6258
$Pan   = [string][char]0x76D8
$Exe   = Join-Path $Tools ('ai' + $Ying + $Yu + $Tuo + $Pan + '.exe')
$Ico   = Join-Path $Tools 'app.ico'

New-Item -ItemType Directory -Force -Path $Tools | Out-Null

Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 256, 256
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)

$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$d = 96
$path.AddArc(8, 8, $d, $d, 180, 90)
$path.AddArc(152, 8, $d, $d, 270, 90)
$path.AddArc(152, 152, $d, $d, 0, 90)
$path.AddArc(8, 152, $d, $d, 90, 90)
$path.CloseFigure()

$fill = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(30, 105, 78))
$g.FillPath($fill, $path)

$font = New-Object System.Drawing.Font -ArgumentList @('Microsoft YaHei', 140, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fmt = New-Object System.Drawing.StringFormat
$fmt.Alignment = [System.Drawing.StringAlignment]::Center
$fmt.LineAlignment = [System.Drawing.StringAlignment]::Center
$rect = New-Object System.Drawing.RectangleF -ArgumentList @(0.0, 0.0, 256.0, 220.0)
$g.DrawString($Ying, $font, [System.Drawing.Brushes]::White, $rect, $fmt)
$g.Dispose()

$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
$png = $ms.ToArray()
$ms.Dispose()

$fs = [System.IO.File]::Create($Ico)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]1)
$bw.Write([Byte]0)
$bw.Write([Byte]0)
$bw.Write([Byte]0)
$bw.Write([Byte]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]32)
$bw.Write([UInt32]$png.Length)
$bw.Write([UInt32]22)
$bw.Write($png)
$bw.Close()
$fs.Close()

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { throw 'csc.exe not found' }

& $csc /nologo /target:winexe /optimize+ /codepage:65001 "/win32icon:$Ico" "/out:$Exe" `
  /reference:System.dll /reference:System.Core.dll `
  /reference:System.Drawing.dll /reference:System.Windows.Forms.dll `
  $Src
if ($LASTEXITCODE -ne 0) { throw "csc failed with exit code $LASTEXITCODE" }

$item = Get-Item $Exe
Write-Host ("Built {0} ({1:N0} bytes)" -f $item.FullName, $item.Length)
