$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$Res  = Join-Path $Root 'android\app\src\main\res'
$Ying = [string][char]0x82F1
$Yu   = [string][char]0x8BED
$AppName = 'ai' + $Ying + $Yu

Add-Type -AssemblyName System.Drawing

$Green = [System.Drawing.Color]::FromArgb(30, 105, 78)
$Paper = [System.Drawing.Color]::FromArgb(246, 245, 241)
$FontName = 'Microsoft YaHei'

function New-Graphics($bmp) {
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  return $g
}

function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $d = $r * 2
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Draw-Glyph($g, [string]$text, [single]$size, [single]$cx, [single]$cy, $brush) {
  $font = New-Object System.Drawing.Font -ArgumentList @($FontName, $size, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $fmt = New-Object System.Drawing.StringFormat
  $fmt.Alignment = [System.Drawing.StringAlignment]::Center
  $fmt.LineAlignment = [System.Drawing.StringAlignment]::Center
  $w = $size * [Math]::Max(2.2, $text.Length * 1.05)
  $h = $size * 1.32
  $rect = New-Object System.Drawing.RectangleF -ArgumentList @([single]($cx - $w / 2), [single]($cy - $h / 2), [single]$w, [single]$h)
  $g.DrawString($text, $font, $brush, $rect, $fmt)
  $font.Dispose()
  $fmt.Dispose()
}

function Save-Png($bmp, [string]$path) {
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
}

function Set-LegacyIcon([string]$path, [int]$size, [string]$shape) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = New-Graphics $bmp
  $g.Clear([System.Drawing.Color]::Transparent)
  $brush = New-Object System.Drawing.SolidBrush $Green
  if ($shape -eq 'circle') {
    $m = [single]($size * 0.02)
    $g.FillEllipse($brush, $m, $m, [single]($size - 2 * $m), [single]($size - 2 * $m))
  } else {
    $m = [single]($size * 0.03)
    $side = [single]($size - 2 * $m)
    $p = New-RoundedPath $m $m $side $side ([single]($side * 0.22))
    $g.FillPath($brush, $p)
    $p.Dispose()
  }
  Draw-Glyph $g $Ying ([single]($size * 0.56)) ([single]($size * 0.5)) ([single]($size * 0.47)) ([System.Drawing.Brushes]::White)
  $g.Dispose()
  Save-Png $bmp $path
  $bmp.Dispose()
  $brush.Dispose()
}

function Set-ForegroundIcon([string]$path, [int]$size) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = New-Graphics $bmp
  $g.Clear([System.Drawing.Color]::Transparent)
  Draw-Glyph $g $Ying ([single]($size * 0.42)) ([single]($size * 0.5)) ([single]($size * 0.47)) ([System.Drawing.Brushes]::White)
  $g.Dispose()
  Save-Png $bmp $path
  $bmp.Dispose()
}

function Set-Splash([string]$path, [int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = New-Graphics $bmp
  $g.Clear($Paper)
  $min = [Math]::Min($w, $h)
  $tile = [single]($min * 0.26)
  $x = [single](($w - $tile) / 2)
  $y = [single](($h - $tile) / 2 - $min * 0.04)
  $p = New-RoundedPath $x $y $tile $tile ([single]($tile * 0.22))
  $brush = New-Object System.Drawing.SolidBrush $Green
  $g.FillPath($brush, $p)
  $p.Dispose()
  Draw-Glyph $g $Ying ([single]($tile * 0.56)) ([single]($w / 2)) ([single]($y + $tile * 0.47)) ([System.Drawing.Brushes]::White)
  $labelFont = [single]($min * 0.075)
  $labelBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(31, 41, 55))
  Draw-Glyph $g $AppName $labelFont ([single]($w / 2)) ([single]($y + $tile + $min * 0.11)) $labelBrush
  $labelBrush.Dispose()
  $brush.Dispose()
  $g.Dispose()
  Save-Png $bmp $path
  $bmp.Dispose()
}

$pngFiles = Get-ChildItem -Path $Res -Recurse -Filter *.png
foreach ($f in $pngFiles) {
  $dirName = Split-Path -Leaf $f.DirectoryName
  $name = $f.Name
  $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
  $w = ([int]$bytes[16] -shl 24) -bor ([int]$bytes[17] -shl 16) -bor ([int]$bytes[18] -shl 8) -bor [int]$bytes[19]
  $h = ([int]$bytes[20] -shl 24) -bor ([int]$bytes[21] -shl 16) -bor ([int]$bytes[22] -shl 8) -bor [int]$bytes[23]
  if ($name -eq 'ic_launcher.png') {
    Set-LegacyIcon $f.FullName $w 'rounded'
    Write-Host ("icon {0}/{1} {2}x{3}" -f $dirName, $name, $w, $h)
  } elseif ($name -eq 'ic_launcher_round.png') {
    Set-LegacyIcon $f.FullName $w 'circle'
    Write-Host ("icon {0}/{1} {2}x{3}" -f $dirName, $name, $w, $h)
  } elseif ($name -eq 'ic_launcher_foreground.png') {
    Set-ForegroundIcon $f.FullName $w
    Write-Host ("icon {0}/{1} {2}x{3}" -f $dirName, $name, $w, $h)
  } elseif ($name -eq 'splash.png') {
    Set-Splash $f.FullName $w $h
    Write-Host ("splash {0}/{1} {2}x{3}" -f $dirName, $name, $w, $h)
  }
}

$xmlPath = Join-Path $Res 'values\ic_launcher_background.xml'
$xml = @"
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#1E694E</color>
</resources>
"@
[System.IO.File]::WriteAllText($xmlPath, $xml, (New-Object System.Text.UTF8Encoding($false)))
Write-Host 'android assets regenerated'
