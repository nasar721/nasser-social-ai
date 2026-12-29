# NASSER AI — GitHub Actions Telegram alerts

This workflow sends an event-driven Telegram notification when either the **Verify application** or **Android APK** workflow fails or times out on the `main` branch.

## Required GitHub Actions secrets

Add these repository secrets under GitHub Settings → Secrets and variables → Actions:

- `NASSER_TELEGRAM_BOT_TOKEN`: the existing Telegram bot token. Do not paste it into chat or commit it.
- `NASSER_TELEGRAM_CHAT_ID`: the numeric chat ID that should receive alerts.

If either secret is absent, the workflow emits a warning and skips the message. It does not fail the application build.

## Scope and safety

- Trigger: completion of the two named GitHub Actions workflows.
- Scope: failures and timeouts on `main` only; pull-request previews and non-main branches are not notified.
- Permissions: `contents: read`; no repository write permissions are requested.
- The notifier reads event metadata and calls Telegram `sendMessage` only. It does not publish social content, change repository data, or rerun workflows.
- This is event-driven alerting, not polling; it sends one alert per qualifying workflow completion.
