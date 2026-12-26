# Android APK build and OAuth callback

This branch packages the React/Vite application assets inside a native Android shell using Capacitor.
The interface shell can open from the installed APK; Supabase, AI providers, and connected social platforms still require an internet connection.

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

The branch adds the Android WebView origins to explicit CORS allowlists for the required Edge Functions and adds the X OAuth return-to-app handoff. It does not change provider credentials, stored account tokens, OAuth scopes, publishing schedules, or automation enablement. These source changes do not deploy Edge Functions by themselves.
