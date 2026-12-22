#requires -Version 7.0
[CmdletBinding()]
param(
    [ValidateRange(1, 100)][int]$MaxCycles = 20,
    [ValidateRange(0, 5)][int]$MaxRepairAttempts = 3,
    [ValidateRange(1024, 65535)][int]$PostgresPort = 55432,
    [ValidateRange(1024, 65535)][int]$DemoPort = 4173,
    [string]$BranchName = "automation/medflow-institutional-prototype",
    [string]$BaseBranch = "main",
    [switch]$Resume,
    [switch]$SkipPush,
    [switch]$SkipPullRequest,
    [switch]$RunSoakAtEnd,
    [switch]$WatchCI,
    [switch]$LaunchDemoAtEnd,
    [switch]$UntilBlocked
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if (-not $SkipPush -and (-not $WatchCI -or $SkipPullRequest)) {
    throw "Refusing to publish without an active Draft PR and -WatchCI. Use -SkipPush for local-only execution."
}

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host ("[MEDFLOW] " + $Message) -ForegroundColor Cyan
}
function Write-Warn([string]$Message) {
    Write-Host ("[MEDFLOW][WARN] " + $Message) -ForegroundColor Yellow
}
function Get-Text([string]$File, [string[]]$Arguments, [string]$Directory) {
    Push-Location $Directory
    try {
        $result = @(& $File @Arguments 2>&1)
        if ($LASTEXITCODE -ne 0) {
            throw "$File failed ($LASTEXITCODE): $($result -join [Environment]::NewLine)"
        }
        return ($result -join [Environment]::NewLine)
    }
    finally { Pop-Location }
}
function Invoke-Logged([string]$File, [string[]]$Arguments, [string]$Directory, [string]$Log) {
    Push-Location $Directory
    try {
        & $File @Arguments 2>&1 | Tee-Object -FilePath $Log -Append
        if ($LASTEXITCODE -ne 0) {
            $script:LastFailureLog = $Log
            throw "$File failed ($LASTEXITCODE). Log: $Log"
        }
    }
    finally { Pop-Location }
}
function Invoke-Goose([string]$Prompt, [string]$Log) {
    $instructionFile = Join-Path $RunDirectory "goose-current-task.md"
    Set-Content -LiteralPath $instructionFile -Value $Prompt -Encoding utf8

    $agentEnvNames = @(
        "GOOSE_PROVIDER", "GOOSE_MODEL", "GOOSE_MODE", "GOOSE_SHELL", "OLLAMA_HOST",
        "GH_CONFIG_DIR", "GH_TOKEN", "GITHUB_TOKEN", "GIT_TERMINAL_PROMPT",
        "GCM_INTERACTIVE", "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0",
        "GIT_CONFIG_KEY_1", "GIT_CONFIG_VALUE_1", "GIT_ASKPASS",
        "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY",
        "AZURE_DEVOPS_EXT_PAT", "SUPABASE_ACCESS_TOKEN", "VERCEL_TOKEN"
    )
    $oldAgentEnv = @{}
    foreach ($name in $agentEnvNames) {
        $oldAgentEnv[$name] = [Environment]::GetEnvironmentVariable($name, "Process")
    }

    $emptyGhConfig = Join-Path $RunDirectory "goose-empty-gh-config"
    New-Item -ItemType Directory -Force -Path $emptyGhConfig | Out-Null

    try {
        # Local Ollama inference only. No hosted provider or API key is used.
        $env:GOOSE_PROVIDER = "ollama"
        $env:GOOSE_MODEL = $env:MEDFLOW_LOCAL_MODEL
        $env:GOOSE_MODE = "approve"
        $env:GOOSE_SHELL = "pwsh"
        $env:OLLAMA_HOST = "http://127.0.0.1:11434"

        # The host controller owns authenticated fetch/push. The agent receives
        # neither the GitHub CLI credential store nor usable Git remote credentials.
        $env:GH_CONFIG_DIR = $emptyGhConfig
        $env:GH_TOKEN = ""
        $env:GITHUB_TOKEN = ""
        $env:GIT_TERMINAL_PROMPT = "0"
        $env:GCM_INTERACTIVE = "never"
        $env:GIT_CONFIG_COUNT = "2"
        $env:GIT_CONFIG_KEY_0 = "remote.origin.url"
        $env:GIT_CONFIG_VALUE_0 = "https://blocked.invalid/medflow-agent-remote-disabled.git"
        $env:GIT_CONFIG_KEY_1 = "credential.helper"
        $env:GIT_CONFIG_VALUE_1 = ""
        $env:GIT_ASKPASS = ""
        $env:OPENAI_API_KEY = ""
        $env:ANTHROPIC_API_KEY = ""
        $env:AWS_ACCESS_KEY_ID = ""
        $env:AWS_SECRET_ACCESS_KEY = ""
        $env:AZURE_DEVOPS_EXT_PAT = ""
        $env:SUPABASE_ACCESS_TOKEN = ""
        $env:VERCEL_TOKEN = ""

        Write-Step "Running Goose against local Ollama with manual approval. Review each requested tool action."
        Push-Location $Worktree
        try {
            & goose run --no-session --output-format stream-json -i $instructionFile 2>&1 |
                Tee-Object -FilePath $Log
            if ($LASTEXITCODE -ne 0) {
                throw "goose run failed ($LASTEXITCODE). Log: $Log"
            }
        }
        finally { Pop-Location }
    }
    finally {
        foreach ($name in $agentEnvNames) {
            if ($null -eq $oldAgentEnv[$name]) {
                Remove-Item -LiteralPath ("Env:" + $name) -ErrorAction SilentlyContinue
            }
            else {
                [Environment]::SetEnvironmentVariable($name, [string]$oldAgentEnv[$name], "Process")
            }
        }
    }
}
function Get-Backlog {
    $path = Join-Path $Worktree "docs/roadmap/engineering-loop-backlog.json"
    if (-not (Test-Path $path)) { throw "Missing backlog: $path" }
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    if ($value.schemaVersion -ne "1.0.0" -or -not $value.tasks) {
        throw "Invalid or empty engineering backlog."
    }
    return $value
}
function Get-DoneCount($Backlog) {
    return @($Backlog.tasks | Where-Object { $_.status -eq "done" }).Count
}
function Reset-TestDatabase([string]$Log) {
    & docker exec $PostgresContainer dropdb --if-exists -U postgres medflow 2>&1 | Tee-Object -FilePath $Log -Append
    if ($LASTEXITCODE -ne 0) { throw "Could not reset disposable PostgreSQL database." }
    & docker exec $PostgresContainer createdb -U postgres medflow 2>&1 | Tee-Object -FilePath $Log -Append
    if ($LASTEXITCODE -ne 0) { throw "Could not recreate disposable PostgreSQL database." }
}
function Start-TestDatabase {
    $script:PostgresContainer = "medflow-loop-postgres-" + $PID
    $binding = "127.0.0.1:" + $PostgresPort + ":5432"
    $dockerArgs = @(
        "run", "--detach", "--name", $script:PostgresContainer,
        "--env", "POSTGRES_DB=medflow",
        "--env", "POSTGRES_USER=postgres",
        "--env", "POSTGRES_PASSWORD=postgres",
        "--publish", $binding,
        "postgres:17-alpine"
    )
    $output = @(& docker @dockerArgs 2>&1)
    if ($LASTEXITCODE -ne 0) { throw "Could not start disposable PostgreSQL 17: $($output -join ' ')" }

    $ready = $false
    for ($i = 0; $i -lt 45; $i++) {
        & docker exec $script:PostgresContainer pg_isready -U postgres -d medflow *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) { throw "PostgreSQL 17 did not become ready." }

    $base = "postgres://postgres:postgres@127.0.0.1:" + $PostgresPort + "/medflow"
    $env:MEDFLOW_TEST_ADMIN_DATABASE_URL = $base
    $env:MEDFLOW_MIGRATION_DATABASE_URL = $base
    $env:MEDFLOW_DATABASE_URL = "postgres://medflow_runtime:medflow_test_password@127.0.0.1:" + $PostgresPort + "/medflow"
    $env:MEDFLOW_RELAY_DATABASE_URL = "postgres://medflow_relay_runtime:medflow_relay_test_password@127.0.0.1:" + $PostgresPort + "/medflow"
    $env:MEDFLOW_CONSUMER_DATABASE_URL = "postgres://medflow_consumer_runtime:medflow_consumer_test_password@127.0.0.1:" + $PostgresPort + "/medflow"
    $env:MEDFLOW_DB_POOL_MAX = "4"
    $env:MEDFLOW_DEMO_PORT = [string]$DemoPort
}
function Stop-TestDatabase {
    if ($script:PostgresContainer) {
        & docker rm --force $script:PostgresContainer *> $null
        $script:PostgresContainer = $null
    }
}
function Start-SyntheticDemo([string]$Log) {
    $script:ComposeProject = "medflow-loop-" + $PID
    $compose = Join-Path $Worktree "deployment/compose.demo.yaml"
    if (-not (Test-Path $compose)) { throw "Synthetic demo Compose file is missing: $compose" }

    $script:ComposeOverride = Join-Path $RunDirectory "compose.override.yaml"
    $container = "medflow-loop-demo-" + $PID
    @"
services:
  medflow-demo:
    container_name: $container
"@ | Set-Content -LiteralPath $script:ComposeOverride -Encoding utf8

    $composeArgs = @(
        "compose", "--project-name", $script:ComposeProject,
        "-f", $compose, "-f", $script:ComposeOverride,
        "up", "--build", "--detach"
    )
    Invoke-Logged -File "docker" -Arguments $composeArgs -Directory $Worktree -Log $Log

    $ready = $false
    $uri = "http://127.0.0.1:" + $DemoPort + "/api/health"
    for ($i = 0; $i -lt 60; $i++) {
        try {
            $response = Invoke-RestMethod -Uri $uri -TimeoutSec 3
            if ($response.data.mode -eq "synthetic-demo" -or $response.data.status -eq "ok") {
                $ready = $true
                break
            }
        }
        catch { }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) {
        & docker compose --project-name $script:ComposeProject -f $compose -f $script:ComposeOverride logs 2>&1 |
            Tee-Object -FilePath $Log -Append
        throw "Synthetic demo did not pass its HTTP health check on $uri."
    }
}
function Stop-SyntheticDemo {
    if ($script:ComposeProject -and $script:ComposeOverride) {
        $compose = Join-Path $Worktree "deployment/compose.demo.yaml"
        & docker compose --project-name $script:ComposeProject -f $compose -f $script:ComposeOverride down --remove-orphans *> $null
        $script:ComposeProject = $null
        $script:ComposeOverride = $null
    }
}
function Invoke-K6Profile([string]$Profile, [string]$Log, [string]$ReportPath) {
    $testFile = Join-Path $Worktree "security/k6/medflow-synthetic-load.js"
    if (-not (Test-Path $testFile)) { throw "k6 load test is missing: $testFile" }
    $baseUrl = "http://127.0.0.1:" + $DemoPort
    $k6Args = @(
        "run",
        "--env", "PROFILE=$Profile",
        "--env", "BASE_URL=$baseUrl",
        "--summary-export", $ReportPath,
        $testFile
    )
    $demoContainer = "medflow-loop-demo-" + $PID
    try {
        Invoke-Logged -File "k6" -Arguments $k6Args -Directory $Worktree -Log $Log
    }
    finally {
        & docker stats --no-stream $demoContainer 2>&1 | Tee-Object -FilePath $Log -Append
        if ($LASTEXITCODE -ne 0) { Write-Warn "Could not collect synthetic demo resource statistics." }
    }
}
function Invoke-FullVerification([int]$Cycle) {
    $log = Join-Path $RunDirectory ("cycle-{0:D3}-verification.log" -f $Cycle)
    if (Test-Path $log) { Remove-Item -LiteralPath $log -Force }
    Write-Step "Resetting database and running full PostgreSQL 17 integration suite."
    Reset-TestDatabase -Log $log
    Invoke-Logged -File "npm" -Arguments @("ci", "--ignore-scripts", "--no-audit", "--no-fund") -Directory $Worktree -Log $log
    Invoke-Logged -File "node" -Arguments @("scripts/bootstrap-test-db.js") -Directory $Worktree -Log $log
    Invoke-Logged -File "node" -Arguments @("scripts/migrate.js") -Directory $Worktree -Log $log
    Invoke-Logged -File "npm" -Arguments @("test") -Directory $Worktree -Log $log
    Invoke-Logged -File "npm" -Arguments @("run", "simulation:core") -Directory $Worktree -Log $log
    Invoke-Logged -File "git" -Arguments @("diff", "--check") -Directory $Worktree -Log $log

    Write-Step "Building and starting the isolated synthetic-demo container."
    Start-SyntheticDemo -Log $log
    try {
        foreach ($profile in @("smoke", "load", "stress", "saturation")) {
            Write-Step "Running k6 profile: $profile"
            $k6Log = Join-Path $RunDirectory ("cycle-{0:D3}-k6-{1}.log" -f $Cycle, $profile)
            $report = Join-Path $RunDirectory ("cycle-{0:D3}-k6-{1}.json" -f $Cycle, $profile)
            if (Test-Path $k6Log) { Remove-Item -LiteralPath $k6Log -Force }
            if (Test-Path $report) { Remove-Item -LiteralPath $report -Force }
            Invoke-K6Profile -Profile $profile -Log $k6Log -ReportPath $report
        }
    }
    finally {
        $demoContainer = "medflow-loop-demo-" + $PID
        & docker logs --tail 500 $demoContainer 2>&1 | Tee-Object -FilePath $log -Append
        Stop-SyntheticDemo
    }
    return $log
}
function Get-OpenPrSnapshot {
    $json = Get-Text -File "gh" -Arguments @(
        "pr", "list", "--repo", $RepoName, "--state", "open", "--limit", "100",
        "--json", "number,title,headRefName,headRefOid,baseRefName,baseRefOid,isDraft,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,url,headRepositoryOwner"
    ) -Directory $Worktree
    $prs = @($json | ConvertFrom-Json)
    $snapshot = [System.Collections.Generic.List[object]]::new()

    foreach ($pr in $prs) {
        if ([string]$pr.headRefName -eq $BranchName) { continue }
        $owner = ""
        if ($pr.headRepositoryOwner -and $pr.headRepositoryOwner.login) {
            $owner = [string]$pr.headRepositoryOwner.login
        }
        $sourceRef = "refs/remotes/medflow/pr-" + $pr.number
        $fetchState = "fork-or-not-fetched"
        if (-not $owner -or $owner -eq "angelitous") {
            $refspec = "+refs/heads/" + $pr.headRefName + ":" + $sourceRef
            & git -C $Worktree fetch --no-tags origin $refspec *> $null
            if ($LASTEXITCODE -eq 0) {
                $actual = (& git -C $Worktree rev-parse $sourceRef 2>$null)
                if ($LASTEXITCODE -eq 0 -and $actual.Trim() -eq [string]$pr.headRefOid) {
                    $fetchState = "fetched_exact_head"
                }
                else { $fetchState = "head_sha_mismatch" }
            }
            else { $fetchState = "fetch_failed" }
        }
        $snapshot.Add([pscustomobject]@{
            number = $pr.number
            title = $pr.title
            headRefName = $pr.headRefName
            headRefOid = $pr.headRefOid
            baseRefName = $pr.baseRefName
            baseRefOid = $pr.baseRefOid
            isDraft = $pr.isDraft
            mergeable = $pr.mergeable
            mergeStateStatus = $pr.mergeStateStatus
            reviewDecision = $pr.reviewDecision
            statusCheckRollup = $pr.statusCheckRollup
            url = $pr.url
            sourceRef = $sourceRef
            fetchState = $fetchState
        })
    }
    $path = Join-Path $RunDirectory "open-pr-snapshot.json"
    $snapshot | ConvertTo-Json -Depth 24 | Set-Content -LiteralPath $path -Encoding utf8
    return [pscustomobject]@{ Count = $snapshot.Count; Json = ($snapshot | ConvertTo-Json -Depth 24); Path = $path }
}
function Get-AggregationPrSnapshot {
    $json = Get-Text -File "gh" -Arguments @(
        "pr", "list", "--repo", $RepoName, "--state", "open", "--head", $BranchName,
        "--json", "number,title,headRefOid,baseRefName,mergeStateStatus,reviewDecision,statusCheckRollup,url"
    ) -Directory $Worktree
    $matches = @($json | ConvertFrom-Json)
    if ($matches.Count -eq 0) { return $null }
    return $matches[0]
}

