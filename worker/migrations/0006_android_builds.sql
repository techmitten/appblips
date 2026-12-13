-- Android studio apps (with AES-GCM encrypted upload keystores and locked
-- package IDs) and build job history (electron/server/androidBuildApi.js).
-- Times are milliseconds since 1970.
CREATE TABLE IF NOT EXISTS android_apps (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_project_id TEXT,
  name TEXT NOT NULL,
  package_id TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
  next_version_code INTEGER NOT NULL DEFAULT 1,
  keystore_ciphertext TEXT,
  keystore_iv TEXT,
  keystore_sha1 TEXT,
  keystore_sha256 TEXT,
  keystore_backup_key TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, package_id)
);

CREATE INDEX IF NOT EXISTS idx_android_apps_user_updated
  ON android_apps (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS android_builds (
  job_id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES android_apps (id),
  user_id TEXT NOT NULL,
  version_code INTEGER NOT NULL,
  version_name TEXT NOT NULL,
  outputs TEXT NOT NULL,
  status TEXT NOT NULL,
  artifacts_json TEXT,
  warnings_json TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_android_builds_user_created
  ON android_builds (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_android_builds_app_created
  ON android_builds (app_id, created_at DESC);
