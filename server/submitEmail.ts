import { itemTitle, SHIFT_DEFINITIONS } from '../src/constants/checklist';
import type { ChecklistItemRecord, ShiftType } from '../src/types';
import { getDb } from './db';
import { escapeHtml, isSmtpConfigured, sendEmail, wrapEmailHtml, type EmailAttachment } from './mail';

/** How long the server waits for the PDF from the guard's device before sending without it. */
export const SUBMIT_EMAIL_PDF_WAIT_MS = 3 * 60 * 1000;

interface ReportRow {
  report_id: string;
  date: string;
  shift_type: ShiftType;
  guard_name: string;
  items: string;
  completed_count: number;
  ok_count: number;
  issue_count: number;
  on_time: number;
  submitted_at: string;
  submit_email_status: string;
}

export function isEmailOnSubmitEnabled(): boolean {
  const row = getDb().prepare('SELECT email_on_submit FROM export_config WHERE id = 1').get() as
    | { email_on_submit: number }
    | undefined;
  return Boolean(row?.email_on_submit);
}

/** Active recipients that should get this report (issues_only recipients only when it has issues). */
function recipientsFor(issueCount: number): string[] {
  const rows = getDb()
    .prepare('SELECT email, scope FROM report_recipients WHERE active = 1')
    .all() as { email: string; scope: 'all' | 'issues_only' }[];
  return [...new Set(rows.filter((r) => r.scope === 'all' || issueCount > 0).map((r) => r.email.toLowerCase()))];
}

/**
 * Called right after a submit: marks the report as waiting for its email. Returns true when an
 * email will be sent (the client should then upload the PDF).
 */
export function queueSubmitEmail(reportId: string, issueCount: number): boolean {
  const db = getDb();
  const willSend = isEmailOnSubmitEnabled() && recipientsFor(issueCount).length > 0;
  db.prepare('UPDATE shift_reports SET submit_email_status = ?, submit_email_due_at = ? WHERE report_id = ?').run(
    willSend ? 'pending' : '',
    willSend ? new Date(Date.now() + SUBMIT_EMAIL_PDF_WAIT_MS).toISOString() : '',
    reportId,
  );
  return willSend;
}

/** Atomically takes the pending email so it is sent exactly once (device upload vs. fallback). */
export function claimSubmitEmail(reportId: string): boolean {
  return (
    getDb()
      .prepare("UPDATE shift_reports SET submit_email_status = 'sending' WHERE report_id = ? AND submit_email_status = 'pending'")
      .run(reportId).changes === 1
  );
}

function formatVnDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

function formatVnTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
}

