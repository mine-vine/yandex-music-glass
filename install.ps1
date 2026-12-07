# Установка и обновление: Яндекс Музыка - стекло, фоны и виджет
#
# Установка одной командой (PowerShell):
#   irm https://raw.githubusercontent.com/mine-vine/yandex-music-glass/main/install.ps1 | iex
# Или скачайте проект и запустите install.bat - тогда установка будет в ту же папку.
#
# Что делает: скачивает проект (если запущен не из его папки), ставит зависимости
# в корне и в папке widget, создаёт ярлык на рабочем столе. Фоны, настройки и
# статистика при обновлении не трогаются.
#
#   -Update      обновить до последней версии без вопросов и без ярлыка (так его вызывает меню)
#   -Dir <путь>  куда ставить (по умолчанию %LOCALAPPDATA%\yandex-music-glass)
#   -NoShortcut  не создавать ярлык
# (аргументы разбираются вручную: блок param не работает при запуске через irm | iex)
$Update = $args -contains '-Update'
$NoShortcut = $args -contains '-NoShortcut'
$i = [array]::IndexOf([object[]]$args, '-Dir')
$Dir = if ($i -ge 0 -and $i + 1 -lt $args.Count) { [string]$args[$i + 1] } else { '' }

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}
$Repo = 'mine-vine/yandex-music-glass'
$RepoUrl = "https://github.com/$Repo"
$Interactive = -not $Update

