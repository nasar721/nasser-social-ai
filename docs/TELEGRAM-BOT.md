# NASSER AI Telegram Bot

Private Telegram interface for the existing NASSER AI / Nasser Social AI stack.

## Architecture
- Telegram Bot API webhook -> Supabase Edge Function `telegram-bot`
- Gemini API called server-side by default; OpenAI remains an optional explicitly selected provider
- Existing Supabase project: `jokwkhgwqgscflyubfoc`
- Existing web app and social integrations are not modified by this feature branch.

## Required server-side secrets
Set these in Supabase Edge Function secrets; never commit them or send them in chat:
- `TELEGRAM_BOT_TOKEN`: token created with Telegram's official @BotFather
- `TELEGRAM_WEBHOOK_SECRET`: random 32-character-or-longer secret using Telegram's allowed characters (A-Z, a-z, 0-9, underscore, hyphen)
- `TELEGRAM_ALLOWED_USER_IDS`: comma-separated numeric Telegram user IDs allowed to use the private bot
- `GEMINI_API_KEY`: Gemini API key stored only as a Supabase Edge Function secret
- `GEMINI_MODEL` (optional): defaults to `gemini-3.5-flash-lite`
- `AI_PROVIDER` (optional): defaults to `gemini`; set to `openai` only if intentionally using the optional OpenAI provider
- `OPENAI_API_KEY` and `OPENAI_MODEL` (optional): used only when `AI_PROVIDER=openai`

## Activation
1. Create a bot with the official @BotFather and keep its token private.
2. Obtain the numeric Telegram user ID using a trusted Telegram ID helper, then add it to `TELEGRAM_ALLOWED_USER_IDS`.
3. Add the secrets above in Supabase Dashboard -> Edge Functions -> Secrets.
4. Deploy the `telegram-bot` function with JWT verification disabled; the handler independently validates Telegram's `X-Telegram-Bot-Api-Secret-Token` header and allowlists the sender.
5. Set the webhook using Telegram's official Bot API `setWebhook`, with URL `https://jokwkhgwqgscflyubfoc.supabase.co/functions/v1/telegram-bot` and the same secret in `secret_token`.
6. Test `/start`, `/status`, and an ordinary prompt.

For Gemini free-tier usage, check the active project's model-specific RPM, TPM and RPD limits in [Google AI Studio rate limits](https://aistudio.google.com/rate-limit). Limits vary by project and model and are not guaranteed. Do not send passwords, API keys, private records or other sensitive information to the free-tier provider. See the [Gemini API rate-limit guide](https://ai.google.dev/gemini-api/docs/rate-limits).

Do not enable public access to commands beyond the sender allowlist. The first version answers questions and drafts content only. Publishing, scheduling, account changes, and GitHub write actions must be separate permissioned workflows with explicit confirmation.

## Status
Code scaffold only until the bot token, webhook secret, owner Telegram ID, and AI key are configured. No Telegram messages are sent and no social posts are published by this branch.
