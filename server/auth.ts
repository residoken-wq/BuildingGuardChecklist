import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { createPasswordToken, getDb, hashToken } from './db';
import { logActivity } from './activity';
import { getClientIp, isAllowListEnforced, isIpAllowed } from './ipAllow';
import { isSmtpConfigured, sendResetPasswordEmail } from './mail';
import { isPlaceholderEmail, normalizePhone, publicEmail } from './phone';
import type { AssignedShift, ReportRecipient, UserProfile, UserRole } from '../src/types';

export const SESSION_COOKIE_NAME = 'gc_session';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthContextPayload {
  user: {
    uid: string;
    email: string;
    displayName: string;
  };
  role: UserRole;
  profile: UserProfile;
  recipientAccess: ReportRecipient | null;
  assignedShift: AssignedShift;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthContextPayload;
      /** Set when a valid session was rejected because the client IP is not in the user's allowlist. */
      authBlockedIp?: string;
    }
  }
}

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret === 'change-me-to-a-random-64-char-hex-string' || secret.length < 32) {
    if (process.env.NODE_ENV === 'production') {
      // A known/weak secret lets anyone forge a session cookie: refuse to run.
      throw new Error('SESSION_SECRET must be a random string of at least 32 characters (openssl rand -hex 32).');
    }
    return secret || 'dev-only-insecure-secret-change-me';
  }
  return secret;
}

export function getAppUrl(req?: Request): string {
  if (process.env.APP_URL && !process.env.APP_URL.includes('<DOMAIN>')) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  if (req) {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.get('host') || `localhost:${process.env.PORT || 3001}`;
    return `${proto}://${host}`;
  }
  return `http://localhost:${process.env.PORT || 3001}`;
}

interface DbUserRow {
  id: string;
  email: string;
  password_hash: string | null;
  display_name: string;
  role: UserRole;
  assigned_shift: AssignedShift;
  phone: string;
  active: number;
  created_at: string;
  updated_at: string;
}

interface DbRecipientRow {
  recipient_id: string;
  email: string;
  full_name: string;
  department: string;
  scope: 'all' | 'issues_only';
  frequency: 'daily' | 'weekly' | 'monthly' | 'instant_issue';
  preferred_format: 'pdf' | 'image' | 'both';
  active: number;
  added_by: string;
  created_at: string;
  updated_at: string;
}

export function mapRecipientRow(row: DbRecipientRow): ReportRecipient {
  return {
    recipientId: row.recipient_id,
    email: row.email,
    fullName: row.full_name,
    department: row.department,
    scope: row.scope,
    frequency: row.frequency,
    preferredFormat: row.preferred_format,
    active: Boolean(row.active),
    addedBy: row.added_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function hydrateAuthPayload(userId: string): AuthContextPayload | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE id = ? AND active = 1')
    .get(userId) as DbUserRow | undefined;
  if (!row) return null;

  const recipientRow = db
    .prepare('SELECT * FROM report_recipients WHERE lower(email) = lower(?) AND active = 1')
    .get(row.email) as DbRecipientRow | undefined;

  const recipientAccess = recipientRow ? mapRecipientRow(recipientRow) : null;

  return {
    user: {
      uid: row.id,
      email: publicEmail(row.email),
      displayName: row.display_name || row.email,
    },
    role: row.role,
    profile: {
      uid: row.id,
      displayName: row.display_name || row.email,
      email: publicEmail(row.email),
      assignedShift: row.assigned_shift,
      phone: row.phone || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
    recipientAccess,
    assignedShift: row.assigned_shift,
  };
}

function setSessionCookie(req: Request, res: Response, userId: string): void {
  const token = jwt.sign({ sub: userId }, getSessionSecret(), { expiresIn: '30d' });
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  });
}

export function attachAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token || typeof token !== 'string') {
    return next();
  }
  try {
    const decoded = jwt.verify(token, getSessionSecret()) as { sub?: string };
    if (decoded?.sub) {
      const payload = hydrateAuthPayload(decoded.sub);
      if (payload) {
        // The allowlist is re-checked on every request, so tightening it applies to open sessions too.
        const ip = getClientIp(req);
        if (ipAllowedForUser(payload.user.uid, ip)) {
          req.authUser = payload;
        } else {
          req.authBlockedIp = ip;
        }
      }
    }
  } catch {
    // Invalid or expired token: treat as unauthenticated
  }
  next();
}

function userLabelById(userId: string): string {
  const u = getDb().prepare('SELECT display_name, email, phone FROM users WHERE id = ?').get(userId) as
    | { display_name: string; email: string; phone: string }
    | undefined;
  return u ? u.display_name || publicEmail(u.email) || u.phone : '';
}

export function ipAllowedForUser(userId: string, ip: string): boolean {
  if (!isAllowListEnforced()) return true;
  const row = getDb().prepare('SELECT allowed_ips FROM users WHERE id = ?').get(userId) as
    | { allowed_ips: string }
    | undefined;
  return isIpAllowed(row?.allowed_ips || '', ip);
}

function ipBlockedMessage(ip: string): string {
  return `Tài khoản này không được phép truy cập từ địa chỉ IP ${ip}. Liên hệ quản trị viên.`;
}

function rejectUnauthenticated(req: Request, res: Response): void {
  if (req.authBlockedIp) {
    res.status(403).json({ error: ipBlockedMessage(req.authBlockedIp), code: 'ip_not_allowed' });
    return;
  }
  res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    rejectUnauthenticated(req, res);
    return;
  }
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      rejectUnauthenticated(req, res);
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này.' });
      return;
    }
    next();
  };
}

