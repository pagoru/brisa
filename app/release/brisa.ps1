# brisa [--no-update] [folder | --temp]
# Opens a new Brisa window. A newer release is downloaded in the background and installed on a
# later start, when no window is open. Only the stable channel updates on Windows.
$state = Join-Path $env:LOCALAPPDATA 'BrisaCommand'
$app = Join-Path $env:LOCALAPPDATA 'Brisa\brisa.exe'
$pending = Join-Path $state 'pending'

# Whether settings.json sets "$key" to the JSON value "$value". Commented lines do not count.
function Test-Setting($key, $value) {
  $lines = Get-Content (Join-Path $env:APPDATA 'brisa\settings.json') -ErrorAction SilentlyContinue
  [bool]($lines | Where-Object { $_ -notmatch '^\s*//' -and $_ -match "`"$([regex]::Escape($key))`"\s*:\s*$value" })
}

function Get-Release {
  if ((Test-Setting 'update.auto' 'false') -or -not (Test-Setting 'update.channel' '"stable"')) { return }
  $origin = Get-Content (Join-Path $state 'origin')
  $env:GIT_TERMINAL_PROMPT = '0'
  $found = git ls-remote --refs --sort=-v:refname $origin 'refs/tags/v*' | Select-Object -First 1
  if (-not $found) { return }
  $tag = ($found -split "`t")[1] -replace '^refs/tags/', ''
  if ($tag -eq (Get-Content (Join-Path $state 'version') -ErrorAction SilentlyContinue)) { return }
  if ($tag -eq (Get-Content (Join-Path $pending 'version') -ErrorAction SilentlyContinue)) { return }

  $repo = $origin -replace '^.*github\.com[:/]', '' -replace '\.git$', ''
  $package = 'brisa-windows-x64.zip'
  $work = Join-Path $state 'download'
  Remove-Item $work, $pending -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force $work | Out-Null
  $zip = Join-Path $work $package
  # `gh` also reads private repositories.
  if (Get-Command gh -ErrorAction SilentlyContinue) { gh release download $tag -R $repo -p $package -D $work }
  if (-not (Test-Path $zip)) {
    Invoke-WebRequest "https://github.com/$repo/releases/download/$tag/$package" -OutFile $zip -ErrorAction Stop
  }
  Expand-Archive $zip (Join-Path $work 'files') -ErrorAction Stop
  Move-Item (Join-Path $work 'files') $pending
}

$check = $true
$folder = $null
foreach ($arg in $args) {
  switch ($arg) {
    '--no-update' { $check = $false }
    '--fetch' { Get-Release; exit } # what the background check runs
    '--temp' { $folder = '--temp' }
    default { $folder = (Resolve-Path $arg -ErrorAction Stop).ProviderPath }
  }
}

$install = Join-Path $pending 'install.ps1'
if ((Test-Path $install) -and -not (Get-Process brisa -ErrorAction SilentlyContinue)) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File $install
  if ($LASTEXITCODE -eq 0) { Remove-Item $pending -Recurse -Force }
}

if ($folder) { Start-Process $app -ArgumentList "`"$folder`"" } else { Start-Process $app }

if ($check) {
  Start-Process powershell -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" --fetch"
}
