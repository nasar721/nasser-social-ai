# Telegram + GitHub (read-only)

The Telegram bot supports these optional read-only GitHub commands:

- `/gh` — show integration status and commands.
- `/repos` — list up to 15 repositories visible to the authenticated GitHub token.
- `/repo nasser-social-ai` — show metadata for a repository owned by `nasar721`.
- `/prs` — list open pull requests in `nasar721/nasser-social-ai`.
- `/prs repository-name` — list open pull requests in another repository owned by `nasar721`.

## Required Supabase secret

Add `GITHUB_READONLY_TOKEN` as a Supabase Edge Function secret. Never add it to the repository, Telegram messages, or browser-side variables.

Use a GitHub fine-grained personal access token restricted to the required repositories (preferably only the repositories you want the bot to inspect) with read-only permissions:
- Metadata: Read-only (required)
- Pull requests: Read-only (required for /prs)
- Contents: Read-only (optional for future file inspection)
- Actions: Read-only (optional for future workflow status commands)

Do not grant Contents write, Pull requests write, Actions write, Administration, or other write permissions. The current implementation performs GET requests only and does not create, update, merge, or delete GitHub resources.

After saving the secret in Supabase, redeploy the `telegram-bot` Edge Function from this branch before testing the commands. The production `main` branch and social publishing integrations are not modified by this change.
