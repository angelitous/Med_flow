param(
  [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ComposeFile = Join-Path $PSScriptRoot "compose.demo.yaml"
$EnvFile = Join-Path $PSScriptRoot "demo.env"
$BaseUrl = "http://127.0.0.1:4173"

function New-RandomHex([int]$ByteCount = 32) {
  $bytes = New-Object byte[] $ByteCount
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return (($bytes | ForEach-Object { $_.ToString("x2") }) -join "")
}

function Invoke-Compose([string[]]$ComposeArgs) {
  & docker compose --project-name medflow-demo --env-file $EnvFile -f $ComposeFile @ComposeArgs
  if ($LASTEXITCODE -ne 0) {
    throw "docker compose failed with exit code $LASTEXITCODE"
  }
}

function Get-Json([string]$Path) {
  return Invoke-RestMethod -Method Get -Uri ($BaseUrl + $Path) -TimeoutSec 8
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker CLI was not found. Install Docker Desktop with Docker Compose v2 and start its engine."
}
& docker info *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker Engine is not running. Start Docker Desktop and rerun this script."
}

if (-not (Test-Path $EnvFile)) {
  $adminPassword = New-RandomHex
  $runtimePassword = New-RandomHex
  @(
    "# Generated locally by start-demo.ps1. DEMO credentials only.",
    "MEDFLOW_DEMO_POSTGRES_ADMIN_PASSWORD=$adminPassword",
    "MEDFLOW_SYNTHETIC_DEMO_PASSWORD=$runtimePassword"
  ) | Set-Content -Path $EnvFile -Encoding ASCII
  Write-Host "Created deployment/demo.env with independent local-only random credentials."
}

Push-Location $RepoRoot
try {
  Invoke-Compose @("config", "--quiet")
  Write-Host "Building and starting the isolated MEDFLOW synthetic demo..."
  Invoke-Compose @("up", "--build", "--detach")

  $ready = $false
  for ($attempt = 1; $attempt -le 30; $attempt++) {
    try {
      $health = Invoke-RestMethod -Method Get -Uri ($BaseUrl + "/healthz") -TimeoutSec 2
      if ($health.status -eq "ok") {
        $ready = $true
        break
      }
    } catch {
      Start-Sleep -Milliseconds 500
    }
  }
  if (-not $ready) {
    Invoke-Compose @("ps")
    throw "MEDFLOW did not become healthy within approximately 75 seconds at $BaseUrl. Inspect Docker Desktop logs for medflow-demo and synthetic-demo-db."
  }

  $apiHealth = Get-Json "/api/health"
  $apiHealthData = if ($apiHealth.data) { $apiHealth.data } else { $apiHealth }
  if ($apiHealthData.status -ne "ok" -or $apiHealthData.syntheticOperationsPersistence -ne "dedicated-postgresql-schema") {
    throw "The demo API is healthy but the dedicated synthetic PostgreSQL persistence is not ready."
  }

  $overviewResponse = Get-Json "/api/synthetic-operations/overview"
  $overview = $overviewResponse.data
  if ($overviewResponse.environment -ne "SYNTHETIC_ONLY" -or
      $overview.persistence -ne "postgresql-dedicated-synthetic-schema" -or
      $overview.clinicalCoreWriteback -ne $false -or
      $overview.reconciliation.bedStatusDiscrepancies -ne 0) {
    throw "Synthetic operations failed its persistence or bed-reconciliation checks."
  }

  $hospitals = (Get-Json "/api/synthetic-operations/hospitals").data
  if (@($hospitals).Count -lt 3) { throw "The synthetic hospital network did not load at least three hospitals." }
  $null = Get-Json "/api/synthetic-operations/workforce"
  $taskBoard = Get-Json "/api/synthetic-operations/tasks"
  if ($taskBoard.environment -ne "SYNTHETIC_ONLY" -or
      $taskBoard.data.persistence -ne "postgresql-dedicated-synthetic-schema" -or
      @($taskBoard.data.tasks).Count -lt 9) {
    throw "The persisted synthetic task queue is not ready."
  }
  $null = Get-Json "/api/synthetic-hospital/overview"
  $null = Get-Json "/api/synthetic-hospital/scenarios"
  $null = Get-Json "/api/demo/manifest"

  foreach ($path in @("/", "/synthetic-operations.html", "/synthetic-hospital.html")) {
    $page = Invoke-WebRequest -UseBasicParsing -Uri ($BaseUrl + $path) -TimeoutSec 8
    if ($page.StatusCode -ne 200 -or $page.Content -notmatch "MEDFLOW") {
      throw "Presentation page failed: $path"
    }
  }

  Write-Host ""
  Write-Host "MEDFLOW synthetic presentation environment is ready." -ForegroundColor Green
  Write-Host ("Hospitals: {0} | Beds in inventory: {1} | Persisted tasks: {2}" -f @($hospitals).Count, $overview.totals.inventoryBeds, @($taskBoard.data.tasks).Count)
  Write-Host "  Command center:       $BaseUrl/"
  Write-Host "  Persisted operations: $BaseUrl/synthetic-operations.html"
  Write-Host "  Hospital simulator:   $BaseUrl/synthetic-hospital.html"
  Write-Host ""
  Write-Host "All displayed patient and operational records are synthetic. Do not enter real patient data."
  if (-not $NoBrowser) { Start-Process $BaseUrl }
} finally {
  Pop-Location
}