function Wait-ForAggregationCI([string]$PrNumber, [string]$LogPath) {
    if (-not $WatchCI) { return $true }
    if (-not $PrNumber) {
        $script:RemoteCiBlocked = $true
        Write-Warn "The aggregation Draft PR number is unavailable; refusing to start another engineering cycle."
        return $false
    }

    Write-Step "Waiting for conclusive GitHub checks on aggregation Draft PR #$PrNumber."
    $ciOutput = @(& gh pr checks $PrNumber --repo $RepoName --watch --interval 10 --fail-fast 2>&1)
    $ciExit = $LASTEXITCODE
    $ciOutput | Tee-Object -FilePath $LogPath
    if ($ciExit -ne 0) {
        $script:RemoteCiBlocked = $true
        Write-Warn "GitHub checks failed or were inconclusive for aggregation Draft PR #$PrNumber. The controller will stop before another Goose invocation."
        return $false
    }
    return $true
}

function Publish-AggregationPr([int]$Cycle, $Backlog) {
    if ($SkipPush) { return $null }

    Write-Step "Publishing successful cycle $Cycle to the isolated aggregation branch."
    Invoke-Logged -File "git" -Arguments @("push", "--set-upstream", "origin", $BranchName) -Directory $Worktree -Log (Join-Path $RunDirectory ("cycle-{0:D3}-git-push.log" -f $Cycle))
    if ($SkipPullRequest) { return $null }

    $existingJson = Get-Text -File "gh" -Arguments @(
        "pr", "list", "--repo", $RepoName, "--state", "open", "--head", $BranchName, "--json", "number"
    ) -Directory $Worktree
    $existing = @($existingJson | ConvertFrom-Json)
    $bodyPath = Join-Path $RunDirectory "draft-pr-body.md"
    @"
## MEDFLOW autonomous local development and integration batch

- Controller branch: $BranchName
- Latest successful engineering cycle: $Cycle
- Backlog status: $($Backlog.status)
- Backlog: docs/roadmap/engineering-loop-backlog.json

Each completed cycle has passed a clean PostgreSQL 17 migration/integration run, npm test, Core simulation, a container build/health check, and k6 smoke/load/stress/saturation profiles. Local JSON test summaries, console logs and container resource statistics are retained under the run directory.

This PR is intentionally Draft. It does not authorize PHI, live clinical operation, production HIS/EHR write-back, real institution use, or unreviewed merge to main. Clinical, privacy, security and institutional approvals remain independent gates.
"@ | Set-Content -LiteralPath $bodyPath -Encoding utf8

    $number = $null
    if ($existing.Count -gt 0) {
        $number = [string]$existing[0].number
        Invoke-Logged -File "gh" -Arguments @(
            "pr", "edit", $number, "--repo", $RepoName,
            "--title", "feat: MEDFLOW autonomous integration and prototype hardening",
            "--body-file", $bodyPath
        ) -Directory $Worktree -Log (Join-Path $RunDirectory ("cycle-{0:D3}-gh-pr.log" -f $Cycle))
    }
    else {
        Invoke-Logged -File "gh" -Arguments @(
            "pr", "create", "--repo", $RepoName, "--draft", "--base", $BaseBranch,
            "--head", $BranchName, "--title", "feat: MEDFLOW autonomous integration and prototype hardening",
            "--body-file", $bodyPath
        ) -Directory $Worktree -Log (Join-Path $RunDirectory ("cycle-{0:D3}-gh-pr.log" -f $Cycle))
        $createdJson = Get-Text -File "gh" -Arguments @(
            "pr", "list", "--repo", $RepoName, "--state", "open", "--head", $BranchName, "--json", "number"
        ) -Directory $Worktree
        $created = @($createdJson | ConvertFrom-Json)
        if ($created.Count -gt 0) { $number = [string]$created[0].number }
    }

    if ($WatchCI) {
        $ciLog = Join-Path $RunDirectory ("cycle-{0:D3}-gh-ci.log" -f $Cycle)
        $null = Wait-ForAggregationCI -PrNumber ([string]$number) -LogPath $ciLog
    }

    return $number
}

