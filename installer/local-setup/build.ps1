# Builds one downloadable setup exe from a local Windows build (dist/windows-x64, made by the build-app skill), using
# Windows' built-in IExpress: no NSIS or other tools needed. The setup installs to %LOCALAPPDATA%\Recharge-LocalBuild
# with its own shortcuts, so it never overwrites the official install that the launcher keeps updated.
#   powershell -ExecutionPolicy Bypass -File installer/local-setup/build.ps1 [-Dist dist/windows-x64] [-Out dist/Recharge-LocalBuild-Setup.exe]
param(
  [string]$Dist = 'dist/windows-x64',
  [string]$Out = 'dist/Recharge-LocalBuild-Setup.exe'
)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$distDir = Resolve-Path (Join-Path $root $Dist)
if (-not (Test-Path (Join-Path $distDir 'recharge.exe'))) { throw "recharge.exe not found in $distDir - build the app first (build-app skill)." }
$outPath = [IO.Path]::GetFullPath((Join-Path $root $Out))

$stage = Join-Path ([IO.Path]::GetTempPath()) ('recharge-setup-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $stage | Out-Null
try {
  # IExpress flattens folders, so the app travels as one zip that install.ps1 unpacks.
  Compress-Archive -Path (Join-Path $distDir '*') -DestinationPath (Join-Path $stage 'recharge.zip') -CompressionLevel Optimal
  Copy-Item (Join-Path $PSScriptRoot 'install.ps1') $stage

  $sed = @"
[Version]
Class=IEXPRESS
SEDVersion=3
[Options]
PackagePurpose=InstallApp
ShowInstallProgramWindow=1
HideExtractAnimation=0
UseLongFileName=1
InsideCompressed=0
CAB_FixedSize=0
CAB_ResvCodeSigning=0
RebootMode=N
InstallPrompt=
DisplayLicense=
FinishMessage=
TargetName=$outPath
FriendlyName=Recharge (local build) Setup
AppLaunched=powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File install.ps1
PostInstallCmd=<None>
AdminQuietInstCmd=
UserQuietInstCmd=
SourceFiles=SourceFiles
[Strings]
FILE0="recharge.zip"
FILE1="install.ps1"
[SourceFiles]
SourceFiles0=$stage\
[SourceFiles0]
%FILE0%=
%FILE1%=
"@
  $sedPath = Join-Path $stage 'setup.sed'
  Set-Content -Path $sedPath -Value $sed -Encoding ASCII
  New-Item -ItemType Directory -Force (Split-Path $outPath) | Out-Null
  if (Test-Path $outPath) { Remove-Item $outPath -Force }
  $p = Start-Process -FilePath "$env:WINDIR\System32\iexpress.exe" -ArgumentList '/N', '/Q', $sedPath -Wait -PassThru
  if (-not (Test-Path $outPath)) { throw "IExpress did not produce $outPath (exit $($p.ExitCode))." }
  $size = [Math]::Round((Get-Item $outPath).Length / 1MB, 1)
  Write-Host "setup: $outPath ($size MB)"
} finally {
  Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
}
