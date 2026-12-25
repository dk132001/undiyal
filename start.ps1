param([switch]$SkipBuild)
$ErrorActionPreference = "Stop"
$backend = Join-Path $PSScriptRoot backend
$frontend = Join-Path $PSScriptRoot frontend
foreach ($listener in [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()) {
 if ($listener.Port -in 3000,8081) { throw "Port $($listener.Port) is busy. Close its app before starting Undiyal." }
}
$env:UNDIYAL_API_URL = 'http://127.0.0.1:8081'
$env:UNDIYAL_ADDR = '127.0.0.1:8081'
$env:UNDIYAL_DIST_DIR = '.next'
if (!$SkipBuild) {
 Push-Location $backend
 try {
  go build -o undiyal-local.exe .
  if ($LASTEXITCODE) {throw "Backend build failed"}
  Set-Location "$PSScriptRoot/private"
  if (!(Test-Path node_modules)) { npm.cmd ci --ignore-scripts }
  node build.mjs
  if ($LASTEXITCODE) {throw "Private build failed"}
  New-Item -ItemType Directory -Path "$frontend/public/private" -Force | Out-Null
  Copy-Item -Path dist/* -Destination "$frontend/public/private" -Force
  Set-Location $frontend
  npm.cmd run build
  if ($LASTEXITCODE) {throw "Frontend build failed"}
 } finally {Pop-Location}
}
if (!(Test-Path "$frontend/.next/BUILD_ID")) {throw "Run without -SkipBuild first"}
$api = Start-Process "$backend/undiyal-local.exe" -WorkingDirectory $backend -WindowStyle Hidden -PassThru
$web = Start-Process node.exe -ArgumentList 'node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3000' -WorkingDirectory $frontend -WindowStyle Hidden -PassThru
Write-Host "http://127.0.0.1:3000 (web PID $($web.Id), API PID $($api.Id))"

