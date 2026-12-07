import {
  applyShiftSettings,
  getDefaultShiftSettings,
  MAX_CHECKLIST_ITEMS,
  parseHHMM,
  SHIFT_DEFINITIONS,
  SHIFT_TYPES,
  toShiftSettings,
  type ShiftSettings,
} from '../src/constants/checklist';
import type { ChecklistTemplateItem, ShiftType } from '../src/types';
import { getDb } from './db';

/** Loads saved settings from the DB onto SHIFT_DEFINITIONS (call once at startup). */
export function loadShiftConfig(): void {
  const rows = getDb().prepare('SELECT shift_type, config FROM shift_config').all() as {
    shift_type: ShiftType;
    config: string;
  }[];
  for (const row of rows) {
    try {
      applyShiftSettings(row.shift_type, JSON.parse(row.config) as ShiftSettings);
    } catch (err) {
      console.error(`[shift-config] Ignoring invalid saved config for ${row.shift_type}:`, err);
    }
  }
}

export function getAllShiftSettings(): Record<ShiftType, ShiftSettings> {
  return Object.fromEntries(SHIFT_TYPES.map((t) => [t, toShiftSettings(SHIFT_DEFINITIONS[t])])) as Record<
    ShiftType,
    ShiftSettings
  >;
}

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * Validates an admin's settings for one shift. Items keep their itemIndex (so existing reports
 * still match); new items (no / unknown itemIndex) get fresh indices that are never reused.
 */
export function validateShiftSettings(
  shiftType: ShiftType,
  body: Record<string, unknown> | undefined,
): { settings: ShiftSettings } | { error: string } {
  const b = body || {};
  const current = toShiftSettings(SHIFT_DEFINITIONS[shiftType]);

  const shortLabel = str(b.shortLabel, 60);
  const fullTitle = str(b.fullTitle, 120);
  if (!shortLabel || !fullTitle) return { error: 'Cần nhập tên ca và tiêu đề biểu mẫu.' };

  const startTime = str(b.startTime, 5);
  const deadline = str(b.deadline, 5);
  if (!parseHHMM(startTime)) return { error: 'Giờ bắt đầu ca không hợp lệ (định dạng HH:MM).' };
  if (!parseHHMM(deadline)) return { error: 'Hạn hoàn thành báo cáo không hợp lệ (định dạng HH:MM).' };

  const other = shiftType === 'morning' ? SHIFT_DEFINITIONS.evening : SHIFT_DEFINITIONS.morning;
  if (startTime === other.startTime) return { error: 'Giờ bắt đầu của hai ca không được trùng nhau.' };

  if (!Array.isArray(b.items) || b.items.length === 0) return { error: 'Ca trực cần ít nhất 1 hạng mục kiểm tra.' };
  if (b.items.length > MAX_CHECKLIST_ITEMS) return { error: `Tối đa ${MAX_CHECKLIST_ITEMS} hạng mục mỗi ca.` };

  let nextItemIndex = Math.max(current.nextItemIndex, ...current.items.map((it) => it.itemIndex + 1));
  const known = new Set(current.items.map((it) => it.itemIndex));
  const used = new Set<number>();
  const items: ChecklistTemplateItem[] = [];
  for (const raw of b.items as Record<string, unknown>[]) {
    const title = str(raw?.title, 300);
    if (!title) return { error: 'Tên hạng mục không được để trống.' };
    let itemIndex = Number(raw?.itemIndex);
    if (!Number.isInteger(itemIndex) || !known.has(itemIndex) || used.has(itemIndex)) {
      itemIndex = nextItemIndex++;
    }
    used.add(itemIndex);
    const hint = str(raw?.requiresNoteHint, 200);
    items.push({ itemIndex, title, ...(hint ? { requiresNoteHint: hint } : {}) });
  }

  return {
    settings: {
      shortLabel,
      fullTitle,
      scheduleRule: str(b.scheduleRule, 200),
      performWindow: str(b.performWindow, 60),
      startTime,
      deadline,
      items,
      nextItemIndex,
    },
  };
}

export function saveShiftSettings(shiftType: ShiftType, settings: ShiftSettings, updatedBy: string): void {
  getDb()
    .prepare(
      `INSERT INTO shift_config (shift_type, config, updated_by, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(shift_type) DO UPDATE SET config = excluded.config, updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
    )
    .run(shiftType, JSON.stringify(settings), updatedBy, new Date().toISOString());
  applyShiftSettings(shiftType, settings);
}

/** Restores the built-in defaults for one shift (removes the saved row). */
export function resetShiftSettings(shiftType: ShiftType): void {
  getDb().prepare('DELETE FROM shift_config WHERE shift_type = ?').run(shiftType);
  applyShiftSettings(shiftType, getDefaultShiftSettings(shiftType));
}
