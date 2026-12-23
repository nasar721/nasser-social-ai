# External Feature Extraction Matrix — Nasser Social AI

## Scope and safety
This branch is an analysis-only workstream. It does not alter `main`, deploy, publish social posts, or change provider credentials. No third-party source code is copied in this phase.

## Current project surfaces inspected
- UI: `src/App.tsx`, `src/FacebookPanel.tsx`, `src/MastodonPanel.tsx`, `src/XPanel.tsx`, `src/ScheduledPostsPanel.tsx`, `src/InsightsPanel.tsx`, `src/ReportsPanel.tsx`.
- Server-side integration: `supabase/functions/{content-assistant,facebook-adkar,mastodon-oauth,meta-insights,meta-pages,social-reports,social-scheduler,x-oauth}/index.ts`.
- Data/security: `supabase/migrations/0001_initial_schema.sql` and subsequent RLS/OAuth/scheduler migrations.

## Extraction matrix

| Public source | Exact upstream modules worth studying | NASSER destination | Decision |
|---|---|---|---|
| Mixpost (AGPL-3.0-or-later) | `src/Actions/PublishPost.php`, `src/Actions/AccountPublishPost.php`, `src/Jobs/AccountPublishPostJob.php`, `src/Commands/RunScheduledPosts.php`, `src/Http/Controllers/SchedulePostController.php`, `src/Http/Controllers/AnalyticsController.php`, `src/Models/Post.php`, `src/Models/Account.php`, `src/SocialProviders/Meta/Concerns/PublishesFacebookPosts.php`, provider OAuth concerns for Mastodon/Twitter | `supabase/functions/social-scheduler`, OAuth functions, scheduler UI and analytics panels | Architecture/behavior reference only until AGPL compatibility is reviewed; do not transplant Laravel/PHP code into React/Edge Functions. |
| Supabase (Apache-2.0 project) | Auth, Row Level Security, Edge Functions, Storage and database migration patterns; inspect relevant implementation/docs before adopting any specific module | Existing `supabase/functions/*`, `supabase/migrations/*`, `src/supabase.ts` | Adopt compatible patterns; preserve server-only secrets, JWT verification, least-privilege RLS and provider-token isolation. |
| LangGraph (MIT) | `libs/langgraph/langgraph/graph/state.py`, `libs/langgraph/langgraph/pregel/_checkpoint.py`, `libs/checkpoint-sqlite/langgraph/checkpoint/sqlite/*`, `libs/langgraph/langgraph/graph/_branch.py` | Potential orchestration service for multi-step content approval, retries and scheduled-job state | Python runtime reference only; do not add a Python dependency to the TypeScript client. |
| CrewAI (MIT) | `lib/crewai/src/crewai/agent/core.py`, agent adapters, flow/task/memory and execution-hook modules | Optional specialist agents for copy review, platform formatting and analytics summaries | Evaluate as a separate backend worker; avoid competing with the existing Gemini/content-assistant flow. |
| ERPNext (GPL-3.0) | Accounting/stock modules are not relevant to this product | None | Exclude from Social AI implementation. |

## Priority implementation candidates
1. Scheduler idempotency and retry state, while preserving existing scheduled-post semantics.
2. Provider adapter boundaries and token refresh/error handling, only where they improve the existing official API integrations.
3. Analytics normalization and account/post metric aggregation.
4. Human approval gate before any irreversible publish action.
5. Audit trail for who approved, scheduled, retried or cancelled a post.

## Acceptance checks before any implementation
- No provider password scraping, browser-session reuse or unofficial posting route.
- Verify JWT and user ownership on every Edge Function; RLS must deny cross-user access.
- Secrets remain server-side; never expose Meta/X/Mastodon tokens or service-role keys in `VITE_*`.
- Add idempotency keys, bounded retries, rate-limit handling and explicit publish confirmation.
- Tests cover expired OAuth tokens, duplicate scheduler invocation, partial provider failure and unauthorized users.

## Licensing
Mixpost is AGPL-3.0-or-later. Treat it as a behavioral/architectural reference unless legal review confirms the intended distribution and network-use obligations. LangGraph and CrewAI are MIT; preserve required notices if code is ever reused. Supabase repository is Apache-2.0; verify notices for any selected component.
