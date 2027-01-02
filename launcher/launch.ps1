<#
  The art desk launcher for Windows. It runs, with no window, whenever the Start button on
  shanejli.com/art-desk opens a mayorly-art:// link, or the Art desk shortcut is clicked:

    1. Finds mayorly-assets on this computer: the folder it used last time (config.json here), or a
       search of the usual places (your Documents, Desktop, source and project folders, then each
       drive, a few folders deep) for a clone whose GitHub remote is mayorly-assets. If there is
       none, it clones it to Documents\Mayorly\mayorly-assets.
    2. Sets the clone up as npm run setup would for the desk (the commit hook, a commit identity of
       its own, never the computer's global one) and refreshes these launcher files from it.
    3. Starts the desk hidden (scripts/desk.mjs --quit-idle), unless it already runs. The desk then
       pulls from GitHub, and keeps sending what you draw (lib/sync.mjs).

  mayorly-art://start   start the desk for the website, which then shows it live (no new tab)
  mayorly-art://open    start it and open it in the browser (the shortcut)
  Anything else in the link is ignored.

  launch.ps1 -Install (what install.ps1 runs, in a window) does the same, and also: signs git in to
  GitHub if it has to (a push is tried, dry), registers mayorly-art:// for this user, and makes the
  Art desk shortcuts. What it does is written to launch.log beside this file.
#>
param([string]$Url = 'mayorly-art://open', [switch]$Install)

# Continue, not Stop: git writes progress to stderr, which Windows PowerShell would take for a failure.
$ErrorActionPreference = 'Continue'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Remote = 'https://github.com/shane1595042264/mayorly-assets.git'
$Port = 4780
$ConfigFile = Join-Path $Here 'config.json'
$LogFile = Join-Path $Here 'launch.log'

function Log($m) {
  if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 512KB) { Remove-Item $LogFile -Force }
  Add-Content -Path $LogFile -Value ('{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m)
  if ($Install) { Write-Host "  $m" }
}
function Stop-With($m) {
  Log "stopped: $m"
  if ($Install) { Write-Host "  $m" -ForegroundColor Red; exit 1 }
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show($m, 'Art desk', 'OK', 'Warning') | Out-Null
  exit 1
}

trap { Stop-With "Something went wrong: $($_.Exception.Message)" }

$verb = (($Url -replace '^mayorly-art:(//)?', '') -split '[/?#]')[0].ToLower()
if ($verb -ne 'start') { $verb = 'open' }
Log "launch: $verb$(if ($Install) { ' (setup)' })"

# ---------------------------------------------------------------- the clone

function Test-Repo($p) {
  if (-not $p) { return $false }
  $cfg = Join-Path $p '.git\config'
  if (-not (Test-Path (Join-Path $p 'classes.json') -PathType Leaf) -or -not (Test-Path $cfg -PathType Leaf)) { return $false }
  return [bool]((Get-Content -Raw $cfg) -match 'github\.com[:/]shane1595042264/mayorly-assets(\.git)?(\s|$)')
}

function Find-Repo {
  $deadline = (Get-Date).AddSeconds(30)
  $skip = @('node_modules', 'AppData', 'Windows', 'Program Files', 'Program Files (x86)', 'ProgramData',
    '$Recycle.Bin', 'System Volume Information', 'Recovery', 'PerfLogs', 'steamapps', 'Library')
  $u = $env:USERPROFILE
  $starts = @()
  foreach ($d in 'Documents', 'Desktop', 'source', 'repos', 'Projects', 'dev', 'code', 'src', 'git', 'GitHub',
    'OneDrive\Documents', 'OneDrive\Desktop', 'Downloads') { $starts += (Join-Path $u $d) }
  $starts += $u
  $starts += @(Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Root -match '^[A-Z]:\\$' } | ForEach-Object { $_.Root })
  $seen = @{}
  foreach ($s in $starts) {
    if (-not (Test-Path $s)) { continue }
    $queue = New-Object 'System.Collections.Generic.Queue[object]'
    $queue.Enqueue(@($s, 0))
    while ($queue.Count -gt 0) {
      if ((Get-Date) -gt $deadline) { return $null }
      $item = $queue.Dequeue()
      $dir = $item[0]; $depth = $item[1]
      $key = $dir.ToLower()
      if ($seen.ContainsKey($key)) { continue }
      $seen[$key] = $true
      if (Test-Repo $dir) { return $dir }
      if ($depth -ge 4) { continue }
      try {
        foreach ($sub in [System.IO.Directory]::GetDirectories($dir)) {
          $name = Split-Path $sub -Leaf
          if ($name.StartsWith('.') -or $skip -contains $name) { continue }
          $queue.Enqueue(@($sub, ($depth + 1)))
        }
      } catch { }
    }
  }
  return $null
}

$config = @{}
if (Test-Path $ConfigFile) {
  try { (Get-Content -Raw $ConfigFile | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $config[$_.Name] = $_.Value } } catch { }
}

$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $git) { Stop-With 'Git is not installed. Run the Art desk setup again: irm https://shanejli.com/art-desk/install.ps1 | iex' }

$repo = $config.repo
if (-not (Test-Repo $repo)) {
  Log 'looking for mayorly-assets on this computer'
  $repo = Find-Repo
  if ($repo) {
    Log "found $repo"
  } else {
    $repo = Join-Path $env:USERPROFILE 'Documents\Mayorly\mayorly-assets'
    if (Test-Path $repo) { Stop-With "$repo is there but is not a clone of mayorly-assets. Move it, then press Start again." }
    Log "not found: cloning into $repo"
    New-Item -ItemType Directory -Force (Split-Path $repo) | Out-Null
    & git clone --quiet $Remote $repo 2>&1 | ForEach-Object { Log "git: $_" }
    if (-not (Test-Repo $repo)) { Stop-With "Could not clone $Remote. Is this computer online?" }
  }
}

