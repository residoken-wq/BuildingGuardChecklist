import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  createEmptyItems,
  DEFAULT_EXPORT_CONFIG,
  emailToDocId,
  evaluateOnTime,
  sanitizeId,
  SHIFT_DEFINITIONS,
} from '../constants/checklist';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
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
  UserProfile,
} from '../types';
import { formatDateISO, shiftDateByDays } from '../utils/format';

function clampString(val: string, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function normalizeItems(items: ChecklistItemRecord[]): ChecklistItemRecord[] {
  const byIdx = new Map(items.map((it) => [it.itemIndex, it]));
  return Array.from({ length: 8 }, (_, idx) => {
    const itemIndex = idx + 1;
    const raw = byIdx.get(itemIndex);
    const status = raw?.status === 'ok' || raw?.status === 'issue' ? raw.status : 'pending';
    return {
      itemIndex,
      status,
      completedAt: clampString(raw?.completedAt ?? '', 40),
      note: clampString(raw?.note ?? '', 500),
      photoCount: Math.max(0, Math.min(10, Math.floor(Number(raw?.photoCount ?? 0)))),
    };
  });
}

export function summarizeItems(items: ChecklistItemRecord[]) {
  const normalized = normalizeItems(items);
  let completedCount = 0;
  let okCount = 0;
  let issueCount = 0;
  for (const item of normalized) {
    if (item.status === 'ok') {
      completedCount++;
      okCount++;
    } else if (item.status === 'issue') {
      completedCount++;
      issueCount++;
    }
  }
  return { items: normalized, completedCount, okCount, issueCount };
}

export function buildReportId(date: string, shiftType: ShiftType, uid: string): string {
  return sanitizeId(`${date}_${shiftType}_${uid.slice(0, 8)}`);
}

// ============================================================================
// User Profile & Roster Lookups
// ============================================================================
export async function ensureUserProfile(
  uid: string,
  email: string,
  displayName: string,
  assignedShift: AssignedShift,
): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const payload = {
      uid,
      displayName: clampString(displayName || email.split('@')[0] || 'Bảo vệ', 120),
      email: clampString(email.toLowerCase(), 200),
      assignedShift,
      phone: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return payload as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOwnProfileShift(uid: string, displayName: string, assignedShift: AssignedShift) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clampString(displayName, 120),
      assignedShift,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function checkIsRegisteredAdmin(uid: string): Promise<boolean> {
  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchOwnRecipientRecord(email: string): Promise<ReportRecipient | null> {
  const recipientId = emailToDocId(email);
  const path = `reportRecipients/${recipientId}`;
  try {
    const snap = await getDoc(doc(db, 'reportRecipients', recipientId));
    if (!snap.exists()) return null;
    const data = snap.data() as ReportRecipient;
    return data.active ? data : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchOwnRosterRecord(email: string): Promise<GuardRosterEntry | null> {
  const rosterId = emailToDocId(email);
  const path = `guardRoster/${rosterId}`;
  try {
    const snap = await getDoc(doc(db, 'guardRoster', rosterId));
    if (!snap.exists()) return null;
    const data = snap.data() as GuardRosterEntry;
    return data.active ? data : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

// ============================================================================
// Shift Reports
// ============================================================================
export async function listShiftReportsForRole(
  role: 'admin' | 'recipient' | 'guard',
  uid: string,
  recipientScope?: RecipientScope,
): Promise<ShiftReport[]> {
  const path = 'shiftReports';
  try {
    let q;
    if (role === 'admin') {
      q = query(collection(db, path), orderBy('date', 'desc'), limit(200));
    } else if (role === 'recipient') {
      if (recipientScope === 'issues_only') {
        q = query(collection(db, path), where('issueCount', '>', 0), limit(200));
      } else {
        q = query(collection(db, path), orderBy('date', 'desc'), limit(200));
      }
    } else {
      q = query(collection(db, path), where('guardUid', '==', uid), limit(60));
    }

    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as ShiftReport);
    list.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.shiftType !== b.shiftType) return a.shiftType === 'evening' ? -1 : 1;
      return (b.submittedAt || '').localeCompare(a.submittedAt || '');
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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
  const { reportId, date, shiftType, guardUid, guardName, guardEmail, items, isExisting } = params;
  const path = `shiftReports/${reportId}`;
  const summary = summarizeItems(items);
  const shiftMeta = SHIFT_DEFINITIONS[shiftType];
  const safeGuardName = clampString(guardName || guardEmail.split('@')[0] || 'Bảo vệ', 120);

  try {
    const ref = doc(db, 'shiftReports', reportId);
    if (!isExisting) {
      const payload = {
        reportId,
        date,
        shiftType,
        shiftLabel: clampString(shiftMeta.fullTitle, 100),
        guardUid,
        guardName: safeGuardName,
        guardEmail: clampString(guardEmail.toLowerCase(), 200),
        status: 'in_progress' as const,
        items: summary.items,
        completedCount: summary.completedCount,
        okCount: summary.okCount,
        issueCount: summary.issueCount,
        onTime: true,
        submittedAt: '',
        incidentResolved: false,
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return payload;
    } else {
      await updateDoc(ref, {
        items: summary.items,
        completedCount: summary.completedCount,
        okCount: summary.okCount,
        issueCount: summary.issueCount,
        guardName: safeGuardName,
        updatedAt: serverTimestamp(),
      });
      const updated = await getDoc(ref);
      return updated.data() as ShiftReport;
    }
  } catch (error) {
    handleFirestoreError(error, isExisting ? OperationType.UPDATE : OperationType.CREATE, path);
  }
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
}): Promise<ShiftReport> {
  const { reportId, date, shiftType, guardUid, guardName, guardEmail, items, isExisting } = params;
  const path = `shiftReports/${reportId}`;
  const summary = summarizeItems(items);
  const now = new Date();
  const submittedAt = now.toISOString();
  const onTime = evaluateOnTime(shiftType, date, now);
  const shiftMeta = SHIFT_DEFINITIONS[shiftType];
  const safeGuardName = clampString(guardName || guardEmail.split('@')[0] || 'Bảo vệ', 120);

  try {
    const ref = doc(db, 'shiftReports', reportId);
    if (!isExisting) {
      const payload = {
        reportId,
        date,
        shiftType,
        shiftLabel: clampString(shiftMeta.fullTitle, 100),
        guardUid,
        guardName: safeGuardName,
        guardEmail: clampString(guardEmail.toLowerCase(), 200),
        status: 'submitted' as const,
        items: summary.items,
        completedCount: summary.completedCount,
        okCount: summary.okCount,
        issueCount: summary.issueCount,
        onTime,
        submittedAt,
        incidentResolved: false,
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return payload;
    } else {
      await updateDoc(ref, {
        items: summary.items,
        completedCount: summary.completedCount,
        okCount: summary.okCount,
        issueCount: summary.issueCount,
        status: 'submitted',
        onTime,
        submittedAt,
        guardName: safeGuardName,
        updatedAt: serverTimestamp(),
      });
      const updated = await getDoc(ref);
      return updated.data() as ShiftReport;
    }
  } catch (error) {
    handleFirestoreError(error, isExisting ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function adminUpdateReportFollowup(
  reportId: string,
  updates: { incidentResolved: boolean; adminNote: string; status?: 'in_progress' | 'submitted' },
): Promise<void> {
  const path = `shiftReports/${reportId}`;
  try {
    const payload: Record<string, unknown> = {
      incidentResolved: updates.incidentResolved,
      adminNote: clampString(updates.adminNote, 500),
      updatedAt: serverTimestamp(),
    };
    if (updates.status) {
      payload.status = updates.status;
    }
    await updateDoc(doc(db, 'shiftReports', reportId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteReport(reportId: string): Promise<void> {
  const path = `shiftReports/${reportId}`;
  try {
    const photos = await listIncidentPhotos(reportId);
    for (const p of photos) {
      await deleteDoc(doc(db, 'shiftReports', reportId, 'incidentPhotos', p.photoId));
    }
    await deleteDoc(doc(db, 'shiftReports', reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Incident Photos Subcollection
// ============================================================================
export async function listIncidentPhotos(reportId: string): Promise<IncidentPhoto[]> {
  const path = `shiftReports/${reportId}/incidentPhotos`;
  try {
    const q = query(collection(db, 'shiftReports', reportId, 'incidentPhotos'), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as IncidentPhoto)
      .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function uploadIncidentPhoto(params: {
  reportId: string;
  itemIndex: number;
  caption: string;
  dataUrl: string;
}): Promise<IncidentPhoto> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Chưa đăng nhập');
  const photoId = sanitizeId(`ph_${params.itemIndex}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const path = `shiftReports/${params.reportId}/incidentPhotos/${photoId}`;
  const capturedAt = new Date().toISOString();

  const payload = {
    photoId,
    reportId: params.reportId,
    itemIndex: params.itemIndex,
    caption: clampString(params.caption, 200),
    dataUrl: params.dataUrl,
    capturedAt,
    uploadedBy: uid,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'shiftReports', params.reportId, 'incidentPhotos', photoId), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeIncidentPhoto(reportId: string, photoId: string): Promise<void> {
  const path = `shiftReports/${reportId}/incidentPhotos/${photoId}`;
  try {
    await deleteDoc(doc(db, 'shiftReports', reportId, 'incidentPhotos', photoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Report Recipients (Admin Managed)
// ============================================================================
export async function listReportRecipients(): Promise<ReportRecipient[]> {
  const path = 'reportRecipients';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ReportRecipient)
      .sort((a, b) => a.email.localeCompare(b.email));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Chưa đăng nhập');
  const cleanEmail = clampString(params.email.toLowerCase(), 200);
  const recipientId = emailToDocId(cleanEmail);
  const path = `reportRecipients/${recipientId}`;

  try {
    const ref = doc(db, 'reportRecipients', recipientId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const updatePayload = {
        email: cleanEmail,
        fullName: clampString(params.fullName, 120),
        department: clampString(params.department, 120),
        scope: params.scope,
        frequency: params.frequency,
        preferredFormat: params.preferredFormat,
        active: params.active,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(ref, updatePayload);
      const fresh = await getDoc(ref);
      return fresh.data() as ReportRecipient;
    } else {
      const createPayload = {
        recipientId,
        email: cleanEmail,
        fullName: clampString(params.fullName, 120),
        department: clampString(params.department, 120),
        scope: params.scope,
        frequency: params.frequency,
        preferredFormat: params.preferredFormat,
        active: params.active,
        addedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, createPayload);
      return createPayload;
    }
  } catch (error) {
    handleFirestoreError(error, params.isUpdate ? OperationType.UPDATE : OperationType.WRITE, path);
  }
}

export async function deleteReportRecipient(recipientId: string): Promise<void> {
  const path = `reportRecipients/${recipientId}`;
  try {
    await deleteDoc(doc(db, 'reportRecipients', recipientId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Guard Shift Roster (Admin Managed)
// ============================================================================
export async function listGuardRoster(): Promise<GuardRosterEntry[]> {
  const path = 'guardRoster';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as GuardRosterEntry)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertGuardRoster(params: {
  email: string;
  fullName: string;
  assignedShift: AssignedShift;
  active: boolean;
}): Promise<GuardRosterEntry> {
  const cleanEmail = clampString(params.email.toLowerCase(), 200);
  const rosterId = emailToDocId(cleanEmail);
  const path = `guardRoster/${rosterId}`;

  try {
    const ref = doc(db, 'guardRoster', rosterId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        email: cleanEmail,
        fullName: clampString(params.fullName, 120),
        assignedShift: params.assignedShift,
        active: params.active,
        updatedAt: serverTimestamp(),
      });
      const fresh = await getDoc(ref);
      return fresh.data() as GuardRosterEntry;
    } else {
      const payload = {
        rosterId,
        email: cleanEmail,
        fullName: clampString(params.fullName, 120),
        assignedShift: params.assignedShift,
        active: params.active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return payload;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteGuardRoster(rosterId: string): Promise<void> {
  const path = `guardRoster/${rosterId}`;
  try {
    await deleteDoc(doc(db, 'guardRoster', rosterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Export Configuration & History
// ============================================================================
export async function getExportConfig(): Promise<ExportConfig> {
  const path = 'settings/exportConfig';
  try {
    const snap = await getDoc(doc(db, 'settings', 'exportConfig'));
    if (!snap.exists()) return DEFAULT_EXPORT_CONFIG;
    return snap.data() as ExportConfig;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveExportConfig(config: Omit<ExportConfig, 'updatedBy' | 'updatedAt'>): Promise<ExportConfig> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Chưa đăng nhập');
  const path = 'settings/exportConfig';
  const payload = {
    autoExportOnSubmit: Boolean(config.autoExportOnSubmit),
    defaultFormat: config.defaultFormat,
    dailySummaryEnabled: Boolean(config.dailySummaryEnabled),
    dailySummaryTime: clampString(config.dailySummaryTime || '23:15', 10),
    weeklySummaryEnabled: Boolean(config.weeklySummaryEnabled),
    weeklySummaryDay: clampString(config.weeklySummaryDay || 'Chủ nhật', 20),
    monthlySummaryEnabled: Boolean(config.monthlySummaryEnabled),
    buildingName: clampString(config.buildingName || DEFAULT_EXPORT_CONFIG.buildingName, 120),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'settings', 'exportConfig'), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listExportHistory(): Promise<ExportHistoryRecord[]> {
  const path = 'exportHistory';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ExportHistoryRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const exportId = sanitizeId(`exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const path = `exportHistory/${exportId}`;
  try {
    await setDoc(doc(db, 'exportHistory', exportId), {
      exportId,
      periodType: params.periodType,
      periodLabel: clampString(params.periodLabel, 100),
      format: params.format,
      mode: params.mode,
      reportCount: Math.max(0, Math.min(1000, params.reportCount)),
      recipientCount: Math.max(0, Math.min(500, params.recipientCount)),
      exportedByUid: uid,
      exportedByName: clampString(params.exportedByName || 'Quản trị viên', 120),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ============================================================================
// Explicit One-Time Sample Data Seeder (Admin Action Only, <= 6 docs)
// ============================================================================
export async function seedSampleShiftData(): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Chưa đăng nhập');

  const todayStr = formatDateISO(new Date());
  const d1 = shiftDateByDays(todayStr, -1);
  const d2 = shiftDateByDays(todayStr, -2);
  const d3 = shiftDateByDays(todayStr, -3);

  const sampleDefs: Array<{
    date: string;
    shiftType: ShiftType;
    guardName: string;
    onTime: boolean;
    submitTime: string;
    issueIndex?: number;
    issueNote?: string;
    resolved?: boolean;
  }> = [
    {
      date: d1,
      shiftType: 'morning',
      guardName: 'Nguyễn Văn Hùng',
      onTime: true,
      submitTime: '07:42:15',
    },
    {
      date: d1,
      shiftType: 'evening',
      guardName: 'Trần Minh Tuấn',
      onTime: true,
      submitTime: '22:51:08',
      issueIndex: 2,
      issueNote: 'Phòng họp 302 chưa khóa cửa khi kiểm tra lúc 22:38. Đã báo Trưởng BP H&A và khóa bổ sung.',
      resolved: false,
    },
    {
      date: d2,
      shiftType: 'morning',
      guardName: 'Nguyễn Văn Hùng',
      onTime: true,
      submitTime: '07:36:40',
      issueIndex: 6,
      issueNote: 'Phát hiện nước đọng nhẹ gần hố ga máy bơm hầm B1, đã báo kỹ thuật kiểm tra van phao.',
      resolved: true,
    },
    {
      date: d2,
      shiftType: 'evening',
      guardName: 'Lê Hoàng Nam',
      onTime: false,
      submitTime: '23:08:22',
    },
    {
      date: d3,
      shiftType: 'morning',
      guardName: 'Nguyễn Văn Hùng',
      onTime: true,
      submitTime: '07:48:11',
    },
    {
      date: d3,
      shiftType: 'evening',
      guardName: 'Trần Minh Tuấn',
      onTime: true,
      submitTime: '22:47:54',
    },
  ];

  let created = 0;
  for (const s of sampleDefs) {
    const reportId = sanitizeId(`sample_${s.date}_${s.shiftType}`);
    const ref = doc(db, 'shiftReports', reportId);
    const exists = await getDoc(ref);
    if (exists.exists()) continue;

    const items = createEmptyItems().map((it, i) => {
      const minuteBase = s.shiftType === 'morning' ? 12 + i * 3 : 32 + i * 2;
      const hourStr = s.shiftType === 'morning' ? '07' : '22';
      const ts = `${s.date}T${hourStr}:${String(minuteBase).padStart(2, '0')}:15.000Z`;
      if (s.issueIndex === it.itemIndex) {
        return {
          ...it,
          status: 'issue' as const,
          completedAt: ts,
          note: s.issueNote || '',
          photoCount: 0,
        };
      }
      return {
        ...it,
        status: 'ok' as const,
        completedAt: ts,
        note: '',
        photoCount: 0,
      };
    });

    const summary = summarizeItems(items);
    const payload = {
      reportId,
      date: s.date,
      shiftType: s.shiftType,
      shiftLabel: SHIFT_DEFINITIONS[s.shiftType].fullTitle,
      guardUid: user.uid,
      guardName: s.guardName,
      guardEmail: (user.email || 'admin@local').toLowerCase(),
      status: 'submitted' as const,
      items: summary.items,
      completedCount: summary.completedCount,
      okCount: summary.okCount,
      issueCount: summary.issueCount,
      onTime: s.onTime,
      submittedAt: `${s.date}T${s.submitTime}.000Z`,
      incidentResolved: Boolean(s.resolved),
      adminNote: s.resolved ? 'Bộ phận kỹ thuật đã kiểm tra và xử lý xong trong ngày.' : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(ref, payload);
      created++;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `shiftReports/${reportId}`);
    }
  }
  return created;
}
