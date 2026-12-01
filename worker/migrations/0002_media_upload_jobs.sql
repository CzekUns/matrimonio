-- D1 migration 0002 - metadata for authorized Drive uploads.
-- Safe to apply to an existing D1. Never stores file bytes or OAuth credentials.
CREATE TABLE IF NOT EXISTS upload_jobs (
  id TEXT PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg','video/webm','video/mp4')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 64 AND 26214400),
  client_duration_ms INTEGER,
  uploaded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_posts_user_status ON posts(user_id,status);
