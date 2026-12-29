-- Runs at every start, so every statement must be safe to repeat. Add columns with ALTER TABLE ... ADD COLUMN IF NOT EXISTS.
CREATE TABLE IF NOT EXISTS users (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email               text NOT NULL UNIQUE, -- always lower case
  password_hash       text,                 -- empty for people who only use Google
  google_sub          text UNIQUE,
  email_verified      boolean NOT NULL DEFAULT false,
  is_pro              boolean NOT NULL DEFAULT false,
  plan                text,                 -- 'beta_tester' with a beta code
  subscription_id     text,
  subscription_status text,
  stripe_customer_id  text,
  usage_date          date,
  usage_count         integer NOT NULL DEFAULT 0,
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- Only hashes of session cookies and mailed links are stored, so a leaked database signs nobody in.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS email_tokens (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  purpose    text NOT NULL, -- 'verify' or 'reset'
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS email_tokens_user ON email_tokens (user_id);

CREATE TABLE IF NOT EXISTS profiles (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  name             text NOT NULL,
  tone             text NOT NULL,
  voice_guidelines text NOT NULL,
  banned_words     text[] NOT NULL,
  default_ctas     text[] NOT NULL,
  logo_url         text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS profiles_user ON profiles (user_id, created_at);

CREATE TABLE IF NOT EXISTS connections (
  user_id       uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  provider      text NOT NULL, -- 'youtube' or 'twitch'
  channel_id    text NOT NULL,
  channel_name  text NOT NULL,
  access_token  text NOT NULL, -- encrypted, see crypto.go
  refresh_token text NOT NULL, -- encrypted
  PRIMARY KEY (user_id, provider)
);

CREATE TABLE IF NOT EXISTS history (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  result     jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS history_user ON history (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS daily_ideas (
  day  date PRIMARY KEY,
  idea jsonb NOT NULL
);
