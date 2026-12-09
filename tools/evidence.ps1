<#
evidence.ps1 - keep a backlog item's evidence readable.

  powershell -ExecutionPolicy Bypass -File tools/evidence.ps1 pair <before.png> <after.png> <out.png> ["title"]
      One image: BEFORE (left, orange label) | AFTER (right, green label), each half-size, title strip on top.
  powershell -ExecutionPolicy Bypass -File tools/evidence.ps1 caption <in.png> <out.png> "caption"
      Adds the caption strip (as game.ps1 shot does) to an existing image; out may equal in.
  powershell -ExecutionPolicy Bypass -File tools/evidence.ps1 check .backlog/items/<n>-<slug>
      Compares evidence/ with its index (evidence/README.md): files the index doesn't mention, and index entries with
      no file. Every file in evidence/ should be in the index (a listed folder, e.g. `snapshots/smoke/`, covers the
      files under it); ad-hoc shots belong in .run-app/.

Conventions (see the test-cases skill): file = <test id>-<before|after|pair>-<what>.<ext>, e.g.
3.2-after-dotnet-panel.png; game shots captioned "<test id> BEFORE|AFTER | where | what to see".
#>
param([Parameter(Position = 0, Mandatory = $true)][string]$Cmd,
      [Parameter(Position = 1)][string]$A,
      [Parameter(Position = 2)][string]$B,
      [Parameter(Position = 3)][string]$C,
      [Parameter(Position = 4)][string]$D)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function New-Label([System.Drawing.Graphics]$g, [string]$text, [System.Drawing.Color]$color, [int]$x, [int]$y, [int]$size) {
  $font = New-Object System.Drawing.Font 'Segoe UI', $size, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $brush = New-Object System.Drawing.SolidBrush $color
  $g.DrawString($text, $font, $brush, $x, $y)
  $font.Dispose(); $brush.Dispose()
}

switch ($Cmd) {
  'pair' {
    if (-not ($A -and $B -and $C)) { throw 'pair <before.png> <after.png> <out.png> ["title"]' }
    $before = [System.Drawing.Image]::FromFile([IO.Path]::GetFullPath($A))
    $after = [System.Drawing.Image]::FromFile([IO.Path]::GetFullPath($B))
    $w = [int]([Math]::Max($before.Width, $after.Width) / 2)
    $hb = [int]($before.Height * $w / $before.Width); $ha = [int]($after.Height * $w / $after.Width)
    $top = if ($D) { 56 } else { 0 }
    $label = 40
    $out = New-Object System.Drawing.Bitmap (2 * $w + 12), ($top + $label + [Math]::Max($hb, $ha))
    $g = [System.Drawing.Graphics]::FromImage($out)
    $g.Clear([System.Drawing.Color]::FromArgb(255, 20, 20, 24))
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    if ($D) { New-Label $g $D ([System.Drawing.Color]::White) 14 12 24 }
    New-Label $g 'BEFORE' ([System.Drawing.Color]::FromArgb(255, 255, 140, 90)) 14 ($top + 6) 22
    New-Label $g 'AFTER' ([System.Drawing.Color]::FromArgb(255, 120, 230, 140)) ($w + 26) ($top + 6) 22
    $g.DrawImage($before, 0, $top + $label, $w, $hb)
    $g.DrawImage($after, $w + 12, $top + $label, $w, $ha)
    $g.Dispose(); $before.Dispose(); $after.Dispose()
    $full = [IO.Path]::GetFullPath($C)
    $dir = Split-Path -Parent $full; if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
    $out.Save($full, [System.Drawing.Imaging.ImageFormat]::Png); $out.Dispose()
    Write-Host "Saved pair to $full"
  }
  'caption' {
    if (-not ($A -and $B -and $C)) { throw 'caption <in.png> <out.png> "caption"' }
    # read via memory so out may overwrite in (FromFile keeps the file locked)
    $src = [System.Drawing.Image]::FromStream((New-Object IO.MemoryStream (,[IO.File]::ReadAllBytes([IO.Path]::GetFullPath($A)))))
    $strip = 64
    $out = New-Object System.Drawing.Bitmap $src.Width, ($src.Height + $strip)
    $g = [System.Drawing.Graphics]::FromImage($out)
    $g.Clear([System.Drawing.Color]::FromArgb(255, 20, 20, 24))
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $color = if ($C -match 'BEFORE') { [System.Drawing.Color]::FromArgb(255, 255, 140, 90) }
             elseif ($C -match 'AFTER') { [System.Drawing.Color]::FromArgb(255, 120, 230, 140) } else { [System.Drawing.Color]::White }
    New-Label $g $C $color 16 16 22
    $g.DrawImage($src, 0, $strip, $src.Width, $src.Height)
    $g.Dispose(); $src.Dispose()
    $full = [IO.Path]::GetFullPath($B)
    $dir = Split-Path -Parent $full; if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
    $out.Save($full, [System.Drawing.Imaging.ImageFormat]::Png); $out.Dispose()
    Write-Host "Saved captioned image to $full"
  }
  'check' {
    if (-not $A) { throw 'check .backlog/items/<n>-<slug>' }
    $ev = Join-Path $A 'evidence'
    $index = Join-Path $ev 'README.md'
    if (-not (Test-Path $ev)) { Write-Host "no evidence folder: $ev"; return }
    if (-not (Test-Path $index)) { Write-Host "MISSING index: $index"; return }
    $text = Get-Content $index -Raw
    $files = Get-ChildItem $ev -File -Recurse | Where-Object { $_.Name -ne 'README.md' } |
      ForEach-Object { $_.FullName.Substring((Resolve-Path $ev).Path.Length + 1).Replace('\', '/') }
    $bad = 0
    foreach ($f in $files) {
      # A listed folder (`snapshots/smoke/`) covers every file under it (ui-snapshot writes whole folders).
      $covered = $text.Contains($f)
      $dir = $f
      while (-not $covered -and $dir.Contains('/')) { $dir = $dir.Substring(0, $dir.LastIndexOf('/')); $covered = $text.Contains($dir + '/') }
      if (-not $covered) { Write-Host "not in index: $f"; $bad++ }
    }
    foreach ($m in [regex]::Matches($text, '`([^`]+\.(png|txt|log|md|json))`')) {
      $ref = $m.Groups[1].Value
      if ($ref -notmatch '[/\\]\.\.' -and -not (Test-Path (Join-Path $ev $ref)) -and $ref -notmatch '^\.\.?/|^\.backlog|^\.run-app') { Write-Host "no file for: $ref"; $bad++ }
    }
    if ($bad -eq 0) { Write-Host "evidence index ok ($($files.Count) files)" }
  }
  default { throw "unknown command $Cmd (pair|caption|check)" }
}