export function buildSubmittedReportEmail(
  report: ReportRow,
  buildingName: string,
  appUrl: string,
  hasPdf: boolean,
): { subject: string; html: string; text: string } {
  let items: ChecklistItemRecord[] = [];
  try {
    items = JSON.parse(report.items) as ChecklistItemRecord[];
  } catch {
    items = [];
  }
  const meta = SHIFT_DEFINITIONS[report.shift_type];
  const total = items.length;
  const result = report.issue_count > 0 ? `${report.issue_count} bất thường` : `Đạt ${report.ok_count}/${total}`;
  const timing = report.on_time ? 'Đúng hạn' : 'Trễ hạn';
  const submittedAt = formatVnTime(report.submitted_at);
  const dateVn = formatVnDate(report.date);

  const subject = `[Báo cáo ca trực] ${dateVn} - ${meta.shortLabel} - ${report.guard_name} (${result})`;

  const statusCell = (s: ChecklistItemRecord['status']) =>
    s === 'ok'
      ? '<span style="color:#047857;font-weight:600;">Đạt</span>'
      : s === 'issue'
        ? '<span style="color:#b91c1c;font-weight:600;">Bất thường</span>'
        : '<span style="color:#64748b;">Chưa kiểm tra</span>';

  const rows = items
    .map((it, idx) => {
      const title = itemTitle(report.shift_type, it);
      const note = it.note ? `<br/><span style="color:#475569;">Ghi chú: ${escapeHtml(it.note)}</span>` : '';
      const photos = it.photoCount > 0 ? `<br/><span style="color:#475569;">${it.photoCount} ảnh</span>` : '';
      const bg = it.status === 'issue' ? 'background:#fef2f2;' : '';
      return `<tr style="${bg}">
        <td style="padding:6px 8px;border:1px solid #e2e8f0;text-align:center;">${idx + 1}</td>
        <td style="padding:6px 8px;border:1px solid #e2e8f0;">${escapeHtml(title)}${note}${photos}</td>
        <td style="padding:6px 8px;border:1px solid #e2e8f0;white-space:nowrap;">${statusCell(it.status)}</td>
      </tr>`;
    })
    .join('');

  const html = wrapEmailHtml(
    `Báo cáo ${meta.shortLabel} · ${dateVn}`,
    `<p>Tòa nhà: <strong>${escapeHtml(buildingName)}</strong></p>
     <table style="border-collapse:collapse;font-size:14px;margin:8px 0 16px;">
       <tr><td style="padding:2px 12px 2px 0;color:#64748b;">Ca trực</td><td><strong>${escapeHtml(meta.fullTitle)}</strong></td></tr>
       <tr><td style="padding:2px 12px 2px 0;color:#64748b;">Người kiểm tra</td><td><strong>${escapeHtml(report.guard_name)}</strong></td></tr>
       <tr><td style="padding:2px 12px 2px 0;color:#64748b;">Nộp lúc</td><td>${escapeHtml(submittedAt)} · ${timing} (hạn ${escapeHtml(meta.deadlineLabel)})</td></tr>
       <tr><td style="padding:2px 12px 2px 0;color:#64748b;">Kết quả</td><td><strong style="color:${report.issue_count > 0 ? '#b91c1c' : '#047857'};">${escapeHtml(result)}</strong> · hoàn thành ${report.completed_count}/${total} mục</td></tr>
     </table>
     <table style="width:100%;border-collapse:collapse;font-size:13px;">
       <thead><tr style="background:#f1f5f9;text-align:left;">
         <th style="padding:6px 8px;border:1px solid #e2e8f0;">#</th>
         <th style="padding:6px 8px;border:1px solid #e2e8f0;">Hạng mục</th>
         <th style="padding:6px 8px;border:1px solid #e2e8f0;">Kết quả</th>
       </tr></thead>
       <tbody>${rows}</tbody>
     </table>
     <p style="margin-top:12px;color:#475569;">${
       hasPdf
         ? 'Biên bản PDF (kèm ảnh hiện trường) được đính kèm trong email này.'
         : 'Biên bản PDF chưa được tạo từ thiết bị của bảo vệ; xem chi tiết và ảnh trên ứng dụng.'
     }</p>`,
    appUrl,
  );

  const textLines = [
    `Báo cáo ${meta.shortLabel} · ${dateVn} · ${buildingName}`,
    `Người kiểm tra: ${report.guard_name}`,
    `Nộp lúc ${submittedAt} · ${timing} (hạn ${meta.deadlineLabel})`,
    `Kết quả: ${result} · hoàn thành ${report.completed_count}/${total} mục`,
    '',
    ...items.map(
      (it, idx) =>
        `${idx + 1}. [${it.status === 'ok' ? 'ĐẠT' : it.status === 'issue' ? 'BẤT THƯỜNG' : 'CHƯA KIỂM TRA'}] ${itemTitle(report.shift_type, it)}${
          it.note ? ` — ${it.note}` : ''
        }`,
    ),
    '',
    appUrl,
  ];
  return { subject, html, text: textLines.join('\n') };
}

export interface SubmitEmailResult {
  recipientCount: number;
  sentCount: number;
  skippedCount: number;
  failedCount: number;
}

/** Sends the report email (with the PDF when given) and marks it sent. Call only after claimSubmitEmail(). */
export async function deliverSubmitEmail(
  reportId: string,
  appUrl: string,
  pdf?: EmailAttachment,
): Promise<SubmitEmailResult> {
  const db = getDb();
  const result: SubmitEmailResult = { recipientCount: 0, sentCount: 0, skippedCount: 0, failedCount: 0 };
  try {
    const report = db.prepare('SELECT * FROM shift_reports WHERE report_id = ?').get(reportId) as ReportRow | undefined;
    if (!report) return result;
    const config = db.prepare('SELECT building_name FROM export_config WHERE id = 1').get() as
      | { building_name: string }
      | undefined;
    const recipients = recipientsFor(report.issue_count);
    result.recipientCount = recipients.length;
    const { subject, html, text } = buildSubmittedReportEmail(
      report,
      config?.building_name || 'An Ninh Ca Trực',
      appUrl,
      Boolean(pdf),
    );
    for (const to of recipients) {
      const r = await sendEmail({ to, subject, html, text, attachments: pdf ? [pdf] : undefined });
      if (r.ok) result.sentCount++;
      else if (r.skipped) result.skippedCount++;
      else result.failedCount++;
    }
  } finally {
    db.prepare("UPDATE shift_reports SET submit_email_status = 'sent' WHERE report_id = ?").run(reportId);
  }
  return result;
}

/** Fallback (cron, every minute): send overdue report emails without a PDF. */
export async function sendOverdueSubmitEmails(appUrl: string, now = new Date()): Promise<number> {
  const due = getDb()
    .prepare("SELECT report_id FROM shift_reports WHERE submit_email_status = 'pending' AND submit_email_due_at <= ?")
    .all(now.toISOString()) as { report_id: string }[];
  let count = 0;
  for (const { report_id } of due) {
    if (!claimSubmitEmail(report_id)) continue;
    await deliverSubmitEmail(report_id, appUrl);
    count++;
  }
  if (count > 0 && !isSmtpConfigured()) console.log(`[mail] ${count} report email(s) skipped: SMTP not configured.`);
  return count;
}
