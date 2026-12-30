# Telegram channel publishing workflow

## Draft and review
- `/makepost @channel topic`: generate a category-aware draft.
- `/draft @channel text`: save a manual draft.
- `/drafts`: list draft and approved items.
- `/approve UUID` and `/reject UUID`: review a draft. Approval never sends a message.

## Scheduling and channel controls
- `/autopublish @channel on|off`: explicitly enable or disable automatic publishing for one registered channel. New channels remain disabled.
- `/schedule UUID 2026-12-31T09:00:00+03:00`: schedule an approved post. Include an explicit UTC offset or Z.
- `/cancelpost UUID`: cancel a draft, approved or scheduled item.
- `/postlogs`: view the latest publish attempts for managed channels.

Scheduling is rejected unless the channel is active and automatic publishing has been explicitly enabled. The scheduler checks both conditions again immediately before attempting delivery.

## Scheduler deployment contract
The `telegram-scheduler` Edge Function is intentionally separate from `telegram-bot`. It requires:
- `TELEGRAM_SCHEDULER_SECRET` — a high-entropy secret supplied as the `x-telegram-scheduler-secret` request header.
- Existing `TELEGRAM_BOT_TOKEN`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` server-side secrets.

The function is configured with `verify_jwt = false` because it uses its dedicated shared-secret header. Never place the scheduler secret in source control, client code, SQL migrations, logs, or Telegram messages.

This PR does not create a cron trigger, set the scheduler secret, deploy the function, or enable publishing. Those production activation steps must be completed separately after review.

## Delivery safety
- A scheduled row is atomically claimed by changing `scheduled` to `processing` while matching its current attempt count.
- A second worker cannot claim the same row after the first claim.
- Transport errors are marked `ambiguous`, not automatically retried, because Telegram may have accepted the message before the connection failed.
- A crash after claim leaves the row in `processing`; it is not automatically resent. Reconciliation is a manual operation to avoid duplicates.
- Telegram API rejections are recorded as `failed`.
- The scheduler only processes due, scheduled rows and checks channel active state, bot posting permission and explicit auto-publish enablement.

The Telegram Bot API does not provide an idempotency key for `sendMessage`; exactly-once delivery cannot be guaranteed across a network failure. This implementation prioritizes avoiding duplicate posts over automatic retries.
