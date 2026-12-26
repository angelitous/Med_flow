$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ComposeFile = Join-Path $PSScriptRoot "compose.demo.yaml"
$EnvFile = Join-Path $PSScriptRoot "demo.env"

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker CLI was not found."
}
if (-not (Test-Path $EnvFile)) {
  Write-Host "deployment/demo.env does not exist; no MEDFLOW demo stack was configured."
  exit 0
}

Push-Location $RepoRoot
try {
  & docker compose --project-name medflow-demo --env-file $EnvFile -f $ComposeFile down --remove-orphans
  if ($LASTEXITCODE -ne 0) {
    throw "docker compose down failed with exit code $LASTEXITCODE"
  }
  Write-Host "MEDFLOW demo containers stopped. The synthetic PostgreSQL volume was preserved."
  Write-Host "Previously created synthetic encounters and Workforce records remain available on the next start."
} finally {
  Pop-Location
}
