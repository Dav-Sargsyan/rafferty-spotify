<#
  Rafferty: установщик для Spotify Desktop (Windows).

    rafferty.ps1 install   [-Dist <папка>] [-NoRestart]
    rafferty.ps1 uninstall [-NoRestart]
    rafferty.ps1 status
    rafferty.ps1 audio           запустить аудиомодуль (Sound Booster)
    rafferty.ps1 autostart       запускать аудиомодуль при входе в Windows
    rafferty.ps1 autostart-off   больше не запускать при входе
    rafferty.ps1 update          обновить Rafferty из GitHub (если есть новая версия)
    rafferty.ps1 repair          вернуть патч, если его снял апдейт Spotify

  Автообновление делает аудиомодуль: после обновления Spotify (меняется xpui.spa) запускает
  repair, а при входе в Windows и раз в 6 часов — update. Spotify при этом не закрывается:
  xpui.spa можно править, пока он запущен, изменения применяются при следующем запуске.

  Как работает: в архиве Apps\xpui.spa меняется только index.html (одна строка
  <script src="/rafferty/rafferty.js">) и добавляется папка rafferty/ с файлами из -Dist.
  Код Spotify не трогается. Оригинальный xpui.spa копируется в %LOCALAPPDATA%\rafferty-spotify\backup.
#>
param(
  [Parameter(Position = 0)][ValidateSet('install', 'uninstall', 'status', 'audio', 'autostart', 'autostart-off', 'update', 'repair')][string]$Action = 'install',
  [string]$Dist,
  [switch]$NoRestart,
  [switch]$NoKill,    # патчить, не закрывая Spotify (применится при следующем запуске)
  [switch]$NoAudio    # не трогать аудиомодуль
)

$ErrorActionPreference = 'Stop'
# Вывод читает RaffertySetup.exe: русский текст по каналу — в UTF-8
try { if ([Console]::IsOutputRedirected) { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } } catch { }
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$RaffHome  = Join-Path $env:LOCALAPPDATA 'rafferty-spotify'
$BackupDir = Join-Path $RaffHome 'backup'
$Spotify   = Join-Path $env:APPDATA 'Spotify'
$SpotifyExe = Join-Path $Spotify 'Spotify.exe'
$Apps      = Join-Path $Spotify 'Apps'
$Spa       = Join-Path $Apps 'xpui.spa'
$Folder    = Join-Path $Apps 'xpui'
$Marker    = '<!--rafferty-->'
$Tag       = '<script src="/rafferty/rafferty.js"></script>'
$Utf8      = New-Object System.Text.UTF8Encoding $false
$BinDir    = Join-Path $RaffHome 'bin'
$AudioExe  = Join-Path $BinDir 'rafferty-audio.exe'
# Сообщения по-русски только в русской Windows
$Ru = (Get-UICulture).TwoLetterISOLanguageName -in 'ru', 'be'
function T([string]$en, [string]$rus) { if ($Ru) { $rus } else { $en } }
$RunKey    = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$RunName   = 'RaffertySpotify'
$UninstKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\RaffertySpotify'
$DefaultRepo = 'Dav-Sargsyan/rafferty-spotify'
$UpdateLog = Join-Path $RaffHome 'update.log'

function Write-Step($msg) { Write-Host "  $msg" }
function Write-Log($msg) {
  try {
    New-Item -ItemType Directory -Force $RaffHome | Out-Null
    if ((Test-Path $UpdateLog) -and (Get-Item $UpdateLog).Length -gt 200KB) { Remove-Item $UpdateLog -Force }
    Add-Content $UpdateLog ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss ') + $msg) -Encoding UTF8
  } catch { }
}
function Fail($msg) { Write-Host "  [x] $msg" -ForegroundColor Red; exit 1 }

