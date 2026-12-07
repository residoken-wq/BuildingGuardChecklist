import { sanitizeId, type ShiftSettings } from '../constants/checklist';
import type {
  AssignedShift,
  ChecklistItemRecord,
  ExportConfig,
  ExportFormat,
  ExportHistoryRecord,
  ExportMode,
  GuardRosterEntry,
  IncidentPhoto,
  PeriodType,
  RecipientFrequency,
  RecipientScope,
  ReportRecipient,
  ShiftReport,
  ShiftType,
  UserRole,
} from '../types';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Lỗi máy chủ (${res.status})`);
  }
  return data as T;
}

export function summarizeItems(items: ChecklistItemRecord[]) {
  const normalized = items.map((item, idx) => ({
    itemIndex: item.itemIndex || idx + 1,
    status: item.status || 'pending',
    completedAt: item.completedAt || '',
    note: (item.note || '').slice(0, 1000),
    photoCount: item.photoCount || 0,
  }));
  const completedCount = normalized.filter((i) => i.status !== 'pending').length;
  const okCount = normalized.filter((i) => i.status === 'ok').length;
  const issueCount = normalized.filter((i) => i.status === 'issue').length;
  return { items: normalized, completedCount, okCount, issueCount };
}

export function buildReportId(date: string, shiftType: ShiftType, uid: string): string {
  return sanitizeId(`${date}_${shiftType}_${uid}`);
}

export async function updateOwnProfileShift(
  _uid: string,
  displayName: string,
  assignedShift: AssignedShift,
): Promise<void> {
  await apiJson('/api/users/me/shift', {
    method: 'PATCH',
    body: JSON.stringify({ displayName, assignedShift }),
  });
}

export async function listShiftReportsForRole(
  _role: UserRole,
  _uid: string,
  _recipientScope?: RecipientScope,
  from?: string,
  to?: string,
): Promise<ShiftReport[]> {
  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiJson<ShiftReport[]>(`/api/reports${query}`);
}

export async function createOrSaveDraftShiftReport(params: {
  reportId: string;
  date: string;
  shiftType: ShiftType;
  guardUid: string;
  guardName: string;
  guardEmail: string;
  items: ChecklistItemRecord[];
  isExisting: boolean;
}): Promise<ShiftReport> {
  return apiJson<ShiftReport>(`/api/reports/${encodeURIComponent(params.reportId)}/draft`, {
    method: 'PUT',
    body: JSON.stringify({
      date: params.date,
      shiftType: params.shiftType,
      items: params.items,
    }),
  });
}

export async function submitShiftReport(params: {
  reportId: string;
  date: string;
  shiftType: ShiftType;
  guardUid: string;
  guardName: string;
  guardEmail: string;
  items: ChecklistItemRecord[];
  isExisting: boolean;
}): Promise<ShiftReport & { emailPending?: boolean }> {
  return apiJson<ShiftReport & { emailPending?: boolean }>(`/api/reports/${encodeURIComponent(params.reportId)}/submit`, {
    method: 'POST',
    body: JSON.stringify({
      date: params.date,
      shiftType: params.shiftType,
      items: params.items,
    }),
  });
}

export async function adminUpdateReportFollowup(
  reportId: string,
  params: {
    incidentResolved: boolean;
    adminNote: string;
    status?: 'in_progress' | 'submitted';
  },
): Promise<void> {
  await apiJson(`/api/reports/${encodeURIComponent(reportId)}/followup`, {
    method: 'PATCH',
    body: JSON.stringify(params),
  });
}

export async function adminDeleteReport(reportId: string): Promise<void> {
  await apiJson(`/api/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
  });
}

export async function listIncidentPhotos(reportId: string): Promise<IncidentPhoto[]> {
  return apiJson<IncidentPhoto[]>(`/api/reports/${encodeURIComponent(reportId)}/photos`);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function uploadIncidentPhoto(params: {
  reportId: string;
  itemIndex: number;
  caption: string;
  dataUrl: string;
}): Promise<IncidentPhoto> {
  const form = new FormData();
  const blob = dataUrlToBlob(params.dataUrl);
  form.append('photo', blob, `incident_${params.itemIndex}.jpg`);
  form.append('itemIndex', String(params.itemIndex));
  form.append('caption', params.caption);

  const res = await fetch(`/api/reports/${encodeURIComponent(params.reportId)}/photos`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || 'Không thể tải ảnh lên.');
  }
  return data as IncidentPhoto;
}

export async function removeIncidentPhoto(reportId: string, photoId: string): Promise<void> {
  await apiJson(
    `/api/reports/${encodeURIComponent(reportId)}/photos/${encodeURIComponent(photoId)}`,
    { method: 'DELETE' },
  );
}

export async function listReportRecipients(): Promise<ReportRecipient[]> {
  return apiJson<ReportRecipient[]>('/api/recipients');
}

