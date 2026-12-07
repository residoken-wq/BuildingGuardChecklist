import type { ChecklistItemRecord, ChecklistTemplateItem, ExportConfig, ShiftType } from '../types';

export const BOOTSTRAPPED_ADMIN_EMAIL = '';

export const ORIGINAL_CHECKLIST_PDF_URL =
  '/assets/aistudio/Checklist_ki_m_tra_c_a_B_o_v__3ae9f8ff.pdf';

export interface ShiftMeta {
  type: ShiftType;
  code: 'A' | 'B';
  shortLabel: string;
  fullTitle: string;
  scheduleRule: string;
  performWindow: string;
  deadlineLabel: string;
  deadlineHour: number;
  deadlineMinute: number;
  /** "HH:MM" — when this shift's window starts; used to pick the current shift automatically. */
  startTime: string;
  items: ChecklistTemplateItem[];
  /** Next itemIndex to hand out when an item is added (indices are never reused). */
  nextItemIndex: number;
}

export const SHIFT_DEFINITIONS: Record<ShiftType, ShiftMeta> = {
  morning: {
    type: 'morning',
    code: 'A',
    shortLabel: 'Ca ngày (A)',
    fullTitle: 'A. Trước giờ hoạt động',
    scheduleRule: 'Thực hiện trước 07:30, hoàn thành báo cáo trước 08:00',
    performWindow: 'Trước 07:30',
    deadlineLabel: '08:00',
    deadlineHour: 8,
    deadlineMinute: 0,
    startTime: '04:00',
    nextItemIndex: 9,
    items: [
      {
        itemIndex: 1,
        title: 'Đi kiểm tra từ sân thượng xuống tầng hầm; không có dấu hiệu đột nhập, mùi khét, rò nước',
      },
      {
        itemIndex: 2,
        title: 'Cửa ra thang thoát hiểm các tầng mở được từ bên trong, không bị khóa, chèn, chặn',
      },
      {
        itemIndex: 3,
        title: 'Tủ trung tâm báo cháy không báo lỗi',
      },
      {
        itemIndex: 4,
        title: 'Lối thoát nạn, thang bộ thoát hiểm phía sau Tòa nhà thông thoáng; cây xanh không chắn lối',
      },
      {
        itemIndex: 5,
        title: 'Thang máy hoạt động bình thường',
      },
      {
        itemIndex: 6,
        title: 'Máy bơm tầng hầm hoạt động bình thường; không có nước đọng',
      },
      {
        itemIndex: 7,
        title: 'Mặt tiền, vỉa hè thông thoáng, không bị chiếm dụng',
      },
      {
        itemIndex: 8,
        title: 'Phòng sinh hoạt bảo vệ, tài xế, hậu cần tại B1 gọn gàng',
      },
    ],
  },
  evening: {
    type: 'evening',
    code: 'B',
    shortLabel: 'Ca tối (B)',
    fullTitle: 'B. Sau khi đóng cửa sảnh lễ tân',
    scheduleRule: 'Thực hiện sau 22:30, hoàn thành báo cáo trước 23:00',
    performWindow: 'Sau 22:30',
    deadlineLabel: '23:00',
    deadlineHour: 23,
    deadlineMinute: 0,
    startTime: '16:00',
    nextItemIndex: 9,
    items: [
      {
        itemIndex: 1,
        title: 'Thiết bị điện tại phòng học, phòng họp, phòng làm việc, khu vực chung đã tắt',
      },
      {
        itemIndex: 2,
        title: 'Phòng học, phòng làm việc đã khóa cửa (nếu chưa khóa: báo Trưởng BP H&A, ghi tên phòng)',
        requiresNoteHint: 'Ghi tên phòng chưa khóa & xác nhận đã báo Trưởng BP H&A',
      },
      {
        itemIndex: 3,
        title: 'Sân thượng: lò vi sóng đã tắt; cửa sân thượng đã đóng, khóa chống xâm nhập từ ngoài nhưng vẫn mở được từ bên trong',
      },
      {
        itemIndex: 4,
        title: 'Cửa ra vào chính đã khóa; cửa thang thoát hiểm đã đóng, chống xâm nhập từ ngoài nhưng vẫn mở được từ bên trong không cần chìa',
      },
      {
        itemIndex: 5,
        title: 'Khu vực hạn chế (phòng kỹ thuật, tủ điện, phòng server, kho) đã khóa',
      },
      {
        itemIndex: 6,
        title: 'Tầng hầm B1: không có xe lạ, không sạc xe điện',
      },
      {
        itemIndex: 7,
        title: 'Niêm phong chìa khóa dự phòng phòng học còn nguyên vẹn (nếu đã mở: ghi lý do)',
        requiresNoteHint: 'Nếu niêm phong đã mở, vui lòng ghi rõ lý do mở',
      },
      {
        itemIndex: 8,
        title: 'Bất thường khác (mô tả)',
        requiresNoteHint: 'Mô tả chi tiết bất thường khác (nếu có)',
      },
    ],
  },
};

