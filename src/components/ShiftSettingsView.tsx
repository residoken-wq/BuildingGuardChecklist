import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Clock, ListChecks, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import {
  MAX_CHECKLIST_ITEMS,
  parseHHMM,
  SHIFT_DEFINITIONS,
  SHIFT_TYPES,
  toShiftSettings,
  type ShiftSettings,
} from '../constants/checklist';
import { resetShiftConfig, saveShiftConfig } from '../services/api';
import type { ShiftType } from '../types';

interface ShiftSettingsViewProps {
  /** Called with the saved settings of both shifts so the whole app picks them up. */
  onSaved: (config: Record<ShiftType, ShiftSettings>) => void;
}

/** An item being edited; `key` is only for React (new items have no itemIndex until saved). */
interface DraftItem {
  key: string;
  itemIndex: number;
  title: string;
  requiresNoteHint: string;
}

interface Draft extends Omit<ShiftSettings, 'items'> {
  items: DraftItem[];
}

let keySeq = 0;
const newKey = () => `k${++keySeq}`;

function toDraft(shiftType: ShiftType): Draft {
  const s = toShiftSettings(SHIFT_DEFINITIONS[shiftType]);
  return {
    ...s,
    items: s.items.map((it) => ({
      key: newKey(),
      itemIndex: it.itemIndex,
      title: it.title,
      requiresNoteHint: it.requiresNoteHint || '',
    })),
  };
}

function minutes(hhmm: string): number {
  const t = parseHHMM(hhmm);
  return t ? t.h * 60 + t.m : 0;
}

const inputClass =
  'w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600';

