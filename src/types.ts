export type ShiftType = 'morning' | 'evening';
export type AssignedShift = 'morning' | 'evening' | 'both';
export type ItemStatus = 'pending' | 'ok' | 'issue';
export type ReportStatus = 'in_progress' | 'submitted';
export type RecipientScope = 'all' | 'issues_only';
export type RecipientFrequency = 'daily' | 'weekly' | 'monthly' | 'instant_issue';
export type ExportFormat = 'pdf' | 'image' | 'both';
export type ExportMode = 'manual' | 'auto';
export type PeriodType = 'daily' | 'weekly' | 'monthly';

export type UserRole = 'admin' | 'recipient' | 'guard';

export interface ChecklistTemplateItem {
  itemIndex: number;
  title: string;
  hint?: string;
  requiresNoteHint?: string;
}

export interface ChecklistItemRecord {
  itemIndex: number;
  /** Item title at the time of the report (templates are editable by admins). */
  title?: string;
  status: ItemStatus;
  completedAt: string; // ISO string or ''
  note: string;
  photoCount: number;
}

export interface ShiftReport {
  reportId: string;
  date: string; // YYYY-MM-DD
  shiftType: ShiftType;
  shiftLabel: string;
  guardUid: string;
  guardName: string;
  guardEmail: string;
  status: ReportStatus;
  items: ChecklistItemRecord[];
  completedCount: number;
  okCount: number;
  issueCount: number;
  onTime: boolean;
  submittedAt: string; // ISO string or ''
  incidentResolved: boolean;
  adminNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface IncidentPhoto {
  photoId: string;
  reportId: string;
  itemIndex: number;
  caption: string;
  dataUrl: string;
  capturedAt: string;
  uploadedBy: string;
  createdAt?: unknown;
}

export interface ReportRecipient {
  recipientId: string;
  email: string;
  fullName: string;
  department: string;
  scope: RecipientScope;
  frequency: RecipientFrequency;
  preferredFormat: ExportFormat;
  active: boolean;
  addedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

/** A user account (guard, admin or recipient) as returned by GET /api/users. */
export interface GuardRosterEntry {
  rosterId: string;
  email: string;
  fullName: string;
  assignedShift: AssignedShift;
  active: boolean;
  role?: UserRole;
  /** Login phone number (0xxxxxxxxx); '' if none. Phone-only accounts have email ''. */
  phone?: string;
  /** Comma-separated IPs / CIDR ranges allowed to use this account; '' = any IP. */
  allowedIps?: string;
  lastLoginAt?: string;
  lastLoginIp?: string;
  /** false = invite not accepted yet (no password set). */
  hasPassword?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  assignedShift: AssignedShift;
  phone?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExportConfig {
  autoExportOnSubmit: boolean;
  /** Email summary + PDF to the recipient list when a guard submits. */
  emailOnSubmit: boolean;
  defaultFormat: ExportFormat;
  dailySummaryEnabled: boolean;
  dailySummaryTime: string;
  weeklySummaryEnabled: boolean;
  weeklySummaryDay: string;
  monthlySummaryEnabled: boolean;
  buildingName: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface ExportHistoryRecord {
  exportId: string;
  periodType: 'single' | PeriodType;
  periodLabel: string;
  format: ExportFormat;
  mode: ExportMode;
  reportCount: number;
  recipientCount: number;
  exportedByUid: string;
  exportedByName: string;
  createdAt?: unknown;
}