# ---------------------------------------------------------------- node

$node = $config.node
if (-not $node -or -not (Test-Path $node)) {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $node = $cmd.Source }
}
if (-not $node -or -not (Test-Path $node)) { Stop-With 'Node.js is not installed. Run the Art desk setup again: irm https://shanejli.com/art-desk/install.ps1 | iex' }

@{ repo = $repo; node = $node } | ConvertTo-Json | Set-Content -Path $ConfigFile -Encoding UTF8

# ---------------------------------------------------------------- the clone set up

& git -C $repo config core.hooksPath .githooks
$email = (& git -C $repo config --local user.email) 2>$null
if (-not $email) {
  # Commits from this clone are the founder's, whatever account this computer's git is set up for.
  # Who that is stands in lib/author.mjs alone.
  $author = Get-Content -Raw (Join-Path $repo 'lib/author.mjs')
  if ($author -match "name: '([^']+)', email: '([^']+)'") {
    & git -C $repo config user.name $Matches[1]
    & git -C $repo config user.email $Matches[2]
  }
}
New-Item -ItemType Directory -Force (Join-Path $repo '.desk') | Out-Null

# These files, from the clone (the desk's pulls bring the new ones in).
foreach ($f in 'launch.ps1', 'launch.vbs') {
  $from = Join-Path $repo "launcher\$f"
  $to = Join-Path $Here $f
  if ((Test-Path $from) -and (-not (Test-Path $to) -or (Get-FileHash $from).Hash -ne (Get-FileHash $to).Hash)) {
    if ($f -like '*.vbs') {
      # Windows Script Host wants CRLF, whatever the clone has.
      [IO.File]::WriteAllText($to, (((Get-Content -Raw $from) -replace "`r?`n", "`r`n")), [Text.Encoding]::ASCII)
    } else {
      Copy-Item $from $to -Force
    }
    Log "updated $f"
  }
}

# ---------------------------------------------------------------- setup only

if ($Install) {
  Log 'checking that this computer can send to GitHub (a dry push; sign in if a window asks)'
  $out = & git -C $repo push --dry-run origin 'HEAD:refs/heads/art-desk-setup-check' 2>&1
  if ($LASTEXITCODE -ne 0) {
    Write-Host '  GitHub did not let this computer push. The desk will still run and pull, but cannot send' -ForegroundColor Yellow
    Write-Host '  your drawings until git can sign in: install GitHub CLI and run gh auth login, then run this again.' -ForegroundColor Yellow
    Log "push check failed: $($out | Select-Object -Last 1)"
  } else {
    Log 'GitHub: this computer can push'
  }

  $wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
  $vbs = Join-Path $Here 'launch.vbs'
  $key = 'HKCU:\Software\Classes\mayorly-art'
  New-Item -Path "$key\shell\open\command" -Force | Out-Null
  Set-Item -Path $key -Value 'URL:Mayorly Art Desk'
  New-ItemProperty -Path $key -Name 'URL Protocol' -Value '' -Force | Out-Null
  New-ItemProperty -Path "$key\shell\open" -Name 'FriendlyAppName' -Value 'Mayorly Art Desk' -Force | Out-Null
  Set-Item -Path "$key\shell\open\command" -Value ('"{0}" "{1}" "%1"' -f $wscript, $vbs)
  Log 'registered mayorly-art:// (the Start button on shanejli.com/art-desk)'

  Push-Location $repo
  try { $icon = (& $node -e "import('./lib/open.mjs').then((m) => console.log(m.findAseprite() ?? ''))" 2>$null) } finally { Pop-Location }
  $shell = New-Object -ComObject WScript.Shell
  foreach ($place in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) {
    $lnk = $shell.CreateShortcut((Join-Path $place 'Art desk.lnk'))
    $lnk.TargetPath = $wscript
    $lnk.Arguments = '"{0}" "mayorly-art://open"' -f $vbs
    $lnk.WorkingDirectory = $Here
    if ($icon) { $lnk.IconLocation = "$icon,0" }
    $lnk.Description = 'The art desk: every slot, live, kept in step with GitHub'
    $lnk.Save()
    Log "shortcut: $(Join-Path $place 'Art desk.lnk')"
  }
}

# ---------------------------------------------------------------- the desk

function Test-Desk {
  $c = New-Object System.Net.Sockets.TcpClient
  try { return ($c.ConnectAsync('127.0.0.1', $Port).Wait(500) -and $c.Connected) } catch { return $false } finally { $c.Close() }
}

if (Test-Desk) {
  Log 'the desk is already running'
  if ($verb -eq 'open') { Start-Process "http://127.0.0.1:$Port" }
} else {
  $argv = @('scripts/desk.mjs', '--quit-idle', '--log', '.desk/desk.log')
  if ($verb -eq 'start') { $argv += '--no-open' }
  Start-Process -FilePath $node -ArgumentList $argv -WorkingDirectory $repo -WindowStyle Hidden
  Log "started the desk from $repo"
}
if ($Install) {
  Write-Host ''
  Write-Host '  Done. Press Start on shanejli.com/art-desk, or open Art desk from the Start menu.' -ForegroundColor Green
  Write-Host ''
}
