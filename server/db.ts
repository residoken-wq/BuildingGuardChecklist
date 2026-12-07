import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { isSmtpConfigured, sendInviteEmail } from './mail';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.resolve(__dirname, '..');

let dbInstance: Database.Database | null = null;

export function getDataDir(): string {
  return process.env.DATA_DIR || path.join(rootDir, 'data');
}

export function getUploadsDir(): string {
  const dir = process.env.UPLOADS_DIR || path.join(getDataDir(), 'uploads');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getDb(): Database.Database {
  if (!dbInstance) {
    throw new Error('Database has not been initialized. Call initDb() first.');
  }
  return dbInstance;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createPasswordToken(
  db: Database.Database,
  userId: string,
  purpose: 'invite' | 'reset',
): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const ttlHours = purpose === 'invite' ? 72 : 1;
  const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO password_tokens (token_hash, user_id, purpose, expires_at, used_at, created_at)
     VALUES (?, ?, ?, ?, NULL, ?)`,
  ).run(tokenHash, userId, purpose, expiresAt, now.toISOString());

  return rawToken;
}

export function initDb(dbPathOverride?: string): Database.Database {
  const dbPath = dbPathOverride || process.env.DB_PATH || path.join(getDataDir(), 'app.db');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const migrationsDir = path.join(rootDir, 'server', 'migrations');
  if (fs.existsSync(migrationsDir)) {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const applied = new Set(
      (db.prepare('SELECT filename FROM schema_migrations').all() as { filename: string }[]).map(
        (r) => r.filename,
      ),
    );
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (filename, applied_at) VALUES (?, ?)').run(
        file,
        new Date().toISOString(),
      );
    }
  }

  // Ensure default export_config row exists
  const configRow = db.prepare('SELECT id FROM export_config WHERE id = 1').get();
  if (!configRow) {
    db.prepare(
      `INSERT INTO export_config (
        id, auto_export_on_submit, default_format,
        daily_summary_enabled, daily_summary_time,
        weekly_summary_enabled, weekly_summary_day,
        monthly_summary_enabled, building_name, updated_by, updated_at
      ) VALUES (1, 0, 'pdf', 1, '23:15', 1, 'Chủ nhật', 1, 'Tòa nhà Văn phòng & Đào tạo', 'system', ?)`,
    ).run(new Date().toISOString());
  }

  dbInstance = db;
  return db;
}

export function bootstrapAdmin(db: Database.Database): { email: string; inviteLink: string } | null {
  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (existingAdmin) {
    return null;
  }

  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!adminEmail) {
    console.warn('[bootstrap] ADMIN_EMAIL is not set and no admin user exists.');
    return null;
  }

  const now = new Date().toISOString();
  const existingUser = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(adminEmail) as { id: string } | undefined;

  const userId = existingUser?.id || crypto.randomUUID();

  if (existingUser) {
    db.prepare("UPDATE users SET role = 'admin', active = 1, updated_at = ? WHERE id = ?").run(
      now,
      userId,
    );
  } else {
    db.prepare(
      `INSERT INTO users (id, email, password_hash, display_name, role, assigned_shift, phone, active, created_at, updated_at)
       VALUES (?, ?, NULL, 'Quản trị viên', 'admin', 'both', '', 1, ?, ?)`,
    ).run(userId, adminEmail, now, now);
  }

  const rawToken = createPasswordToken(db, userId, 'invite');
  const appUrl = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3001}`).replace(
    /\/+$/,
    '',
  );
  const inviteLink = `${appUrl}/set-password?token=${rawToken}`;
  console.log(`[bootstrap] Admin account created for ${adminEmail}.`);
  if (!isSmtpConfigured()) console.log(`[bootstrap] SMTP not configured. Set password link: ${inviteLink}`);
  sendInviteEmail(adminEmail, 'Quản trị viên', inviteLink).catch((err) => {
    console.error('[bootstrap] Failed to send admin invite email:', err);
  });
  return { email: adminEmail, inviteLink };
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
