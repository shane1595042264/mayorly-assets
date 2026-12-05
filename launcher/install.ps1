# Art desk setup for Windows. In PowerShell, on any computer:
#
#   irm https://shanejli.com/art-desk/install.ps1 | iex
#
# It gets Git and Node.js if they are missing (with winget, which asks before it installs), puts the
# launcher in %LOCALAPPDATA%\Mayorly\ArtDesk and hands over to it (launch.ps1 -Install), which finds
# mayorly-assets on this computer or clones it, signs git in to GitHub once, registers the
# mayorly-art:// link that the Start button on shanejli.com/art-desk opens, makes the Art desk
# shortcuts (desktop and Start menu) and opens the desk. Running it again repairs all of that.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $raw = 'https://raw.githubusercontent.com/shane1595042264/mayorly-assets/main/launcher'
  $dir = Join-Path $env:LOCALAPPDATA 'Mayorly\ArtDesk'

  Write-Host ''
  Write-Host '  Art desk setup' -ForegroundColor Yellow

  function Refresh-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  }
  function Ensure($cmd, $id, $name) {
    if (Get-Command $cmd -ErrorAction SilentlyContinue) { Write-Host "  $name is here"; return }
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
      throw "$name is missing and winget is not available. Install $name, then run this again."
    }
    Write-Host "  Installing $name with winget" -ForegroundColor Cyan
    winget install --id $id --exact --source winget
    Refresh-Path
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
      throw "$name was installed but this window cannot see it yet. Open a new PowerShell and run the same line again."
    }
  }

  try {
    Ensure git 'Git.Git' 'Git'
    Ensure node 'OpenJS.NodeJS.LTS' 'Node.js'
    New-Item -ItemType Directory -Force $dir | Out-Null
    Invoke-WebRequest "$raw/launch.ps1" -OutFile (Join-Path $dir 'launch.ps1') -UseBasicParsing
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dir 'launch.ps1') -Install
  } catch {
    Write-Host "  $($_.Exception.Message)" -ForegroundColor Red
  }
}
