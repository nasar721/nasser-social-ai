# Safe multi-platform scheduled publishing

This feature adds a server-side queue for user-approved posts to connected X, Mastodon, and Meta Pages accounts.

## Safety model

- Nothing is generated or scheduled automatically. A signed-in user must submit the exact post text, target connected account, schedule time, and an explicit confirmation.
- Only connected accounts owned by the authenticated user are eligible.
- Meta publishing is limited to Pages with a create-content task; personal Facebook profiles are not supported.
- Mastodon instances are restricted to `MASTODON_ALLOWED_INSTANCES` (defaults to `mastodon.social`), and scheduled visibility is limited to public or unlisted. The default is unlisted.
- Queue records and credentials are service-role-only. Browser requests use the user's Supabase session.
- Posts are processed one at a time. Credential/account preflight failures are marked `failed` before any publish request is sent. A network interruption, a 2xx response that cannot be verified, or a 5xx response becomes `ambiguous`; the scheduler never blindly retries it.
- Failed and ambiguous posts require review. The user can cancel a queued post before it is claimed.
- The queue is limited to 100 pending posts per user and schedules are limited to the next 30 days.
- This worker does not publish comments, likes, follows, direct messages, or media.

## Actions

Invoke the `social-scheduler` Edge Function with a valid Supabase user session:

- `enqueue`: `{ action, account_id, content, scheduled_at, visibility?, confirmed: true }`
- `list`: `{ action: "list" }`
- `cancel`: `{ action: "cancel", id }`

The scheduled time must be an ISO-8601 timestamp. The function accepts schedules at least one minute in the future. The `confirmed: true` field must only be sent after the user has reviewed and explicitly confirmed the exact content, destination, and time in the UI.

The internal `run_due` action is not a user action. It requires the scheduler secret from Supabase Vault in the `x-cron-secret` header.

## Deployment

1. Apply `supabase/migrations/20261222010000_add_safe_multiplatform_scheduler.sql` to the intended Supabase project. It creates the private queue, access controls, verification function, and a random Vault scheduler secret. **It deliberately does not create a cron job or contain any project URL.**
2. Deploy `supabase/functions/social-scheduler/index.ts` as the `social-scheduler` Edge Function with JWT verification disabled at the gateway. The function authenticates user actions using `auth.getUser`; only the cron action uses the independent Vault secret.
3. Set `MASTODON_ALLOWED_INSTANCES` to the comma-separated hostnames allowed for Mastodon accounts. Keep it aligned with the allow-list used by `mastodon-oauth`.
4. Only after the function is deployed to the same project, create a Vault secret named `social_scheduler_project_url` containing that project's exact URL (for example, `https://YOUR_PROJECT_REF.supabase.co`). Do not use a URL from another environment.
5. In that same project's SQL Editor, schedule the worker:

```sql
select vault.create_secret(
  'https://YOUR_PROJECT_REF.supabase.co',
  'social_scheduler_project_url'
)
where not exists (
  select 1 from vault.secrets where name = 'social_scheduler_project_url'
);

select cron.schedule(
  'nasser-safe-social-scheduler',
  '* * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret
              from vault.decrypted_secrets
              where name = 'social_scheduler_project_url')
             || '/functions/v1/social-scheduler',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (
          select decrypted_secret from vault.decrypted_secrets
          where name = 'social_scheduler_cron_secret'
        )
      ),
      body := '{"action":"run_due"}'::jsonb,
      timeout_milliseconds := 45000
    );
  $job$
)
where not exists (
  select 1 from cron.job where jobname = 'nasser-safe-social-scheduler'
);
```

Replace `YOUR_PROJECT_REF` with the ref of the exact project being configured. Run the SQL only in that project's SQL Editor. Never copy a production URL into a staging setup or vice versa.
6. Confirm the cron job is active and inspect Edge Function logs before enabling the UI. Keep scheduling unavailable until the migration, function, Vault values, and cron are verified. Do not enable any account or publish a post as part of deployment.

The existing X daily Adkar automation is separate and remains governed by its own per-account opt-in and pause controls. This queue does not change that setting.
