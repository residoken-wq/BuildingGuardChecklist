CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'guard' CHECK (role IN ('admin', 'recipient', 'guard')),
  assigned_shift TEXT NOT NULL DEFAULT 'both' CHECK (assigned_shift IN ('morning', 'evening', 'both')),
  phone TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('invite', 'reset')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shift_reports (
  report_id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  shift_type TEXT NOT NULL CHECK (shift_type IN ('morning', 'evening')),
  shift_label TEXT NOT NULL,
  guard_uid TEXT NOT NULL,
  guard_name TEXT NOT NULL,
  guard_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
  items TEXT NOT NULL,
  completed_count INTEGER NOT NULL DEFAULT 0,
  ok_count INTEGER NOT NULL DEFAULT 0,
  issue_count INTEGER NOT NULL DEFAULT 0,
  on_time INTEGER NOT NULL DEFAULT 1,
  submitted_at TEXT NOT NULL DEFAULT '',
  incident_resolved INTEGER NOT NULL DEFAULT 0,
  admin_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shift_reports_date ON shift_reports(date);
CREATE INDEX IF NOT EXISTS idx_shift_reports_guard_uid ON shift_reports(guard_uid);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shift_reports_unique_shift ON shift_reports(date, shift_type, guard_uid);

CREATE TABLE IF NOT EXISTS incident_photos (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES shift_reports(report_id) ON DELETE CASCADE,
  item_index INTEGER NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  file_path TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_incident_photos_report ON incident_photos(report_id);

CREATE TABLE IF NOT EXISTS report_recipients (
  recipient_id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'issues_only')),
  frequency TEXT NOT NULL DEFAULT 'daily' CHECK (frequency IN ('daily', 'weekly', 'monthly', 'instant_issue')),
  preferred_format TEXT NOT NULL DEFAULT 'pdf' CHECK (preferred_format IN ('pdf', 'image', 'both')),
  active INTEGER NOT NULL DEFAULT 1,
  added_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS export_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  auto_export_on_submit INTEGER NOT NULL DEFAULT 0,
  default_format TEXT NOT NULL DEFAULT 'pdf',
  daily_summary_enabled INTEGER NOT NULL DEFAULT 1,
  daily_summary_time TEXT NOT NULL DEFAULT '23:15',
  weekly_summary_enabled INTEGER NOT NULL DEFAULT 1,
  weekly_summary_day TEXT NOT NULL DEFAULT 'Chủ nhật',
  monthly_summary_enabled INTEGER NOT NULL DEFAULT 1,
  building_name TEXT NOT NULL DEFAULT 'Tòa nhà Văn phòng & Đào tạo',
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS export_history (
  export_id TEXT PRIMARY KEY,
  period_type TEXT NOT NULL,
  period_label TEXT NOT NULL,
  format TEXT NOT NULL,
  mode TEXT NOT NULL,
  report_count INTEGER NOT NULL DEFAULT 0,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  exported_by_uid TEXT NOT NULL,
  exported_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
