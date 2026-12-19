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

Change the registered redirect URI from the temporary out-of-band URI to the exact callback URL above. Keep only the scopes the product needs:

- `read:accounts`
- `read:statuses`
- `write:statuses`
- `write:media`

## API

All POST requests except the provider callback require a valid Supabase user JWT in the Authorization header.

- `{ "action": "start", "instance_url": "https://mastodon.social" }` returns an authorization URL.
- `{ "action": "status" }` lists the signed-in user's connected Mastodon accounts.
- `{ "action": "disconnect", "account_id": "..." }` revokes and removes the selected connection.

The OAuth callback is a GET request at `/callback`. OAuth state is random, stored as a SHA-256 hash, single-use, and expires after ten minutes.

Access tokens are stored in `public.mastodon_credentials`, protected by RLS and explicit denial of access to `anon` and `authenticated`. Only the server-side service role can read them.