function Test-Spotify {
  if (-not (Test-Path $SpotifyExe)) {
    if (Get-AppxPackage -Name '*SpotifyMusic*' -ErrorAction SilentlyContinue) {
      Fail (T 'This is Spotify from the Microsoft Store. Its files are protected: remove it and install the version from spotify.com/download.' 'Стоит Spotify из Microsoft Store. Его файлы защищены, удалите его и поставьте версию с spotify.com/download.')
    }
    Fail (T "Spotify was not found in $Spotify" "Spotify не найден в $Spotify")
  }
  if (-not (Test-Path $Spa) -and -not (Test-Path $Folder)) { Fail (T "Not found: $Spa" "Не найден $Spa") }
}

function Get-SpotifyVersion { (Get-Item $SpotifyExe).VersionInfo.ProductVersion }

function Stop-Spotify {
  $p = Get-Process Spotify -ErrorAction SilentlyContinue
  if ($p) {
    Write-Step (T 'Closing Spotify…' 'Закрываю Spotify…')
    $p | Stop-Process -Force -Confirm:$false
    for ($i = 0; $i -lt 50 -and (Get-Process Spotify -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 100 }
    Start-Sleep -Milliseconds 300
    return $true
  }
  return $false
}

function Read-Entry($zip, $name) {
  $e = $zip.GetEntry($name)
  if (-not $e) { return $null }
  $r = New-Object System.IO.StreamReader($e.Open(), $Utf8)
  try { return $r.ReadToEnd() } finally { $r.Dispose() }
}

function Write-Entry($zip, $name, [byte[]]$bytes) {
  $old = $zip.GetEntry($name)
  if ($old) { $old.Delete() }
  $e = $zip.CreateEntry($name, [System.IO.Compression.CompressionLevel]::Optimal)
  $s = $e.Open()
  try { $s.Write($bytes, 0, $bytes.Length) } finally { $s.Dispose() }
}

# Архив правится в копии и заменяется готовым: если всё оборвётся на полпути, Spotify останется целым
function Edit-Spa([scriptblock]$Edit) {
  $tmp = "$Spa.rafferty"
  Copy-Item $Spa $tmp -Force
  try {
    $zip = [System.IO.Compression.ZipFile]::Open($tmp, [System.IO.Compression.ZipArchiveMode]::Update)
    try { & $Edit $zip } finally { $zip.Dispose() }
    $zip = [System.IO.Compression.ZipFile]::OpenRead($tmp)
    try { if (-not (Read-Entry $zip 'index.html')) { throw (T 'the new xpui.spa is unreadable' 'новый xpui.spa не читается') } } finally { $zip.Dispose() }
    [System.IO.File]::Replace($tmp, $Spa, [NullString]::Value)
  } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}

function Add-Patch([string]$html) {
  if ($html.Contains($Marker)) { return $html }
  $i = $html.IndexOf('<head>')
  if ($i -lt 0) { Fail (T 'index.html has no <head>. Spotify changed its format, a new version of Rafferty is needed.' 'В index.html нет <head>. Формат Spotify изменился, нужна новая версия Rafferty.') }
  return $html.Insert($i + 6, "$Marker$Tag")
}

function Remove-Patch([string]$html) { return $html.Replace("$Marker$Tag", '') }

function Get-DistFiles {
  if (-not $Dist) {
    # Из папки проекта — свежая сборка проекта, иначе установленная
    $Dist = @((Join-Path $PSScriptRoot '..\dist'), (Join-Path $RaffHome 'dist')) | Where-Object { Test-Path (Join-Path $_ 'rafferty.js') } | Select-Object -First 1
  }
  if (-not $Dist -or -not (Test-Path (Join-Path $Dist 'rafferty.js'))) { Fail (T 'The build (rafferty.js) was not found. Pass -Dist or run node build.mjs.' 'Не найдена сборка (rafferty.js). Укажите -Dist или выполните node build.mjs.') }
  $root = (Resolve-Path $Dist).Path.TrimEnd('\')
  Get-ChildItem $root -Recurse -File | ForEach-Object {
    [pscustomobject]@{ Rel = $_.FullName.Substring($root.Length + 1).Replace('\', '/'); Full = $_.FullName }
  }
}

# ---------- аудиомодуль (Sound Booster) ----------

function Stop-Audio {
  $p = Get-Process rafferty-audio -ErrorAction SilentlyContinue
  if ($p) {
    # Без этого файла сторож модуля решит, что модуль закрыли случайно, и запустит его снова
    if (Test-Path $RaffHome) { Set-Content (Join-Path $RaffHome 'audio.stop') '' -ErrorAction SilentlyContinue }
    $p | Stop-Process -Force -Confirm:$false
    $p | ForEach-Object { $_.WaitForExit(3000) | Out-Null }
  }
  # Модуль убавляет Spotify в микшере, пока усиливает: возвращаем громкость
  if (Test-Path $AudioExe) { Start-Process $AudioExe -ArgumentList '--restore' -Wait }
}

function Start-Audio {
  if (-not (Test-Path $AudioExe)) { Write-Host (T '  [!] The audio module is not installed, Sound Booster will not work' '  [!] Аудиомодуль не установлен, Sound Booster работать не будет') -ForegroundColor Yellow; return }
  if (-not (Get-Process rafferty-audio -ErrorAction SilentlyContinue)) { Start-Process $AudioExe }
  Write-Step (T 'Audio module started' 'Аудиомодуль запущен')
}

function Install-Audio {
  $src = @((Join-Path $PSScriptRoot '..\bin\rafferty-audio.exe'), $AudioExe) | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $src) { Write-Host (T '  [!] No bin\rafferty-audio.exe: run node build.mjs' '  [!] Нет bin\rafferty-audio.exe: выполните node build.mjs') -ForegroundColor Yellow; return }
  $src = (Resolve-Path $src).Path
  Stop-Audio
  if ($src -ne $AudioExe) {
    New-Item -ItemType Directory -Force $BinDir | Out-Null
    Copy-Item $src $AudioExe -Force
  }
  Start-Audio
}

function Set-Autostart([bool]$on) {
  # 0.2.0 писал запись под другим именем и путём
  Remove-ItemProperty -Path $RunKey -Name 'RaffertyAudio' -ErrorAction SilentlyContinue
  if ($on) {
    if (-not (Test-Path $AudioExe)) { Fail (T 'The audio module is not installed: run rafferty-spotify install first' 'Аудиомодуль не установлен: сначала rafferty-spotify install') }
    Set-ItemProperty -Path $RunKey -Name $RunName -Value "`"$AudioExe`""
    Write-Host (T '  [ok] The audio module will start when you sign in to Windows' '  [ok] Аудиомодуль будет запускаться при входе в Windows') -ForegroundColor Green
  } else {
    Remove-ItemProperty -Path $RunKey -Name $RunName -ErrorAction SilentlyContinue
    Write-Host (T '  [ok] The audio module no longer starts with Windows' '  [ok] Автозапуск аудиомодуля выключен') -ForegroundColor Green
  }
}

function Install {
  Test-Spotify
  $files = Get-DistFiles
  if (-not $NoKill) { Stop-Spotify | Out-Null }
  $ver = Get-SpotifyVersion
  New-Item -ItemType Directory -Force $BackupDir | Out-Null

  if (Test-Path $Spa) {
    # Бэкап только чистого архива: после обновления Spotify он заменится свежим
    $zip = [System.IO.Compression.ZipFile]::OpenRead($Spa)
    try { $clean = -not (Read-Entry $zip 'index.html').Contains($Marker) } finally { $zip.Dispose() }
    if ($clean) {
      Copy-Item $Spa (Join-Path $BackupDir 'xpui.spa') -Force
      Set-Content (Join-Path $BackupDir 'version.txt') $ver -Encoding ascii
      Write-Step (T "Backing up xpui.spa ($ver)" "Резервная копия xpui.spa ($ver)")
    }

    Edit-Spa {
      param($zip)
      $html = Read-Entry $zip 'index.html'
      Write-Entry $zip 'index.html' $Utf8.GetBytes((Add-Patch $html))
      @($zip.Entries | Where-Object { $_.FullName -like 'rafferty/*' }) | ForEach-Object { $_.Delete() }
      foreach ($f in $files) { Write-Entry $zip "rafferty/$($f.Rel)" ([System.IO.File]::ReadAllBytes($f.Full)) }
    }
  }
  else {
    # Распакованный xpui (так его оставляют некоторые моды)
    $index = Join-Path $Folder 'index.html'
    [System.IO.File]::WriteAllText($index, (Add-Patch ([System.IO.File]::ReadAllText($index, $Utf8))), $Utf8)
    $dest = Join-Path $Folder 'rafferty'
    Remove-Item $dest -Recurse -Force -ErrorAction SilentlyContinue
    foreach ($f in $files) {
      $to = Join-Path $dest $f.Rel
      New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
      Copy-Item $f.Full $to
    }
  }
  Set-Content (Join-Path $RaffHome 'installed-for.txt') $ver -Encoding ascii
  Sync-Home $files
  # Поставили через RaffertySetup.exe: версия в «Установленных приложениях» идёт за автообновлением
  if (Test-Path $UninstKey) {
    $dv = Join-Path $RaffHome 'dist\version.txt'
    if (Test-Path $dv) { Set-ItemProperty -Path $UninstKey -Name DisplayVersion -Value ([IO.File]::ReadAllText($dv).Trim()) }
  }
  if (-not $NoAudio) { Install-Audio }
  Write-Log (T "installed in Spotify $ver" "установлен в Spotify $ver")
  Write-Host (T "  [ok] Rafferty is installed in Spotify $ver" "  [ok] Rafferty установлен в Spotify $ver") -ForegroundColor Green
  if (-not $NoRestart -and -not $NoKill) { Start-Process $SpotifyExe }
}

# Установка из папки проекта: копируем сборку и установщик в %LOCALAPPDATA%\rafferty-spotify,
# чтобы аудиомодуль мог сам чинить патч и обновляться
function Sync-Home($files) {
  $homeDist = Join-Path $RaffHome 'dist'
  $first = $files | Select-Object -First 1
  if ($first -and -not $first.Full.StartsWith($homeDist + '\', [StringComparison]::OrdinalIgnoreCase)) {
    Remove-Item $homeDist -Recurse -Force -ErrorAction SilentlyContinue
    foreach ($f in $files) {
      $to = Join-Path $homeDist $f.Rel
      New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
      Copy-Item $f.Full $to
    }
  }
  $self = $PSCommandPath
  $homeScript = Join-Path $RaffHome 'rafferty.ps1'
  if ($self -and ((Resolve-Path $self).Path -ne $homeScript)) { Copy-Item $self $homeScript -Force }
}

function Test-Patched {
  if (Test-Path $Spa) {
    $zip = [System.IO.Compression.ZipFile]::OpenRead($Spa)
    try { return (Read-Entry $zip 'index.html').Contains($Marker) } finally { $zip.Dispose() }
  }
  $index = Join-Path $Folder 'index.html'
  return (Test-Path $index) -and ([System.IO.File]::ReadAllText($index)).Contains($Marker)
}

# Вызывается аудиомодулем, когда Spotify обновился и xpui.spa заменился чистым
function Repair {
  Test-Spotify
  if (Test-Patched) { return }
  Write-Log (T "the patch is gone (Spotify $(Get-SpotifyVersion)), installing again" "патч снят (Spotify $(Get-SpotifyVersion)), ставлю заново")
  $script:NoKill = $true; $script:NoAudio = $true
  try { Install } catch { Write-Log (T "repair: failed: $($_.Exception.Message)" "repair: не вышло: $($_.Exception.Message)"); return }
  # Spotify только что запустился после своего обновления — перезапускаем сразу,
  # пока музыка ещё не играет. Иначе Rafferty появится при следующем запуске.
  $p = Get-Process Spotify -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -First 1
  if ($p -and ((Get-Date) - $p.StartTime).TotalSeconds -lt 180) {
    Write-Log (T 'Spotify started less than 3 minutes ago: restarting it' 'Spotify запущен меньше 3 минут назад: перезапускаю')
    Stop-Spotify | Out-Null
    Start-Process $SpotifyExe
  }
}

function Get-InstalledVersion {
  $f = Join-Path $RaffHome 'dist\version.txt'
  if (-not (Test-Path $f)) { return $null }
  $v = (Get-Content $f -Raw).Trim() -replace '-dev$', ''
  try { return [version]$v } catch { return $null }
}

function Update {
  $repo = $DefaultRepo
  $rf = Join-Path $RaffHome 'repo.txt'
  if (Test-Path $rf) { $repo = (Get-Content $rf -Raw).Trim() }
  if ($env:RAFFERTY_REPO) { $repo = $env:RAFFERTY_REPO }
  if ($repo -notmatch '^[\w.-]+/[\w.-]+$') { $repo = $DefaultRepo }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $headers = @{ 'User-Agent' = 'rafferty-updater' }
  try { $rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers $headers -UseBasicParsing }
  catch { Write-Log (T "update: GitHub is unavailable: $($_.Exception.Message)" "update: GitHub недоступен: $($_.Exception.Message)"); Repair; return }

  $latest = $null
  try { $latest = [version]($rel.tag_name -replace '^v', '') } catch { }
  $current = Get-InstalledVersion
  if (-not $latest -or ($current -and $latest -le $current)) {
    Write-Step (T "You already have the latest version ($current)" "Последняя версия уже стоит ($current)")
    Write-Log (T "update: already the latest version ($current)" "update: последняя версия уже стоит ($current)")
    Repair
    return
  }
  Write-Log "update: $current -> $latest"
  Write-Step (T "Updating Rafferty: $current -> $latest" "Обновляю Rafferty: $current -> $latest")

  $zipA = $rel.assets | Where-Object { $_.name -eq 'rafferty.zip' }
  $sumA = $rel.assets | Where-Object { $_.name -eq 'rafferty.zip.sha256' }
  if (-not $zipA -or -not $sumA) { Write-Log (T 'update: the release has no rafferty.zip' 'update: в релизе нет rafferty.zip'); return }
  # Качаем только с GitHub и только файлы этого репозитория
  foreach ($a in @($zipA, $sumA)) {
    if (-not "$($a.browser_download_url)".StartsWith("https://github.com/$repo/releases/download/", [StringComparison]::OrdinalIgnoreCase)) { Write-Log (T 'update: unexpected file address, cancelled' 'update: неожиданный адрес файла, отмена'); return }
  }
  $tmp = Join-Path $env:TEMP ('rafferty-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory $tmp | Out-Null
  try {
    $zipPath = Join-Path $tmp 'rafferty.zip'
    Invoke-WebRequest $zipA.browser_download_url -OutFile $zipPath -Headers $headers -UseBasicParsing
    # GitHub отдаёт .sha256 как application/octet-stream: .Content был бы byte[], читаем из файла
    $sumPath = Join-Path $tmp 'rafferty.zip.sha256'
    Invoke-WebRequest $sumA.browser_download_url -OutFile $sumPath -Headers $headers -UseBasicParsing
    $expected = ([IO.File]::ReadAllText($sumPath).Trim() -split '\s+')[0].ToLower()
    if ($expected -ne (Get-FileHash $zipPath -Algorithm SHA256).Hash.ToLower()) { Write-Log (T 'update: SHA-256 does not match, cancelled' 'update: SHA-256 не совпал, отмена'); return }
    $pkg = Join-Path $tmp 'pkg'
    Expand-Archive $zipPath $pkg -Force
    if (-not (Test-Path (Join-Path $pkg 'dist\rafferty.js'))) { Write-Log (T 'update: the archive has no dist' 'update: архив без dist'); return }

    Stop-Audio   # exe модуля занят, пока он работает
    Remove-Item (Join-Path $RaffHome 'dist') -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item (Join-Path $pkg '*') $RaffHome -Recurse -Force
    # Дальше — уже новым установщиком: Spotify не закрываем, модуль перезапускаем
    $ps = Join-Path $RaffHome 'rafferty.ps1'
    & powershell -NoProfile -ExecutionPolicy Bypass -File $ps install -NoKill
    if ($LASTEXITCODE -eq 0) { Write-Log (T "update: installed $latest" "update: установлена $latest") } else { Write-Log (T "update: $latest is downloaded, but Spotify was not patched (code $LASTEXITCODE)" "update: файлы $latest скачаны, но Spotify не пропатчен (код $LASTEXITCODE)") }
  } catch {
    Write-Log (T "update: error: $($_.Exception.Message)" "update: ошибка: $($_.Exception.Message)")
  } finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Get-Process rafferty-audio -ErrorAction SilentlyContinue)) { Start-Audio }
  }
}

function Uninstall {
  # Spotify могли удалить раньше: Rafferty всё равно должен удаляться
  $hasSpotify = Test-Path $SpotifyExe
  Stop-Spotify | Out-Null
  if (Test-Path $Spa) {
    Edit-Spa {
      param($zip)
      $html = Read-Entry $zip 'index.html'
      if ($html.Contains($Marker)) { Write-Entry $zip 'index.html' $Utf8.GetBytes((Remove-Patch $html)) }
      @($zip.Entries | Where-Object { $_.FullName -like 'rafferty/*' }) | ForEach-Object { $_.Delete() }
    }
  }
  if (Test-Path $Folder) {
    $index = Join-Path $Folder 'index.html'
    if (Test-Path $index) { [System.IO.File]::WriteAllText($index, (Remove-Patch ([System.IO.File]::ReadAllText($index, $Utf8))), $Utf8) }
    Remove-Item (Join-Path $Folder 'rafferty') -Recurse -Force -ErrorAction SilentlyContinue
  }
  Remove-Item (Join-Path $RaffHome 'installed-for.txt') -ErrorAction SilentlyContinue
  Stop-Audio
  Remove-ItemProperty -Path $RunKey -Name $RunName -ErrorAction SilentlyContinue
  Remove-ItemProperty -Path $RunKey -Name 'RaffertyAudio' -ErrorAction SilentlyContinue
  Remove-Item $AudioExe -Force -ErrorAction SilentlyContinue
  Remove-Item $UninstKey -Recurse -ErrorAction SilentlyContinue
  Write-Host (T '  [ok] Rafferty is removed, Spotify is back to its original state' '  [ok] Rafferty удалён, Spotify в исходном виде') -ForegroundColor Green
  if ($hasSpotify -and -not $NoRestart) { Start-Process $SpotifyExe }
}

function Status {
  Test-Spotify
  $ver = Get-SpotifyVersion
  $installed = $false
  if (Test-Path $Spa) {
    $zip = [System.IO.Compression.ZipFile]::OpenRead($Spa)
    try { $installed = (Read-Entry $zip 'index.html').Contains($Marker) } finally { $zip.Dispose() }
  } elseif (Test-Path (Join-Path $Folder 'index.html')) {
    $installed = ([System.IO.File]::ReadAllText((Join-Path $Folder 'index.html'))).Contains($Marker)
  }
  Write-Host "  Spotify:  $ver"
  Write-Host ("  Rafferty: " + $(if ($installed) { (T 'installed' 'установлен') } else { (T 'not installed' 'не установлен') }))
  $audio = if (-not (Test-Path $AudioExe)) { (T 'not installed' 'не установлен') } elseif (Get-Process rafferty-audio -ErrorAction SilentlyContinue) { (T 'running' 'работает') } else { (T 'not running (rafferty-spotify audio)' 'не запущен (rafferty-spotify audio)') }
  $auto = if (Get-ItemProperty -Path $RunKey -Name $RunName -ErrorAction SilentlyContinue) { (T ', starts with Windows' ', автозапуск включён') } else { '' }
  Write-Host (T "  Audio module: $audio$auto" "  Аудиомодуль: $audio$auto")
  if (-not $installed -and (Test-Path (Join-Path $RaffHome 'installed-for.txt'))) {
    Write-Host (T '  Spotify seems to have updated and removed the patch. Run: rafferty-spotify install' '  Похоже, Spotify обновился и снял патч. Выполните: rafferty-spotify install') -ForegroundColor Yellow
  }
}

switch ($Action) {
  'install'   { Install }
  'uninstall' { Uninstall }
  'status'    { Status }
  'audio'     { Start-Audio }
  'autostart' { Set-Autostart $true }
  'autostart-off' { Set-Autostart $false }
  'update'    { Update }
  'repair'    { Repair }
}