export const DEFAULT_EXPORT_CONFIG: ExportConfig = {
  autoExportOnSubmit: false,
  emailOnSubmit: true,
  defaultFormat: 'pdf',
  dailySummaryEnabled: true,
  dailySummaryTime: '23:15',
  weeklySummaryEnabled: true,
  weeklySummaryDay: 'Chủ nhật',
  monthlySummaryEnabled: true,
  buildingName: 'Tòa nhà Văn phòng & Đào tạo',
  updatedBy: 'system',
};

// ---------------------------------------------------------------------------
// Admin-editable shift settings (label, schedule text, start time, report deadline, items).
// Stored server-side (table shift_config) and applied IN PLACE onto SHIFT_DEFINITIONS on both
// the server and the client, so every existing reader picks up the configured values.
// ---------------------------------------------------------------------------

export const SHIFT_TYPES: ShiftType[] = ['morning', 'evening'];
export const MAX_CHECKLIST_ITEMS = 40;

/** The editable part of a shift, as sent to / returned by /api/shift-config. */
export interface ShiftSettings {
  shortLabel: string;
  fullTitle: string;
  scheduleRule: string;
  performWindow: string;
  /** "HH:MM" */
  startTime: string;
  /** "HH:MM" — report deadline; earlier than startTime means the next day. */
  deadline: string;
  items: ChecklistTemplateItem[];
  nextItemIndex: number;
}

const DEFAULT_SHIFT_SETTINGS: Record<ShiftType, ShiftSettings> = Object.fromEntries(
  SHIFT_TYPES.map((t) => [t, toShiftSettings(SHIFT_DEFINITIONS[t])]),
) as Record<ShiftType, ShiftSettings>;

export function getDefaultShiftSettings(shiftType: ShiftType): ShiftSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SHIFT_SETTINGS[shiftType])) as ShiftSettings;
}

export function toShiftSettings(meta: ShiftMeta): ShiftSettings {
  return {
    shortLabel: meta.shortLabel,
    fullTitle: meta.fullTitle,
    scheduleRule: meta.scheduleRule,
    performWindow: meta.performWindow,
    startTime: meta.startTime,
    deadline: meta.deadlineLabel,
    items: meta.items.map((it) => ({ ...it })),
    nextItemIndex: meta.nextItemIndex,
  };
}

export function parseHHMM(value: string): { h: number; m: number } | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || '').trim());
  return match ? { h: Number(match[1]), m: Number(match[2]) } : null;
}

/** Overwrites SHIFT_DEFINITIONS[shiftType] with saved settings (in place). */
export function applyShiftSettings(shiftType: ShiftType, settings: ShiftSettings): void {
  const meta = SHIFT_DEFINITIONS[shiftType];
  const deadline = parseHHMM(settings.deadline) ?? { h: meta.deadlineHour, m: meta.deadlineMinute };
  meta.shortLabel = settings.shortLabel;
  meta.fullTitle = settings.fullTitle;
  meta.scheduleRule = settings.scheduleRule;
  meta.performWindow = settings.performWindow;
  meta.startTime = parseHHMM(settings.startTime) ? settings.startTime : meta.startTime;
  meta.deadlineHour = deadline.h;
  meta.deadlineMinute = deadline.m;
  meta.deadlineLabel = `${String(deadline.h).padStart(2, '0')}:${String(deadline.m).padStart(2, '0')}`;
  meta.items = settings.items.map((it) => ({ ...it }));
  meta.nextItemIndex = Math.max(settings.nextItemIndex, ...meta.items.map((it) => it.itemIndex + 1), 1);
}

export function createEmptyItems(shiftType: ShiftType = 'morning'): ChecklistItemRecord[] {
  return SHIFT_DEFINITIONS[shiftType].items.map((tpl) => ({
    itemIndex: tpl.itemIndex,
    title: tpl.title,
    status: 'pending',
    completedAt: '',
    note: '',
    photoCount: 0,
  }));
}

