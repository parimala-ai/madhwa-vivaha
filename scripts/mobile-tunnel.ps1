# Quick-launch an HTTPS Cloudflare Tunnel for mobile testing (Option 4)
# Prerequisite: Postgres (5432), apps/api (4000), and apps/web (3000) are running.
$ErrorActionPreference = 'Stop'

$cf = Get-Command cloudflared -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
if (-not $cf) {
  $localCf = Join-Path $env:LOCALAPPDATA 'Programs\cloudflared\cloudflared.exe'
  if (Test-Path $localCf) {
    $cf = $localCf
  }
}

if (-not $cf) {
  Write-Host 'cloudflared not found. Installing to LocalAppData\Programs\cloudflared\cloudflared.exe...'
  $cfDir = Join-Path $env:LOCALAPPDATA 'Programs\cloudflared'
  New-Item -ItemType Directory -Force -Path $cfDir | Out-Null
  $cf = Join-Path $cfDir 'cloudflared.exe'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile $cf
}

Write-Host 'Starting Cloudflare Quick Tunnel to http://127.0.0.1:3000 ...'
Write-Host 'Share the https://*.trycloudflare.com URL printed below with mobile testers.'
& $cf tunnel --no-autoupdate --url http://127.0.0.1:3000
