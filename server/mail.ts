import nodemailer from 'nodemailer';
import { getDb } from './db';
import { SHIFT_DEFINITIONS } from '../src/constants/checklist';
import type { ChecklistItemRecord, ShiftType } from '../src/types';

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface SendEmailResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

export function isSmtpConfigured(): boolean {
  const host = (process.env.SMTP_HOST || '').trim();
  return Boolean(host && host !== 'smtp.example.com');
}

function getTransporter() {
  const host = process.env.SMTP_HOST || '';
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true';
  const user = process.env.SMTP_USER || '';
  const pass = process.env.SMTP_PASS || '';

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass } : undefined,
  });
}

function logEmail(to: string, subject: string, status: 'sent' | 'failed' | 'skipped', error = ''): void {
  try {
    getDb()
      .prepare('INSERT INTO email_log (to_email, subject, status, error, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(to, subject.slice(0, 300), status, error.slice(0, 500), new Date().toISOString());
  } catch (err) {
    console.error('[mail] Failed to write email_log:', err);
  }
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function wrapEmailHtml(title: string, bodyHtml: string, appUrl?: string): string {
  const linkHtml = appUrl
    ? `<p style="margin-top:20px;"><a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:10px 18px;background:#0f172a;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">Mở An Ninh Ca Trực</a></p>`
    : '';
  return `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:16px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
    <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;">${escapeHtml(title)}</h2>
    <div style="font-size:14px;line-height:1.6;color:#334155;">
      ${bodyHtml}
    </div>
    ${linkHtml}
    <hr style="margin:24px 0 12px;border:none;border-top:1px solid #e2e8f0;">
    <p style="margin:0;font-size:12px;color:#64748b;">Hệ thống An Ninh Ca Trực · Email tự động</p>
  </div>
</body>
</html>`;
}

export async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: EmailAttachment[];
}): Promise<SendEmailResult> {
  const { to, subject, html, text, attachments } = params;
  if (!isSmtpConfigured()) {
    logEmail(to, subject, 'skipped', 'SMTP chưa cấu hình (SMTP_HOST trống hoặc mặc định)');
    return { ok: false, skipped: true, error: 'SMTP chưa cấu hình.' };
  }

  const from = process.env.MAIL_FROM || 'An Ninh Ca Truc <noreply@example.com>';
  try {
    const transporter = getTransporter();
    await transporter.sendMail({
      from,
      to,
      subject,
      text,
      html,
      attachments,
    });
    logEmail(to, subject, 'sent');
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[mail] Failed to send email to ${to}:`, msg);
    logEmail(to, subject, 'failed', msg);
    return { ok: false, error: msg };
  }
}

export async function sendInviteEmail(to: string, displayName: string, link: string): Promise<SendEmailResult> {
  const subject = '[An Ninh Ca Trực] Mời kích hoạt tài khoản';
  const html = wrapEmailHtml(
    'Kích hoạt tài khoản An Ninh Ca Trực',
    `<p>Xin chào <strong>${escapeHtml(displayName)}</strong>,</p>
     <p>Quản trị viên đã tạo tài khoản cho bạn trên hệ thống <strong>An Ninh Ca Trực</strong>.</p>
     <p>Vui lòng nhấn nút bên dưới để đặt mật khẩu (liên kết có hiệu lực trong 72 giờ):</p>`,
    link,
  );
  return sendEmail({ to, subject, html, text: `Đặt mật khẩu tại: ${link}` });
}

export async function sendResetPasswordEmail(to: string, displayName: string, link: string): Promise<SendEmailResult> {
  const subject = '[An Ninh Ca Trực] Đặt lại mật khẩu';
  const html = wrapEmailHtml(
    'Yêu cầu đặt lại mật khẩu',
    `<p>Xin chào <strong>${escapeHtml(displayName)}</strong>,</p>
     <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Liên kết có hiệu lực trong 1 giờ:</p>`,
    link,
  );
  return sendEmail({ to, subject, html, text: `Đặt lại mật khẩu tại: ${link}` });
}

export async function sendInstantIssueAlert(
  report: {
    report_id: string;
    date: string;
    shift_type: ShiftType;
    guard_name: string;
    issue_count: number;
    items: string;
  },
  appUrl: string,
): Promise<void> {
  if (report.issue_count <= 0) return;
  const db = getDb();
  const recipients = db
    .prepare("SELECT email, full_name FROM report_recipients WHERE active = 1 AND frequency = 'instant_issue'")
    .all() as { email: string; full_name: string }[];

  if (recipients.length === 0) return;

  let items: ChecklistItemRecord[] = [];
  try {
    items = JSON.parse(report.items) as ChecklistItemRecord[];
  } catch {
    items = [];
  }

  const meta = SHIFT_DEFINITIONS[report.shift_type];
  // Items are numbered by position; the title comes from the report's own snapshot when present.
  const issueLines = items
    .map((i, idx) => ({ i, no: idx + 1 }))
    .filter(({ i }) => i.status === 'issue')
    .map(({ i, no }) => {
      const title = i.title || meta.items.find((t) => t.itemIndex === i.itemIndex)?.title || '';
      return `<li><strong>Mục ${no}: ${escapeHtml(title)}</strong><br/>Ghi chú: ${escapeHtml(i.note || 'Không có mô tả')}</li>`;
    })
    .join('');

  const subject = `[Cảnh báo sự cố] ${report.date} - ${meta.shortLabel} (${report.issue_count} bất thường)`;
  const html = wrapEmailHtml(
    'Cảnh báo bất thường ca trực',
    `<p>Bảo vệ <strong>${escapeHtml(report.guard_name)}</strong> vừa nộp báo cáo <strong>${escapeHtml(meta.shortLabel)}</strong> ngày <strong>${escapeHtml(report.date)}</strong> với <strong>${report.issue_count}</strong> mục bất thường:</p>
     <ul>${issueLines}</ul>`,
    appUrl,
  );

  for (const r of recipients) {
    await sendEmail({ to: r.email, subject, html });
  }
}

export async function sendDigestSummary(
  frequency: 'daily' | 'weekly' | 'monthly',
  fromDate: string,
  toDate: string,
  periodLabel: string,
  appUrl: string,
): Promise<void> {
  const db = getDb();
  const recipients = db
    .prepare('SELECT email, scope FROM report_recipients WHERE active = 1 AND frequency = ?')
    .all(frequency) as { email: string; scope: 'all' | 'issues_only' }[];

  if (recipients.length === 0) return;

  const config = db.prepare('SELECT building_name FROM export_config WHERE id = 1').get() as
    | { building_name: string }
    | undefined;
  const buildingName = config?.building_name || 'An Ninh Ca Trực';

  const reports = db
    .prepare(
      `SELECT date, shift_type, guard_name, status, ok_count, issue_count, on_time,
              json_array_length(items) AS item_count
       FROM shift_reports WHERE date >= ? AND date <= ? ORDER BY date DESC, shift_type ASC`,
    )
    .all(fromDate, toDate) as {
    date: string;
    shift_type: ShiftType;
    guard_name: string;
    status: string;
    ok_count: number;
    issue_count: number;
    on_time: number;
    item_count: number;
  }[];

  for (const r of recipients) {
    const filtered = r.scope === 'issues_only' ? reports.filter((rep) => rep.issue_count > 0) : reports;
    if (r.scope === 'issues_only' && filtered.length === 0) continue;

    const totalIssues = filtered.reduce((acc, rep) => acc + rep.issue_count, 0);
    const rowsHtml =
      filtered.length === 0
        ? '<p>Không có báo cáo nào trong kỳ này.</p>'
        : `<table style="width:100%;border-collapse:collapse;font-size:13px;">
            <thead>
              <tr style="background:#f1f5f9;text-align:left;">
                <th style="padding:8px;border:1px solid #e2e8f0;">Ngày</th>
                <th style="padding:8px;border:1px solid #e2e8f0;">Ca</th>
                <th style="padding:8px;border:1px solid #e2e8f0;">Bảo vệ</th>
                <th style="padding:8px;border:1px solid #e2e8f0;">Kết quả</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (rep) => `<tr>
                    <td style="padding:8px;border:1px solid #e2e8f0;">${escapeHtml(rep.date)}</td>
                    <td style="padding:8px;border:1px solid #e2e8f0;">${escapeHtml(SHIFT_DEFINITIONS[rep.shift_type]?.shortLabel || rep.shift_type)}</td>
                    <td style="padding:8px;border:1px solid #e2e8f0;">${escapeHtml(rep.guard_name)}</td>
                    <td style="padding:8px;border:1px solid #e2e8f0;">${rep.issue_count > 0 ? `${rep.issue_count} bất thường` : `Đạt ${rep.ok_count}/${rep.item_count}`}</td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>`;

    const subject = `[Tổng hợp ${periodLabel}] ${buildingName} (${filtered.length} ca, ${totalIssues} bất thường)`;
    const html = wrapEmailHtml(
      `Tổng hợp báo cáo ca trực · ${periodLabel}`,
      `<p>Tòa nhà: <strong>${escapeHtml(buildingName)}</strong></p>
       <p>Tổng số ca: <strong>${filtered.length}</strong> · Tổng bất thường: <strong>${totalIssues}</strong></p>
       ${rowsHtml}`,
      appUrl,
    );

    await sendEmail({ to: r.email, subject, html });
  }
}
