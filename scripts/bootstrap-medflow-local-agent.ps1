#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$RepositoryPath = (Join-Path $env:USERPROFILE "source\Med_flow")
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host ("[MEDFLOW-BOOTSTRAP] " + $Message) -ForegroundColor Cyan
}
function Write-Warn([string]$Message) {
    Write-Host ("[MEDFLOW-BOOTSTRAP][WARN] " + $Message) -ForegroundColor Yellow
}
function Refresh-Path {
    $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = (($userPath, $machinePath, $env:Path) -join ";")
}
function Require-Winget {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw "WinGet is missing. Install or update Microsoft App Installer from https://aka.ms/getwinget, then rerun this command."
    }
}
function Get-InstalledCommandPath([string]$CommandName) {
    $resolved = Get-Command $CommandName -ErrorAction SilentlyContinue
    if ($resolved) {
        if ($resolved.Source) { return $resolved.Source }
        return $resolved.Definition
    }

    # The official Grafana Labs MSI installs k6 under %ProgramFiles%\k6.
    # Some MSI/WinGet combinations register the package without refreshing PATH.
    if ($CommandName -eq "k6") {
        $candidates = @(
            (Join-Path $env:ProgramFiles "k6\k6.exe"),
            (Join-Path ${env:ProgramFiles(x86)} "k6\k6.exe")
        )
        foreach ($candidate in $candidates) {
            if (Test-Path -LiteralPath $candidate -PathType Leaf) {
                $directory = Split-Path -Parent $candidate
                if (($env:Path -split ";") -notcontains $directory) {
                    $env:Path = "$directory;$env:Path"
                }

                $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
                $userEntries = @($userPath -split ";" | Where-Object { $_ })
                if (-not ($userEntries | Where-Object { $_.TrimEnd("\") -ieq $directory.TrimEnd("\") })) {
                    $newUserPath = (@($userEntries) + $directory) -join ";"
                    [Environment]::SetEnvironmentVariable("Path", $newUserPath, "User")
                }
                return $candidate
            }
        }
    }

    return $null
}

function Install-WingetPackage([string]$PackageId, [string]$CommandName) {
    $installedCommand = Get-InstalledCommandPath -CommandName $CommandName
    if ($installedCommand) {
        Write-Step "$CommandName is already installed: $installedCommand"
        return
    }

    Write-Step "Installing $PackageId through WinGet."
    $arguments = @(
        "install", "--id", $PackageId, "--exact", "--source", "winget",
        "--silent", "--accept-source-agreements", "--accept-package-agreements"
    )
    $process = Start-Process -FilePath "winget" -ArgumentList $arguments -Wait -PassThru -NoNewWindow
    Refresh-Path

    $installedCommand = Get-InstalledCommandPath -CommandName $CommandName
    if ($installedCommand) {
        if ($process.ExitCode -ne 0) {
            Write-Warn "WinGet returned $($process.ExitCode) for $PackageId, but the executable was found and will be verified: $installedCommand"
        }
        return
    }

    if ($process.ExitCode -eq -1978335189) {
        throw "WinGet reports that no update applies to $PackageId (0x8A15002B), but '$CommandName' was not found. Check the MSI installation under %ProgramFiles%\k6 and rerun; no unverified installation will be accepted."
    }
    if ($process.ExitCode -ne 0) {
        throw "WinGet installation failed for $PackageId (exit $($process.ExitCode)). The executable '$CommandName' is not available; inspect the installer output before retrying."
    }

    throw "$PackageId returned success, but '$CommandName' is not available in PATH or its expected install location. Close PowerShell, reopen it and rerun the bootstrap command."
}
function Test-OllamaApi {
    try {
        $null = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 4
        return $true
    }
    catch { return $false }
}
function Start-OllamaIfNeeded {
    if (Test-OllamaApi) { return }

    $ollama = Get-Command ollama -ErrorAction Stop
    Write-Step "Starting the local Ollama inference server."
    Start-Process -FilePath $ollama.Source -ArgumentList @("serve") -WindowStyle Hidden
    for ($i = 0; $i -lt 45; $i++) {
        if (Test-OllamaApi) { return }
        Start-Sleep -Seconds 2
    }
    throw "Ollama did not start at http://127.0.0.1:11434. Open Ollama from the Start menu and rerun the bootstrap command."
}
function Install-GooseCli {
    $gooseBin = Join-Path $env:USERPROFILE ".local\bin"
    $gooseExe = Join-Path $gooseBin "goose.exe"
    if (-not (Test-Path $gooseExe)) {
        Write-Step "Installing the official Goose CLI for Windows."
        $temporaryDirectory = Join-Path $env:TEMP ("medflow-goose-install-" + [Guid]::NewGuid().ToString("N"))
        New-Item -ItemType Directory -Force -Path $temporaryDirectory | Out-Null
        $installer = Join-Path $temporaryDirectory "download_cli.ps1"
        try {
            Invoke-WebRequest -Uri "https://raw.githubusercontent.com/aaif-goose/goose/main/download_cli.ps1" -OutFile $installer
            $oldConfigure = $env:CONFIGURE
            $oldGooseBin = $env:GOOSE_BIN_DIR
            try {
                $env:CONFIGURE = "false"
                $env:GOOSE_BIN_DIR = $gooseBin
                Push-Location $temporaryDirectory
                & $installer
                if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
                    throw "Goose CLI installer returned exit code $LASTEXITCODE."
                }
            }
            finally {
                Pop-Location
                $env:CONFIGURE = $oldConfigure
                $env:GOOSE_BIN_DIR = $oldGooseBin
            }
        }
        finally {
            Remove-Item -LiteralPath $temporaryDirectory -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    if (-not (Test-Path $gooseExe)) { throw "Goose CLI was not found at $gooseExe after installation." }
    $currentUserPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if (($currentUserPath -split ";") -notcontains $gooseBin) {
        [Environment]::SetEnvironmentVariable("Path", (($currentUserPath.TrimEnd(";") + ";" + $gooseBin).Trim(";")), "User")
    }
    $env:Path = "$gooseBin;$env:Path"
}
function Select-LocalModel {
    $computer = Get-CimInstance Win32_ComputerSystem
    $ramGB = [math]::Floor($computer.TotalPhysicalMemory / 1GB)
    $volume = Get-Volume -DriveLetter C -ErrorAction Stop
    $freeGB = [math]::Floor($volume.SizeRemaining / 1GB)

    if ($ramGB -ge 64) {
        $model = "qwen3.6:35b-a3b-coding"
        $requiredFreeGB = 45
        $contextLength = 65536
        $profile = "standard-supervised"
        $why = "64 GB+ RAM: Qwen3.6 35B-A3B coding (about 23-24 GB download)."
    }
    elseif ($ramGB -ge 48) {
        $model = "qwen3.6:27b-coding"
        $requiredFreeGB = 38
        $contextLength = 32768
        $profile = "standard-supervised"
        $why = "48-63 GB RAM: Qwen3.6 27B coding (about 18-19 GB download)."
    }
    elseif ($ramGB -ge 24) {
        $model = "qwen3.5:9b"
        $requiredFreeGB = 25
        $contextLength = 16384
        $profile = "limited-supervised"
        $why = "24-47 GB RAM: Qwen3.5 9B (about 6.6-7.6 GB download); keep initial work to supervised pilot tasks."
    }
    elseif ($ramGB -ge 16) {
        $model = "qwen3.5:4b"
        $requiredFreeGB = 18
        $contextLength = 8192
        $profile = "evaluation-only"
        $why = "16-23 GB RAM: Qwen3.5 4B (about 3.3-4 GB download); evaluation only, not suitable as the sole implementation authority for the MEDFLOW integration loop."
    }
    elseif ($ramGB -ge 15) {
        $model = "qwen3.5:4b"
        $requiredFreeGB = 18
        $contextLength = 4096
        $profile = "evaluation-only"
        $why = "15 GB RAM reported: Qwen3.5 4B with a reduced 4K context; connectivity/tool-call evaluation only, not code modification."
    }
    else {
        throw "Detected $ramGB GB RAM. This bootstrap requires at least 15 GB RAM for the local evaluation setup. Install the tooling without a local model or use a machine with more memory."
    }

    if ($freeGB -lt $requiredFreeGB) {
        throw "C: has $freeGB GB free; the selected profile requires at least $requiredFreeGB GB free for model and engineering images. Free disk space and rerun."
    }

    $gpu = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name } | Where-Object { $_ })
    return [pscustomobject]@{
        RamGB = $ramGB
        FreeDiskGB = $freeGB
        Model = $model
        Profile = $profile
        ContextLength = $contextLength
        Reason = $why
        Gpu = ($gpu -join "; ")
    }
}

Write-Step "Starting the MEDFLOW local-agent bootstrap. No Codex CLI, paid API key or model subscription is required."
if ([Environment]::Is64BitOperatingSystem -eq $false) {
    throw "64-bit Windows is required."
}
Require-Winget

if ($PSVersionTable.PSVersion.Major -lt 7) {
    Write-Step "Installing PowerShell 7 and restarting this installer under pwsh."
    Install-WingetPackage -PackageId "Microsoft.PowerShell" -CommandName "pwsh"
    $pwsh = Get-Command pwsh -ErrorAction Stop
    if (-not $PSCommandPath -or -not (Test-Path $PSCommandPath)) {
        throw "PowerShell 7 is installed. Save this installer to disk and rerun it from pwsh."
    }
    & $pwsh.Source -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath -RepositoryPath $RepositoryPath
    exit $LASTEXITCODE
}

if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") {
    throw "The current Goose Windows CLI installer supports x86_64 Windows only. Detected: $env:PROCESSOR_ARCHITECTURE."
}

# Install the local engineering toolchain.
Install-WingetPackage -PackageId "Git.Git" -CommandName "git"
Install-WingetPackage -PackageId "GitHub.cli" -CommandName "gh"
Install-WingetPackage -PackageId "OpenJS.NodeJS.LTS" -CommandName "node"
Install-WingetPackage -PackageId "Docker.DockerDesktop" -CommandName "docker"
Install-WingetPackage -PackageId "GrafanaLabs.k6" -CommandName "k6"
$k6Executable = Get-InstalledCommandPath -CommandName "k6"
if (-not $k6Executable -or -not (Test-Path -LiteralPath $k6Executable -PathType Leaf)) {
    throw "k6 is not available after installation. Expected k6.exe under %ProgramFiles%\\k6 or on PATH."
}
$k6VersionOutput = & $k6Executable version 2>&1
$k6VersionExit = $LASTEXITCODE
if ($k6VersionExit -ne 0 -or (($k6VersionOutput -join " ") -notmatch "k6")) {
    throw "k6 executable was found at $k6Executable but 'k6 version' failed (exit $k6VersionExit): $($k6VersionOutput -join ' ')"
}
Write-Step ("Verified k6: " + ($k6VersionOutput -join " "))

# Select model size/context from actual system RAM and check disk space before downloading.
$hardware = Select-LocalModel
Write-Step ("Hardware: RAM " + $hardware.RamGB + " GB; C: free " + $hardware.FreeDiskGB + " GB; GPU: " + $hardware.Gpu)
Write-Step $hardware.Reason
Write-Step ("Ollama context window: " + $hardware.ContextLength + " tokens; larger contexts consume additional RAM/VRAM.")
$ollamaWasRunning = Test-OllamaApi
$env:OLLAMA_CONTEXT_LENGTH = [string]$hardware.ContextLength
[Environment]::SetEnvironmentVariable("OLLAMA_CONTEXT_LENGTH", [string]$hardware.ContextLength, "User")
if ($ollamaWasRunning) {
    Write-Warn "Ollama was already running before the bootstrap. Its current server process cannot inherit the new context length."
    Write-Warn "Quit Ollama completely from its system-tray menu, then rerun this same bootstrap command."
    throw "Bootstrap paused: Ollama must restart with OLLAMA_CONTEXT_LENGTH=$($hardware.ContextLength) before the local agent can be marked ready."
}

# Ollama is installed from its official Windows PowerShell installer.
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    Write-Step "Installing Ollama from its official Windows installer."
    Invoke-Expression (Invoke-RestMethod -Uri "https://ollama.com/install.ps1")
    Refresh-Path
}
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    throw "Ollama installation completed but its CLI is not available. Reopen PowerShell and rerun the bootstrap command."
}
Start-OllamaIfNeeded

