-- Per-user IP allowlist (empty = any IP) and last login tracking.
ALTER TABLE users ADD COLUMN allowed_ips TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN last_login_at TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN last_login_ip TEXT NOT NULL DEFAULT '';
