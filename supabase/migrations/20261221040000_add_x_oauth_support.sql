ALTER TABLE public.social_accounts
  DROP CONSTRAINT IF EXISTS social_accounts_provider_check;
ALTER TABLE public.social_accounts
  ADD CONSTRAINT social_accounts_provider_check
  CHECK (provider = ANY (ARRAY['meta'::text, 'mastodon'::text, 'x'::text, 'manual_import'::text]));

CREATE TABLE IF NOT EXISTS public.x_credentials (
  social_account_id uuid PRIMARY KEY REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  access_token text NOT NULL,
  refresh_token text,
  token_expires_at timestamptz,
  scopes text[] NOT NULL DEFAULT ARRAY[]::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.x_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.x_credentials FROM anon, authenticated;
GRANT ALL ON public.x_credentials TO service_role;

CREATE TABLE IF NOT EXISTS public.x_oauth_states (
  state_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_verifier text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
ALTER TABLE public.x_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.x_oauth_states FROM anon, authenticated;
GRANT ALL ON public.x_oauth_states TO service_role;

CREATE INDEX IF NOT EXISTS x_oauth_states_expires_idx
  ON public.x_oauth_states (expires_at);
