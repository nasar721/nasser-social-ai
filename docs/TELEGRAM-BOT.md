# NASSER AI Telegram Bot

Private Telegram interface for the existing NASSER AI / Nasser Social AI stack.

## Architecture
- Telegram Bot API webhook -> Supabase Edge Function `telegram-bot`
- OpenAI-compatible model called only from the Edge Function
- Existing Supabase project: `jokwkhgwqgscflyubfoc`
- Existing web app and social integrations are not modified by this feature branch.

## Required server-side secrets
Set these in Supabase Edge Function secrets; never commit them or send them in chat:
- `TELEGRAM_BOT_TOKEN`: token created with Telegram's official @BotFather
- `TELEGRAM_WEBHOOK_SECRET`: random 32-character-or-longer secret using Telegram's allowed characters (A-Z, a-z, 0-9, underscore, hyphen)
- `TELEGRAM_ALLOWED_USER_IDS`: comma-separated numeric Telegram user IDs allowed to use the private bot
- `OPENAI_API_KEY`: server-side AI provider key (reuse an existing project secret if already configured)
- `OPENAI_MODEL` (optional): defaults to `gpt-4.1-mini`

## Activation
1. Create a bot with the official @BotFather and keep its token private.
2. Obtain the numeric Telegram user ID using a trusted Telegram ID helper, then add it to `TELEGRAM_ALLOWED_USER_IDS`.
3. Add the secrets above in Supabase Dashboard -> Edge Functions -> Secrets.
4. Deploy the `telegram-bot` function with JWT verification disabled; the handler independently validates Telegram's `X-Telegram-Bot-Api-Secret-Token` header and allowlists the sender.
5. Set the webhook using Telegram's official Bot API `setWebhook`, with URL `https://jokwkhgwqgscflyubfoc.supabase.co/functions/v1/telegram-bot` and the same secret in `secret_token`.
6. Test `/start`, `/status`, and an ordinary prompt.

Do not enable public access to commands beyond the sender allowlist. The first version answers questions and drafts content only. Publishing, scheduling, account changes, and GitHub write actions must be separate permissioned workflows with explicit confirmation.

## Status
Code scaffold only until the bot token, webhook secret, owner Telegram ID, and AI key are configured. No Telegram messages are sent and no social posts are published by this branch.
