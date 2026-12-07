import type { Request } from 'express';
import { getDb } from './db';
import { getClientIp } from './ipAllow';

/** Activity rows are kept this long, then purged by purgeOldActivity(). */
export const ACTIVITY_RETENTION_DAYS = 180;

export interface ActivityEntry {
  /** Defaults to the signed-in user of `req`. */
  userId?: string;
  userLabel?: string;
  action: string;
  target?: string;
  detail?: string;
}

/**
 * Records one user action. Never throws: logging must not break the request it describes.
 * Do not put passwords, tokens or other secrets in `detail`.
 */
export function logActivity(req: Request | null, entry: ActivityEntry): void {
  try {
    const user = req?.authUser?.user;
    const userId = entry.userId ?? user?.uid ?? '';
    const userLabel = entry.userLabel ?? (user ? user.displayName || user.email : '');
    getDb()
      .prepare(
        `INSERT INTO activity_log (user_id, user_label, action, target, detail, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        userId,
        String(userLabel).slice(0, 200),
        entry.action.slice(0, 60),
        String(entry.target ?? '').slice(0, 200),
        String(entry.detail ?? '').slice(0, 1000),
        req ? getClientIp(req) : '',
        new Date().toISOString(),
      );
  } catch (err) {
    console.error('[activity] Failed to log activity:', err);
  }
}

/** Deletes activity older than the retention period; returns the number of rows removed. */
export function purgeOldActivity(now = new Date()): number {
  const cutoff = new Date(now.getTime() - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  return getDb().prepare('DELETE FROM activity_log WHERE created_at < ?').run(cutoff).changes;
}
