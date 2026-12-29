# Central assistant memory

## First database increment

The `assistant_memories` table is an owner-scoped store for durable project context, preferences, decisions, workflows, and references.

### Privacy and access

- Every record belongs to one authenticated Supabase user.
- Row Level Security is enabled and policies compare `user_id` with `auth.uid()`.
- Anonymous access is not granted.
- Users can create, read, update, and delete only their own rows.
- The schema explicitly excludes passwords, access tokens, private keys, and authentication secrets.
- Memory records support source attribution, importance, tags, activity state, and optional expiry.

### Next implementation steps

1. Add a signed-in memory manager UI with search, edit, archive, expiry, and delete.
2. Add explicit user review before importing chat-derived or document-derived memories.
3. Add a retrieval adapter for the assistant with per-user filtering and strict token limits.
4. Add export and retention controls, then test isolation with two distinct user accounts.

This migration does not automatically ingest conversations or change the Telegram bot. No memory is read or written until the application integration is implemented and reviewed.
