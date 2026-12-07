import { SHIFT_DEFINITIONS } from '../constants/checklist';
import type { AssignedShift, ExportFormat, RecipientFrequency, RecipientScope, ShiftType } from '../types';

export function formatDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateVN(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateWithWeekdayVN(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(y, m - 1, d);
  const weekdays = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  return `${weekdays[date.getDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function formatTimeHMS(isoTimestamp: string): string {
  if (!isoTimestamp) return '—';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatTimeHM(isoTimestamp: string): string {
  if (!isoTimestamp) return '—';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatDateTimeVN(isoTimestamp: string): string {
  if (!isoTimestamp) return '—';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return `${formatTimeHM(isoTimestamp)} · ${formatDateVN(formatDateISO(date))}`;
}

export function getWeekBounds(anchorDateStr: string): { start: string; end: string; dates: string[]; label: string } {
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const anchor = new Date(y, m - 1, d);
  const dayOfWeek = anchor.getDay(); // 0=Sun, 1=Mon
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() + diffToMonday);
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday);
    cur.setDate(monday.getDate() + i);
    dates.push(formatDateISO(cur));
  }
  const start = dates[0];
  const end = dates[6];
  return {
    start,
    end,
    dates,
    label: `Tuần ${formatDateVN(start)} – ${formatDateVN(end)}`,
  };
}

export function getMonthBounds(anchorDateStr: string): { start: string; end: string; dates: string[]; label: string } {
  const [y, m] = anchorDateStr.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const last = new Date(y, m, 0);
  const dates: string[] = [];
  for (let d = 1; d <= last.getDate(); d++) {
    dates.push(formatDateISO(new Date(y, m - 1, d)));
  }
  return {
    start: formatDateISO(first),
    end: formatDateISO(last),
    dates,
    label: `Tháng ${String(m).padStart(2, '0')}/${y}`,
  };
}

export function shiftDateByDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + deltaDays);
  return formatDateISO(date);
}

export function shiftDateByMonths(isoDate: string, deltaMonths: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1 + deltaMonths, Math.min(d, 28));
  return formatDateISO(date);
}

export function labelAssignedShift(shift: AssignedShift): string {
  if (shift === 'morning') return 'Ca ngày (A · trước 08:00)';
  if (shift === 'evening') return 'Ca tối (B · trước 23:00)';
  return 'Cả 2 ca (Ngày & Tối)';
}

export function labelShiftShort(shift: ShiftType): string {
  return SHIFT_DEFINITIONS[shift]?.shortLabel || (shift === 'morning' ? 'Ca ngày (A)' : 'Ca tối (B)');
}

export function labelRecipientScope(scope: RecipientScope): string {
  return scope === 'all' ? 'Tất cả báo cáo' : 'Chỉ báo cáo có bất thường';
}

export function labelRecipientFrequency(freq: RecipientFrequency): string {
  switch (freq) {
    case 'daily':
      return 'Hàng ngày';
    case 'weekly':
      return 'Hàng tuần';
    case 'monthly':
      return 'Hàng tháng';
    case 'instant_issue':
      return 'Ngay khi có sự cố';
  }
}

export function labelExportFormat(fmt: ExportFormat): string {
  switch (fmt) {
    case 'pdf':
      return 'PDF';
    case 'image':
      return 'Hình ảnh PNG';
    case 'both':
      return 'PDF + PNG';
  }
}
