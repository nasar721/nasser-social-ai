ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS profile_image_url text;