function Assert-SafeStagedPaths {
    $paths = @(& git -C $Worktree diff --cached --name-only)
    $patterns = @(
        '(^|/)\.env($|\.)', '(^|/)\.secrets?(/|$)', '(^|/)secrets?(/|$)',
        '\.(pem|key|p12|pfx|kdbx|dcm|dicom|sqlite|db)$',
        '(^|/)node_modules(/|$)', '(^|/)simulation/core/output(/|$)'
    )
    $unsafe = @()
    foreach ($path in $paths) {
        foreach ($pattern in $patterns) {
            if ($path -match $pattern) { $unsafe += $path; break }
        }
    }
    if ($unsafe.Count -gt 0) {
        throw "Refusing to commit sensitive/local paths: $($unsafe -join ', ')."
    }
}
function Commit-Cycle([int]$Cycle, $Backlog) {
    $unmerged = @(& git -C $Worktree diff --name-only --diff-filter=U)
    if ($unmerged.Count -gt 0) { throw "Unresolved conflicts: $($unmerged -join ', ')" }
    $status = Get-Text -File "git" -Arguments @("status", "--porcelain", "--untracked-files=all") -Directory $Worktree
    if (-not $status.Trim()) { return $false }
    & git -C $Worktree add -A
    if ($LASTEXITCODE -ne 0) { throw "git add failed." }
    Assert-SafeStagedPaths
    Invoke-Logged -File "git" -Arguments @("diff", "--cached", "--check") -Directory $Worktree -Log (Join-Path $RunDirectory "git-check.log")
    $label = "cycle-" + $Cycle
    if ($Backlog.lastCycle -and $Backlog.lastCycle.taskId) { $label = [string]$Backlog.lastCycle.taskId }
    Invoke-Logged -File "git" -Arguments @("commit", "-m", "feat(medflow): " + $label) -Directory $Worktree -Log (Join-Path $RunDirectory "git-commit.log")
    return $true
}

