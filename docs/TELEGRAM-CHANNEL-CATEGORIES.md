# Telegram Channel Categories

The private NASSER AI bot supports assigning a content category to each registered Telegram channel.

## Command

`/setcategory @channel category`

Supported categories:

| Key | Intended content |
|---|---|
| `confessions` | Confessions, reflections and discussion |
| `humor` | Jokes and entertainment |
| `wisdom` | Stories, quotes and wisdom |
| `islamic` | Islamic reminders and verified religious content |
| `tech` | Technology and educational content |
| `general` | General-purpose content |

Arabic aliases are accepted by the bot. Only the channel owner who registered the channel can change its category.

## Current safety state

- New channels are registered with automatic publishing disabled.
- Changing a category does not publish content or enable automatic publishing.
- Channel pause/resume remains separate from publishing controls.

## Next implementation stages

1. Draft generation and a persistent review queue.
2. Explicit approval and per-channel scheduling in the Aden timezone (Asia/Aden, UTC+03:00).
3. A protected scheduler with idempotent delivery, retry limits and a publication log.
4. A separate explicit opt-in before automatic publishing is enabled for any channel.

No scheduled delivery is active as part of this category-management change.