export async function upsertReportRecipient(params: {
  email: string;
  fullName: string;
  department: string;
  scope: RecipientScope;
  frequency: RecipientFrequency;
  preferredFormat: ExportFormat;
  active: boolean;
  isUpdate?: boolean;
}): Promise<ReportRecipient> {
  return apiJson<ReportRecipient>('/api/recipients', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function deleteReportRecipient(recipientId: string): Promise<void> {
  await apiJson(`/api/recipients/${encodeURIComponent(recipientId)}`, {
    method: 'DELETE',
  });
}

export async function listGuardRoster(): Promise<GuardRosterEntry[]> {
  return apiJson<GuardRosterEntry[]>('/api/users');
}

/** Creates a user (server sends the invite email). For an existing email, fields not sent keep their value. */
export async function upsertGuardRoster(params: {
  email: string;
  fullName: string;
  assignedShift: AssignedShift;
  active: boolean;
  role?: UserRole;
  allowedIps?: string;
  /** Login phone; an account needs an email or a phone. */
  phone?: string;
  /** Starting password set by the admin (required for phone-only accounts); skips the invite email. */
  password?: string;
}): Promise<GuardRosterEntry & { inviteLink?: string | null }> {
  return apiJson<GuardRosterEntry & { inviteLink?: string | null }>('/api/users', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function updateUserAccount(
  userId: string,
  patch: Partial<{
    fullName: string;
    role: UserRole;
    assignedShift: AssignedShift;
    active: boolean;
    allowedIps: string;
    phone: string;
    /** New password set by the admin; omit to keep the current one. */
    password: string;
  }>,
): Promise<GuardRosterEntry> {
  return apiJson<GuardRosterEntry>(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function resendUserInvite(
  userId: string,
): Promise<{ ok: boolean; inviteLink: string; emailed: boolean }> {
  return apiJson(`/api/users/${encodeURIComponent(userId)}/invite`, { method: 'POST' });
}

export async function deleteGuardRoster(rosterId: string): Promise<void> {
  await apiJson(`/api/users/${encodeURIComponent(rosterId)}`, {
    method: 'DELETE',
  });
}

export async function getExportConfig(): Promise<ExportConfig> {
  return apiJson<ExportConfig>('/api/export-config');
}

export async function saveExportConfig(
  config: Omit<ExportConfig, 'updatedBy' | 'updatedAt'>,
): Promise<ExportConfig> {
  return apiJson<ExportConfig>('/api/export-config', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
}

export async function listExportHistory(): Promise<ExportHistoryRecord[]> {
  return apiJson<ExportHistoryRecord[]>('/api/export-history');
}

export async function logExportHistory(params: {
  periodType: 'single' | PeriodType;
  periodLabel: string;
  format: ExportFormat;
  mode: ExportMode;
  reportCount: number;
  recipientCount: number;
  exportedByName: string;
}): Promise<void> {
  await apiJson('/api/export-history', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function seedSampleShiftData(): Promise<number> {
  if (import.meta.env.PROD) return 0;
  return 0;
}

export interface EmailLogEntry {
  id: number;
  to_email: string;
  subject: string;
  status: 'sent' | 'failed' | 'skipped';
  error: string;
  created_at: string;
}

export async function sendReportEmail(params: {
  toEmails: string[];
  subject: string;
  bodyText: string;
  pdfBase64?: string;
  pdfFilename?: string;
}): Promise<{ ok: boolean; sentCount: number; skippedCount: number; failedCount: number }> {
  return apiJson('/api/email/send-report', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

/** After submit: hands the report PDF to the server, which emails it to the recipient list. */
export async function sendSubmittedReportEmail(
  reportId: string,
  pdfBase64: string,
  pdfFilename: string,
): Promise<{ ok: boolean; alreadyHandled?: boolean; recipientCount?: number; sentCount?: number; skippedCount?: number; failedCount?: number }> {
  return apiJson(`/api/reports/${encodeURIComponent(reportId)}/email`, {
    method: 'POST',
    body: JSON.stringify({ pdfBase64, pdfFilename }),
  });
}

export async function sendTestEmail(
  toEmail?: string,
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  return apiJson('/api/email/test', {
    method: 'POST',
    body: JSON.stringify({ toEmail }),
  });
}

export async function listEmailLogs(): Promise<EmailLogEntry[]> {
  return apiJson<EmailLogEntry[]>('/api/email/logs');
}

// ---------------- Shift settings ----------------

export async function getShiftConfig(): Promise<Record<ShiftType, ShiftSettings>> {
  return apiJson<Record<ShiftType, ShiftSettings>>('/api/shift-config');
}

export async function saveShiftConfig(
  shiftType: ShiftType,
  settings: ShiftSettings,
): Promise<Record<ShiftType, ShiftSettings>> {
  return apiJson<Record<ShiftType, ShiftSettings>>(`/api/shift-config/${shiftType}`, {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export async function resetShiftConfig(shiftType: ShiftType): Promise<Record<ShiftType, ShiftSettings>> {
  return apiJson<Record<ShiftType, ShiftSettings>>(`/api/shift-config/${shiftType}`, { method: 'DELETE' });
}

// ---------------- Activity history ----------------

export interface ActivityEntry {
  id: number;
  userId: string;
  userLabel: string;
  action: string;
  target: string;
  detail: string;
  ip: string;
  createdAt: string;
}

export async function listActivity(params: {
  userId?: string;
  before?: number | null;
  limit?: number;
}): Promise<{ retentionDays: number; entries: ActivityEntry[]; nextBefore: number | null }> {
  const q = new URLSearchParams();
  if (params.userId) q.set('userId', params.userId);
  if (params.before) q.set('before', String(params.before));
  q.set('limit', String(params.limit ?? 50));
  return apiJson(`/api/activity?${q.toString()}`);
}