# Preflight
$repoRoot = (Get-Text -File "git" -Arguments @("rev-parse", "--show-toplevel") -Directory (Get-Location).Path).Trim()
foreach ($name in @("git", "gh", "goose", "ollama", "node", "npm", "docker", "k6")) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        throw "Missing prerequisite: $name. Run scripts/bootstrap-medflow-local-agent.ps1, reopen PowerShell and retry."
    }
}
$null = Get-Text -File "gh" -Arguments @("auth", "status", "--active") -Directory $repoRoot
$null = Get-Text -File "goose" -Arguments @("--version") -Directory $repoRoot
$localModel = [Environment]::GetEnvironmentVariable("MEDFLOW_LOCAL_MODEL", "User")
if (-not $localModel) { $localModel = $env:MEDFLOW_LOCAL_MODEL }
if (-not $localModel) { throw "MEDFLOW_LOCAL_MODEL is not configured. Run the bootstrap installer first." }
$modelList = Get-Text -File "ollama" -Arguments @("list") -Directory $repoRoot
if ($modelList -notmatch [regex]::Escape($localModel)) {
    throw "Local model '$localModel' is not downloaded. Run: ollama pull $localModel"
}
try {
    $ollamaHealth = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 5
}
catch {
    throw "Ollama is not responding at http://127.0.0.1:11434. Start Ollama and retry."
}
$env:MEDFLOW_LOCAL_MODEL = $localModel
$agentProfile = [Environment]::GetEnvironmentVariable("MEDFLOW_AGENT_PROFILE", "User")
if (-not $agentProfile) { $agentProfile = $env:MEDFLOW_AGENT_PROFILE }
if ($agentProfile -eq "evaluation-only") {
    throw "The installed 4B model is evaluation-only. It passed only the connectivity smoke test; it is not enabled to modify MEDFLOW."
}
if ($agentProfile -eq "limited-supervised" -and ($UntilBlocked -or $MaxCycles -gt 1 -or -not $SkipPush)) {
    throw "The 9B model is limited-supervised. Run exactly one local-only cycle: -MaxCycles 1 -SkipPush. Do not use -UntilBlocked or push its results automatically."
}
if ($agentProfile -notin @("standard-supervised", "limited-supervised")) {
    throw "Unknown or missing MEDFLOW_AGENT_PROFILE. Re-run the bootstrapper."
}
$RepoName = (Get-Text -File "gh" -Arguments @("repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner") -Directory $repoRoot).Trim()
if ($RepoName -ne "angelitous/Med_flow") { throw "Wrong repository: $RepoName" }
$ControllerBranch = "feat/local-engineering-loop-controller-20261222"
$checkoutBranch = (Get-Text -File "git" -Arguments @("branch", "--show-current") -Directory $repoRoot).Trim()
if ($checkoutBranch -ne $ControllerBranch) {
    throw "Run this script from branch $ControllerBranch (current branch: $checkoutBranch). Fetch/switch to the controller PR branch first."
}
$checkoutStatus = Get-Text -File "git" -Arguments @("status", "--porcelain", "--untracked-files=all") -Directory $repoRoot
if ($checkoutStatus.Trim()) {
    throw "The controller source checkout is dirty. Commit or stash your local changes before starting; the automation uses a separate worktree."
}
$origin = (Get-Text -File "git" -Arguments @("remote", "get-url", "origin") -Directory $repoRoot).Trim()
if ($origin -notmatch 'github\.com[:/]angelitous/Med_flow(?:\.git)?$') { throw "Unexpected origin: $origin" }
$gitAuthor = (& git -C $repoRoot config user.name 2>$null)
$gitEmail = (& git -C $repoRoot config user.email 2>$null)
if (-not $gitAuthor -or -not $gitEmail) {
    throw "Configure git user.name and user.email before running the loop; commits are created on your local aggregation branch."
}
$dockerCheck = @(& docker info 2>&1)
if ($LASTEXITCODE -ne 0) { throw "Docker Desktop is not running." }
$portInUse = Get-NetTCPConnection -LocalPort $DemoPort -State Listen -ErrorAction SilentlyContinue
if ($portInUse) {
    throw "Demo port $DemoPort is already in use. Stop the existing listener or choose another port with -DemoPort."
}
$k6Version = Get-Text -File "k6" -Arguments @("version") -Directory $repoRoot
Write-Host ("k6: " + $k6Version)