export function ShiftSettingsView({ onSaved }: ShiftSettingsViewProps) {
  const [shiftType, setShiftType] = useState<ShiftType>('morning');
  const [draft, setDraft] = useState<Draft>(() => toDraft('morning'));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDraft(toDraft(shiftType));
    setDirty(false);
    setFeedback(null);
  }, [shiftType]);

  const update = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  const updateItem = (key: string, patch: Partial<DraftItem>) =>
    update({ items: draft.items.map((it) => (it.key === key ? { ...it, ...patch } : it)) });

  const moveItem = (idx: number, delta: number) => {
    const next = [...draft.items];
    const target = idx + delta;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    update({ items: next });
  };

  const removeItem = (key: string) => {
    const item = draft.items.find((it) => it.key === key);
    if (item?.title.trim() && !window.confirm(`Xóa hạng mục "${item.title.trim()}" khỏi ca trực?`)) return;
    update({ items: draft.items.filter((it) => it.key !== key) });
  };

  const addItem = () => {
    if (draft.items.length >= MAX_CHECKLIST_ITEMS) return;
    update({ items: [...draft.items, { key: newKey(), itemIndex: 0, title: '', requiresNoteHint: '' }] });
  };

  const handleSave = async () => {
    setFeedback(null);
    if (draft.items.some((it) => !it.title.trim())) {
      setFeedback({ type: 'err', text: 'Còn hạng mục chưa nhập tên. Nhập tên hoặc xóa hạng mục đó.' });
      return;
    }
    setSaving(true);
    try {
      const saved = await saveShiftConfig(shiftType, {
        ...draft,
        items: draft.items.map((it) => ({
          itemIndex: it.itemIndex,
          title: it.title.trim(),
          ...(it.requiresNoteHint.trim() ? { requiresNoteHint: it.requiresNoteHint.trim() } : {}),
        })),
      });
      onSaved(saved);
      setDraft(toDraft(shiftType));
      setDirty(false);
      setFeedback({ type: 'ok', text: 'Đã lưu cấu hình ca trực. Bảo vệ sẽ thấy thay đổi khi tải lại trang.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không lưu được cấu hình.' });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm(`Khôi phục cấu hình mặc định cho ${draft.shortLabel}? Các hạng mục đã thêm sẽ bị xóa khỏi ca.`)) {
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await resetShiftConfig(shiftType);
      onSaved(saved);
      setDraft(toDraft(shiftType));
      setDirty(false);
      setFeedback({ type: 'ok', text: 'Đã khôi phục cấu hình mặc định.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Không khôi phục được.' });
    } finally {
      setSaving(false);
    }
  };

  const deadlineNextDay =
    parseHHMM(draft.startTime) && parseHHMM(draft.deadline) && minutes(draft.deadline) <= minutes(draft.startTime);

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-lg font-semibold text-slate-900">Ca trực &amp; hạng mục kiểm tra</h1>
        <p className="text-xs text-slate-500 leading-relaxed">
          Thiết lập giờ bắt đầu ca, hạn hoàn thành báo cáo và danh sách hạng mục. Báo cáo đã nộp giữ nguyên nội dung cũ;
          báo cáo đang làm dở sẽ theo danh sách mới.
        </p>
      </div>

      <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1">
        {SHIFT_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              if (dirty && !window.confirm('Bỏ các thay đổi chưa lưu?')) return;
              setShiftType(t);
            }}
            className={`min-h-[40px] px-4 text-xs font-semibold rounded-md cursor-pointer ${
              shiftType === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {SHIFT_DEFINITIONS[t].shortLabel}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Shift settings */}
        <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">Thiết lập ca</h2>
          </div>
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <label htmlFor="sh-short" className="block font-medium text-slate-700">Tên ca *</label>
              <input id="sh-short" className={inputClass} value={draft.shortLabel} maxLength={60}
                onChange={(e) => update({ shortLabel: e.target.value })} />
            </div>
            <div className="space-y-1">
              <label htmlFor="sh-title" className="block font-medium text-slate-700">Tiêu đề biểu mẫu *</label>
              <input id="sh-title" className={inputClass} value={draft.fullTitle} maxLength={120}
                onChange={(e) => update({ fullTitle: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="sh-start" className="block font-medium text-slate-700">Giờ bắt đầu ca *</label>
                <input id="sh-start" type="time" className={inputClass} value={draft.startTime}
                  onChange={(e) => update({ startTime: e.target.value })} />
              </div>
              <div className="space-y-1">
                <label htmlFor="sh-deadline" className="block font-medium text-slate-700">Hạn nộp báo cáo *</label>
                <input id="sh-deadline" type="time" className={inputClass} value={draft.deadline}
                  onChange={(e) => update({ deadline: e.target.value })} />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Nộp sau {draft.deadline || '--:--'}
              {deadlineNextDay ? ' của ngày hôm sau' : ''} sẽ bị đánh dấu <strong>Trễ hạn</strong>. Giờ bắt đầu ca dùng để
              tự chọn ca khi bảo vệ mở app.
            </p>
            <div className="space-y-1">
              <label htmlFor="sh-window" className="block font-medium text-slate-700">Khung giờ thực hiện</label>
              <input id="sh-window" className={inputClass} value={draft.performWindow} maxLength={60}
                placeholder="VD: 04:00 – 06:00" onChange={(e) => update({ performWindow: e.target.value })} />
            </div>
            <div className="space-y-1">
              <label htmlFor="sh-rule" className="block font-medium text-slate-700">Ghi chú lịch thực hiện</label>
              <textarea id="sh-rule" rows={2} className={inputClass} value={draft.scheduleRule} maxLength={200}
                onChange={(e) => update({ scheduleRule: e.target.value })} />
            </div>
          </div>
        </section>

        {/* Checklist items */}
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900">
                Hạng mục kiểm tra ({draft.items.length}/{MAX_CHECKLIST_ITEMS})
              </h2>
            </div>
            <button type="button" onClick={addItem} disabled={draft.items.length >= MAX_CHECKLIST_ITEMS}
              className="min-h-[36px] px-3 text-xs font-semibold text-slate-800 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 disabled:opacity-50">
              <Plus className="w-4 h-4" />
              Thêm hạng mục
            </button>
          </div>
          <ol className="divide-y divide-slate-100">
            {draft.items.map((it, idx) => (
              <li key={it.key} className="p-4 flex gap-3 items-start">
                <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums pt-2.5 w-6 shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="flex-1 min-w-0 space-y-2">
                  <textarea rows={2} className={inputClass} value={it.title} maxLength={300}
                    placeholder="Nội dung hạng mục cần kiểm tra" aria-label={`Hạng mục ${idx + 1}`}
                    autoFocus={it.itemIndex === 0 && !it.title}
                    onChange={(e) => updateItem(it.key, { title: e.target.value })} />
                  <input className={`${inputClass} text-xs`} value={it.requiresNoteHint} maxLength={200}
                    placeholder="Gợi ý ghi chú khi có bất thường (không bắt buộc)"
                    aria-label={`Gợi ý ghi chú hạng mục ${idx + 1}`}
                    onChange={(e) => updateItem(it.key, { requiresNoteHint: e.target.value })} />
                  {it.itemIndex === 0 && <p className="text-[11px] text-blue-700">Hạng mục mới — chưa lưu</p>}
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <button type="button" onClick={() => moveItem(idx, -1)} disabled={idx === 0}
                    aria-label="Chuyển lên" className="w-9 h-9 rounded-md border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer">
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => moveItem(idx, 1)} disabled={idx === draft.items.length - 1}
                    aria-label="Chuyển xuống" className="w-9 h-9 rounded-md border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer">
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => removeItem(it.key)} disabled={draft.items.length <= 1}
                    aria-label="Xóa hạng mục" className="w-9 h-9 rounded-md border border-red-200 flex items-center justify-center text-red-600 hover:bg-red-50 disabled:opacity-30 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {feedback && (
        <div className={`text-xs rounded-lg px-4 py-3 border ${
          feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'
        }`} role="status">
          {feedback.text}
        </div>
      )}

      <div className="sticky bottom-20 lg:bottom-4 z-10 shadow-sm flex flex-col sm:flex-row gap-3 sm:justify-end bg-white/95 backdrop-blur border border-slate-200 rounded-xl p-3">
        <button type="button" onClick={handleReset} disabled={saving}
          className="min-h-[44px] px-4 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-slate-50 disabled:opacity-60">
          <RotateCcw className="w-4 h-4" />
          Khôi phục mặc định
        </button>
        <button type="button" onClick={handleSave} disabled={saving || !dirty}
          className="min-h-[44px] px-5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
          <Save className="w-4 h-4" />
          {saving ? 'Đang lưu...' : dirty ? 'Lưu cấu hình ca' : 'Đã lưu'}
        </button>
      </div>
    </div>
  );
}
