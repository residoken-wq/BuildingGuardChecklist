import type { ChecklistItemRecord, ChecklistTemplateItem, ExportConfig, ShiftType } from '../types';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'resido.ken@gmail.com';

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
  items: ChecklistTemplateItem[];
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
  defaultFormat: 'pdf',
  dailySummaryEnabled: true,
  dailySummaryTime: '23:15',
  weeklySummaryEnabled: true,
  weeklySummaryDay: 'Chủ nhật',
  monthlySummaryEnabled: true,
  buildingName: 'Tòa nhà Văn phòng & Đào tạo',
  updatedBy: 'system',
};

export function createEmptyItems(): ChecklistItemRecord[] {
  return Array.from({ length: 8 }, (_, idx) => ({
    itemIndex: idx + 1,
    status: 'pending',
    completedAt: '',
    note: '',
    photoCount: 0,
  }));
}

export function detectActiveShiftForHour(date = new Date()): ShiftType {
  const hour = date.getHours();
  // Day shift (Ca A): 04:00 - 15:59; Night shift (Ca B): 16:00 - 03:59
  return hour >= 4 && hour < 16 ? 'morning' : 'evening';
}

export function evaluateOnTime(shiftType: ShiftType, reportDateStr: string, submittedDate = new Date()): boolean {
  const meta = SHIFT_DEFINITIONS[shiftType];
  const [y, m, d] = reportDateStr.split('-').map(Number);
  if (!y || !m || !d) return true;
  const deadline = new Date(y, m - 1, d, meta.deadlineHour, meta.deadlineMinute, 59, 999);
  return submittedDate.getTime() <= deadline.getTime();
}

export function emailToDocId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 128);
}

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}