$worktreeRoot = Join-Path $env:LOCALAPPDATA "MEDFLOW/worktrees"
$BranchSlug = $BranchName -replace '[^A-Za-z0-9._-]', '-'
$Worktree = Join-Path $worktreeRoot $BranchSlug
$RunDirectory = Join-Path (Join-Path $env:LOCALAPPDATA "MEDFLOW/loop-runs") (Get-Date -Format "yyyyMMdd-HHmmss")
New-Item -ItemType Directory -Force -Path $worktreeRoot, $RunDirectory | Out-Null

Invoke-Logged -File "git" -Arguments @("fetch", "--prune", "origin") -Directory $repoRoot -Log (Join-Path $RunDirectory "git-fetch.log")
if (Test-Path (Join-Path $Worktree ".git")) {
    if (-not $Resume) { throw "Worktree exists already. Use -Resume after inspecting it." }
    $existingBranch = (Get-Text -File "git" -Arguments @("branch", "--show-current") -Directory $Worktree).Trim()
    if ($existingBranch -ne $BranchName) { throw "Worktree branch mismatch: $existingBranch" }
}
else {
    if ($Resume) { throw "Cannot resume; worktree does not exist." }
    $localBranchRef = "refs/heads/" + $BranchName
    & git -C $repoRoot show-ref --verify --quiet $localBranchRef
    if ($LASTEXITCODE -eq 0) {
        Invoke-Logged -File "git" -Arguments @("worktree", "add", $Worktree, $BranchName) -Directory $repoRoot -Log (Join-Path $RunDirectory "worktree.log")
    }
    else {
        $remoteBranchRef = "refs/remotes/origin/" + $BranchName
        & git -C $repoRoot show-ref --verify --quiet $remoteBranchRef
        if ($LASTEXITCODE -eq 0) {
            Invoke-Logged -File "git" -Arguments @("worktree", "add", "-b", $BranchName, $Worktree, "origin/" + $BranchName) -Directory $repoRoot -Log (Join-Path $RunDirectory "worktree.log")
        }
        else {
            Invoke-Logged -File "git" -Arguments @("worktree", "add", "-b", $BranchName, $Worktree, "origin/" + $BaseBranch) -Directory $repoRoot -Log (Join-Path $RunDirectory "worktree.log")
            # Seed the main-based integration worktree with the controller assets from this checked-out feature branch.
            $seedFiles = @(
                ".github/workflows/local-loop-controller.yml",
                "README.md",
                "deployment/compose.demo.yaml",
                "docs/engineering/local-engineering-loop.md",
                "docs/roadmap/engineering-loop-backlog.json",
                "prompts/medflow-local-engineering-loop.md",
                "scripts/medflow-engineering-loop.ps1",
                "security/k6/medflow-synthetic-load.js"
            )
            foreach ($relativePath in $seedFiles) {
                $sourcePath = Join-Path $repoRoot $relativePath
                $targetPath = Join-Path $Worktree $relativePath
                if (-not (Test-Path -LiteralPath $sourcePath)) {
                    throw "Missing controller bootstrap asset in source checkout: $relativePath"
                }
                $targetDirectory = Split-Path -Parent $targetPath
                New-Item -ItemType Directory -Force -Path $targetDirectory | Out-Null
                Copy-Item -LiteralPath $sourcePath -Destination $targetPath -Force
            }
        }
    }
}

