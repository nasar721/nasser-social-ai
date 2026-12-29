# NASSER AI — Intelligence platform roadmap

This roadmap extends the existing NASSER Social AI application and its private Telegram bot. Work is delivered in isolated feature branches and pull requests; `main` remains the production source of truth.

## Existing foundation verified

- Private Telegram bot with an allowlisted user set, webhook secret validation, OpenAI responses, and GitHub read-only commands.
- Telegram `/panel`, GitHub pull-request review and security-audit helpers, content-draft generation, GitHub Actions failure alerts, and a daily repository report.
- Existing authenticated `content-assistant` Edge Function.
- Existing browser-local, per-user draft/post storage in the React application.
- Existing reports and Meta insights panels, plus user-owned `analysis_reports` table with RLS.
- Supabase tables already use owner-scoped row-level security in the initial schema.

## Workstreams

### 1. Project monitoring and alerts
- Scheduled public availability checks for the web application and Supabase Auth health endpoint.
- Telegram outage notification using the existing repository secrets.
- Extend later with workflow health, edge-function probes, stale scheduled jobs, and alert recovery/cooldown after a durable deduplication store is selected.
- No automatic remediation, deployment, or account changes.

### 2. Intelligent software engineer
- Evolve the existing read-only `/review` and `/audit` commands into a structured engineering assistant.
- Add repository context, test/check summaries, prioritized findings with file references, and suggested patches as drafts.
- GitHub writes, merging, secret changes, and deployments remain explicit approval steps.

### 3. Central memory
- Establish a user-owned, auditable memory store with RLS, source/provenance, timestamps, categories, and optional expiry.
- Separate durable project decisions from temporary chat context.
- Add review, correction, export, and deletion controls before broad ingestion.
- Never store access tokens, passwords, private keys, or other authentication secrets.

### 4. Content management
- Move from browser-only drafts toward authenticated, owner-scoped content records with migration-safe local backup.
- Add editorial calendar states, reusable content briefs, platform-specific draft variants, and review history.
- Generation produces drafts only; publishing remains manual unless separately authorized and tested.

### 5. Advanced reports and analytics
- Combine available post, queue, publishing-result, and provider insight data with source and freshness labels.
- Add period comparisons, platform trends, top content, failure/ambiguity rates, and downloadable reports.
- Do not infer unavailable metrics or mix incompatible provider metrics.

## Delivery and safety gates

- One focused PR per workstream or independently testable increment.
- Type-check, production build, relevant tests, and security review before merge.
- Migrations must be additive and include RLS policies and indexes where needed.
- Preserve Facebook, X, and Mastodon OAuth and publishing behavior unless a specific reviewed change requires otherwise.
- No unattended publishing, account linking, secret rotation, production deployment, or destructive data migration.
