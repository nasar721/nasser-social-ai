# Android build (experimental)

This branch adds a Capacitor Android wrapper for NASSER SOCIAL AI.

## Build

The GitHub Actions workflow `Android debug APK` installs the pinned Capacitor
9.2.1 packages, creates the Android platform project, and builds a debug APK.
The APK is uploaded as a workflow artifact named `nasser-social-ai-debug-apk`.

## Important behavior and limits

- The wrapper loads the existing HTTPS production web app at
  `https://nasser-social-ai.vercel.app`. This preserves the current hosted
  origin used by the app's Supabase authentication redirect configuration.
- An internet connection is required. This is not an offline native bundle.
- No OAuth callbacks, Supabase settings, access tokens, or platform integrations
  are changed by this branch.
- The debug APK is for device testing only. It is not a Play Store release and
  is not signed with a release key.
- Do not add a release keystore or signing credentials to the repository.
- The Android project is generated in CI for this first build, so the APK is
  delivered as an Actions artifact rather than committed generated files.

Before a release build, validate Google/Facebook/X/Mastodon sign-in, external
browser handoff, file selection, navigation/back behavior, and session
persistence on a physical Android device. Then decide whether to move to a
fully bundled offline-capable native build with a verified deep-link OAuth
flow.


## Android OAuth return-link test

The Android debug build registers this app callback URI:

`com.nasar721.nassersocialai://auth/callback`

The app listens for the native `appUrlOpen` event and completes Supabase PKCE
callbacks (including email magic-link verification) inside the app. Before
testing sign-in, add the exact callback URI above to the Supabase project's
Authentication URL Configuration > Redirect URLs allowlist. This is a required
dashboard setting and is intentionally not changed by this repository workflow.
Keep the existing Site URL and all existing redirect entries unchanged.

After allowing the URI, rebuild and install the new debug APK. Confirm that the browser closes and the app becomes foregrounded after completing the provider sign-in. Test Google,
Facebook, and email sign-in on-device. Provider-specific OAuth settings must
continue to point to the existing Supabase callback endpoint; do not replace
those provider callback URLs with the app URI.
