import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createPasswordToken, getDb, getUploadsDir } from '../db';
import { getAppUrl, mapRecipientRow, requireAuth, requireRole, type AuthContextPayload } from '../auth';
import { getClientIp, isIpAllowed, parseAllowList } from '../ipAllow';
import { isPlaceholderEmail, makePlaceholderEmail, normalizePhone, publicEmail } from '../phone';
import { ACTIVITY_RETENTION_DAYS, logActivity } from '../activity';
import { claimSubmitEmail, deliverSubmitEmail, isEmailOnSubmitEnabled, queueSubmitEmail } from '../submitEmail';
import { getAllShiftSettings, resetShiftSettings, saveShiftSettings, validateShiftSettings } from '../shiftConfig';
import bcrypt from 'bcryptjs';
import { isSmtpConfigured, sendEmail, sendInstantIssueAlert, sendInviteEmail, wrapEmailHtml } from '../mail';
import { evaluateOnTime, itemTitle, SHIFT_DEFINITIONS, SHIFT_TYPES } from '../../src/constants/checklist';
import type {
  AssignedShift,
  ChecklistItemRecord,
  ExportConfig,
  ExportFormat,
  ExportHistoryRecord,
  ExportMode,
  IncidentPhoto,
  PeriodType,
  RecipientFrequency,
  RecipientScope,
  ShiftReport,
  ShiftType,
  UserRole,
} from '../../src/types';

interface DbShiftReportRow {
  report_id: string;
  date: string;
  shift_type: ShiftType;
  shift_label: string;
  guard_uid: string;
  guard_name: string;
  guard_email: string;
  status: 'in_progress' | 'submitted';
  items: string;
  completed_count: number;
  ok_count: number;
  issue_count: number;
  on_time: number;
  submitted_at: string;
  incident_resolved: number;
  admin_note: string;
  created_at: string;
  updated_at: string;
}

function mapReportRow(row: DbShiftReportRow): ShiftReport {
  let parsedItems: ChecklistItemRecord[] = [];
  try {
    parsedItems = JSON.parse(row.items) as ChecklistItemRecord[];
  } catch {
    parsedItems = [];
  }
  return {
    reportId: row.report_id,
    date: row.date,
    shiftType: row.shift_type,
    shiftLabel: row.shift_label,
    guardUid: row.guard_uid,
    guardName: row.guard_name,
    guardEmail: row.guard_email,
    status: row.status,
    items: parsedItems,
    completedCount: row.completed_count,
    okCount: row.ok_count,
    issueCount: row.issue_count,
    onTime: Boolean(row.on_time),
    submittedAt: row.submitted_at,
    incidentResolved: Boolean(row.incident_resolved),
    adminNote: row.admin_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function summarizeItemsServer(items: ChecklistItemRecord[]) {
  const completedCount = items.filter((i) => i.status !== 'pending').length;
  const okCount = items.filter((i) => i.status === 'ok').length;
  const issueCount = items.filter((i) => i.status === 'issue').length;
  return { completedCount, okCount, issueCount };
}

/** Today's date (YYYY-MM-DD) in Vietnam, independent of the server's timezone. */
export function todayInVietnam(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Validates checklist items against the shift's current template (admins can edit it) plus the
 * items already stored in the report, and stores each item's title as a snapshot so later
 * template edits never change what a report says.
 */
function sanitizeItems(
  rawItems: unknown,
  shiftType: ShiftType,
  existing?: DbShiftReportRow,
): ChecklistItemRecord[] | null {
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 60) return null;
  const titles = new Map<number, string>();
  if (existing) {
    try {
      for (const it of JSON.parse(existing.items) as ChecklistItemRecord[]) {
        titles.set(it.itemIndex, itemTitle(shiftType, it));
      }
    } catch {
      // ignore unreadable legacy items
    }
  }
  for (const tpl of SHIFT_DEFINITIONS[shiftType].items) titles.set(tpl.itemIndex, tpl.title);

  const seen = new Set<number>();
  const result: ChecklistItemRecord[] = [];
  for (const item of rawItems) {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const itemIndex = Number(obj.itemIndex);
    if (!Number.isInteger(itemIndex) || !titles.has(itemIndex) || seen.has(itemIndex)) return null;
    seen.add(itemIndex);
    const status = obj.status === 'ok' || obj.status === 'issue' ? obj.status : 'pending';
    result.push({
      itemIndex,
      title: titles.get(itemIndex),
      status,
      completedAt: typeof obj.completedAt === 'string' ? obj.completedAt.slice(0, 64) : '',
      note: typeof obj.note === 'string' ? obj.note.slice(0, 1000) : '',
      photoCount: typeof obj.photoCount === 'number' && obj.photoCount >= 0 ? Math.min(50, obj.photoCount) : 0,
    });
  }
  return result;
}

function canAccessReport(authUser: AuthContextPayload, report: DbShiftReportRow): boolean {
  if (authUser.role === 'admin') return true;
  if (authUser.role === 'guard') return report.guard_uid === authUser.user.uid;
  if (authUser.role === 'recipient') {
    if (authUser.recipientAccess?.scope === 'issues_only') {
      return report.issue_count > 0;
    }
    return true;
  }
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      cb(new Error('Chỉ chấp nhận tệp hình ảnh (image/*).'));
      return;
    }
    cb(null, true);
  },
});

