CREATE TABLE IF NOT EXISTS users (
  id         SERIAL PRIMARY KEY,
  sub        TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  email      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS links (
  id          BIGSERIAL PRIMARY KEY,
  code        VARCHAR(11) NOT NULL CHECK (code ~ '^[A-Z0-9]{3}-[A-Z0-9]{3}-[A-Z0-9]{3}$'),
  url         TEXT NOT NULL,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  replaced_at TIMESTAMPTZ,
  clicks      BIGINT NOT NULL DEFAULT 0
);
-- Satu kode hanya boleh punya satu record yang belum ditimpa; record lama tetap tersimpan.
CREATE UNIQUE INDEX IF NOT EXISTS links_code_current ON links (code) WHERE replaced_at IS NULL;
CREATE INDEX IF NOT EXISTS links_user ON links (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  ad_text   TEXT NOT NULL DEFAULT 'Universitas Ibn Khaldun Bogor',
  duration  INTEGER NOT NULL DEFAULT 5 CHECK (duration BETWEEN 1 AND 30),
  enabled   BOOLEAN NOT NULL DEFAULT TRUE,
  logo      BYTEA,
  logo_mime TEXT
);
INSERT INTO settings (id) VALUES (1) ON CONFLICT DO NOTHING;
