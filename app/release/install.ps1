# Installs this downloaded release: the app and the `brisa` command (Windows).
$ErrorActionPreference = 'Stop'
$state = Join-Path $env:LOCALAPPDATA 'BrisaCommand'
$bin = Join-Path $state 'bin'
$config = Join-Path $env:APPDATA 'brisa'
New-Item -ItemType Directory -Force $bin, $config | Out-Null

# Silent, per user. It closes a running Brisa.
$setup = Start-Process (Join-Path $PSScriptRoot 'Brisa-setup.exe') -ArgumentList '/S' -Wait -PassThru
if ($setup.ExitCode -ne 0) { throw "The installer failed ($($setup.ExitCode))" }

foreach ($file in 'brisa.ps1', 'brisa.cmd') { Copy-Item (Join-Path $PSScriptRoot $file) $bin -Force }
foreach ($file in 'origin', 'version') { Copy-Item (Join-Path $PSScriptRoot $file) $state -Force }

$path = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($path -split ';') -notcontains $bin) {
  [Environment]::SetEnvironmentVariable('Path', "$path;$bin".TrimStart(';'), 'User')
}

# A release install follows releases, unless you already have settings.
$settings = Join-Path $config 'settings.json'
if (-not (Test-Path $settings)) { Set-Content $settings "{`n  `"update.channel`": `"stable`"`n}" }

Write-Host 'Installed. Open a new terminal and run: brisa .'