# Install Goose CLI without invoking its interactive configuration wizard.
Install-GooseCli
if (-not (Get-Command goose -ErrorAction SilentlyContinue)) {
    throw "Goose CLI is installed but is not on PATH. Close and reopen PowerShell, then rerun the bootstrap command."
}

# Persist local-only provider settings. Approval mode is mandatory for supervised operation.
$modelContextLength = [string]$hardware.ContextLength
$gooseMaxTokens = if ($hardware.Profile -eq "evaluation-only") { "128" } else { "4096" }
$userSettings = @{
    GOOSE_PROVIDER = "ollama"
    GOOSE_MODEL = $hardware.Model
    OLLAMA_HOST = "http://127.0.0.1:11434"
    OLLAMA_CONTEXT_LENGTH = $modelContextLength
    GOOSE_CONTEXT_LIMIT = $modelContextLength
    GOOSE_INPUT_LIMIT = $modelContextLength
    GOOSE_MAX_TOKENS = $gooseMaxTokens
    GOOSE_DISABLE_SESSION_NAMING = "true"
    GOOSE_MODE = "approve"
    GOOSE_SHELL = "pwsh"
    MEDFLOW_LOCAL_MODEL = $hardware.Model
    MEDFLOW_AGENT_PROFILE = $hardware.Profile
}
foreach ($entry in $userSettings.GetEnumerator()) {
    [Environment]::SetEnvironmentVariable($entry.Key, [string]$entry.Value, "User")
    Set-Item -Path ("Env:" + $entry.Key) -Value ([string]$entry.Value)
}

