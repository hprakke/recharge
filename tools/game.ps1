<#
game.ps1 - command-line wrapper over game-input.ps1 for checking things in the running IGTAP window, plus its log.

  powershell -ExecutionPolicy Bypass -File tools/game.ps1 wait [seconds]          # until the game window exists (default 90)
  powershell -ExecutionPolicy Bypass -File tools/game.ps1 shot .run-app/game.png ["caption"]  # screenshot the game window
      (evidence: name it <test id>-<before|after>-<what>.png and caption it "<test id> BEFORE|AFTER | where | what to see")
  powershell -ExecutionPolicy Bypass -File tools/game.ps1 key 0x1B [holdMs]       # press a virtual-key code (0x1B = Esc)
  powershell -ExecutionPolicy Bypass -File tools/game.ps1 click 0.5 0.4           # click at fractions of the window
  powershell -ExecutionPolicy Bypass -File tools/game.ps1 log [lines] [filter]    # tail Player.log (filter e.g. Recharge)

Key/click bring the window to the front and use real input (SendInput) - don't use the mouse/keyboard meanwhile.
Launch/close the game through the app (see the verify-in-game skill), so the loader links to it.
#>
param([Parameter(Position = 0, Mandatory = $true)][string]$Cmd,
      [Parameter(Position = 1)][string]$A,
      [Parameter(Position = 2)][string]$B)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'game-input.ps1')
$playerLog = Join-Path $env:USERPROFILE "AppData\LocalLow\Pepper tango games\IGTAPfullGame\Player.log"

switch ($Cmd) {
  'wait' {
    $secs = if ($A) { [int]$A } else { 90 }
    $deadline = (Get-Date).AddSeconds($secs)
    while ((Get-Date) -lt $deadline) {
      if ([GameWin32]::FindGameWindow() -ne [IntPtr]::Zero) { Write-Host 'game window found'; return }
      Start-Sleep -Milliseconds 500
    }
    throw "no game window after $secs s"
  }
  'shot'  { if (-not $A) { throw 'shot <path.png> [caption]' }; Save-GameScreenshot ([IO.Path]::GetFullPath($A)) $B }
  'key'   { Show-GameWindowTopmost; Start-Sleep -Milliseconds 150
            if ($B) { Send-GameKeyHold ([Convert]::ToInt32($A, 16)) ([int]$B) } else { Send-GameKey ([Convert]::ToInt32($A, 16)) }
            Write-Host "key $A sent" }
  'click' { Show-GameWindowTopmost; Start-Sleep -Milliseconds 150; Send-GameClick ([double]$A) ([double]$B); Write-Host "clicked $A,$B" }
  'log'   {
    if (-not (Test-Path $playerLog)) { throw "no log yet: $playerLog" }
    $n = if ($A) { [int]$A } else { 40 }
    $lines = Get-Content $playerLog
    if ($B) { $lines = $lines | Select-String -SimpleMatch $B | ForEach-Object { $_.Line } }
    $lines | Select-Object -Last $n
  }
  default { throw "unknown command $Cmd (wait|shot|key|click|log)" }
}
