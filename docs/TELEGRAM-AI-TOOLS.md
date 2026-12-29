# NASSER AI — AI review, security review, and content drafts

## Commands

- `/review NUMBER [REPOSITORY]`: review a pull request diff for correctness, edge cases, maintainability, and testability.
- `/audit NUMBER [REPOSITORY]`: review a pull request diff with a security focus.
- `/content TOPIC`: generate an Arabic social-post draft for manual review.

The repository defaults to `nasser-social-ai` under the fixed owner `nasar721`.

## Data handling

- Review and audit retrieve pull-request diffs using GitHub GET only.
- The diff is limited to 14,000 characters and common credential formats are redacted before being sent to the existing OpenAI service configured for the bot.
- Treat the AI review as a preliminary aid, not a security certification or substitute for human review and automated tests.
- Content generation returns a draft only. It does not publish, schedule, or send social posts.
- The commands do not create, edit, merge, close, or rerun GitHub resources.