# Enable shell/tool access only on profiles that are allowed to perform supervised engineering.
# The 4B evaluation-only profile disables Developer tools to reduce prompt overhead and attack surface.
$developerExtensionEnabled = if ($hardware.Profile -eq "evaluation-only") { "false" } else { "true" }
$gooseConfigDirectory = Join-Path $env:APPDATA "Block\goose\config"
New-Item -ItemType Directory -Force -Path $gooseConfigDirectory | Out-Null
$gooseConfigPath = Join-Path $gooseConfigDirectory "config.yaml"
@"
GOOSE_MODE: approve
extensions:
  developer:
    bundled: true
    enabled: $developerExtensionEnabled
    name: developer
    timeout: 300
    type: builtin
"@ | Set-Content -LiteralPath $gooseConfigPath -Encoding utf8

# Download the selected local model.
Write-Step ("Downloading local model " + $hardware.Model + ". This is the largest download in this setup.")
& ollama pull $hardware.Model
if ($LASTEXITCODE -ne 0) { throw "ollama pull failed for $($hardware.Model)." }

# Authenticate GitHub CLI interactively only when no active session exists.
& gh auth status --active *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Step "GitHub authentication is required once. Complete the browser-based gh login flow."
    & gh auth login --hostname github.com --git-protocol https --web
    if ($LASTEXITCODE -ne 0) { throw "GitHub CLI authentication did not complete." }
}
$repoName = (& gh repo view angelitous/Med_flow --json nameWithOwner --jq ".nameWithOwner" 2>&1)
if ($LASTEXITCODE -ne 0 -or $repoName.Trim() -ne "angelitous/Med_flow") {
    throw "The authenticated GitHub account cannot access angelitous/Med_flow, or gh repo view failed: $repoName"
}

