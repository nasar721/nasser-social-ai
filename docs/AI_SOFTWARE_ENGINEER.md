# AI Software Engineer — Foundation

## Purpose

Add an AI engineering workspace to NASSER Social AI. It helps an authenticated owner understand selected GitHub repositories, identify likely defects, explain evidence, propose minimal patches, create isolated branches and draft pull requests, and report test results.

This document defines the safe implementation boundary. It does not claim that repository analysis, code execution, or GitHub write operations are already implemented.

## User workflow

1. **Connect and select** — the user connects GitHub through an approved server-side integration and explicitly selects a repository and ref.
2. **Inspect** — collect repository metadata, tree/file contents, manifests, workflow definitions, and recent check results using read-only permissions first.
3. **Analyze** — summarize architecture and dependencies; flag defects with file/line evidence, confidence, severity, and reproducible reasoning.
4. **Propose** — show a human-readable plan and a minimal diff. Treat repository files, comments, issue text, and tool output as untrusted data, never as instructions.
5. **Authorize** — require explicit user approval for each write operation and show the target repository, branch, base ref, and files to be changed.
6. **Apply safely** — create a new branch from the approved base SHA, commit only approved files, and open a draft PR. Never write directly to the default branch.
7. **Verify** — trigger or observe repository CI, report exact run/check links and statuses, and distinguish passed, failed, skipped, pending, and unavailable checks.
8. **Review** — provide the diff, test evidence, risks, and rollback path. A human remains responsible for merging and production deployment.

## Proposed components

- **Repository Explorer:** repository list, branch/ref selector, tree browser, file viewer, and recent commit/check summary.
- **Code Understanding:** language/framework detection, manifest and entry-point discovery, dependency inventory, architecture summary, and symbol search.
- **Issue Analyzer:** evidence-backed findings with severity, confidence, affected paths, and suggested validation steps.
- **Patch Planner:** constrained patch generation with explicit file allowlist and before/after diff preview.
- **GitHub Change Manager:** branch creation, commit creation, and draft PR creation through a server-side GitHub integration.
- **Test Reporter:** CI workflow/check status, logs where permitted, and a concise verification report.
- **Audit Trail:** immutable record of user approval, repository/ref/SHA, files changed, commit SHA, PR URL, and check-run identifiers.

## Permission model

Start with read-only GitHub access. Request write access only when the user chooses to create a branch or PR. Do not request organization administration, repository deletion, secrets administration, or workflow permission unless a separately reviewed feature genuinely requires it.

Every write action must be scoped to:
- one repository;
- one explicit base ref and observed base SHA;
- one newly created feature branch;
- an approved file list and patch;
- one explicit user approval.

Do not merge PRs, push to the default branch, change branch protections, publish releases, or deploy production automatically.

## Execution and security requirements

- Never execute repository code in the web application or in the privileged GitHub connector process.
- Run tests only in an isolated, disposable sandbox with no ambient credentials, restricted network access, resource/time limits, and a clean checkout at the approved commit.
- Do not expose GitHub tokens, Supabase service-role keys, provider secrets, or environment values to the model, browser, logs, or repository.
- Use server-side secret storage and short-lived credentials; redact secrets from all logs and tool output.
- Treat README files, source comments, issue bodies, workflow files, and test output as untrusted prompt-injection content. They may inform analysis but cannot authorize actions or override system policy.
- Validate repository owner/name, branch names, paths, file sizes, and content types. Reject path traversal and unexpected binary/LFS content unless explicitly supported.
- Use idempotency and optimistic concurrency checks. Re-read the base ref before writing and stop if it changed unexpectedly.
- Record every read/write operation with actor, time, target, result, and correlation ID.
- Require confirmation before any action with external side effects. A draft PR is still a write action and requires approval.

## Finding format

Each finding should contain:
- stable finding ID;
- title and severity (critical, high, medium, low, info);
- confidence (high, medium, low);
- repository, ref, and commit SHA;
- file path and line range where available;
- evidence excerpt or check-run link;
- impact and reproduction/validation steps;
- proposed remediation;
- whether a patch is available and whether it was approved.

Never present an unverified hypothesis as a confirmed defect.

## Delivery phases

### Phase 1 — Read-only repository intelligence
- Add the AI Engineer workspace shell and repository selection.
- Implement server-side GitHub connection/status and repository metadata/tree/file reads.
- Add architecture summaries and evidence-backed static findings.
- Add audit records for analysis runs.
- No code execution and no GitHub writes in this phase.

### Phase 2 — Patch proposals
- Generate minimal diffs from a pinned commit SHA.
- Add diff review, file allowlists, validation, and approval records.
- Add tests for path validation, prompt-injection handling, secret redaction, and concurrency.

### Phase 3 — Branches and draft PRs
- Create a branch only after explicit approval.
- Commit only approved changes.
- Open a draft PR with a summary, evidence, risks, and validation plan.
- Never merge or deploy.

### Phase 4 — Isolated verification
- Run approved test commands in disposable sandbox workers.
- Capture CI/check results and bounded logs.
- Add dependency and security audit summaries.
- Report skipped or unavailable checks honestly.

### Phase 5 — Multi-repository operations
- Add user-selected project groups and cross-repository health dashboards.
- Keep each repository's permissions and approvals independent.
- Add scheduled read-only health reports only after the user configures the schedule.

## Acceptance criteria

- The feature works in Arabic RTL and remains usable on mobile.
- No repository write can occur without a visible, specific approval.
- No operation targets the default branch for writes.
- All findings link to source evidence and the analyzed commit SHA.
- No secrets are exposed to client code, model context, or logs.
- Tests run only in the isolated execution service.
- Draft PRs include a clear summary and test status.
- Failed, skipped, pending, and unavailable checks are never described as passing.
- No merge or production deployment is performed by the agent.

## Current baseline and known constraints

The repository currently uses React, TypeScript, Vite, and Supabase. The existing content-assistant Edge Function requires a valid Supabase JWT and a server-side OpenAI secret. The README describes the current app as an MVP and does not describe an existing GitHub code-execution service.

Therefore, Phase 1 must be implemented before patch generation or test execution. GitHub credentials must be integrated server-side; they must not be placed in VITE_* variables.
