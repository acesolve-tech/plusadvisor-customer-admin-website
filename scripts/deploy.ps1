# Deploy this folder's branch to its PM2 app on the Windows VPS.
#
#   Staging:    cd C:\websites\plusadvisor-staging
#               powershell -File scripts\deploy.ps1 -App plusadvisor-staging
#   Production: cd C:\websites\plusadvisor-customer-admin-website
#               powershell -File scripts\deploy.ps1 -App plusadvisor
#
# Steps: pull, install packages only if they changed (with the app stopped,
# never npm ci), apply new database migrations, back up .next, clear the Next.js data cache, build, restart.
# If the build fails, the previous build is put back and the app restarted.

param(
  [Parameter(Mandatory = $true)][string]$App
)

$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`nFAILED: $text" -ForegroundColor Red; exit 1 }
function Run($text, [scriptblock]$cmd) {
  & $cmd
  if ($LASTEXITCODE -ne 0) { Fail $text }
}

Step "Folder: $(Get-Location)  App: $App  Branch: $(git rev-parse --abbrev-ref HEAD)"
# Text match instead of ConvertFrom-Json: PowerShell 5 can't parse pm2's JSON
# (its env block has both "username" and "USERNAME").
$jlist = pm2 jlist | Out-String
if ($jlist -notmatch ('"name":"' + [regex]::Escape($App) + '"')) { Fail "PM2 has no app named '$App' (see pm2 list)." }

Step "Pull"
$before = git rev-parse HEAD
Run "git pull" { git pull --ff-only }
$after = git rev-parse HEAD
if ($before -eq $after) { Write-Host "No new commits; rebuilding anyway." }

$changed = @(git diff --name-only $before $after)
if ($changed -contains "package.json" -or $changed -contains "package-lock.json") {
  Step "Packages changed: stop app, npm install, start app"
  pm2 stop $App | Out-Null
  npm install
  $installExit = $LASTEXITCODE
  pm2 restart $App | Out-Null
  if ($installExit -ne 0) { Fail "npm install. The app was restarted on its previous build." }
}

if (Test-Path db\migrations) {
  Step "Database migrations"
  Run "database migration (the site was not changed)" { node --env-file=.env.production scripts/migrate.mjs }
}

Step "Back up .next to .next-backup"
if (Test-Path .next) {
  Robocopy .next .next-backup /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { Fail "Robocopy backup (exit $LASTEXITCODE). Nothing was built." }
  $global:LASTEXITCODE = 0
}

Step "Clear Next.js data cache"
if (Test-Path .next\cache\fetch-cache) { Remove-Item .next\cache\fetch-cache -Recurse -Force }

Step "Build"
npm run build
if ($LASTEXITCODE -ne 0) {
  if (Test-Path .next-backup) {
    Write-Host "Build failed. Restoring the previous build..." -ForegroundColor Yellow
    pm2 stop $App | Out-Null
    Robocopy .next-backup .next /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
    pm2 restart $App | Out-Null
    Fail "npm run build. The previous build was restored and the app restarted."
  }
  Fail "npm run build. No backup existed to restore."
}

Step "Restart"
Run "pm2 restart" { pm2 restart $App --update-env }

Write-Host "`nDONE: $App is running commit $(git rev-parse --short HEAD). Check the site in a browser." -ForegroundColor Green