# Clone into a predictable path, without touching any other existing checkout.
$repositoryDirectory = Split-Path -Parent $RepositoryPath
if (-not (Test-Path $repositoryDirectory)) {
    New-Item -ItemType Directory -Force -Path $repositoryDirectory | Out-Null
}
if (-not (Test-Path (Join-Path $RepositoryPath ".git"))) {
    if (Test-Path $RepositoryPath) {
        throw "The target path exists but is not a Git repository: $RepositoryPath. Choose another -RepositoryPath or move the unrelated folder yourself."
    }
    Write-Step "Cloning angelitous/Med_flow into $RepositoryPath."
    & gh repo clone angelitous/Med_flow $RepositoryPath
    if ($LASTEXITCODE -ne 0) { throw "GitHub repository clone failed." }
}

Push-Location $RepositoryPath
try {
    $origin = (& git remote get-url origin 2>&1)
    if ($LASTEXITCODE -ne 0 -or $origin -notmatch "github\.com[:/]angelitous/Med_flow(?:\.git)?$") {
        throw "Unexpected Git origin at $RepositoryPath : $origin"
    }
    $status = (& git status --porcelain --untracked-files=all)
    if ($status) {
        throw "The MEDFLOW checkout at $RepositoryPath has local changes. The bootstrap will not overwrite them. Commit/stash them or choose a separate -RepositoryPath."
    }

    Write-Step "Fetching the controller branch and preparing the local checkout."
    & git fetch origin
    if ($LASTEXITCODE -ne 0) { throw "git fetch failed." }
    $controllerBranch = "feat/local-engineering-loop-controller-20261222"
    & git show-ref --verify --quiet ("refs/heads/" + $controllerBranch)
    if ($LASTEXITCODE -eq 0) {
        & git switch $controllerBranch
        if ($LASTEXITCODE -ne 0) { throw "Could not switch to $controllerBranch." }
        & git pull --ff-only origin $controllerBranch
        if ($LASTEXITCODE -ne 0) { throw "Could not fast-forward $controllerBranch." }
    }
    else {
        & git switch --track ("origin/" + $controllerBranch)
        if ($LASTEXITCODE -ne 0) { throw "Could not create local tracking branch $controllerBranch." }
    }

    $login = (& gh api user --jq ".login" 2>&1).Trim()
    $userId = (& gh api user --jq ".id" 2>&1).Trim()
    if ($LASTEXITCODE -ne 0 -or -not $login -or -not $userId) {
        throw "Could not read the authenticated GitHub account for local commit attribution."
    }
    if (-not (& git config user.name)) {
        & git config user.name $login
        if ($LASTEXITCODE -ne 0) { throw "Could not set repository-local git user.name." }
    }
    if (-not (& git config user.email)) {
        & git config user.email ($userId + "+" + $login + "@users.noreply.github.com")
        if ($LASTEXITCODE -ne 0) { throw "Could not set repository-local git user.email." }
    }
}
finally {
    Pop-Location
}