/** In-progress report: current template order, keeping what was already filled in. */
export function mergeItemsWithTemplate(items: ChecklistItemRecord[], shiftType: ShiftType): ChecklistItemRecord[] {
  const byIndex = new Map(items.map((it) => [it.itemIndex, it]));
  const tplItems = SHIFT_DEFINITIONS[shiftType].items;
  const merged: ChecklistItemRecord[] = tplItems.map((tpl) => {
    const rec = byIndex.get(tpl.itemIndex);
    return rec
      ? { ...rec, title: tpl.title }
      : { itemIndex: tpl.itemIndex, title: tpl.title, status: 'pending', completedAt: '', note: '', photoCount: 0 };
  });
  // Items removed from the template after the guard already filled them in stay in this report.
  const inTemplate = new Set(tplItems.map((t) => t.itemIndex));
  for (const rec of items) {
    if (!inTemplate.has(rec.itemIndex) && (rec.status !== 'pending' || rec.note || rec.photoCount > 0)) {
      merged.push({ ...rec, title: itemTitle(shiftType, rec) });
    }
  }
  return merged;
}

/** Title of an item in a report: snapshot stored in the report, else the current template. */
export function itemTitle(shiftType: ShiftType, rec: { itemIndex: number; title?: string }): string {
  if (rec.title) return rec.title;
  const tpl = SHIFT_DEFINITIONS[shiftType].items.find((t) => t.itemIndex === rec.itemIndex);
  return tpl?.title || `Hạng mục ${rec.itemIndex}`;
}

/** Rows to display for a report: its own items (snapshot), in stored order. */
export function reportItemRows(report: { shiftType: ShiftType; items: ChecklistItemRecord[] }) {
  return report.items.map((rec) => {
    const tpl = SHIFT_DEFINITIONS[report.shiftType].items.find((t) => t.itemIndex === rec.itemIndex);
    return { tpl: { ...(tpl || {}), itemIndex: rec.itemIndex, title: itemTitle(report.shiftType, rec) } as ChecklistTemplateItem, rec };
  });
}

/** Number shown for an item: its position in the report (item indices are stable ids, not numbers). */
export function itemNumber(report: { items: { itemIndex: number }[] }, itemIndex: number): number {
  const pos = report.items.findIndex((i) => i.itemIndex === itemIndex);
  return pos >= 0 ? pos + 1 : itemIndex;
}

/** Title of an item looked up through the report's own items. */
export function reportItemTitle(
  report: { shiftType: ShiftType; items: ChecklistItemRecord[] },
  itemIndex: number,
): string {
  return itemTitle(report.shiftType, report.items.find((i) => i.itemIndex === itemIndex) || { itemIndex });
}

function minutesOf(hhmm: string): number {
  const t = parseHHMM(hhmm);
  return t ? t.h * 60 + t.m : 0;
}

/** Current shift from the configured start times (morning window = morning start → evening start). */
export function detectActiveShiftForHour(date = new Date()): ShiftType {
  const now = date.getHours() * 60 + date.getMinutes();
  const a = minutesOf(SHIFT_DEFINITIONS.morning.startTime);
  const b = minutesOf(SHIFT_DEFINITIONS.evening.startTime);
  const inMorning = a <= b ? now >= a && now < b : now >= a || now < b;
  return inMorning ? 'morning' : 'evening';
}

/** Deadline of a shift report; a deadline earlier than the shift start falls on the next day. */
export function shiftDeadline(shiftType: ShiftType, reportDateStr: string): Date | null {
  const meta = SHIFT_DEFINITIONS[shiftType];
  const [y, m, d] = reportDateStr.split('-').map(Number);
  if (!y || !m || !d) return null;
  const deadline = new Date(y, m - 1, d, meta.deadlineHour, meta.deadlineMinute, 59, 999);
  if (meta.deadlineHour * 60 + meta.deadlineMinute < minutesOf(meta.startTime)) {
    deadline.setDate(deadline.getDate() + 1);
  }
  return deadline;
}

export function evaluateOnTime(shiftType: ShiftType, reportDateStr: string, submittedDate = new Date()): boolean {
  const deadline = shiftDeadline(shiftType, reportDateStr);
  return deadline ? submittedDate.getTime() <= deadline.getTime() : true;
}

export function emailToDocId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 128);
}

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}