function Say([string]$t, [string]$c = 'Gray') { Write-Host $t -ForegroundColor $c }
# ошибка: прерываем установку (exit не годится - при irm | iex он закрыл бы окно PowerShell)
function Fail([string]$t) { throw (New-Object System.OperationCanceledException $t) }
function Get-NodeMajor {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return 0 }
  try { return [int](((& node -v) -replace '^v', '').Split('.')[0]) } catch { return 0 }
}
function Update-SessionPath {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

try {
  Say 'Яндекс Музыка: стекло, фоны и виджет' Cyan

  # куда ставить: папка, из которой запущен скрипт (если это папка проекта), иначе LOCALAPPDATA
  $here = if ($PSCommandPath) { Split-Path -Parent $PSCommandPath } else { '' }
  $inPlace = $here -and (Test-Path (Join-Path $here 'ya-bg.js'))
  if (-not $Dir) { $Dir = if ($inPlace) { $here } else { Join-Path $env:LOCALAPPDATA 'yandex-music-glass' } }
  Say "Папка: $Dir"

  # 1. Node.js
  if ((Get-NodeMajor) -lt 18) {
    if (-not $Interactive) { Fail 'Нужен Node.js 18 или новее: https://nodejs.org/' }
    Say 'Нужен Node.js 18 или новее - его нет или он слишком старый.' Yellow
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      $a = Read-Host 'Установить Node.js LTS через winget? [Y/n]'
      if ($a -match '^\s*(|y|yes|д|да)\s*$') {
        & winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
        Update-SessionPath
      }
    }
    if ((Get-NodeMajor) -lt 18) { Fail 'Установите Node.js с https://nodejs.org/ и запустите установщик ещё раз.' }
  }
  Say ('Node.js ' + (& node -v))

  # 2. Файлы проекта: из запущенной папки, через git или архивом с GitHub
  $fetch = $Update -or -not $inPlace -or ($Dir -ne $here)
  if ($fetch) {
    $git = Get-Command git -ErrorAction SilentlyContinue
    if (Test-Path (Join-Path $Dir '.git')) {
      if (-not $git) { Fail 'Проект скачан через git, а git не найден.' }
      $origin = (& git -C $Dir remote get-url origin 2>$null)
      if ($origin -notmatch [regex]::Escape($Repo)) { Fail "В $Dir лежит другой git-репозиторий - обновлять его не буду." }
      Say 'Обновляю через git…'
      & git -C $Dir pull --ff-only
      if ($LASTEXITCODE) { Fail 'git pull не удался: похоже, файлы проекта меняли вручную.' }
    } elseif (-not (Test-Path (Join-Path $Dir 'ya-bg.js')) -and $git -and -not (Test-Path $Dir)) {
      Say 'Скачиваю через git…'
      & git clone --depth 1 "$RepoUrl.git" $Dir
      if ($LASTEXITCODE) { Fail 'git clone не удался.' }
    } else {
      # архив поверх папки: свои файлы (фоны, настройки, статистика) остаются
      Say 'Скачиваю архив с GitHub…'
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      $tmp = Join-Path $env:TEMP ('ymg-' + [guid]::NewGuid().ToString('N'))
      New-Item -ItemType Directory -Path $tmp | Out-Null
      try {
        $zip = Join-Path $tmp 'main.zip'
        Invoke-WebRequest "$RepoUrl/archive/refs/heads/main.zip" -OutFile $zip -UseBasicParsing
        Expand-Archive -Path $zip -DestinationPath $tmp
        $src = Get-ChildItem -Path $tmp -Directory | Select-Object -First 1
        New-Item -ItemType Directory -Force -Path $Dir | Out-Null
        Copy-Item -Path (Join-Path $src.FullName '*') -Destination $Dir -Recurse -Force
      } finally { Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue }
    }
  }
  if (-not (Test-Path (Join-Path $Dir 'ya-bg.js'))) { Fail "В $Dir нет файлов проекта." }

  # 3. Зависимости (npm.cmd, а не npm: npm.ps1 может быть запрещён политикой скриптов)
  foreach ($d in @($Dir, (Join-Path $Dir 'widget'))) {
    Say "Ставлю зависимости: $d"
    Push-Location $d
    try { & npm.cmd install --no-audit --no-fund --loglevel=error; $code = $LASTEXITCODE } finally { Pop-Location }
    if ($code) { Fail "npm install не удался в $d. Если Музыка запущена, закройте её и попробуйте ещё раз." }
  }
  # Electron для виджета скачивается отдельным скриптом пакета, а новые версии npm его иногда не запускают
  $ew = Join-Path $Dir 'widget'
  if (-not (Test-Path (Join-Path $ew 'node_modules\electron\dist\electron.exe'))) {
    Say 'Скачиваю Electron для виджета…'
    Push-Location $ew
    try { & node node_modules\electron\install.js; $code = $LASTEXITCODE } finally { Pop-Location }
    if ($code -or -not (Test-Path (Join-Path $ew 'node_modules\electron\dist\electron.exe'))) { Fail 'Не удалось скачать Electron для виджета.' }
  }

  # 4. Яндекс Музыка и ярлык
  $ym = Join-Path $env:LOCALAPPDATA 'Programs\YandexMusic\Яндекс Музыка.exe'
  if (-not (Test-Path $ym)) { Say 'Яндекс Музыка не найдена в стандартной папке. Установите её: https://music.yandex.ru/download/' Yellow }
  if ($Interactive -and -not $NoShortcut) {
    $lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Яндекс Музыка (стекло).lnk'
    $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
    $s.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
    $s.Arguments = '"' + (Join-Path $Dir 'launch.vbs') + '"'
    $s.WorkingDirectory = $Dir
    if (Test-Path $ym) { $s.IconLocation = "$ym,0" }
    $s.Description = 'Яндекс Музыка со стеклом, фонами и виджетом'
    $s.Save()
    Say "Ярлык: $lnk"
  }

  Say ''
  if ($Update) { Say 'Обновлено. Закройте Яндекс Музыку и откройте её ярлыком снова.' Green }
  else {
    Say 'Готово! Закройте Яндекс Музыку (и в трее тоже) и запустите ярлык «Яндекс Музыка (стекло)» на рабочем столе.' Green
    [void](Read-Host 'Нажмите Enter, чтобы закрыть')
  }
} catch {
  $msg = if ($_.Exception -is [System.OperationCanceledException]) { $_.Exception.Message } else { 'Ошибка: ' + $_.Exception.Message }
  Write-Host ''
  Write-Host $msg -ForegroundColor Red
  if ($Interactive) { [void](Read-Host 'Нажмите Enter, чтобы закрыть') }
  if ($PSCommandPath) { exit 1 }
}
