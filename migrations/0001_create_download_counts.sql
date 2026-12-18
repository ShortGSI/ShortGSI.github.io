CREATE TABLE IF NOT EXISTS download_counts (
  file_path TEXT PRIMARY KEY NOT NULL,
  download_count INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_download_counts_updated_at
  ON download_counts(updated_at);
