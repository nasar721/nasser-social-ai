# PWABuilder integration notes

## Scope
This branch adds a minimal installable PWA shell to NASSER SOCIAL AI without replacing the React/Vite application or changing the Supabase integration.

## Included
- Web App Manifest with 192x192 and 512x512 PNG icons plus a scalable SVG icon.
- Production-only service-worker registration.
- Offline shell precache for the HTML entry, manifest, and app icons; navigation falls back to the shell only when the network fails.
- Runtime caching restricted to same-origin fingerprinted Vite assets under `/assets/`, excluding responses marked `private` or `no-store`.
- Explicit exclusions for API, authentication, Supabase REST, storage, and realtime paths.
- A branch-only GitHub Actions validation workflow.

## Safety and behavior
- No production deployment is triggered by this branch.
- No secrets, OAuth settings, or platform integrations are changed.
- Offline mode only provides the cached application shell and static assets. Features requiring Supabase or remote APIs still require connectivity.
- User uploads, arbitrary images, API responses, and non-GET requests are not runtime-cached.
- Raster Android-friendly icon variants are included, but browser installability and offline behavior still require manual acceptance checks on Android Chrome.

## Validation
The branch workflow runs `npm ci`, the PWA validation script, and `npm run build`. Manual acceptance checks should verify installability, first-load behavior, offline shell behavior, update activation, and that authentication/API requests are never served from cache.