# Start Docker Desktop, then wait for the local daemon. Docker may require a first-run WSL update or Windows restart.
$dockerReady = $false
& docker info *> $null
if ($LASTEXITCODE -eq 0) {
    $dockerReady = $true
}
else {
    $dockerExecutables = @(
        (Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\DockerDesktop\Docker Desktop.exe")
    )
    $dockerExecutable = $dockerExecutables | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($dockerExecutable) {
        Write-Step "Starting Docker Desktop. Complete any first-run prompt that appears."
        Start-Process -FilePath $dockerExecutable
    }

    for ($i = 0; $i -lt 90; $i++) {
        & docker info *> $null
        if ($LASTEXITCODE -eq 0) { $dockerReady = $true; break }
        Start-Sleep -Seconds 4
    }
}
if (-not $dockerReady) {
    Write-Warn "Docker Desktop is installed but its engine is not ready. A Windows restart or WSL 2 update may be required."
    Write-Warn "Restart Windows, open Docker Desktop, wait until it reports that the engine is running, then rerun this same bootstrap command."
    throw "Docker engine not ready; no MEDFLOW engineering loop was started."
}

Write-Step "Pulling the disposable PostgreSQL 17 test image."
& docker pull postgres:17-alpine
if ($LASTEXITCODE -ne 0) { throw "Could not download postgres:17-alpine." }

# Verify the local model responds before handing it to the controller.
$env:GOOSE_PROVIDER = "ollama"
$env:GOOSE_MODEL = $hardware.Model
$env:OLLAMA_HOST = "http://127.0.0.1:11434"
$env:OLLAMA_CONTEXT_LENGTH = $modelContextLength
$env:GOOSE_CONTEXT_LIMIT = $modelContextLength
$env:GOOSE_INPUT_LIMIT = $modelContextLength
$env:GOOSE_MAX_TOKENS = $gooseMaxTokens
$env:GOOSE_DISABLE_SESSION_NAMING = "true"
$env:GOOSE_MODE = "approve"
$env:GOOSE_SHELL = "pwsh"

Write-Step ("Goose context limits: " + $env:GOOSE_CONTEXT_LIMIT + " (model and input); max output tokens: " + $env:GOOSE_MAX_TOKENS)
if ($hardware.Profile -eq "evaluation-only") {
    Write-Warn "Developer tools are disabled for the 4B evaluation-only profile; this smoke test checks inference only."
}
Write-Step "Running a local inference smoke test through Goose; no repository edits are allowed."
$smokeOutput = & goose run --no-session --output-format json -t "This is a connectivity check only. Do not use tools, do not inspect files, do not execute commands and do not modify anything. Respond with exactly: MEDFLOW-LOCAL-AGENT-READY." 2>&1
$smokeExit = $LASTEXITCODE
$smokeOutput | ForEach-Object { Write-Host $_ }
if ($smokeExit -ne 0) {
    throw "Goose could not complete the local-model smoke test. Check Ollama, the selected model and Goose provider settings."
}
if (($smokeOutput -join [Environment]::NewLine) -notmatch "MEDFLOW-LOCAL-AGENT-READY") {
    throw "Goose returned an unexpected response. The local agent is not marked ready."
}

Write-Host ""
Write-Host "MEDFLOW local-agent bootstrap completed." -ForegroundColor Green
Write-Host ("Repository: " + $RepositoryPath)
Write-Host ("Local model: " + $hardware.Model)
Write-Host ("Agent profile: " + $hardware.Profile)
Write-Host ("Goose permissions: approve (manual approval required)")
Write-Host "The agent has no GitHub CLI credential store or usable origin remote while it runs."
Write-Host "No PR was merged and no production system was contacted."
Write-Host ""
Write-Host "NEXT: open a NEW PowerShell 7 window." -ForegroundColor Cyan
Write-Host ("Set-Location '" + $RepositoryPath + "'")
if ($hardware.Profile -eq "evaluation-only") {
    Write-Warn "The detected 4B model is for local connectivity/tool-call evaluation only. The engineering controller will refuse code-modification tasks on this profile."
}
elseif ($hardware.Profile -eq "limited-supervised") {
    Write-Host ".\scripts\medflow-engineering-loop.ps1 -MaxCycles 1 -SkipPush" -ForegroundColor Cyan
    Write-Warn "The 9B model is a limited supervised pilot. It is restricted to one local-only cycle at a time; review the entire diff and logs before any manual publication. Do not use -UntilBlocked."
}
else {
    Write-Host ".\scripts\medflow-engineering-loop.ps1 -MaxCycles 1 -WatchCI" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Only after reviewing the first supervised cycle, consider:"
    Write-Host ".\scripts\medflow-engineering-loop.ps1 -UntilBlocked -RunSoakAtEnd -WatchCI -LaunchDemoAtEnd"
}
