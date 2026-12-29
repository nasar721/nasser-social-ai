# NASSER AI Telegram — GitHub read-only commands

The Telegram bot uses the `GITHUB_READONLY_TOKEN` secret and performs GitHub API **GET** requests only. It does not create, edit, merge, close, delete, dispatch, or rerun GitHub resources.

## Commands

| Command | Purpose |
| --- | --- |
| `/gh` | Show GitHub integration status and command help |
| `/repos` | List up to 15 repositories visible to the token |
| `/repo REPOSITORY` | Show repository metadata |
| `/prs [REPOSITORY]` | List up to 10 open pull requests; defaults to `nasser-social-ai` |
| `/pr NUMBER [REPOSITORY]` | Show pull request details |
| `/issues [REPOSITORY]` | List up to 10 open issues, excluding pull requests |
| `/branches [REPOSITORY]` | List repository branches and protected status |
| `/commits [REPOSITORY]` | List the latest 10 commits |
| `/runs [REPOSITORY]` | List the latest 10 GitHub Actions runs |
| `/checks NUMBER [REPOSITORY]` | List check runs for the pull request head commit |

Repository arguments default to `nasser-social-ai`. The bot only accepts repository names under the configured owner `nasar721`.

## Fine-grained token permissions

Grant only read access to the selected repositories:

- Metadata: Read-only (required)
- Contents: Read-only (branches and commits)
- Pull requests: Read-only (pull requests)
- Actions: Read-only (workflow runs)
- Issues: Read-only (issues)
- Checks: Read-only (check runs)

If a command returns a permission error, add only the corresponding missing **read-only** permission to the fine-grained token, then replace the Supabase Edge Function secret `GITHUB_READONLY_TOKEN`. Never paste the token into Telegram, source code, issues, or chat.

## Safety notes

- All GitHub API calls made by these commands use GET.
- Telegram `sendMessage` is used only to return results to the authorized chat.
- The owner is fixed to `nasar721`; user-supplied input is limited to a validated repository name or numeric pull request number.
- The existing webhook secret and Telegram user allowlist remain required.
- This command expansion is integrated into the main branch after review. Deploy the Edge Function from main after confirming the required server-side secrets.

## Interactive Telegram dashboard

Send `/panel` to open an inline keyboard for repositories, pull requests, issues, branches, recent commits, and GitHub Actions runs. Button callbacks are restricted to the configured Telegram user allowlist and execute GitHub GET requests only. The panel does not expose write, merge, dispatch, or rerun actions.

The Telegram webhook must receive both `message` and `callback_query` updates. If `setWebhook` was configured with an explicit `allowed_updates` list, include both values; do not change the webhook secret or the allowed-user list.
