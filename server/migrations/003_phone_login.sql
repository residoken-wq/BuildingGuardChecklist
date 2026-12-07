-- Phone number becomes a login identifier: it must be unique among accounts that have one.
-- Clear accidental duplicates first (keep the oldest row) so the unique index can be created.
UPDATE users SET phone = ''
WHERE phone != ''
  AND rowid NOT IN (SELECT MIN(rowid) FROM users WHERE phone != '' GROUP BY phone);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone != '';