$PromptPath = Join-Path $Worktree "prompts/medflow-local-engineering-loop.md"
if (-not (Test-Path $PromptPath)) { throw "Missing master prompt: $PromptPath" }
$MasterPrompt = Get-Content -LiteralPath $PromptPath -Raw

$envNames = @(
    "MEDFLOW_TEST_ADMIN_DATABASE_URL", "MEDFLOW_MIGRATION_DATABASE_URL",
    "MEDFLOW_DATABASE_URL", "MEDFLOW_RELAY_DATABASE_URL",
    "MEDFLOW_CONSUMER_DATABASE_URL", "MEDFLOW_DB_POOL_MAX", "MEDFLOW_DEMO_PORT"
)
$oldEnv = @{}
foreach ($name in $envNames) { $oldEnv[$name] = [Environment]::GetEnvironmentVariable($name, "Process") }

$script:RemoteCiBlocked = $false
$script:PostgresContainer = $null
$script:ComposeProject = $null
$script:ComposeOverride = $null
$script:KeepDemoRunning = $false
$successCycles = 0
$stopReason = "cycle_budget_reached"
try {
    Start-TestDatabase

    $cycleLimit = if ($UntilBlocked) { [int]::MaxValue } else { $MaxCycles }
    for ($cycle = 1; $cycle -le $cycleLimit; $cycle++) {
        if ($UntilBlocked) { Write-Step "CYCLE ${cycle}: refresh GitHub graph and perform one engineering unit until blocked/complete." }
        else { Write-Step "CYCLE $cycle OF ${MaxCycles}: refresh GitHub graph and perform one engineering unit." }
        Invoke-Logged -File "git" -Arguments @("fetch", "--prune", "origin") -Directory $Worktree -Log (Join-Path $RunDirectory ("cycle-{0:D3}-fetch.log" -f $cycle))
        $snapshot = Get-OpenPrSnapshot
        $aggregationPr = Get-AggregationPrSnapshot
        if ($aggregationPr -and $WatchCI) {
            $preflightCiLog = Join-Path $RunDirectory ("cycle-{0:D3}-preflight-gh-ci.log" -f $cycle)
            $null = Wait-ForAggregationCI -PrNumber ([string]$aggregationPr.number) -LogPath $preflightCiLog
            if ($script:RemoteCiBlocked) {
                $stopReason = "remote_ci_failed_or_inconclusive"
                Write-Warn "Stopping before Goose because the existing aggregation PR has no fully passing CI result."
                break
            }
        }
        $backlog = Get-Backlog
        $doneBefore = Get-DoneCount $backlog
        $head = (Get-Text -File "git" -Arguments @("rev-parse", "HEAD") -Directory $Worktree).Trim()
        $status = Get-Text -File "git" -Arguments @("status", "--porcelain", "--untracked-files=all") -Directory $Worktree

        $context = @"
CONTROLLER CYCLE: $cycle
Repository: $RepoName
Worktree: $Worktree
Branch: $BranchName
Base branch: origin/$BaseBranch
Current HEAD: $head
Open GitHub PR count: $($snapshot.Count)
Open PR snapshot file: $($snapshot.Path)
Current aggregation Draft PR (excluded from source PR candidates):
$($aggregationPr | ConvertTo-Json -Depth 20)

If this aggregation PR has failing, missing or inconclusive GitHub checks, do not use gh, GitHub APIs, curl, wget or network access. Record the exact failing check names and run URL/identifier available in the snapshot, mark the relevant backlog item needs_human_review, and stop selecting new implementation work until the human/ChatGPT supervisor has inspected the remote logs and supplied a verified repair task. Never integrate the aggregation PR into itself.

BACKLOG:
$((Get-Content -LiteralPath (Join-Path $Worktree "docs/roadmap/engineering-loop-backlog.json") -Raw))

OPEN PR GRAPH:
$($snapshot.Json)

WORKTREE STATUS:
$status

Perform exactly one dependency-ready integration or implementation task. Inspect first. Do not commit or push.
"@
        $verificationLog = $null
        $passed = $false

        $headBeforeAgent = $head
        for ($attempt = 0; $attempt -le $MaxRepairAttempts; $attempt++) {
            try {
                $agentLog = Join-Path $RunDirectory ("cycle-{0:D3}-goose-attempt-{1}.log" -f $cycle, ($attempt + 1))
                $script:LastFailureLog = $null
                if ($attempt -eq 0) {
                    Invoke-Goose -Prompt ($MasterPrompt + [Environment]::NewLine + $context) -Log $agentLog
                }
                else {
                    Write-Warn "Persistent verification failure; repair attempt $attempt of $MaxRepairAttempts."
                    $failure = ""
                    if ($verificationLog -and (Test-Path $verificationLog)) {
                        $failure = Get-Content -LiteralPath $verificationLog -Raw
                    }
                    $repairPrompt = $MasterPrompt + @"

REPAIR THE ACTUAL FAILURE FROM CYCLE $cycle.
Do not remove tests, relax thresholds, fake results, or bypass security controls.
Inspect the failed assertion and logs, identify root cause, fix it, add/adjust a regression test,
then leave code uncommitted. Keep the scope to the current single task.

FAILURE LOG:
$failure
"@
                    Invoke-Goose -Prompt $repairPrompt -Log $agentLog
                }

                $headAfterAgent = (Get-Text -File "git" -Arguments @("rev-parse", "HEAD") -Directory $Worktree).Trim()
                if ($headAfterAgent -ne $headBeforeAgent) { throw "Goose created a commit; controller owns commits. The agent must leave all changes uncommitted. Inspect the worktree." }
                $verificationLog = Invoke-FullVerification -Cycle $cycle
                $passed = $true
                break
            }
            catch {
                Write-Warn $_.Exception.Message
                if ($script:LastFailureLog -and (Test-Path $script:LastFailureLog)) {
                    $verificationLog = $script:LastFailureLog
                }
                elseif ($agentLog -and (Test-Path $agentLog)) {
                    $verificationLog = $agentLog
                }
                else { $verificationLog = Join-Path $RunDirectory ("cycle-{0:D3}-verification.log" -f $cycle) }
                if ($attempt -ge $MaxRepairAttempts) {
                    $stopReason = "persistent_test_failure"
                    throw
                }
            }
        }
        if (-not $passed) { $stopReason = "agent_or_test_failure"; break }

        $newBacklog = Get-Backlog
        $doneAfter = Get-DoneCount $newBacklog
        if (($doneAfter - $doneBefore) -gt 1) {
            throw "One cycle marked more than one backlog task done."
        }
        if (-not (Commit-Cycle -Cycle $cycle -Backlog $newBacklog)) {
            $stopReason = "no_change"
            Write-Warn "The agent produced no committable repository change."
            break
        }
        $successCycles++
        Write-Step "Cycle $cycle passed unit, PostgreSQL, simulation, container and k6 gates."

        if (-not $SkipPush) {
            $null = Publish-AggregationPr -Cycle $cycle -Backlog $newBacklog
            if ($script:RemoteCiBlocked) {
                $stopReason = "remote_ci_failed_or_inconclusive"
                Write-Warn "Stopping before another Goose invocation. Inspect the recorded GitHub check output before resuming."
                break
            }
        }

        if ([string]$newBacklog.status -in @("complete", "blocked_external", "needs_human_review")) {
            $stopReason = [string]$newBacklog.status
            break
        }
        if (-not $UntilBlocked -and $cycle -ge $MaxCycles) {
            $stopReason = "cycle_budget_reached"
            break
        }
    }

    if ($RunSoakAtEnd -and $successCycles -gt 0 -and -not $script:RemoteCiBlocked) {
        Write-Step "Final 10-minute synthetic soak test."
        $finalLog = Join-Path $RunDirectory "final-soak.log"
        Start-SyntheticDemo -Log $finalLog
        try {
            Invoke-K6Profile -Profile "soak" -Log $finalLog -ReportPath (Join-Path $RunDirectory "final-soak.json")
        }
        finally { Stop-SyntheticDemo }
    }

    if ($LaunchDemoAtEnd -and $successCycles -gt 0 -and -not $script:RemoteCiBlocked) {
        Write-Step ("Launching the synthetic prototype for presentation at http://localhost:" + $DemoPort + ".")
        Start-SyntheticDemo -Log (Join-Path $RunDirectory "presentation-demo.log")
        $script:KeepDemoRunning = $true
    }

    Write-Step "Finished $successCycles successful cycles. Stop reason: $stopReason."
    if (-not $SkipPush -and -not $SkipPullRequest -and $successCycles -gt 0) {
        Write-Step "The aggregation Draft PR is already synchronized after each successful cycle."
    }

    Write-Host ""
    Write-Host "MEDFLOW engineering loop summary" -ForegroundColor Green
    Write-Host ("Branch: " + $BranchName)
    Write-Host ("Worktree: " + $Worktree)
    Write-Host ("Successful cycles: " + $successCycles)
    Write-Host ("Stop reason: " + $stopReason)
    Write-Host ("Evidence/log directory: " + $RunDirectory)
    Write-Host "Production deployment and PHI use remain blocked pending institutional approval."
    if ($script:KeepDemoRunning) {
        Write-Host ("Synthetic presentation demo: http://localhost:" + $DemoPort)
        Write-Host ("Stop command: docker compose --project-name " + $script:ComposeProject + " -f deployment/compose.demo.yaml -f " + $script:ComposeOverride + " down")
    }
}
finally {
    if (-not $script:KeepDemoRunning) { Stop-SyntheticDemo }
    Stop-TestDatabase
    foreach ($name in $envNames) {
        [Environment]::SetEnvironmentVariable($name, $oldEnv[$name], "Process")
    }
}