export function createApiRouter() {
  const router = express.Router();

  // ---------------- Reports ----------------

  router.get('/reports', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
      conditions.push('date >= ?');
      params.push(from);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      conditions.push('date <= ?');
      params.push(to);
    }

    if (authUser.role === 'guard') {
      conditions.push('guard_uid = ?');
      params.push(authUser.user.uid);
    } else if (authUser.role === 'recipient' && authUser.recipientAccess?.scope === 'issues_only') {
      conditions.push('issue_count > 0');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const db = getDb();
    const rows = db
      .prepare(`SELECT * FROM shift_reports ${whereClause} ORDER BY date DESC, updated_at DESC`)
      .all(...params) as DbShiftReportRow[];

    res.json(rows.map(mapReportRow));
  });

  router.put('/reports/:id/draft', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    if (authUser.role === 'recipient') {
      res.status(403).json({ error: 'Người nhận báo cáo chỉ có quyền xem.' });
      return;
    }

    const reportId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    const date = typeof req.body?.date === 'string' ? req.body.date.trim() : '';
    const shiftType: ShiftType = req.body?.shiftType === 'evening' ? 'evening' : 'morning';

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Dữ liệu báo cáo không hợp lệ.' });
      return;
    }
    if (date > todayInVietnam()) {
      res.status(400).json({ error: 'Không thể làm báo cáo cho ngày trong tương lai.', code: 'future_date' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM shift_reports WHERE report_id = ?')
      .get(reportId) as DbShiftReportRow | undefined;

    if (existing) {
      if (authUser.role !== 'admin' && existing.guard_uid !== authUser.user.uid) {
        res.status(403).json({ error: 'Bạn không có quyền sửa báo cáo của người khác.' });
        return;
      }
      if (authUser.role !== 'admin' && existing.status === 'submitted') {
        res.status(403).json({ error: 'Báo cáo đã nộp, không thể chỉnh sửa.' });
        return;
      }
    }

    const items = sanitizeItems(req.body?.items, existing?.shift_type ?? shiftType, existing);
    if (!items) {
      res.status(400).json({ error: 'Danh sách hạng mục không khớp cấu hình ca trực. Tải lại trang rồi thử lại.' });
      return;
    }

    const summary = summarizeItemsServer(items);
    const shiftLabel = SHIFT_DEFINITIONS[shiftType].shortLabel;
    const now = new Date().toISOString();

    if (existing) {
      db.prepare(
        `UPDATE shift_reports
         SET items = ?, completed_count = ?, ok_count = ?, issue_count = ?, updated_at = ?
         WHERE report_id = ?`,
      ).run(
        JSON.stringify(items),
        summary.completedCount,
        summary.okCount,
        summary.issueCount,
        now,
        reportId,
      );
    } else {
      db.prepare(
        `INSERT INTO shift_reports (
          report_id, date, shift_type, shift_label, guard_uid, guard_name, guard_email,
          status, items, completed_count, ok_count, issue_count, on_time, submitted_at,
          incident_resolved, admin_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?, 1, '', 0, '', ?, ?)`,
      ).run(
        reportId,
        date,
        shiftType,
        shiftLabel,
        authUser.user.uid,
        authUser.user.displayName,
        authUser.user.email,
        JSON.stringify(items),
        summary.completedCount,
        summary.okCount,
        summary.issueCount,
        now,
        now,
      );
      logActivity(req, { action: 'report.start', target: reportId, detail: `${date} · ${shiftLabel}` });
    }

    const updated = db
      .prepare('SELECT * FROM shift_reports WHERE report_id = ?')
      .get(reportId) as DbShiftReportRow;
    // No instant alert on draft saves (they happen on every item change); alerts go out on submit.
    res.json(mapReportRow(updated));
  });

  router.post('/reports/:id/submit', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    if (authUser.role === 'recipient') {
      res.status(403).json({ error: 'Người nhận báo cáo không thể nộp báo cáo.' });
      return;
    }

    const reportId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    const date = typeof req.body?.date === 'string' ? req.body.date.trim() : '';
    const shiftType: ShiftType = req.body?.shiftType === 'evening' ? 'evening' : 'morning';

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Dữ liệu báo cáo không hợp lệ.' });
      return;
    }
    if (date > todayInVietnam()) {
      res.status(400).json({ error: 'Không thể làm báo cáo cho ngày trong tương lai.', code: 'future_date' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM shift_reports WHERE report_id = ?')
      .get(reportId) as DbShiftReportRow | undefined;

    if (existing) {
      if (authUser.role !== 'admin' && existing.guard_uid !== authUser.user.uid) {
        res.status(403).json({ error: 'Bạn không có quyền nộp báo cáo của người khác.' });
        return;
      }
      if (authUser.role !== 'admin' && existing.status === 'submitted') {
        res.status(403).json({ error: 'Báo cáo này đã được nộp trước đó.' });
        return;
      }
    }

    const items = sanitizeItems(req.body?.items, existing?.shift_type ?? shiftType, existing);
    if (!items) {
      res.status(400).json({ error: 'Danh sách hạng mục không khớp cấu hình ca trực. Tải lại trang rồi thử lại.' });
      return;
    }

    // An item reported as an issue must have at least one photo attached.
    const photoCounts = new Map<number, number>();
    if (existing) {
      for (const r of db
        .prepare('SELECT item_index, COUNT(*) AS n FROM incident_photos WHERE report_id = ? GROUP BY item_index')
        .all(reportId) as { item_index: number; n: number }[]) {
        photoCounts.set(r.item_index, r.n);
      }
    }
    const missingPhoto = items
      .map((it, idx) => ({ it, no: idx + 1 }))
      .filter(({ it }) => it.status === 'issue' && !photoCounts.get(it.itemIndex));
    if (missingPhoto.length > 0) {
      res.status(400).json({
        error: `Mục ${missingPhoto.map(({ no }) => no).join(', ')} báo Bất thường nhưng chưa có ảnh. Vui lòng chụp ít nhất 1 ảnh cho mỗi mục.`,
        code: 'issue_photo_required',
        itemIndexes: missingPhoto.map(({ it }) => it.itemIndex),
      });
      return;
    }
    for (const it of items) it.photoCount = photoCounts.get(it.itemIndex) ?? 0;

    const nowDate = new Date();
    const now = nowDate.toISOString();
    const onTime = evaluateOnTime(shiftType, date, nowDate);
    const summary = summarizeItemsServer(items);
    const shiftLabel = SHIFT_DEFINITIONS[shiftType].shortLabel;

    if (existing) {
      db.prepare(
        `UPDATE shift_reports
         SET status = 'submitted', items = ?, completed_count = ?, ok_count = ?, issue_count = ?,
             on_time = ?, submitted_at = ?, updated_at = ?
         WHERE report_id = ?`,
      ).run(
        JSON.stringify(items),
        summary.completedCount,
        summary.okCount,
        summary.issueCount,
        onTime ? 1 : 0,
        now,
        now,
        reportId,
      );
    } else {
      db.prepare(
        `INSERT INTO shift_reports (
          report_id, date, shift_type, shift_label, guard_uid, guard_name, guard_email,
          status, items, completed_count, ok_count, issue_count, on_time, submitted_at,
          incident_resolved, admin_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, 0, '', ?, ?)`,
      ).run(
        reportId,
        date,
        shiftType,
        shiftLabel,
        authUser.user.uid,
        authUser.user.displayName,
        authUser.user.email,
        JSON.stringify(items),
        summary.completedCount,
        summary.okCount,
        summary.issueCount,
        onTime ? 1 : 0,
        now,
        now,
        now,
      );
    }

    const updated = db
      .prepare('SELECT * FROM shift_reports WHERE report_id = ?')
      .get(reportId) as DbShiftReportRow;
    logActivity(req, {
      action: 'report.submit',
      target: reportId,
      detail: `${date} · ${shiftLabel} · ${summary.completedCount}/${items.length} mục · ${summary.issueCount} sự cố · ${onTime ? 'đúng hạn' : 'trễ hạn'}`,
    });
    // Email summary + PDF to the recipient list: the device uploads the PDF to /email next;
    // the cron fallback sends without it if that never arrives. That email already covers
    // issues, so the separate instant alert is only used when this feature is turned off.
    const emailPending = queueSubmitEmail(reportId, updated.issue_count);
    if (!isEmailOnSubmitEnabled() && updated.issue_count > 0) {
      sendInstantIssueAlert(updated, getAppUrl(req)).catch((err) => {
        console.error('[mail] Instant issue alert error:', err);
      });
    }
    res.json({ ...mapReportRow(updated), emailPending });
  });

  /** The submitting device sends the report PDF; the server emails it with the summary. */
  router.post('/reports/:id/email', requireAuth, express.json({ limit: '15mb' }), async (req, res) => {
    const authUser = req.authUser!;
    const reportId = req.params.id;
    const report = getDb()
      .prepare('SELECT guard_uid, status, submit_email_status FROM shift_reports WHERE report_id = ?')
      .get(reportId) as { guard_uid: string; status: string; submit_email_status: string } | undefined;
    if (!report) {
      res.status(404).json({ error: 'Không tìm thấy báo cáo.' });
      return;
    }
    if (authUser.role !== 'admin' && report.guard_uid !== authUser.user.uid) {
      res.status(403).json({ error: 'Bạn không có quyền gửi email cho báo cáo này.' });
      return;
    }
    if (report.status !== 'submitted') {
      res.status(400).json({ error: 'Báo cáo chưa được nộp.' });
      return;
    }
    // Already sent (or not queued): answer OK so the device does not retry.
    if (!claimSubmitEmail(reportId)) {
      res.json({ ok: true, alreadyHandled: true, status: report.submit_email_status });
      return;
    }

    const pdfBase64 = typeof req.body?.pdfBase64 === 'string' ? req.body.pdfBase64.replace(/^data:.*;base64,/, '') : '';
    const filename =
      typeof req.body?.pdfFilename === 'string' && /^[\w.\- ]{1,120}\.pdf$/i.test(req.body.pdfFilename.trim())
        ? req.body.pdfFilename.trim()
        : `bao-cao-${reportId}.pdf`;
    const content = pdfBase64 ? Buffer.from(pdfBase64, 'base64') : null;
    const pdf = content && content.subarray(0, 5).toString() === '%PDF-' ? { filename, content, contentType: 'application/pdf' } : undefined;

    const result = await deliverSubmitEmail(reportId, getAppUrl(req), pdf);
    logActivity(req, {
      action: 'email.submit-report',
      target: reportId,
      detail: `Gửi ${result.sentCount}/${result.recipientCount}${pdf ? ' (kèm PDF)' : ' (không có PDF)'}${
        result.skippedCount ? `, bỏ qua ${result.skippedCount}` : ''
      }${result.failedCount ? `, lỗi ${result.failedCount}` : ''}`,
    });
    res.json({ ok: true, ...result, withPdf: Boolean(pdf) });
  });

  router.patch('/reports/:id/followup', requireRole('admin'), (req, res) => {
    const reportId = req.params.id;
    const incidentResolved = Boolean(req.body?.incidentResolved);
    const adminNote = typeof req.body?.adminNote === 'string' ? req.body.adminNote.slice(0, 2000) : '';
    const status =
      req.body?.status === 'in_progress' || req.body?.status === 'submitted'
        ? req.body.status
        : null;
    const now = new Date().toISOString();

    const db = getDb();
    const info = status
      ? db
          .prepare(
            'UPDATE shift_reports SET incident_resolved = ?, admin_note = ?, status = ?, updated_at = ? WHERE report_id = ?',
          )
          .run(incidentResolved ? 1 : 0, adminNote, status, now, reportId)
      : db
          .prepare(
            'UPDATE shift_reports SET incident_resolved = ?, admin_note = ?, updated_at = ? WHERE report_id = ?',
          )
          .run(incidentResolved ? 1 : 0, adminNote, now, reportId);

    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy báo cáo.' });
      return;
    }
    logActivity(req, {
      action: 'report.followup',
      target: reportId,
      detail: `${incidentResolved ? 'Đã xử lý sự cố' : 'Chưa xử lý'}${status ? ` · trạng thái ${status}` : ''}`,
    });
    res.json({ ok: true });
  });

  router.delete('/reports/:id', requireRole('admin'), (req, res) => {
    const reportId = req.params.id;
    const db = getDb();
    const photos = db
      .prepare('SELECT file_path FROM incident_photos WHERE report_id = ?')
      .all(reportId) as { file_path: string }[];

    const info = db.prepare('DELETE FROM shift_reports WHERE report_id = ?').run(reportId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy báo cáo.' });
      return;
    }

    const uploadsDir = getUploadsDir();
    for (const p of photos) {
      const full = path.join(uploadsDir, path.basename(p.file_path));
      if (fs.existsSync(full)) {
        fs.unlinkSync(full);
      }
    }

    logActivity(req, { action: 'report.delete', target: reportId });
    res.json({ ok: true });
  });

  // ---------------- Incident Photos ----------------

  router.get('/reports/:id/photos', requireAuth, (req, res) => {
    const reportId = req.params.id;
    const db = getDb();
    const report = db
      .prepare('SELECT * FROM shift_reports WHERE report_id = ?')
      .get(reportId) as DbShiftReportRow | undefined;

    if (!report) {
      res.status(404).json({ error: 'Không tìm thấy báo cáo.' });
      return;
    }
    if (!canAccessReport(req.authUser!, report)) {
      res.status(403).json({ error: 'Bạn không có quyền xem ảnh của báo cáo này.' });
      return;
    }

    const rows = db
      .prepare('SELECT * FROM incident_photos WHERE report_id = ? ORDER BY created_at ASC')
      .all(reportId) as {
      id: string;
      report_id: string;
      item_index: number;
      caption: string;
      file_path: string;
      captured_at: string;
      uploaded_by: string;
      created_at: string;
    }[];

    const result: IncidentPhoto[] = rows.map((r) => ({
      photoId: r.id,
      reportId: r.report_id,
      itemIndex: r.item_index,
      caption: r.caption,
      dataUrl: `/api/photos/${r.id}`,
      capturedAt: r.captured_at,
      uploadedBy: r.uploaded_by,
      createdAt: r.created_at,
    }));

    res.json(result);
  });

  router.post('/reports/:id/photos', requireAuth, upload.single('photo'), (req, res) => {
    const reportId = req.params.id;
    const authUser = req.authUser!;
    const db = getDb();
    const report = db
      .prepare('SELECT * FROM shift_reports WHERE report_id = ?')
      .get(reportId) as DbShiftReportRow | undefined;

    if (!report) {
      res.status(404).json({ error: 'Vui lòng lưu nháp báo cáo trước khi tải ảnh.' });
      return;
    }

    const canEdit =
      authUser.role === 'admin' ||
      (report.guard_uid === authUser.user.uid && report.status === 'in_progress');
    if (!canEdit) {
      res.status(403).json({ error: 'Bạn không có quyền tải ảnh lên báo cáo này.' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Thiếu tệp hình ảnh.' });
      return;
    }

    const itemIndex = Number(req.body?.itemIndex);
    if (!Number.isInteger(itemIndex) || itemIndex < 1 || itemIndex > 9999) {
      res.status(400).json({ error: 'itemIndex không hợp lệ.' });
      return;
    }

    const caption = typeof req.body?.caption === 'string' ? req.body.caption.slice(0, 500) : '';
    const photoId = crypto.randomUUID();
    const ext =
      req.file.mimetype === 'image/png'
        ? '.png'
        : req.file.mimetype === 'image/webp'
          ? '.webp'
          : '.jpg';
    const filename = `${photoId}${ext}`;
    const uploadsDir = getUploadsDir();
    fs.writeFileSync(path.join(uploadsDir, filename), req.file.buffer);

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO incident_photos (id, report_id, item_index, caption, file_path, captured_at, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(photoId, reportId, itemIndex, caption, filename, now, authUser.user.uid, now);

    const created: IncidentPhoto = {
      photoId,
      reportId,
      itemIndex,
      caption,
      dataUrl: `/api/photos/${photoId}`,
      capturedAt: now,
      uploadedBy: authUser.user.uid,
      createdAt: now,
    };

    logActivity(req, { action: 'photo.add', target: reportId, detail: `Hạng mục ${itemIndex}` });
    res.status(201).json(created);
  });

  router.delete('/reports/:id/photos/:photoId', requireAuth, (req, res) => {
    const { id: reportId, photoId } = req.params;
    const authUser = req.authUser!;
    const db = getDb();

    const report = db
      .prepare('SELECT * FROM shift_reports WHERE report_id = ?')
      .get(reportId) as DbShiftReportRow | undefined;
    if (!report) {
      res.status(404).json({ error: 'Không tìm thấy báo cáo.' });
      return;
    }

    const canEdit =
      authUser.role === 'admin' ||
      (report.guard_uid === authUser.user.uid && report.status === 'in_progress');
    if (!canEdit) {
      res.status(403).json({ error: 'Bạn không có quyền xóa ảnh của báo cáo này.' });
      return;
    }

    const photo = db
      .prepare('SELECT file_path FROM incident_photos WHERE id = ? AND report_id = ?')
      .get(photoId, reportId) as { file_path: string } | undefined;
    if (!photo) {
      res.status(404).json({ error: 'Không tìm thấy ảnh.' });
      return;
    }

    db.prepare('DELETE FROM incident_photos WHERE id = ?').run(photoId);
    logActivity(req, { action: 'photo.delete', target: reportId });
    const full = path.join(getUploadsDir(), path.basename(photo.file_path));
    if (fs.existsSync(full)) {
      fs.unlinkSync(full);
    }

    res.json({ ok: true });
  });

  router.get('/photos/:photoId', requireAuth, (req, res) => {
    const { photoId } = req.params;
    const db = getDb();
    const row = db
      .prepare(
        `SELECT p.file_path, r.* FROM incident_photos p
         JOIN shift_reports r ON r.report_id = p.report_id
         WHERE p.id = ?`,
      )
      .get(photoId) as ({ file_path: string } & DbShiftReportRow) | undefined;

    if (!row) {
      res.status(404).json({ error: 'Không tìm thấy ảnh.' });
      return;
    }
    if (!canAccessReport(req.authUser!, row)) {
      res.status(403).json({ error: 'Bạn không có quyền xem ảnh này.' });
      return;
    }

    const fullPath = path.join(getUploadsDir(), path.basename(row.file_path));
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Tệp ảnh không tồn tại trên đĩa.' });
      return;
    }
    res.sendFile(fullPath);
  });

  // ---------------- Users / Guard Roster ----------------

  router.patch('/users/me/shift', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const assignedShift: AssignedShift =
      req.body?.assignedShift === 'morning' || req.body?.assignedShift === 'evening'
        ? req.body.assignedShift
        : 'both';
    const displayName =
      typeof req.body?.displayName === 'string' && req.body.displayName.trim()
        ? req.body.displayName.trim().slice(0, 100)
        : authUser.user.displayName;
    const now = new Date().toISOString();

    getDb()
      .prepare('UPDATE users SET display_name = ?, assigned_shift = ?, updated_at = ? WHERE id = ?')
      .run(displayName, assignedShift, now, authUser.user.uid);
    logActivity(req, { action: 'profile.update', detail: `Ca: ${assignedShift}` });

    res.json({ ok: true });
  });

  router.get('/users', requireRole('admin'), (_req, res) => {
    const rows = getDb()
      .prepare(
        `SELECT id, email, display_name, role, assigned_shift, phone, active, allowed_ips,
                last_login_at, last_login_ip, password_hash IS NOT NULL AS has_password, created_at, updated_at
         FROM users ORDER BY display_name ASC, email ASC`,
      )
      .all() as DbUserListRow[];
    res.json(rows.map(mapUserRow));
  });

  /**
   * Create a user, or update the one with this email (legacy upsert used by older clients).
   * On update, fields that are not sent keep their current value — in particular `role`,
   * so saving a guard's shift can never demote an admin.
   */
  router.post('/users', requireRole('admin'), (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const hasPhone = typeof req.body?.phone === 'string' && req.body.phone.trim() !== '';
    if (!email && !hasPhone) {
      res.status(400).json({ error: 'Cần nhập email hoặc số điện thoại.' });
      return;
    }
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200 || isPlaceholderEmail(email))) {
      res.status(400).json({ error: 'Email không hợp lệ.' });
      return;
    }

    const db = getDb();
    const existing = email
      ? (db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email) as DbUserListRow | undefined)
      : undefined;

    if (existing) {
      const result = applyUserUpdate(req, existing, req.body);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      logActivity(req, { action: 'user.update', target: describeUser(result.user) });
      res.json({ ...result.user, inviteLink: null });
      return;
    }

    const fields = readUserFields(req.body, null);
    if ('error' in fields) {
      res.status(400).json({ error: fields.error });
      return;
    }
    // Phone-only accounts cannot receive an invite: the admin must give them a starting password.
    if (!email && !fields.passwordHash) {
      res.status(400).json({ error: 'Tài khoản chỉ có số điện thoại cần mật khẩu ban đầu (tối thiểu 8 ký tự).' });
      return;
    }
    const phoneOwner = findPhoneOwner(fields.phone, null);
    if (phoneOwner) {
      res.status(400).json({ error: `Số điện thoại ${fields.phone} đã thuộc tài khoản khác.` });
      return;
    }
    const userId = crypto.randomUUID();
    const storedEmail = email || makePlaceholderEmail();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, email, password_hash, display_name, role, assigned_shift, phone, active,
                          allowed_ips, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      userId,
      storedEmail,
      fields.passwordHash,
      fields.displayName || email || fields.phone,
      fields.role,
      fields.assignedShift,
      fields.phone,
      fields.active ? 1 : 0,
      fields.allowedIps,
      now,
      now,
    );

    // With a password set by the admin there is nothing to accept: no invite email.
    const inviteLink = fields.passwordHash ? null : issueInvite(req, userId, email, fields.displayName || email);
    const createdUser = getUserDto(userId);
    logActivity(req, { action: 'user.create', target: describeUser(createdUser), detail: `Vai trò: ${fields.role}` });
    res.status(201).json({ ...createdUser, inviteLink });
  });

  router.patch('/users/:id', requireRole('admin'), (req, res) => {
    const existing = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as
      | DbUserListRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      return;
    }
    const result = applyUserUpdate(req, existing, req.body);
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    logActivity(req, { action: 'user.update', target: describeUser(result.user) });
    res.json(result.user);
  });

  router.post('/users/:id/invite', requireRole('admin'), (req, res) => {
    const user = getDb()
      .prepare('SELECT id, email, display_name FROM users WHERE id = ?')
      .get(req.params.id) as { id: string; email: string; display_name: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      return;
    }
    if (isPlaceholderEmail(user.email)) {
      res.status(400).json({ error: 'Tài khoản không có email. Hãy đặt mật khẩu mới trong phần Sửa tài khoản.' });
      return;
    }
    const inviteLink = issueInvite(req, user.id, user.email, user.display_name || user.email);
    logActivity(req, { action: 'user.invite', target: user.display_name || user.email });
    res.json({ ok: true, inviteLink, emailed: isSmtpConfigured() });
  });

  router.delete('/users/:id', requireRole('admin'), (req, res) => {
    const targetId = req.params.id;
    if (targetId === req.authUser!.user.uid) {
      res.status(400).json({ error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
      return;
    }
    const db = getDb();
    const target = db.prepare('SELECT role, active, display_name, email FROM users WHERE id = ?').get(targetId) as
      | { role: UserRole; active: number; display_name: string; email: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      return;
    }
    if (target.role === 'admin' && target.active && countActiveAdmins(db, targetId) === 0) {
      res.status(400).json({ error: 'Không thể xóa quản trị viên cuối cùng.' });
      return;
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    logActivity(req, { action: 'user.delete', target: target.display_name || publicEmail(target.email) || targetId });
    res.json({ ok: true });
  });

  // ---------------- Recipients ----------------

  router.get('/recipients', requireRole('admin'), (_req, res) => {
    const rows = getDb()
      .prepare('SELECT * FROM report_recipients ORDER BY full_name ASC, email ASC')
      .all() as Parameters<typeof mapRecipientRow>[0][];
    res.json(rows.map(mapRecipientRow));
  });

  router.post('/recipients', requireRole('admin'), (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const fullName =
      typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 100) : '';
    const department =
      typeof req.body?.department === 'string' ? req.body.department.trim().slice(0, 100) : '';
    const scope: RecipientScope = req.body?.scope === 'issues_only' ? 'issues_only' : 'all';
    const frequency: RecipientFrequency =
      req.body?.frequency === 'weekly' ||
      req.body?.frequency === 'monthly' ||
      req.body?.frequency === 'instant_issue'
        ? req.body.frequency
        : 'daily';
    const preferredFormat: ExportFormat =
      req.body?.preferredFormat === 'image' || req.body?.preferredFormat === 'both'
        ? req.body.preferredFormat
        : 'pdf';
    const active = req.body?.active !== false;

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Email không hợp lệ.' });
      return;
    }

    const db = getDb();
    const now = new Date().toISOString();
    const existing = db
      .prepare('SELECT recipient_id FROM report_recipients WHERE lower(email) = ?')
      .get(email) as { recipient_id: string } | undefined;

    const recipientId = existing?.recipient_id || crypto.randomUUID();
    if (existing) {
      db.prepare(
        `UPDATE report_recipients
         SET full_name = ?, department = ?, scope = ?, frequency = ?, preferred_format = ?, active = ?, updated_at = ?
         WHERE recipient_id = ?`,
      ).run(
        fullName || email,
        department,
        scope,
        frequency,
        preferredFormat,
        active ? 1 : 0,
        now,
        recipientId,
      );
    } else {
      db.prepare(
        `INSERT INTO report_recipients (
          recipient_id, email, full_name, department, scope, frequency, preferred_format, active, added_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        recipientId,
        email,
        fullName || email,
        department,
        scope,
        frequency,
        preferredFormat,
        active ? 1 : 0,
        req.authUser!.user.uid,
        now,
        now,
      );
    }

    // Ensure a matching user account exists so the recipient can log in if needed
    const existingUser = db
      .prepare('SELECT id FROM users WHERE lower(email) = ?')
      .get(email) as { id: string } | undefined;
    if (!existingUser) {
      const userId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO users (id, email, password_hash, display_name, role, assigned_shift, phone, active, created_at, updated_at)
         VALUES (?, ?, NULL, ?, 'recipient', 'both', '', ?, ?, ?)`,
      ).run(userId, email, fullName || email, active ? 1 : 0, now, now);
      const rawToken = createPasswordToken(db, userId, 'invite');
      const link = `${getAppUrl(req)}/set-password?token=${rawToken}`;
      if (!isSmtpConfigured()) console.log(`[recipients] Invite link for ${email}: ${link}`);
      sendInviteEmail(email, fullName || email, link).catch((err) => {
        console.error('[recipients] Invite email error:', err);
      });
    }

    const row = db
      .prepare('SELECT * FROM report_recipients WHERE recipient_id = ?')
      .get(recipientId) as Parameters<typeof mapRecipientRow>[0];
    logActivity(req, { action: existing ? 'recipient.update' : 'recipient.create', target: email });
    res.json(mapRecipientRow(row));
  });

  router.delete('/recipients/:id', requireRole('admin'), (req, res) => {
    const removed = getDb()
      .prepare('SELECT email FROM report_recipients WHERE recipient_id = ?')
      .get(req.params.id) as { email: string } | undefined;
    getDb().prepare('DELETE FROM report_recipients WHERE recipient_id = ?').run(req.params.id);
    if (removed) logActivity(req, { action: 'recipient.delete', target: removed.email });
    res.json({ ok: true });
  });

  // ---------------- Export Config & History ----------------

  router.get('/export-config', requireAuth, (_req, res) => {
    const row = getDb().prepare('SELECT * FROM export_config WHERE id = 1').get() as {
      auto_export_on_submit: number;
      email_on_submit: number;
      default_format: ExportFormat;
      daily_summary_enabled: number;
      daily_summary_time: string;
      weekly_summary_enabled: number;
      weekly_summary_day: string;
      monthly_summary_enabled: number;
      building_name: string;
      updated_by: string;
      updated_at: string;
    };

    const config: ExportConfig = {
      autoExportOnSubmit: Boolean(row.auto_export_on_submit),
      emailOnSubmit: Boolean(row.email_on_submit),
      defaultFormat: row.default_format,
      dailySummaryEnabled: Boolean(row.daily_summary_enabled),
      dailySummaryTime: row.daily_summary_time,
      weeklySummaryEnabled: Boolean(row.weekly_summary_enabled),
      weeklySummaryDay: row.weekly_summary_day,
      monthlySummaryEnabled: Boolean(row.monthly_summary_enabled),
      buildingName: row.building_name,
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    };
    res.json(config);
  });

  router.put('/export-config', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    const defaultFormat: ExportFormat =
      b.defaultFormat === 'image' || b.defaultFormat === 'both' ? b.defaultFormat : 'pdf';
    const now = new Date().toISOString();
    const updatedBy = req.authUser!.user.email;

    getDb()
      .prepare(
        `UPDATE export_config SET
          auto_export_on_submit = ?,
          email_on_submit = ?,
          default_format = ?,
          daily_summary_enabled = ?,
          daily_summary_time = ?,
          weekly_summary_enabled = ?,
          weekly_summary_day = ?,
          monthly_summary_enabled = ?,
          building_name = ?,
          updated_by = ?,
          updated_at = ?
        WHERE id = 1`,
      )
      .run(
        b.autoExportOnSubmit ? 1 : 0,
        b.emailOnSubmit !== false ? 1 : 0,
        defaultFormat,
        b.dailySummaryEnabled !== false ? 1 : 0,
        typeof b.dailySummaryTime === 'string' ? b.dailySummaryTime.slice(0, 10) : '23:15',
        b.weeklySummaryEnabled !== false ? 1 : 0,
        typeof b.weeklySummaryDay === 'string' ? b.weeklySummaryDay.slice(0, 30) : 'Chủ nhật',
        b.monthlySummaryEnabled !== false ? 1 : 0,
        typeof b.buildingName === 'string'
          ? b.buildingName.slice(0, 120)
          : 'Tòa nhà Văn phòng & Đào tạo',
        updatedBy,
        now,
      );
    logActivity(req, { action: 'export-config.update' });

    res.json({
      autoExportOnSubmit: Boolean(b.autoExportOnSubmit),
      emailOnSubmit: b.emailOnSubmit !== false,
      defaultFormat,
      dailySummaryEnabled: b.dailySummaryEnabled !== false,
      dailySummaryTime: typeof b.dailySummaryTime === 'string' ? b.dailySummaryTime : '23:15',
      weeklySummaryEnabled: b.weeklySummaryEnabled !== false,
      weeklySummaryDay: typeof b.weeklySummaryDay === 'string' ? b.weeklySummaryDay : 'Chủ nhật',
      monthlySummaryEnabled: b.monthlySummaryEnabled !== false,
      buildingName:
        typeof b.buildingName === 'string' ? b.buildingName : 'Tòa nhà Văn phòng & Đào tạo',
      updatedBy,
      updatedAt: now,
    } satisfies ExportConfig);
  });

  router.get('/export-history', requireRole('admin', 'recipient'), (_req, res) => {
    const rows = getDb()
      .prepare('SELECT * FROM export_history ORDER BY created_at DESC LIMIT 100')
      .all() as {
      export_id: string;
      period_type: 'single' | PeriodType;
      period_label: string;
      format: ExportFormat;
      mode: ExportMode;
      report_count: number;
      recipient_count: number;
      exported_by_uid: string;
      exported_by_name: string;
      created_at: string;
    }[];

    const result: ExportHistoryRecord[] = rows.map((r) => ({
      exportId: r.export_id,
      periodType: r.period_type,
      periodLabel: r.period_label,
      format: r.format,
      mode: r.mode,
      reportCount: r.report_count,
      recipientCount: r.recipient_count,
      exportedByUid: r.exported_by_uid,
      exportedByName: r.exported_by_name,
      createdAt: r.created_at,
    }));
    res.json(result);
  });

  router.post('/export-history', requireRole('admin', 'recipient'), (req, res) => {
    const b = req.body || {};
    const exportId = crypto.randomUUID();
    const now = new Date().toISOString();
    const authUser = req.authUser!;

    const periodType = b.periodType === 'single' || b.periodType === 'daily' || b.periodType === 'weekly' || b.periodType === 'monthly'
      ? b.periodType
      : 'daily';
    const periodLabel = typeof b.periodLabel === 'string' ? b.periodLabel.slice(0, 120) : '';
    const format: ExportFormat =
      b.format === 'image' || b.format === 'both' ? b.format : 'pdf';
    const mode: ExportMode = b.mode === 'auto' ? 'auto' : 'manual';
    const reportCount = Number(b.reportCount) || 0;
    const recipientCount = Number(b.recipientCount) || 0;

    getDb()
      .prepare(
        `INSERT INTO export_history (
          export_id, period_type, period_label, format, mode, report_count, recipient_count,
          exported_by_uid, exported_by_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        exportId,
        periodType,
        periodLabel,
        format,
        mode,
        reportCount,
        recipientCount,
        authUser.user.uid,
        authUser.user.displayName,
        now,
      );

    res.status(201).json({
      exportId,
      periodType,
      periodLabel,
      format,
      mode,
      reportCount,
      recipientCount,
      exportedByUid: authUser.user.uid,
      exportedByName: authUser.user.displayName,
      createdAt: now,
    } satisfies ExportHistoryRecord);
  });

  // ---------------- Email (SMTP) ----------------

  router.post(
    '/email/send-report',
    requireRole('admin', 'recipient'),
    express.json({ limit: '10mb' }),
    async (req, res) => {
      const subject =
        typeof req.body?.subject === 'string' && req.body.subject.trim()
          ? req.body.subject.trim().slice(0, 200)
          : '[An Ninh Ca Trực] Báo cáo ca trực';
      const bodyText =
        typeof req.body?.bodyText === 'string' ? req.body.bodyText.slice(0, 20000) : '';
      const pdfBase64 = typeof req.body?.pdfBase64 === 'string' ? req.body.pdfBase64 : '';
      const pdfFilename =
        typeof req.body?.pdfFilename === 'string' && req.body.pdfFilename.trim()
          ? req.body.pdfFilename.trim().slice(0, 120)
          : 'bao-cao-ca-truc.pdf';

      let toEmails: string[] = Array.isArray(req.body?.toEmails)
        ? req.body.toEmails
            .filter((e: unknown): e is string => typeof e === 'string' && e.includes('@'))
            .map((e: string) => e.trim().toLowerCase())
        : [];

      // Only send to configured, active recipients (the app must not relay mail to arbitrary addresses).
      const allowed = (
        getDb().prepare('SELECT email FROM report_recipients WHERE active = 1').all() as { email: string }[]
      ).map((r) => r.email.toLowerCase());
      toEmails = toEmails.length === 0 ? allowed : [...new Set(toEmails)].filter((e) => allowed.includes(e));

      if (toEmails.length === 0) {
        res.status(400).json({ error: 'Chưa có người nhận email nào đang hoạt động.' });
        return;
      }

      const attachments = pdfBase64
        ? [
            {
              filename: pdfFilename,
              content: Buffer.from(pdfBase64.replace(/^data:.*;base64,/, ''), 'base64'),
              contentType: 'application/pdf',
            },
          ]
        : undefined;

      const htmlBody = `<pre style="white-space:pre-wrap;font-family:inherit;margin:0;">${bodyText
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')}</pre>`;
      const html = wrapEmailHtml(subject, htmlBody, getAppUrl(req));

      let sentCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      for (const to of toEmails) {
        const result = await sendEmail({ to, subject, html, text: bodyText, attachments });
        if (result.ok) sentCount++;
        else if (result.skipped) skippedCount++;
        else failedCount++;
      }

      logActivity(req, {
        action: 'email.send-report',
        target: subject,
        detail: `Gửi ${sentCount}, bỏ qua ${skippedCount}, lỗi ${failedCount}`,
      });
      res.json({ ok: true, sentCount, skippedCount, failedCount });
    },
  );

  router.post('/email/test', requireRole('admin'), async (req, res) => {
    const to =
      typeof req.body?.toEmail === 'string' && req.body.toEmail.includes('@')
        ? req.body.toEmail.trim().toLowerCase()
        : req.authUser!.user.email;
    const result = await sendEmail({
      to,
      subject: '[An Ninh Ca Trực] Kiểm tra cấu hình SMTP',
      html: wrapEmailHtml(
        'Kiểm tra cấu hình SMTP thành công',
        `<p>Email này được gửi thử từ trang quản trị <strong>An Ninh Ca Trực</strong>.</p>`,
        getAppUrl(req),
      ),
      text: 'Kiểm tra cấu hình SMTP thành công.',
    });
    logActivity(req, { action: 'email.test', target: to, detail: result.ok ? 'Thành công' : 'Không gửi được' });
    res.json(result);
  });

  // ---------------- Shift settings (labels, start time, report deadline, checklist items) ----------------

  router.get('/shift-config', requireAuth, (_req, res) => {
    res.json(getAllShiftSettings());
  });

  router.put('/shift-config/:shiftType', requireRole('admin'), (req, res) => {
    const shiftType = req.params.shiftType as ShiftType;
    if (!SHIFT_TYPES.includes(shiftType)) {
      res.status(404).json({ error: 'Ca trực không tồn tại.' });
      return;
    }
    const before = SHIFT_DEFINITIONS[shiftType];
    const result = validateShiftSettings(shiftType, req.body);
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    const s = result.settings;
    const changes = [
      before.startTime !== s.startTime ? `bắt đầu ${before.startTime} → ${s.startTime}` : '',
      before.deadlineLabel !== s.deadline ? `hạn nộp ${before.deadlineLabel} → ${s.deadline}` : '',
      before.items.length !== s.items.length ? `hạng mục ${before.items.length} → ${s.items.length}` : '',
    ].filter(Boolean);
    saveShiftSettings(shiftType, s, req.authUser!.user.email);
    logActivity(req, {
      action: 'shift-config.update',
      target: s.shortLabel,
      detail: changes.join('; ') || 'Cập nhật nội dung',
    });
    res.json(getAllShiftSettings());
  });

  router.delete('/shift-config/:shiftType', requireRole('admin'), (req, res) => {
    const shiftType = req.params.shiftType as ShiftType;
    if (!SHIFT_TYPES.includes(shiftType)) {
      res.status(404).json({ error: 'Ca trực không tồn tại.' });
      return;
    }
    resetShiftSettings(shiftType);
    logActivity(req, { action: 'shift-config.reset', target: SHIFT_DEFINITIONS[shiftType].shortLabel });
    res.json(getAllShiftSettings());
  });

  // ---------------- Activity history (kept ACTIVITY_RETENTION_DAYS days) ----------------

  router.get('/activity', requireRole('admin'), (req, res) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId : '';
    const before = typeof req.query.before === 'string' ? Number(req.query.before) : 0;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (userId) {
      where.push('user_id = ?');
      params.push(userId);
    }
    if (Number.isInteger(before) && before > 0) {
      where.push('id < ?');
      params.push(before);
    }
    const rows = getDb()
      .prepare(
        `SELECT id, user_id, user_label, action, target, detail, ip, created_at FROM activity_log
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
      )
      .all(...params, limit) as {
      id: number;
      user_id: string;
      user_label: string;
      action: string;
      target: string;
      detail: string;
      ip: string;
      created_at: string;
    }[];
    res.json({
      retentionDays: ACTIVITY_RETENTION_DAYS,
      entries: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        userLabel: r.user_label,
        action: r.action,
        target: r.target,
        detail: r.detail,
        ip: r.ip,
        createdAt: r.created_at,
      })),
      nextBefore: rows.length === limit ? rows[rows.length - 1].id : null,
    });
  });

  router.get('/email/logs', requireRole('admin'), (_req, res) => {
    const rows = getDb()
      .prepare('SELECT id, to_email, subject, status, error, created_at FROM email_log ORDER BY id DESC LIMIT 20')
      .all();
    res.json(rows);
  });

  return router;
}

// ---------------- User accounts (helpers) ----------------

/** Short label for activity log targets: name, then real email, then phone. */
function describeUser(user: { displayName?: string; email?: string; phone?: string; uid?: string } | null | undefined): string {
  if (!user) return '';
  return user.displayName || user.email || user.phone || user.uid || '';
}

interface DbUserListRow {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  assigned_shift: AssignedShift;
  phone: string;
  active: number;
  allowed_ips: string;
  last_login_at: string;
  last_login_ip: string;
  has_password?: number;
  password_hash?: string | null;
  created_at: string;
  updated_at: string;
}

function mapUserRow(r: DbUserListRow) {
  return {
    rosterId: r.id,
    id: r.id,
    email: publicEmail(r.email),
    fullName: r.display_name || publicEmail(r.email) || r.phone,
    displayName: r.display_name || publicEmail(r.email) || r.phone,
    role: r.role,
    assignedShift: r.assigned_shift,
    phone: r.phone,
    active: Boolean(r.active),
    allowedIps: r.allowed_ips || '',
    lastLoginAt: r.last_login_at || '',
    lastLoginIp: r.last_login_ip || '',
    hasPassword: r.has_password !== undefined ? Boolean(r.has_password) : Boolean(r.password_hash),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function getUserDto(userId: string) {
  const row = getDb()
    .prepare(
      `SELECT id, email, display_name, role, assigned_shift, phone, active, allowed_ips,
              last_login_at, last_login_ip, password_hash IS NOT NULL AS has_password, created_at, updated_at
       FROM users WHERE id = ?`,
    )
    .get(userId) as DbUserListRow;
  return mapUserRow(row);
}

function findPhoneOwner(phone: string, excludeId: string | null): string | null {
  if (!phone) return null;
  const row = getDb()
    .prepare('SELECT id FROM users WHERE phone = ? AND id != ?')
    .get(phone, excludeId ?? '') as { id: string } | undefined;
  return row?.id ?? null;
}

function countActiveAdmins(db: ReturnType<typeof getDb>, excludeId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id != ?")
    .get(excludeId) as { n: number };
  return row.n;
}

interface UserFields {
  /** bcrypt hash when the request sets a new password, else null (keep current). */
  passwordHash: string | null;
  displayName: string;
  role: UserRole;
  assignedShift: AssignedShift;
  phone: string;
  active: boolean;
  allowedIps: string;
}

/** Reads user fields from a request body; anything not sent falls back to `current` (or defaults). */
function readUserFields(body: Record<string, unknown> | undefined, current: DbUserListRow | null): UserFields | { error: string } {
  const b = body || {};
  const name =
    typeof b.fullName === 'string' ? b.fullName : typeof b.displayName === 'string' ? b.displayName : undefined;
  const role = b.role === 'admin' || b.role === 'recipient' || b.role === 'guard' ? b.role : undefined;
  const shift = b.assignedShift === 'morning' || b.assignedShift === 'evening' || b.assignedShift === 'both' ? b.assignedShift : undefined;

  let allowedIps = current?.allowed_ips || '';
  if (b.allowedIps !== undefined) {
    const parsed = parseAllowList(b.allowedIps);
    if (parsed.invalid.length > 0) {
      return { error: `IP / dải IP không hợp lệ: ${parsed.invalid.join(', ')}` };
    }
    allowedIps = parsed.normalized;
  }

  let phone = current?.phone || '';
  if (b.phone !== undefined) {
    const normalized = normalizePhone(b.phone);
    if (normalized === null) return { error: 'Số điện thoại không hợp lệ (ví dụ: 0912345678).' };
    phone = normalized;
  }

  let passwordHash: string | null = null;
  if (typeof b.password === 'string' && b.password !== '') {
    if (b.password.length < 8 || b.password.length > 128) return { error: 'Mật khẩu phải từ 8 đến 128 ký tự.' };
    passwordHash = bcrypt.hashSync(b.password, 10);
  }

  return {
    passwordHash,
    displayName: name !== undefined ? name.trim().slice(0, 100) : current?.display_name || '',
    role: role ?? current?.role ?? 'guard',
    assignedShift: shift ?? current?.assigned_shift ?? 'both',
    phone,
    active: typeof b.active === 'boolean' ? b.active : current ? Boolean(current.active) : true,
    allowedIps,
  };
}

function applyUserUpdate(
  req: express.Request,
  existing: DbUserListRow,
  body: Record<string, unknown> | undefined,
): { user: ReturnType<typeof mapUserRow> } | { error: string } {
  const fields = readUserFields(body, existing);
  if ('error' in fields) return fields;

  const db = getDb();
  const isSelf = existing.id === req.authUser!.user.uid;
  if (isSelf && fields.role !== 'admin') return { error: 'Không thể tự hạ quyền quản trị của chính mình.' };
  if (isSelf && !fields.active) return { error: 'Không thể tự khóa tài khoản đang đăng nhập.' };
  if (isSelf && !isIpAllowed(fields.allowedIps, getClientIp(req))) {
    return {
      error: `Danh sách IP phải có IP hiện tại của bạn (${getClientIp(req)}), nếu không bạn sẽ tự khóa mình.`,
    };
  }
  if (findPhoneOwner(fields.phone, existing.id)) {
    return { error: `Số điện thoại ${fields.phone} đã thuộc tài khoản khác.` };
  }
  if (!fields.phone && isPlaceholderEmail(existing.email)) {
    return { error: 'Tài khoản không có email nên phải giữ số điện thoại để đăng nhập.' };
  }
  const losesAdmin = existing.role === 'admin' && existing.active && (fields.role !== 'admin' || !fields.active);
  if (losesAdmin && countActiveAdmins(db, existing.id) === 0) {
    return { error: 'Phải còn ít nhất một quản trị viên đang hoạt động.' };
  }

  db.prepare(
    `UPDATE users SET display_name = ?, role = ?, assigned_shift = ?, phone = ?, active = ?, allowed_ips = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    fields.displayName || existing.email,
    fields.role,
    fields.assignedShift,
    fields.phone,
    fields.active ? 1 : 0,
    fields.allowedIps,
    new Date().toISOString(),
    existing.id,
  );
  if (fields.passwordHash) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(fields.passwordHash, existing.id);
  }
  return { user: getUserDto(existing.id) };
}

/** Creates a set-password link (72h) and emails it; returns the link so the admin can share it manually. */
function issueInvite(req: express.Request, userId: string, email: string, name: string): string {
  const rawToken = createPasswordToken(getDb(), userId, 'invite');
  const inviteLink = `${getAppUrl(req)}/set-password?token=${rawToken}`;
  if (!isSmtpConfigured()) console.log(`[users] Invite link for ${email}: ${inviteLink}`);
  sendInviteEmail(email, name, inviteLink).catch((err) => {
    console.error('[users] Invite email error:', err);
  });
  return inviteLink;
}
