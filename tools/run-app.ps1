<#
run-app.ps1 - build and launch the Recharge app (next/) on Windows with WebView2 remote debugging on, so tools/devtools.js
can inspect, click and screenshot it without touching the mouse/keyboard.

  powershell -ExecutionPolicy Bypass -File tools/run-app.ps1                    # build UI + app, launch with an isolated data folder (.run-app/data)
  powershell -ExecutionPolicy Bypass -File tools/run-app.ps1 -Route '#/settings'
  powershell -ExecutionPolicy Bypass -File tools/run-app.ps1 -RealData          # use your real Recharge data (account, library, settings)
  powershell -ExecutionPolicy Bypass -File tools/run-app.ps1 -NoBuild           # relaunch the last build
  powershell -ExecutionPolicy Bypass -File tools/run-app.ps1 -Stop              # close the instance this script started
  powershell -ExecutionPolicy Bypass -File tools/run-app.ps1 -Visible           # show the window on screen (default: off-screen)

By default the window is moved off-screen without taking focus (headless-style), so tests never take over the screen;
devtools.js / ui-snapshot.mjs drive it over CDP. Occlusion throttling is turned off so it keeps rendering off-screen.

Then: node tools/devtools.js screenshot .run-app/shot.png | eval "<js>" | click "<css selector>"

Dev builds (run from bin/) never self-update. Notes: the WebView2 cache dir is always %LOCALAPPDATA%\Recharge\webview;
an installed Recharge using the same port must be closed first.
#>
param(
  [string]$Route = '',
  [switch]$RealData,
  [switch]$NoBuild,
  [switch]$Stop,
  [switch]$Visible,
  [int]$Port = 9222,
  [int]$TimeoutSec = 60
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$work = Join-Path $root '.run-app'
$pidFile = Join-Path $work 'app.pid'
New-Item -ItemType Directory -Force $work | Out-Null

function Stop-RunApp {
  if (Test-Path $pidFile) {
    $p = Get-Process -Id ([int](Get-Content $pidFile)) -ErrorAction SilentlyContinue
    if ($p) { $p.CloseMainWindow() | Out-Null; if (-not $p.WaitForExit(5000)) { $p.Kill() } ; Write-Host "stopped pid $($p.Id)" }
    Remove-Item $pidFile -Force
  }
}

Stop-RunApp
if ($Stop) { return }

$proj = Join-Path $root 'next/src/Recharge.App'
if (-not $NoBuild) {
  node (Join-Path $root 'next/tools/build-ui.mjs')
  if ($LASTEXITCODE) { throw 'UI build failed' }
  # -r win-x64: WebView2Loader.dll is only copied beside the exe for that runtime identifier.
  dotnet build $proj -c Debug -r win-x64 -v q -nologo
  if ($LASTEXITCODE) { throw 'app build failed' }
}
$exe = Join-Path $proj 'bin/Debug/net10.0/win-x64/Recharge.App.exe'
if (-not (Test-Path $exe)) { throw "no build at $exe (run without -NoBuild)" }

$browserArgs = "--remote-debugging-port=$Port"
# Off-screen windows count as occluded and Chromium stops painting them; keep rendering so screenshots work.
if (-not $Visible) { $browserArgs += ' --disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding' }
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $browserArgs
$env:RECHARGE_NO_UPDATE = '1'
if (-not $RealData) {
  $env:RECHARGE_NEXT_DATA = Join-Path $work 'data'
  New-Item -ItemType Directory -Force $env:RECHARGE_NEXT_DATA | Out-Null
} else {
  Remove-Item Env:RECHARGE_NEXT_DATA -ErrorAction SilentlyContinue
}
$log = Join-Path $work 'app.log'
$errLog = Join-Path $work 'app.err.log'
# Start through a hidden cmd (ShellExecute) so the app inherits none of our handles: with Start-Process -Redirect*, the
# app holds the caller's output pipe open and this script's caller never sees it finish.
$shell = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "`"`"$exe`" > `"$log`" 2> `"$errLog`"`"" -WindowStyle Hidden -PassThru
$proc = $null
for ($i = 0; $i -lt 40 -and -not $proc; $i++) {
  Start-Sleep -Milliseconds 250
  $child = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($shell.Id) AND Name = 'Recharge.App.exe'" -ErrorAction SilentlyContinue
  if ($child) { $proc = Get-Process -Id $child.ProcessId -ErrorAction SilentlyContinue }
}
if (-not $proc) { throw "app did not start; see $errLog" }
$proc.Id | Set-Content $pidFile

if (-not $Visible) {
  Add-Type -Namespace RunApp -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hgt, uint flags);
'@
  # Move the window off-screen as soon as it exists: NOSIZE|NOZORDER|NOACTIVATE, so focus stays where it was.
  for ($i = 0; $i -lt 200; $i++) {
    $proc.Refresh()
    if ($proc.MainWindowHandle -ne [IntPtr]::Zero) { [RunApp.Win]::SetWindowPos($proc.MainWindowHandle, [IntPtr]::Zero, -32000, -32000, 0, 0, 0x0001 -bor 0x0004 -bor 0x0010) | Out-Null; break }
    Start-Sleep -Milliseconds 25
  }
}

$deadline = (Get-Date).AddSeconds($TimeoutSec)
$ready = $false
while ((Get-Date) -lt $deadline) {
  if ($proc.HasExited) { throw "app exited early; see $errLog" }
  try {
    $targets = (Invoke-WebRequest "http://127.0.0.1:$Port/json" -UseBasicParsing -TimeoutSec 2).Content | ConvertFrom-Json
    if (@($targets) | Where-Object { $_.type -eq 'page' -and $_.url -notlike 'about:*' }) { $ready = $true; break }
  } catch { }
  Start-Sleep -Milliseconds 500
}
if (-not $ready) { throw "devtools port $Port not ready after $TimeoutSec s; see $errLog" }

if ($Route) {
  node (Join-Path $root 'tools/devtools.js') eval "location.hash = '$Route'; location.hash" | Out-Null
}
Write-Host "running: pid $($proc.Id), $(if ($Visible) { 'on screen' } else { 'off-screen' }), devtools on $Port, data: $(if ($RealData) { 'real' } else { $env:RECHARGE_NEXT_DATA })"
