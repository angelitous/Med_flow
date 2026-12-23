# MEDFLOW local engineering loop and supervised local agent

## Purpose

The Windows controller runs one bounded implementation or integration unit per cycle in a separate Git worktree. It uses a local Goose CLI + Ollama model as the coding agent, GitHub CLI for host-controlled repository operations, disposable PostgreSQL 17 for integration tests, Docker Compose for the synthetic demo, and k6 for read-only load/stress tests.

The agent does not receive the host's GitHub CLI credential store or usable Git remote credentials in its process environment. The controller, not the agent, owns fetch, commit, push and Draft PR updates. This is defense-in-depth, not an OS sandbox: Goose still runs as the current Windows user, and an approved shell command can access anything that user can access. Keep manual approval enabled and reject unclear or out-of-worktree actions.

## One-command installation

Open a new PowerShell window and paste this entire command:

~~~powershell
$ErrorActionPreference = 'Stop'
$bootstrapUrl = 'https://raw.githubusercontent.com/angelitous/Med_flow/feat/local-engineering-loop-controller-20261222/scripts/bootstrap-medflow-local-agent.ps1'
$bootstrapPath = Join-Path $env:TEMP 'bootstrap-medflow-local-agent.ps1'
Invoke-WebRequest -Uri $bootstrapUrl -OutFile $bootstrapPath
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $bootstrapPath
~~~

The bootstrap script installs or verifies:

- PowerShell 7, Git, GitHub CLI, Node.js LTS/npm, Docker Desktop and k6.
- Ollama for local inference.
- Goose CLI for Windows.
- A Qwen model selected using detected system RAM and free disk space.
- The angelitous/Med_flow repository in %USERPROFILE%\source\Med_flow, without overwriting an unrelated or dirty checkout.
- The controller branch, local Git commit identity, disposable PostgreSQL 17 image and local Goose configuration.

The model tiers currently selected by the bootstrapper are:

| Detected system RAM | Model | Approximate download | Ollama context | Profile |
|---|---|---:|---:|---|
| 64 GB or more | qwen3.6:35b-a3b-coding | 23–24 GB | 65,536 tokens | supervised |
| 48–63 GB | qwen3.6:27b-coding | 18–19 GB | 32,768 tokens | supervised |
| 24–47 GB | qwen3.5:9b | 6.6–7.6 GB | 16,384 tokens | limited supervised pilot |
| 16–23 GB | qwen3.5:4b | 3.3–4.0 GB | 8,192 tokens | evaluation only |
| 15 GB reported | qwen3.5:4b | 3.3–4.0 GB | 4,096 tokens | evaluation/connectivity only |
| Under 15 GB | none | — | bootstrap stops |

These are memory/disk heuristics, not guarantees of usable speed or reliable tool calling. GPU VRAM, memory bandwidth, CPU and context length affect performance. On the 4B evaluation-only tier, the bootstrap aligns `GOOSE_CONTEXT_LIMIT` and `GOOSE_INPUT_LIMIT` with Ollama's `OLLAMA_CONTEXT_LENGTH`, caps generated output at 128 tokens for the connectivity check, disables session naming, and disables the Developer extension to reduce prompt overhead. These settings make the bootstrap smoke test smaller; they do not make the model suitable for engineering. The controller refuses all code-modification tasks on the 4B evaluation-only tier. The 9B tier is limited to one local-only cycle at a time with no automatic push; the 27B/35B tiers are allowed the supervised engineering controller, but every tool action and resulting diff still requires human review.

## One-time interactive requirements

A single command cannot bypass Windows security prompts or user consent. The bootstrapper may require:

- A UAC prompt or package installer dialog for Windows components.
- GitHub browser/device login through gh auth login if no valid session exists.
- Starting Docker Desktop and accepting its first-run terms.
- A Windows restart or WSL 2 update if Docker reports that its engine is unavailable.

If it stops because Docker/WSL is not ready, complete the Windows prompt/restart, open Docker Desktop, wait until its engine is running, and rerun the same bootstrap command. The script intentionally stops rather than pretending Docker is ready.

The bootstrapper runs a local Goose/Ollama inference smoke test with no tools and no repository edits. It does not automatically start the long engineering loop. If Ollama is already serving when the bootstrap begins, the installer persists the selected context length and stops; quit Ollama completely from its system tray and rerun the same command so the server starts with that setting. It will not report the agent ready against a server process that may still be using the old context.

## First supervised run

After the installer reports completion, open a new PowerShell 7 window and change into the repository folder. The bootstrapper prints the permitted next command for the detected model tier:

- 27B/35B: run one supervised cycle with -MaxCycles 1 -WatchCI.
- 9B: run one local-only cycle with -MaxCycles 1 -SkipPush. Review its files/logs manually; do not push automatically.
- 4B: no code-modification cycle is enabled; the bootstrapper only runs the local inference/tool-connectivity check.

