# Rafferty one-line installer (ASCII only: safe for `irm | iex` in Windows PowerShell 5.1)
#   irm https://raw.githubusercontent.com/Dav-Sargsyan/rafferty-spotify/main/install.ps1 | iex
# Downloads the latest GitHub release, verifies SHA-256, installs to %LOCALAPPDATA%\rafferty-spotify,
# adds the `rafferty-spotify` command to the user PATH, patches Spotify and starts the audio module.
# The audio module starts with Windows (HKCU Run) and keeps Rafferty updated:
# re-patches after Spotify updates and installs new Rafferty releases.

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Repo = if ($env:RAFFERTY_REPO) { $env:RAFFERTY_REPO } else { 'Dav-Sargsyan/rafferty-spotify' }
$Dir = Join-Path $env:LOCALAPPDATA 'rafferty-spotify'

Write-Host ''
Write-Host '  rafferty' -ForegroundColor Magenta
Write-Host "  Fetching latest release from $Repo ..."

$headers = @{ 'User-Agent' = 'rafferty-installer' }
$rel = Invoke-RestMethod "https://api.github.com/repos/$Repo/releases/latest" -Headers $headers -UseBasicParsing
$zip = $rel.assets | Where-Object { $_.name -eq 'rafferty.zip' }
$sum = $rel.assets | Where-Object { $_.name -eq 'rafferty.zip.sha256' }
if (-not $zip -or -not $sum) { throw "Release $($rel.tag_name) has no rafferty.zip / rafferty.zip.sha256" }

$tmp = Join-Path $env:TEMP ('rafferty-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $tmp | Out-Null
try {
  $zipPath = Join-Path $tmp 'rafferty.zip'
  Write-Host "  Downloading $($rel.tag_name) ..."
  Invoke-WebRequest $zip.browser_download_url -OutFile $zipPath -UseBasicParsing -Headers $headers
  # GitHub serves .sha256 as application/octet-stream: save to a file instead of reading .Content (byte[])
  $sumPath = Join-Path $tmp 'rafferty.zip.sha256'
  Invoke-WebRequest $sum.browser_download_url -OutFile $sumPath -UseBasicParsing -Headers $headers
  $expected = ([IO.File]::ReadAllText($sumPath).Trim() -split '\s+')[0].ToLower()
  $actual = (Get-FileHash $zipPath -Algorithm SHA256).Hash.ToLower()
  if ($expected -ne $actual) { throw 'SHA-256 mismatch, aborting' }

  New-Item -ItemType Directory -Force $Dir | Out-Null
  Remove-Item (Join-Path $Dir 'dist') -Recurse -Force -ErrorAction SilentlyContinue
  # The audio module keeps its exe locked; rafferty.ps1 install restarts it and restores Spotify volume
  Get-Process rafferty-audio -ErrorAction SilentlyContinue | Stop-Process -Force -Confirm:$false
  Start-Sleep -Milliseconds 300
  Expand-Archive $zipPath $Dir -Force
  Set-Content (Join-Path $Dir 'repo.txt') $Repo -Encoding ascii
} finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

# `rafferty-spotify` command
$shim = "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0rafferty.ps1`" %*`r`n"
[IO.File]::WriteAllText((Join-Path $Dir 'rafferty-spotify.cmd'), $shim)
# Read the raw value so that %VARS% inside the user's Path stay as they are
$envKey = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
$path = [string]$envKey.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
if (($path -split ';') -notcontains $Dir) {
  $kind = if ($path) { $envKey.GetValueKind('Path') } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }
  $envKey.SetValue('Path', ((@($path.TrimEnd(';'), $Dir) | Where-Object { $_ }) -join ';'), $kind)
  [Environment]::SetEnvironmentVariable('RaffertyPathChanged', $null, 'User')  # tells Windows that Path has changed
  $env:Path += ";$Dir"
}

$ps = Join-Path $Dir 'rafferty.ps1'
& powershell -NoProfile -ExecutionPolicy Bypass -File $ps install
if ($LASTEXITCODE -ne 0) {
  # The reason is already printed above. No `exit` here: under `iex` it would close the user's window
  Write-Host '  Not installed. Fix the problem above and run the same command again.' -ForegroundColor Yellow
  return
}
& powershell -NoProfile -ExecutionPolicy Bypass -File $ps autostart
Write-Host "  Done: Rafferty $($rel.tag_name). Auto-update is on." -ForegroundColor Green
Write-Host '  Commands: rafferty-spotify status | update | uninstall' -ForegroundColor Green
