# NASSER AI — Daily GitHub report

The workflow sends a daily Telegram summary at **06:00 UTC (09:00 in Aden, Yemen)**. It includes the latest five GitHub Actions runs on `main` and up to five open pull requests.

## Required Actions secrets

- `NASSER_TELEGRAM_BOT_TOKEN`: the existing Telegram bot token.
- `NASSER_TELEGRAM_CHAT_ID`: the numeric Telegram chat ID that receives the report.

If either secret is missing, the workflow warns and skips delivery. Do not paste the bot token into chat or commit it.

## Permissions and limits

- `actions: read`, `contents: read`, and `pull-requests: read` only.
- The GitHub token is the workflow-scoped `github.token`.
- The workflow sends a Telegram message only. It does not modify repositories, rerun builds, or publish social posts.
- The report covers GitHub CI and pull requests only; it does not claim to verify live Facebook, X, or Mastodon publishing status.
