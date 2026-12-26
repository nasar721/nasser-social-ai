# Android APK build and OAuth callback

This branch creates a native Android shell for the existing hosted application.
The shell loads https://nasser-social-ai.vercel.app, so an internet connection is required.

## OAuth callback

The app callback is:

`com.nasar721.nassersocialai://auth/callback`

The Android build workflow adds a matching VIEW/BROWSABLE intent filter to MainActivity.
The app listens for the deep link and exchanges the Supabase authorization code or verifies
the email OTP before completing the session.

Before testing sign-in, add the exact callback URL above to the Supabase project's
Authentication > URL Configuration > Redirect URLs. Keep the existing production URLs.
The Google OAuth provider's authorized redirect URI must remain the Supabase Auth callback
URL shown in the Supabase dashboard, not the custom Android URI.

## Build

Push this branch or run the Android APK workflow manually from GitHub Actions. After a
successful run, download the `nasser-social-ai-android-debug` artifact. This debug APK is
for device testing and is not a Play Store release.

## Scope

This branch does not edit Facebook, X, Mastodon, Supabase Edge Functions, or production
secrets. No production deployment is triggered by these changes.
