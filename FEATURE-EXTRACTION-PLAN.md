# Feature Extraction Plan — Nasser Social AI

Status: research branch only. No production code changed, no deployment, no merge.

## Target outcomes
- Reliable platform-specific publishing for Facebook Pages, X and Mastodon.
- Scheduled queue with idempotency, bounded retries, rate-limit handling and an explicit ambiguous-result state.
- Per-platform post variants, media library, publishing history and actionable analytics.
- Human approval before any external publish action.

## Public reference modules to study
- Mixpost: `src/SocialProviders/Meta/MetaProvider.php`, `FacebookPageProvider.php`, `src/SocialProviders/Twitter/TwitterProvider.php`, `src/SocialProviders/Mastodon/MastodonProvider.php`.
- Mixpost: each provider's `Concerns` (OAuth, resource handling and rate limits), plus `src/Jobs/AccountPublishPostJob.php` for duplicate-send protection and queued publishing.
- LangGraph: graph/state/checkpoint patterns for durable publishing workflows and human approval.
- Supabase: `examples/edge-functions/.../custom-jwt-validation/index.ts` and `select-from-table-with-auth-rls/index.ts` for server-side identity and RLS-aware access.

## Existing project locations to compare
- `src/FacebookPanel.tsx`, `src/XPanel.tsx`, `src/MastodonPanel.tsx`, `src/ScheduledPostsPanel.tsx`, `src/InsightsPanel.tsx`, `src/ReportsPanel.tsx`.
- `supabase/functions/{meta-pages,x-oauth,mastodon-oauth,social-scheduler,meta-insights,social-reports}`.
- `supabase/migrations/`.

## Acceptance checks before implementation
- Never place provider secrets in browser variables or client bundles.
- Verify OAuth state/PKCE, redirect allowlists, token storage and revocation.
- Ensure RLS isolates each user's accounts/posts.
- Prevent duplicate publishing on retries; preserve the current `ambiguous` status until verified.
- Use official platform APIs and respect platform-specific permissions/rate limits.
- Add tests for authorization, idempotency, retries, rate limits and publish failures.

## Licensing
Mixpost is AGPL-3.0-or-later. Treat its code as reference only unless a deliberate license review approves reuse. Prefer independent implementation of the architecture and behavior.
