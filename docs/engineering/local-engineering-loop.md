# MEDFLOW local engineering loop and prototype hardening

## Purpose

This controller lets the developer run one PowerShell command from a Windows clone of MEDFLOW. It uses GitHub CLI for repository/PR state, Codex CLI for one bounded implementation/integration cycle at a time, a disposable PostgreSQL 17 service for migration/integration tests, and Docker Compose for the synthetic hospital demo.

It creates a separate Git worktree under LOCALAPPDATA so it does not modify the user's active checkout. Successful cycles are committed locally, pushed only to a dedicated aggregation branch, and published as one Draft PR. It never pushes to or merges main.

## Required local tools

- Windows PowerShell 7+ (install with winget install --id Microsoft.PowerShell --source winget)
- Git
- GitHub CLI (gh), authenticated to angelitous/Med_flow
- OpenAI Codex CLI, signed in and able to run codex exec
- Node.js 22+ and npm
- Docker Desktop with Linux containers and Compose v2
- Grafana k6 CLI

Install Codex CLI on Windows from its official installer:
powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"

Or install using npm:
npm install -g @openai/codex

Install k6:
winget install k6 --source winget

Install GitHub CLI if needed:
winget install --id GitHub.cli --source winget

Then sign in once:
gh auth login
codex

The first Codex launch must complete the ChatGPT sign-in flow. The controller checks gh auth status and codex login status before modifying anything. Configure your Git commit identity once if it is not already set:

git config --global user.name "Your Name"
git config --global user.email "Your GitHub-verified or noreply email"

The email is used only for local commit attribution; do not paste credentials, tokens or API keys into the repository. After installing any tool, open a new PowerShell window so PATH changes are loaded.

## One-command launch

First, update the controller branch in your clean local clone:

git fetch origin
git switch --track origin/feat/local-engineering-loop-controller-20261222

If you already have this local branch, use \`git switch feat/local-engineering-loop-controller-20261222\` and \`git pull --ff-only\` instead. Keep the source checkout clean; the controller creates its own worktree for integration.

From the root of that branch:

Set-ExecutionPolicy -Scope Process Bypass -Force
.\scripts\medflow-engineering-loop.ps1 -UntilBlocked -RunSoakAtEnd -WatchCI -LaunchDemoAtEnd

The script creates/uses a separate worktree from current main and seeds it with the versioned controller prompt/backlog/testing assets. It refreshes the remote PR graph every cycle, runs one bounded Codex task, tests, repairs failures up to three times, commits each successful cycle, pushes the aggregation branch and creates/updates one Draft PR after each cycle. With -WatchCI it also waits for the Draft PR's GitHub checks. The next cycle receives any failed remote checks and must repair them before adding another feature.

To resume an existing worktree after a stop:
.\scripts\medflow-engineering-loop.ps1 -Resume -UntilBlocked -RunSoakAtEnd -WatchCI

Use -SkipPush for a local-only run. Use -SkipPullRequest to push the branch without creating/updating a PR. Do not delete the worktree to recover a failed cycle; inspect its report and resume after resolving the blocker. -UntilBlocked keeps the terminal loop running until the backlog is complete, all remaining work is blocked for external/human approval, no safe work remains, or a persistent error exhausts the repair budget. Ctrl+C stops the loop; the controller runs its cleanup block.

## Per-cycle verification gate

Every successful engineering cycle performs:

1. Reset disposable PostgreSQL 17 database.
2. Reinstall dependencies with npm ci from the lockfile.
3. Create least-privilege test roles.
4. Apply every checksum-verified SQL migration in order.
5. Run npm test, including PostgreSQL RLS/transaction tests.
6. Run npm run simulation:core.
7. Run git diff --check.
8. Build and start the isolated synthetic demo with Docker Compose.
9. Verify the demo health endpoint.
10. Run k6 smoke, load, stress and saturation profiles.
11. Shut down only the containers created by this controller.
12. Commit the cycle only if all gates pass.

Any persistent error stops promotion. The controller asks Codex to inspect logs, identify root cause, add regression coverage and repair the implementation. It does not allow the agent to remove tests or weaken thresholds simply to make a run pass. After the configured repair attempts fail, it leaves the worktree and logs intact and stops without pushing the failed cycle.

## Load and stress profiles

The k6 script is security/k6/medflow-synthetic-load.js.

- smoke: two virtual users for 15 seconds.
- load: ramp 2 → 10 → 25 virtual users, then ramp down.
- stress: ramp 5 → 25 → 50 → 75 virtual users, then ramp down.
- saturation: ramp 5 → 50 → 100 → 150 → 200 virtual users, then ramp down.
- soak: 20 virtual users for 10 minutes; run only when -RunSoakAtEnd is selected.

The test sends read-only GET requests to the synthetic demo. It does not test the authenticated persisted Core API or an institutional IdP. Its measurements are local engineering regression signals only.

Provisional pass/fail thresholds:
- smoke/load/stress HTTP failure rate below 2%.
- saturation HTTP failure rate below 5%, to permit observation near the local demo's saturation point.
- load/stress p95 below 2 seconds and p99 below 5 seconds.
- saturation p95 below 5 seconds and p99 below 10 seconds.
- at least 98% functional response checks pass.

These thresholds are initial development gates, not published hospital SLOs. They must be recalibrated using the target hospital's hardware, workload, network, service levels and agreed acceptance protocol. The controller stores k6 summaries and logs under %LOCALAPPDATA%\MEDFLOW\loop-runs.

## Safety and deployment boundary

The only service automatically started by the controller is the synthetic demo. It uses fictional data, volatile memory, a loopback-only port and an isolated Docker network. The controller never starts the institutional profile, configures a hospital IdP, imports patient information, enables external HIS/EHR write-back, or deploys to a hospital host.

The persisted Core is tested through disposable PostgreSQL integration tests. Live institution-level HTTP stress testing remains blocked until an institution supplies an approved non-production IdP, test identities, role grants, synthetic interface endpoints, network access and explicit test authorization.

A successful local loop does not establish clinical validation, legal/privacy compliance, cybersecurity certification, medical-device conformity, institutional acceptance or production readiness.

Before a hospital pilot, the institution must independently approve identity/authorization, KMS/HSM, PHI processing, privacy/legal terms, data retention, backup/restore/DR, interoperability, clinical workflows, safety/human-factors validation, operational support and commissioning.

## Evidence interpretation

- npm tests prove only the code paths asserted by those tests.
- PostgreSQL tests prove only the disposable PostgreSQL scenarios exercised.
- k6 results describe the synthetic demo on the developer's hardware.
- simulation/core results describe hypothetical model behavior, not measured Mexican hospital performance.
- container health proves only process readiness.
- no individual result establishes institutional readiness by itself.


When the controller exits with -LaunchDemoAtEnd, the synthetic demonstration remains available at http://localhost:<DemoPort> (default 4173). Set another free loopback port with -DemoPort 4174 when needed. The terminal prints the exact Docker Compose down command and override file needed to stop it. Stop the presentation container before resuming another stress-test loop because it owns the local demo port.

The optional -WatchCI flag waits for GitHub Actions on the aggregate Draft PR. If checks fail, the remote check output is retained in the run directory and is included in the aggregate PR snapshot for the next repair cycle. The controller does not merge the PR.