export const authCookieParser = cookieParser();

export function createAuthRouter() {
  const router = express.Router();

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.DISABLE_RATE_LIMIT === 'true',
    message: { error: 'Quá nhiều lần thử. Vui lòng đợi 15 phút rồi thử lại.' },
  });

  router.post('/login', authLimiter, (req, res) => {
    // "email" may hold an email address or a phone number (guards log in with their phone).
    const rawId = req.body?.identifier ?? req.body?.email;
    const identifier = typeof rawId === 'string' ? rawId.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!identifier || !password) {
      res.status(400).json({ error: 'Vui lòng nhập email / số điện thoại và mật khẩu.' });
      return;
    }

    const db = getDb();
    let row: DbUserRow | undefined;
    if (identifier.includes('@')) {
      if (!isPlaceholderEmail(identifier)) {
        row = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(identifier) as DbUserRow | undefined;
      }
    } else {
      const phone = normalizePhone(identifier);
      if (phone) {
        row = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone) as DbUserRow | undefined;
      }
    }

    const badCredentials = 'Email / số điện thoại hoặc mật khẩu không đúng.';
    if (!row || !row.active || !row.password_hash) {
      res.status(401).json({ error: badCredentials });
      return;
    }

    const userLabel = row.display_name || publicEmail(row.email) || row.phone;
    const ok = bcrypt.compareSync(password, row.password_hash);
    if (!ok) {
      logActivity(req, { userId: row.id, userLabel, action: 'auth.login-failed', detail: 'Sai mật khẩu' });
      res.status(401).json({ error: badCredentials });
      return;
    }

    const payload = hydrateAuthPayload(row.id);
    if (!payload) {
      res.status(401).json({ error: 'Tài khoản không khả dụng.' });
      return;
    }

    const ip = getClientIp(req);
    if (!ipAllowedForUser(row.id, ip)) {
      logActivity(req, { userId: row.id, userLabel, action: 'auth.ip-blocked', detail: `IP ${ip} không được phép` });
      res.status(403).json({ error: ipBlockedMessage(ip), code: 'ip_not_allowed' });
      return;
    }

    db.prepare('UPDATE users SET last_login_at = ?, last_login_ip = ? WHERE id = ?').run(
      new Date().toISOString(),
      ip,
      row.id,
    );
    setSessionCookie(req, res, row.id);
    logActivity(req, {
      userId: row.id,
      userLabel,
      action: 'auth.login',
      detail: identifier.includes('@') ? 'Đăng nhập bằng email' : 'Đăng nhập bằng số điện thoại',
    });
    res.json({ ...payload, clientIp: ip });
  });

  router.post('/logout', (req, res) => {
    if (req.authUser) logActivity(req, { action: 'auth.logout' });
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ ...req.authUser, clientIp: getClientIp(req) });
  });

  router.post('/forgot', authLimiter, (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (email && !isPlaceholderEmail(email)) {
      const db = getDb();
      const user = db
        .prepare('SELECT id, email, display_name FROM users WHERE lower(email) = ? AND active = 1')
        .get(email) as { id: string; email: string; display_name: string } | undefined;

      if (user) {
        const rawToken = createPasswordToken(db, user.id, 'reset');
        const link = `${getAppUrl(req)}/set-password?token=${rawToken}`;
        if (!isSmtpConfigured()) console.log(`[auth] Password reset requested for ${user.email}: ${link}`);
        sendResetPasswordEmail(user.email, user.display_name || user.email, link).catch((err) => {
          console.error('[auth] Failed to send reset email:', err);
        });
      }
    }

    res.json({
      ok: true,
      message: 'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu đã được gửi.',
    });
  });

  router.post('/set-password', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!token) {
      res.status(400).json({ error: 'Thiếu mã xác thực (token).' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Mật khẩu phải từ 8 đến 128 ký tự.' });
      return;
    }

    const db = getDb();
    const tokenHash = hashToken(token);
    const tokenRow = db
      .prepare('SELECT * FROM password_tokens WHERE token_hash = ?')
      .get(tokenHash) as
      | {
          token_hash: string;
          user_id: string;
          purpose: 'invite' | 'reset';
          expires_at: string;
          used_at: string | null;
        }
      | undefined;

    if (!tokenRow || tokenRow.used_at || new Date(tokenRow.expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Liên kết đặt mật khẩu không hợp lệ hoặc đã hết hạn.' });
      return;
    }

    const passwordHash = bcrypt.hashSync(password, 10);
    const now = new Date().toISOString();

    const tx = db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        passwordHash,
        now,
        tokenRow.user_id,
      );
      db.prepare('UPDATE password_tokens SET used_at = ? WHERE token_hash = ?').run(now, tokenHash);
    });
    tx();
    logActivity(req, {
      userId: tokenRow.user_id,
      userLabel: userLabelById(tokenRow.user_id),
      action: tokenRow.purpose === 'invite' ? 'auth.accept-invite' : 'auth.reset-password',
    });

    // Password is saved either way; only open a session from an allowed IP.
    const payload = ipAllowedForUser(tokenRow.user_id, getClientIp(req))
      ? hydrateAuthPayload(tokenRow.user_id)
      : null;
    if (payload) {
      setSessionCookie(req, res, tokenRow.user_id);
    }

    res.json({ ok: true, session: payload });
  });

  return router;
}
