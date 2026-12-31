-- PlanWeave database schema v1
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data_json TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[]}',
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','unlisted','public')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS projects_owner_updated_idx ON projects(owner_id, updated_at DESC);

-- Account identity and independent backup credential.
ALTER TABLE users ADD COLUMN login TEXT;
ALTER TABLE users ADD COLUMN at_nickname TEXT;
ALTER TABLE users ADD COLUMN at_profile TEXT;
ALTER TABLE users ADD COLUMN backup_password_hash TEXT;
ALTER TABLE users ADD COLUMN backup_password_salt TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_login_unique_idx ON users(login) WHERE login IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_at_profile_unique_idx ON users(at_profile) WHERE at_profile IS NOT NULL;

CREATE TABLE IF NOT EXISTS auth_attempts (
  fingerprint TEXT NOT NULL,
  action TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL,
  PRIMARY KEY (fingerprint, action)
);
