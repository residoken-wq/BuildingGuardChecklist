-- Admin-editable shift settings (labels, start time, report deadline, checklist items) as JSON.
CREATE TABLE IF NOT EXISTS shift_config (
  shift_type TEXT PRIMARY KEY CHECK (shift_type IN ('morning', 'evening')),
  config TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

-- Per-user activity history; rows older than 180 days are purged daily (server/activity.ts).
CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL DEFAULT '',
  user_label TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_user_time ON activity_log(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_time ON activity_log(created_at);