Review the requested Goose tool actions one by one. Do not switch Goose to autonomous mode. The first eligible cycle should reconcile the currently open PR graph and backlog. Inspect the resulting diff, test logs and CI checks before allowing a second cycle.

Only with the 27B/35B supervised tier, and only after the first cycle passes human review, may you use:

~~~powershell
.\scripts\medflow-engineering-loop.ps1 -UntilBlocked -RunSoakAtEnd -WatchCI -LaunchDemoAtEnd
~~~

To resume an existing aggregation worktree after a stop:

~~~powershell
.\scripts\medflow-engineering-loop.ps1 -Resume -UntilBlocked -RunSoakAtEnd -WatchCI
~~~

The controller commits/pushes only successful cycles to automation/medflow-institutional-prototype and creates/updates one Draft PR. It never merges main, closes source PRs or deploys to a hospital. If verification fails after the configured repair attempts, it stops and preserves the worktree/logs.

## Per-cycle verification gate

Each successful engineering cycle performs:

1. Refresh GitHub PR graph and exact source SHAs through the host controller.
2. Ask Goose/Ollama to perform exactly one bounded task.
3. Recreate a disposable PostgreSQL 17 test database.
4. Install dependencies from the lockfile.
5. Bootstrap least-privilege test roles and apply checksum-verified migrations.
6. Run the complete npm test suite and npm run simulation:core.
7. Run git diff --check.
8. Build/start the synthetic demo in Docker Compose and verify its health endpoint.
9. Run k6 smoke, load, stress and saturation profiles.
10. Collect logs, k6 JSON summaries and container resource statistics.
11. Commit/push the aggregation branch and update the Draft PR only after all local gates pass.
12. Require GitHub checks to complete successfully before the next cycle when an aggregation Draft PR exists.

When publishing is enabled, `-WatchCI` is mandatory. The controller waits for the aggregation Draft PR checks after each publication and repeats that check before resuming or starting another cycle. A failed, pending, missing or inconclusive remote check is a hard stop: the controller does not invoke Goose again, run the final soak test, or leave the presentation demo running. Inspect the recorded CI output and resolve the cause before restarting. Local-only runs also check an existing aggregation PR before invoking Goose.

A failing test is a blocker. The controller asks Goose to diagnose/repair within a bounded retry budget. It must not delete tests, relax thresholds, fake evidence or convert failures into warnings. If the root cause remains unresolved, stop without promoting that cycle.

## Load/stress profiles and interpretation

The k6 harness is security/k6/medflow-synthetic-load.js and sends read-only GET requests to the synthetic demo:

- smoke: 2 virtual users for 15 seconds.
- load: ramp 2 → 10 → 25 virtual users.
- stress: ramp 5 → 25 → 50 → 75 virtual users.
- saturation: ramp 5 → 50 → 100 → 150 → 200 virtual users.
- soak: 20 virtual users for 10 minutes; only with -RunSoakAtEnd.

The current thresholds are provisional local engineering regression gates. They are not hospital SLOs or capacity claims. The k6 harness does not authenticate against the persisted Core API and does not test a hospital IdP. Core HTTP load testing remains blocked until an institution provides an approved non-production IdP, synthetic identities/grants, test endpoints, network access and explicit authorization.

## Security and deployment boundaries

- The local model runs on Ollama at loopback; no hosted inference service or paid model API is configured.
- Goose uses GOOSE_MODE=approve; every Developer tool action requires manual approval. Do not approve opaque, destructive, credential-related or out-of-worktree commands.
- The agent process receives an empty GitHub CLI config directory, blank known GitHub/API token environment variables and Git overrides that disable the original remote and credential helper. The host controller restores its own environment after the agent exits.
- These controls do not sandbox the process at the operating-system level. Goose runs as the current Windows user and can theoretically read/modify files that user can access if the operator approves a tool action. Do not use this setup on a workstation containing secrets you cannot risk exposing to an agent, and never approve commands that inspect credential stores, browser data, SSH keys, cloud profiles or unrelated directories.
- No PHI, real patient records/media, secrets, live hospital identity, production HIS/EHR write-back, autonomous clinical decisions or physical actuators.
- The default demo uses synthetic/volatile data and a loopback-only port.
- A successful engineering loop is not clinical validation, legal/privacy approval, security certification, medical-device conformity, institutional acceptance or production readiness.

Before any hospital pilot, the institution must independently approve identity/authorization, KMS/HSM, privacy/legal terms, PHI processing, retention, backup/restore/disaster recovery, interoperability, clinical workflows, human factors, operational support and commissioning.

## Evidence interpretation

- Tests prove only the code paths they execute.
- PostgreSQL tests prove only the disposable scenarios exercised.
- k6 measurements describe the synthetic demo on the developer's hardware.
- Simulation results describe the specified hypothetical model, not measured hospital performance.
- Container health proves process readiness only.
- No single result establishes institutional or clinical readiness.
