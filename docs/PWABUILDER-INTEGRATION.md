# PWABuilder integration notes

## Scope
This branch adds a minimal installable PWA shell to NASSER SOCIAL AI without replacing the React/Vite application or changing the Supabase integration.

## Included
- Web App Manifest and a first-party SVG app icon.
- Production-only service-worker registration.
- A same-origin offline shell for the app entry point and static assets.
- Explicit exclusions for API, authentication, Supabase REST, storage, and realtime paths. The service worker does not cache user records, access tokens, or API responses.
- A branch-only GitHub Actions build check.

## Safety and behavior
- No production deployment is triggered by this branch.
- No secrets, OAuth settings, or platform integrations are changed.
- Offline mode only provides the cached application shell and previously cached static resources. Features requiring Supabase or remote APIs still require connectivity.
- Review browser behavior on Android Chrome and desktop browsers before merging.

## Validation
The branch workflow runs npm ci and npm run build. Manual acceptance checks should verify installability, first-load behavior, offline shell behavior, update activation, and that authentication/API requests are never served from cache.
