# Runs inside the self-extracting setup made by build.ps1: unpacks the bundled app into its own folder, adds Start menu
# and desktop shortcuts, and launches it. It never touches the official Recharge install or contacts any server.
$ErrorActionPreference = 'Stop'
$name = 'Recharge (local build)'
$target = Join-Path $env:LOCALAPPDATA 'Recharge-LocalBuild'
$zip = Join-Path $PSScriptRoot 'recharge.zip'

Add-Type -AssemblyName System.Windows.Forms
try {
  # A copy of this build that is still open would lock its files.
  $running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($target, [StringComparison]::OrdinalIgnoreCase) }
  if ($running) {
    [System.Windows.Forms.MessageBox]::Show("Close $name first, then run setup again.", $name) | Out-Null
    exit 1
  }
  if (Test-Path $target) { Remove-Item $target -Recurse -Force }
  New-Item -ItemType Directory -Force $target | Out-Null
  Expand-Archive -Path $zip -DestinationPath $target -Force

  $exe = Join-Path $target 'recharge.exe'
  $shell = New-Object -ComObject WScript.Shell
  foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
    $link = $shell.CreateShortcut((Join-Path $dir "$name.lnk"))
    $link.TargetPath = $exe
    $link.WorkingDirectory = $target
    $link.IconLocation = "$exe,0"
    $link.Save()
  }
  Start-Process -FilePath $exe -WorkingDirectory $target
} catch {
  [System.Windows.Forms.MessageBox]::Show("Setup failed: $($_.Exception.Message)", $name) | Out-Null
  exit 1
}
