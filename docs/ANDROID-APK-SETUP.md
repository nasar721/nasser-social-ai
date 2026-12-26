# Android APK build and OAuth callback

This branch builds a debug APK from the existing hosted web application. The Android shell loads
https://nasser-social-ai.vercel.app and therefore requires an internet connection.

## OAuth callback

The app callback is:

`com.nasar721.nassersocialai://auth/callback`

The Android build workflow adds the matching VIEW/BROWSABLE intent filter to the generated
MainActivity manifest. The app-side callback listener exchanges the Supabase authorization code
or verifies the email OTP before returning to the app.

Before testing sign-in, add the exact callback URL above to the Supabase project's Authentication
URL Configuration > Redirect URLs. Keep the existing production site URLs; do not replace them.
Also ensure the Google OAuth provider's authorized redirect URI remains the Supabase Auth callback
URL supplied by the Supabase dashboard (not the custom Android URI).

## Build

Push this branch or run the Android APK workflow manually from GitHub Actions. Download the
`nasser-social-ai-android-debug` artifact after the workflow succeeds. This is a debug APK for
testing, not a Play Store release.

## Safety and scope

This branch does not change Facebook, X, Mastodon, Supabase Edge Functions, or production secrets.
The production site is not modified until a reviewed pull request is merged.
