# X integration setup

The X connector uses OAuth 2.0 Authorization Code with PKCE and server-side token storage.

## X Developer Console

1. Create an app in the X Developer Console and enable OAuth 2.0.
2. Choose a confidential Web App client.
3. Set the callback/redirect URI to exactly:
   `https://jokwkhgwqgscflyubfoc.supabase.co/functions/v1/x-oauth/callback`
4. Enable user authentication and request these scopes: `tweet.read tweet.write users.read offline.access`.
5. Keep the Client ID and Client Secret private. Never place either in frontend variables or source control.

## Supabase Edge Function secrets

Set these secrets in the Supabase project:
- `X_CLIENT_ID`
- `X_CLIENT_SECRET`
- `X_REDIRECT_URI` (the exact callback URL above)

Deploy the `x-oauth` Edge Function with JWT verification disabled because the OAuth callback is a public GET route. The function independently verifies the Supabase user JWT for every POST action. Do not expose service-role keys or X tokens.

## Behavior and safety

- Connecting uses OAuth state plus PKCE and a short-lived, one-time state record.
- Tokens and PKCE verifier records are restricted to the service role.
- Refresh tokens are used server-side when available.
- The app supports explicit, user-confirmed text publishing only. It does not schedule or auto-publish to X.
- No timelines, analytics, mentions, follower lists, or other potentially billable reads are fetched automatically.
- X API usage is pay-per-use; check the Developer Console credit balance and current endpoint pricing before publishing.
