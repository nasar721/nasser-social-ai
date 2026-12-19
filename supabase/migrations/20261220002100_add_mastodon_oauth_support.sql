ALTER TABLE public.social_accounts
  DROP CONSTRAINT IF EXISTS social_accounts_provider_check;
ALTER TABLE public.social_accounts
  ADD CONSTRAINT social_accounts_provider_check
  CHECK (provider = ANY (ARRAY['meta'::text, 'mastodon'::text, 'manual_import'::text]));

ALTER TABLE public.content_posts
  DROP CONSTRAINT IF EXISTS content_posts_source_check;
ALTER TABLE public.content_posts
  ADD CONSTRAINT content_posts_source_check
  CHECK (source = ANY (ARRAY['manual_import'::text, 'meta_api'::text, 'mastodon_api'::text, 'draft'::text]));

CREATE UNIQUE INDEX IF NOT EXISTS social_accounts_user_provider_external_uidx
  ON public.social_accounts (user_id, provider, external_account_id)
  WHERE external_account_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.mastodon_credentials (
  social_account_id uuid PRIMARY KEY REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  instance_url text NOT NULL,
  access_token text NOT NULL,
  scopes text[] NOT NULL DEFAULT ARRAY['read:accounts','read:statuses','write:statuses','write:media']::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mastodon_credentials_instance_url_check
    CHECK (instance_url ~ '^https://[a-zA-Z0-9.-]+(:[0-9]+)?$')
);
ALTER TABLE public.mastodon_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mastodon_credentials FROM anon, authenticated;
GRANT ALL ON public.mastodon_credentials TO service_role;

CREATE TABLE IF NOT EXISTS public.mastodon_oauth_states (
  state_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  instance_url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT mastodon_oauth_states_instance_url_check
    CHECK (instance_url ~ '^https://[a-zA-Z0-9.-]+(:[0-9]+)?$')
);
ALTER TABLE public.mastodon_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mastodon_oauth_states FROM anon, authenticated;
GRANT ALL ON public.mastodon_oauth_states TO service_role;

CREATE INDEX IF NOT EXISTS mastodon_oauth_states_expires_idx
  ON public.mastodon_oauth_states (expires_at);
