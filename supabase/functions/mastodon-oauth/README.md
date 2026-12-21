# Mastodon OAuth setup

This function is deployed as `mastodon-oauth` and keeps provider tokens on the server.

## Required Edge Function secrets

In Supabase Dashboard → Edge Functions → Secrets, add:

- `MASTODON_CLIENT_ID`: Client ID from the Mastodon application.
- `MASTODON_CLIENT_SECRET`: Client Secret from the Mastodon application.

Do not place either value in frontend environment variables, GitHub, or chat.

The function uses the project's built-in Supabase server credentials. It supports the optional `MASTODON_REDIRECT_URI`; when omitted, it uses:

`https://jokwkhgwqgscflyubfoc.supabase.co/functions/v1/mastodon-oauth/callback`

## Mastodon application settings

Change the registered redirect URI from the temporary out-of-band URI to the exact callback URL above. The authorization flow uses PKCE with S256; the Mastodon instance must support PKCE (Mastodon 4.3.0 or later).

Keep only the scopes the product needs:

- `read:accounts`
- `read:statuses`
- `read:notifications`
- `write:statuses`

Media-write access is not requested because the current integration does not upload media.

## Instance allow-list

Outbound requests are restricted to explicitly trusted Mastodon hostnames to prevent arbitrary server-side requests.

- By default, only `mastodon.social` is allowed.
- To support additional trusted instances, configure the server-side Edge Function secret `MASTODON_ALLOWED_INSTANCES` as a comma-separated list of hostnames (without schemes or paths).
- Do not accept arbitrary instance URLs from end users. Add an instance only after verifying that it is a legitimate public Mastodon service.

All outbound requests reject redirects. This prevents an allowed instance from redirecting a request to another host.

## Browser origins

CORS allows the production app origin and local Vite development origins only. Add any future trusted app origin explicitly in `ALLOWED_ORIGINS`; do not restore a wildcard origin.

## API

All POST requests except the provider callback require a valid Supabase user JWT in the Authorization header.

- `{ "action": "start", "instance_url": "https://mastodon.social" }` returns an authorization URL.
- `{ "action": "status" }` lists the signed-in user's connected Mastodon accounts.
- `{ "action": "disconnect", "account_id": "..." }` revokes and removes the selected connection.

The OAuth callback is a GET request at `/callback`. OAuth state is random, stored as a SHA-256 hash, consumed atomically once, and expires after ten minutes. PKCE uses an S256 challenge; its verifier is deterministically derived from the random state and the server-only client secret, so it is never sent to the browser or stored in the database.

Access tokens are stored in `public.mastodon_credentials`, protected by RLS and explicit denial of access to `anon` and `authenticated`. Only the server-side service role can read them.
