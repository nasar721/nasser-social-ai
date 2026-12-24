# Deployment and project setup

## Supabase project

- Project reference: `jokwkhgwqgscflyubfoc`
- Region: `us-east-2`
- Project URL: `https://jokwkhgwqgscflyubfoc.supabase.co`
- Edge Functions in repository include `content-assistant`, `meta-pages`, `meta-insights`, `mastodon-oauth`, `social-reports`, and `social-scheduler`.
- Do not assume that every function or migration in Git has been deployed to the production Supabase project. Verify each deployed function, migration, secret, and schedule independently.

## Frontend

1. Copy `.env.example` to `.env.local`.
2. Install dependencies with `npm install`.
3. Run `npm run dev`.
4. Build with `npm run build`.

The current UI uses Supabase Auth. Cloud drafts are loaded for signed-in users under database policies. Imported posts and parts of the workspace remain browser-local and are stored under account-scoped keys. Do not treat browser-local data as a cloud backup.

## Vercel

The Vercel project `nasser-social-ai` is linked to `nasar721/nasser-social-ai`. Confirm the production deployment is `READY` and inspect its commit SHA before announcing a release. Also verify the project's deployment-protection settings and custom-domain behavior from the Vercel project settings; a READY build does not by itself prove that every visitor can reach the app.

## AI function secrets

In Supabase Dashboard → Edge Functions → Secrets, configure `OPENAI_API_KEY`. Optionally configure `OPENAI_MODEL` and the exact deployed frontend origin in `APP_ALLOWED_ORIGIN`. Never share or commit the API key. The deployed function requires a valid Supabase user JWT. Until the OpenAI secret is configured, it responds with `server_not_configured`.

## Safe multi-platform scheduler

Before enabling scheduled publishing in production:

1. Apply the reviewed migration `20261222010000_add_safe_multiplatform_scheduler.sql` to the intended Supabase project.
2. Deploy `social-scheduler` to that same project with the gateway JWT setting matching the documented function contract.
3. Confirm required X, Meta Page, and Mastodon credentials are present in server-only tables and secrets, with least-privilege scopes.
4. Create and verify the project-local Vault URL secret and cron secret.
5. Create the Cron job only after verifying the function deployment and secret names.
6. Test queue listing and cancellation with a non-production account first. Do not create a real social post as part of deployment verification.
7. Keep the UI scheduling control unavailable until all checks pass.

See `docs/SAFE-MULTIPLATFORM-SCHEDULER.md` for the full contract and SQL procedure. The migration intentionally does not create a Cron job or embed a project URL.

## Security

- The browser publishable key in `.env.example` is intended to be public when RLS is correctly configured.
- Never expose `service_role`, Meta app secrets, X client secrets, OAuth tokens, or OpenAI keys in frontend variables.
- Restrict provider tokens to server-side access and the owning user/account.
- Facebook publishing is limited to authorized Pages; personal-profile automation is not supported.
- Verify RLS, OAuth state/redirect validation, token revocation, and provider permissions before production use.
