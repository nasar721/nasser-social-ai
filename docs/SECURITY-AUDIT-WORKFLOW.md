# Dependency security audit workflow

The `Security dependency audit` workflow runs `npm audit --audit-level=high` for pull requests targeting `main`, pushes to `main`, and manual workflow dispatches.

## Safety and behavior

- Uses only the repository `contents: read` permission.
- Does not install, update, or modify dependencies.
- Does not commit fixes or change lockfiles.
- Reports high and critical npm dependency advisories as a failing check so they can be reviewed before merge.
- The audit covers the npm dependency tree represented by `package-lock.json`; it is not a complete application penetration test or a scan of every Supabase Edge Function.
