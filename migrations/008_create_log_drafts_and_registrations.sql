-- PostgreSQL / Neon: drafts and site registrations (worktable-media-publish-stage2).
-- Additive only: existing tables and the message APIs keep working on older deployments.

-- One saved draft per session. Written only when "登録" is pressed.
CREATE TABLE IF NOT EXISTS log_drafts (
  session_id BIGINT PRIMARY KEY REFERENCES sessions(id),
  draft JSONB NOT NULL,
  media_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  series_kind TEXT CHECK (series_kind IN ('existing', 'new')),
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The current registration state of one session. A slug belongs to one session only.
CREATE TABLE IF NOT EXISTS log_registrations (
  session_id BIGINT PRIMARY KEY REFERENCES sessions(id),
  log_type TEXT NOT NULL,
  slug TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
  pending_file TEXT,
  pending_media_ids JSONB,
  file_content TEXT,
  media_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  has_registered_media BOOLEAN NOT NULL DEFAULT FALSE,
  commit_sha TEXT,
  registered_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT log_registrations_slug_key UNIQUE (slug)
);

-- The app connects as worktable_app (not the owner). Run this file as the owner, then let the app use the new tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON log_drafts, log_registrations TO worktable_app;
