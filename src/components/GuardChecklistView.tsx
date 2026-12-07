import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileImage,
  FileText,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Save,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  createEmptyItems,
  detectActiveShiftForHour,
  mergeItemsWithTemplate,
  ORIGINAL_CHECKLIST_PDF_URL,
  reportItemRows,
  SHIFT_DEFINITIONS,
} from '../constants/checklist';
import { useAuth } from '../context/AuthContext';
import {
  buildReportId,
  createOrSaveDraftShiftReport,
  listIncidentPhotos,
  logExportHistory,
  removeIncidentPhoto,
  sendSubmittedReportEmail,
  submitShiftReport,
  summarizeItems,
  uploadIncidentPhoto,
} from '../services/api';
import type { ChecklistItemRecord, ExportConfig, IncidentPhoto, ShiftReport, ShiftType } from '../types';
import {
  buildSingleReportSummaryText,
  exportByFormat,
  exportElementToPdf,
  exportElementToPdfBase64,
  exportElementToPng,
} from '../utils/exporter';
import {
  formatDateISO,
  formatDateVN,
  formatDateWithWeekdayVN,
  formatTimeHM,
  formatTimeHMS,
  labelShiftShort,
} from '../utils/format';
import { compressIncidentImage } from '../utils/image';
import { SingleReportPrintSheet } from './PrintableReportSheets';

interface GuardChecklistViewProps {
  reports: ShiftReport[];
  exportConfig: ExportConfig;
  onReportsChanged: () => Promise<void>;
}

export function GuardChecklistView({
  reports,
  exportConfig,
  onReportsChanged,
}: GuardChecklistViewProps) {
  const { user, profile, assignedShift } = useAuth();
  const [now, setNow] = useState(() => new Date());

  const defaultShift = useMemo<ShiftType>(() => {
    if (assignedShift === 'morning') return 'morning';
    if (assignedShift === 'evening') return 'evening';
    return detectActiveShiftForHour();
  }, [assignedShift]);

  const [selectedDate, setSelectedDate] = useState(() => formatDateISO(new Date()));
  const [selectedShift, setSelectedShift] = useState<ShiftType>(defaultShift);
  const [guardName, setGuardName] = useState(
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Bảo vệ trực',
  );
  const [items, setItems] = useState<ChecklistItemRecord[]>(() => createEmptyItems(defaultShift));
  const [photos, setPhotos] = useState<IncidentPhoto[]>([]);
  const [expandedNotes, setExpandedNotes] = useState<Record<number, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [uploadingItem, setUploadingItem] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<IncidentPhoto | null>(null);
  const [confirmIncompleteOpen, setConfirmIncompleteOpen] = useState(false);

  const printSheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (profile?.displayName) {
      setGuardName(profile.displayName);
    }
  }, [profile?.displayName]);

  const currentReportId = useMemo(() => {
    if (!user) return '';
    return buildReportId(selectedDate, selectedShift, user.uid);
  }, [selectedDate, selectedShift, user]);

  const existingReport = useMemo(() => {
    if (!user) return null;
    return (
      reports.find(
        (r) => r.reportId === currentReportId || (r.guardUid === user.uid && r.date === selectedDate && r.shiftType === selectedShift),
      ) || null
    );
  }, [reports, currentReportId, user, selectedDate, selectedShift]);

  const activeReportId = existingReport?.reportId || currentReportId;
  const isSubmitted = existingReport?.status === 'submitted';
  const shiftMeta = SHIFT_DEFINITIONS[selectedShift];
  const todayStr = formatDateISO(now);
  const isFutureDate = selectedDate > todayStr;
  const currentHourShift = detectActiveShiftForHour(now);

  // Sync local items + photos when switching date/shift or when existingReport changes
  useEffect(() => {
    if (existingReport) {
      // A submitted report keeps its own items; an open one follows the current shift template.
      setItems(
        existingReport.status === 'submitted'
          ? existingReport.items
          : mergeItemsWithTemplate(existingReport.items, existingReport.shiftType),
      );
      setGuardName(existingReport.guardName);
      const openNotes: Record<number, boolean> = {};
      for (const it of existingReport.items) {
        if (it.status === 'issue' || it.note) {
          openNotes[it.itemIndex] = true;
        }
      }
      setExpandedNotes(openNotes);
      listIncidentPhotos(existingReport.reportId)
        .then(setPhotos)
        .catch(() => setPhotos([]));
    } else {
      setItems(createEmptyItems(selectedShift));
      setPhotos([]);
      setExpandedNotes({});
    }
    setFeedback(null);
  }, [existingReport?.reportId, existingReport?.status, selectedDate, selectedShift]);

  const summary = useMemo(() => summarizeItems(items), [items]);

  const persistDraft = async (nextItems: ChecklistItemRecord[], silent = false): Promise<ShiftReport | null> => {
    if (!user || isSubmitted) return existingReport;
    setSaving(true);
    try {
      const saved = await createOrSaveDraftShiftReport({
        reportId: activeReportId,
        date: selectedDate,
        shiftType: selectedShift,
        guardUid: user.uid,
        guardName: guardName.trim() || user.displayName || 'Bảo vệ',
        guardEmail: user.email || '',
        items: nextItems,
        isExisting: Boolean(existingReport),
      });
      await onReportsChanged();
      if (!silent) {
        setFeedback({ type: 'ok', text: 'Đã lưu tiến độ kiểm tra.' });
      }
      return saved;
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể lưu nháp báo cáo.',
      });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleMarkItem = async (itemIndex: number, status: 'ok' | 'issue') => {
    if (isSubmitted) return;
    const timestamp = new Date().toISOString();
    const nextItems = items.map((it) =>
      it.itemIndex === itemIndex
        ? {
            ...it,
            status,
            completedAt: timestamp,
          }
        : it,
    );
    setItems(nextItems);
    if (status === 'issue') {
      setExpandedNotes((prev) => ({ ...prev, [itemIndex]: true }));
    }
    await persistDraft(nextItems, true);
  };

  const handleNoteChange = (itemIndex: number, note: string) => {
    if (isSubmitted) return;
    setItems((prev) =>
      prev.map((it) => (it.itemIndex === itemIndex ? { ...it, note: note.slice(0, 500) } : it)),
    );
  };

  const handleNoteBlur = async () => {
    if (isSubmitted) return;
    await persistDraft(items, true);
  };

  const handlePhotoUpload = async (itemIndex: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user || isSubmitted) return;

    setUploadingItem(itemIndex);
    setFeedback(null);
    try {
      // Ensure parent shiftReport exists before uploading subcollection photo (Master Gate)
      let currentItems = items;
      const targetItem = currentItems.find((i) => i.itemIndex === itemIndex);
      if (targetItem && targetItem.status === 'pending') {
        currentItems = currentItems.map((it) =>
          it.itemIndex === itemIndex
            ? { ...it, status: 'issue', completedAt: new Date().toISOString() }
            : it,
        );
        setItems(currentItems);
      }

      if (!existingReport) {
        await createOrSaveDraftShiftReport({
          reportId: activeReportId,
          date: selectedDate,
          shiftType: selectedShift,
          guardUid: user.uid,
          guardName: guardName.trim() || user.displayName || 'Bảo vệ',
          guardEmail: user.email || '',
          items: currentItems,
          isExisting: false,
        });
      }

      const compressed = await compressIncidentImage(file);
      const itemNote = currentItems.find((i) => i.itemIndex === itemIndex)?.note || '';
      const uploaded = await uploadIncidentPhoto({
        reportId: activeReportId,
        itemIndex,
        caption: itemNote || `Ảnh sự cố mục ${itemIndex}`,
        dataUrl: compressed,
      });

      const nextPhotos = [...photos, uploaded];
      setPhotos(nextPhotos);

      const nextCount = nextPhotos.filter((p) => p.itemIndex === itemIndex).length;
      const updatedItems = currentItems.map((it) =>
        it.itemIndex === itemIndex ? { ...it, photoCount: nextCount } : it,
      );
      setItems(updatedItems);

      await createOrSaveDraftShiftReport({
        reportId: activeReportId,
        date: selectedDate,
        shiftType: selectedShift,
        guardUid: user.uid,
        guardName: guardName.trim() || user.displayName || 'Bảo vệ',
        guardEmail: user.email || '',
        items: updatedItems,
        isExisting: true,
      });
      await onReportsChanged();
      setFeedback({ type: 'ok', text: `Đã đính kèm ảnh sự cố cho mục ${itemIndex}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể tải ảnh sự cố.',
      });
    } finally {
      setUploadingItem(null);
    }
  };

  const handleDeletePhoto = async (photo: IncidentPhoto) => {
    if (isSubmitted) return;
    try {
      await removeIncidentPhoto(photo.reportId, photo.photoId);
      const nextPhotos = photos.filter((p) => p.photoId !== photo.photoId);
      setPhotos(nextPhotos);
      const nextCount = nextPhotos.filter((p) => p.itemIndex === photo.itemIndex).length;
      const updatedItems = items.map((it) =>
        it.itemIndex === photo.itemIndex ? { ...it, photoCount: nextCount } : it,
      );
      setItems(updatedItems);
      await persistDraft(updatedItems, true);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể xóa ảnh.',
      });
    }
  };

  const executeSubmit = async () => {
    if (!user || isSubmitted) return;
    setConfirmIncompleteOpen(false);
    setSubmitting(true);
    setFeedback(null);
    try {
      const submitted = await submitShiftReport({
        reportId: activeReportId,
        date: selectedDate,
        shiftType: selectedShift,
        guardUid: user.uid,
        guardName: guardName.trim() || user.displayName || 'Bảo vệ',
        guardEmail: user.email || '',
        items,
        isExisting: Boolean(existingReport),
      });
      await onReportsChanged();
      const filename = `Checklist_${selectedDate}_${selectedShift === 'morning' ? 'CaA' : 'CaB'}`;
      setFeedback({
        type: 'ok',
        text: submitted.emailPending
          ? 'Đã nộp báo cáo. Đang tạo PDF và gửi email cho danh sách nhận báo cáo...'
          : 'Đã hoàn thành và nộp báo cáo ca trực thành công.',
      });

      window.setTimeout(async () => {
        // 1) Email summary + PDF to the recipient list (the server falls back to no PDF after a few minutes).
        if (submitted.emailPending && printSheetRef.current) {
          try {
            const pdfBase64 = await exportElementToPdfBase64(printSheetRef.current);
            const res = await sendSubmittedReportEmail(submitted.reportId, pdfBase64, `${filename}.pdf`);
            setFeedback({
              type: 'ok',
              text: res.alreadyHandled
                ? 'Đã nộp báo cáo. Email báo cáo đã được hệ thống gửi.'
                : res.sentCount
                  ? `Đã nộp báo cáo và gửi email kèm PDF cho ${res.sentCount}/${res.recipientCount} người nhận.`
                  : 'Đã nộp báo cáo. Email chưa gửi được (máy chủ chưa cấu hình SMTP hoặc lỗi gửi) — quản trị viên xem nhật ký email.',
            });
          } catch {
            setFeedback({
              type: 'ok',
              text: 'Đã nộp báo cáo. Không tạo được PDF trên máy này — hệ thống sẽ tự gửi email tóm tắt (không kèm PDF) trong vài phút.',
            });
          }
        }
        // 2) Optional download on the device.
        if (exportConfig.autoExportOnSubmit && printSheetRef.current) {
          try {
            await exportByFormat(printSheetRef.current, filename, exportConfig.defaultFormat);
          } catch {
            // Non-blocking auto-export fallback
          }
        }
      }, 300);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể nộp báo cáo.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Every item reported as "Bất thường" must have at least one photo (also enforced by the server).
  const itemsMissingPhoto = useMemo(
    () =>
      items
        .map((it, idx) => ({ it, no: idx + 1 }))
        .filter(({ it }) => it.status === 'issue' && !photos.some((p) => p.itemIndex === it.itemIndex)),
    [items, photos],
  );

  const handleSubmitClick = () => {
    if (isFutureDate) {
      setFeedback({ type: 'err', text: 'Không thể nộp báo cáo cho ngày trong tương lai.' });
      return;
    }
    if (itemsMissingPhoto.length > 0) {
      setExpandedNotes((prev) => ({
        ...prev,
        ...Object.fromEntries(itemsMissingPhoto.map(({ it }) => [it.itemIndex, true])),
      }));
      setFeedback({
        type: 'err',
        text: `Mục ${itemsMissingPhoto.map(({ no }) => no).join(', ')} báo Bất thường nhưng chưa có ảnh. Vui lòng chụp ít nhất 1 ảnh hiện trường cho mỗi mục trước khi nộp.`,
      });
      document
        .getElementById(`checklist-item-${itemsMissingPhoto[0].it.itemIndex}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (summary.completedCount < items.length) {
      setConfirmIncompleteOpen(true);
    } else {
      executeSubmit();
    }
  };

  const previewReport: ShiftReport = useMemo(() => {
    if (existingReport) {
      return {
        ...existingReport,
        guardName,
        items: summary.items,
        completedCount: summary.completedCount,
        okCount: summary.okCount,
        issueCount: summary.issueCount,
      };
    }
    return {
      reportId: activeReportId,
      date: selectedDate,
      shiftType: selectedShift,
      shiftLabel: shiftMeta.fullTitle,
      guardUid: user?.uid || '',
      guardName,
      guardEmail: user?.email || '',
      status: 'in_progress',
      items: summary.items,
      completedCount: summary.completedCount,
      okCount: summary.okCount,
      issueCount: summary.issueCount,
      onTime: true,
      submittedAt: '',
      incidentResolved: false,
      adminNote: '',
    };
  }, [existingReport, guardName, summary, activeReportId, selectedDate, selectedShift, shiftMeta.fullTitle, user]);

  const handleManualExport = async (fmt: 'pdf' | 'image') => {
    if (!printSheetRef.current) return;
    setExporting(true);
    try {
      const filename = `Checklist_${selectedDate}_${selectedShift === 'morning' ? 'CaA' : 'CaB'}`;
      if (fmt === 'pdf') {
        await exportElementToPdf(printSheetRef.current, filename);
      } else {
        await exportElementToPng(printSheetRef.current, filename);
      }
      await logExportHistory({
        periodType: 'single',
        periodLabel: `${formatDateVN(selectedDate)} · ${labelShiftShort(selectedShift)}`,
        format: fmt,
        mode: 'manual',
        reportCount: 1,
        recipientCount: 0,
        exportedByName: guardName,
      }).catch(() => {});
      setFeedback({
        type: 'ok',
        text: fmt === 'pdf' ? 'Đã tải xuống tệp PDF biên bản ca trực.' : 'Đã tải xuống hình ảnh PNG biên bản ca trực.',
      });
    } catch {
      setFeedback({ type: 'err', text: 'Xuất tệp không thành công. Vui lòng thử lại.' });
    } finally {
      setExporting(false);
    }
  };

  const handleCopySummary = async () => {
    const text = buildSingleReportSummaryText(previewReport, exportConfig.buildingName);
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ type: 'ok', text: 'Đã sao chép tóm tắt báo cáo để dán vào Zalo / Email.' });
    } catch {
      setFeedback({ type: 'err', text: 'Không thể sao chép tự động trên trình duyệt này.' });
    }
  };

  const ownRecentReports = useMemo(
    () => reports.filter((r) => r.guardUid === user?.uid).slice(0, 8),
    [reports, user?.uid],
  );

  return (
    <div className="space-y-6 pb-24 lg:pb-10">
      {/* Top Shift Selector & Live Shift Status Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
              <span>{formatDateWithWeekdayVN(selectedDate)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700 font-medium">
                {now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-blue-700 font-medium">
                Khung giờ hiện tại: {currentHourShift === 'morning' ? 'Ca ngày (A)' : 'Ca tối (B)'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              {shiftMeta.fullTitle}
            </h1>
            <p className="text-sm text-slate-600">{shiftMeta.scheduleRule}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {/* Shift segmented switcher */}
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setSelectedShift('morning')}
                className={`min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  selectedShift === 'morning'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {SHIFT_DEFINITIONS.morning.shortLabel} · {SHIFT_DEFINITIONS.morning.deadlineLabel}
              </button>
              <button
                type="button"
                onClick={() => setSelectedShift('evening')}
                className={`min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  selectedShift === 'evening'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {SHIFT_DEFINITIONS.evening.shortLabel} · {SHIFT_DEFINITIONS.evening.deadlineLabel}
              </button>
            </div>

            <input
              type="date"
              aria-label="Chọn ngày trực"
              value={selectedDate}
              max={todayStr}
              onChange={(e) => {
                const v = e.target.value;
                // Reports for tomorrow / future dates are not allowed (also enforced by the server).
                if (v && v > todayStr) {
                  setSelectedDate(todayStr);
                  setFeedback({ type: 'err', text: 'Không thể làm báo cáo cho ngày trong tương lai. Đã chọn lại hôm nay.' });
                  return;
                }
                if (v) setSelectedDate(v);
              }}
              className="min-h-[40px] px-3 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {/* Guard Identity & Progress Row */}
        <div className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5 space-y-1.5">
            <label htmlFor="guard-name-input" className="block text-xs font-medium text-slate-600">
              Người kiểm tra (hiển thị trên biên bản)
            </label>
            <input
              id="guard-name-input"
              type="text"
              value={guardName}
              disabled={isSubmitted}
              onChange={(e) => setGuardName(e.target.value)}
              onBlur={handleNoteBlur}
              placeholder="Nhập họ tên bảo vệ trực"
              className="w-full min-h-[42px] px-3.5 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-70"
            />
          </div>

          <div className="md:col-span-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-slate-50 border border-slate-200/80 rounded-lg px-4 py-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span>Tiến độ kiểm tra</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {summary.completedCount}/{items.length} hạng mục
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-emerald-700 font-medium">
                  {summary.okCount} đạt
                </span>
                {summary.issueCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-red-700 font-medium">
                      {summary.issueCount} bất thường
                    </span>
                  </>
                )}
              </div>
              <div className="w-full sm:w-64 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    summary.issueCount > 0 ? 'bg-amber-600' : 'bg-emerald-600'
                  }`}
                  style={{ width: `${items.length ? (summary.completedCount / items.length) * 100 : 0}%` }}
                />
              </div>
            </div>

            <div className="text-xs text-right shrink-0">
              {isSubmitted ? (
                <div className="flex items-center gap-1.5 text-emerald-700 font-semibold">
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    Đã nộp lúc <span className="font-mono">{formatTimeHM(existingReport.submittedAt)}</span>
                    {' · '}
                    {existingReport.onTime ? 'Đúng hạn' : 'Trễ hạn'}
                  </span>
                </div>
              ) : (
                <span className="text-slate-500">
                  {saving ? 'Đang lưu tự động...' : `Hạn nộp báo cáo: ${shiftMeta.deadlineLabel}`}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 hover:opacity-70 cursor-pointer"
            aria-label="Đóng thông báo"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Layout: 8-Item Interactive Checklist + Right Export/History Sidebar on Desktop */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Danh sách {items.length} hạng mục kiểm tra ({shiftMeta.shortLabel})
            </h2>
            <a
              href={ORIGINAL_CHECKLIST_PDF_URL}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              Xem biểu mẫu PDF gốc
            </a>
          </div>

          {reportItemRows({ shiftType: selectedShift, items }).map(({ tpl, rec }, pos) => {
            const itemPhotos = photos.filter((p) => p.itemIndex === tpl.itemIndex);
            const isNoteVisible =
              expandedNotes[tpl.itemIndex] || rec.status === 'issue' || Boolean(rec.note) || itemPhotos.length > 0;

            return (
              <div key={tpl.itemIndex} id={`checklist-item-${tpl.itemIndex}`} className="p-5 space-y-3.5 scroll-mt-24">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums pt-0.5 shrink-0 w-5">
                      {String(pos + 1).padStart(2, '0')}
                    </span>
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-sm sm:text-[15px] font-medium text-slate-900 leading-snug">
                        {tpl.title}
                      </p>
                      <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
                        {rec.status === 'ok' && (
                          <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Đạt
                          </span>
                        )}
                        {rec.status === 'issue' && (
                          <span className="text-red-700 font-medium inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Có bất thường
                          </span>
                        )}
                        {rec.status === 'pending' && <span>Chưa kiểm tra</span>}
                        {rec.completedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-slate-600 inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              {formatTimeHMS(rec.completedAt)}
                            </span>
                          </>
                        )}
                        {itemPhotos.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-700 font-medium inline-flex items-center gap-1">
                              <ImageIcon className="w-3 h-3" />
                              {itemPhotos.length} ảnh
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Large Touch-Friendly Status Controls (>= 44px) */}
                  <div className="flex items-center gap-2 shrink-0 pl-8 sm:pl-0">
                    <button
                      type="button"
                      disabled={isSubmitted}
                      onClick={() => handleMarkItem(tpl.itemIndex, 'ok')}
                      className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed ${
                        rec.status === 'ok'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                      Đạt
                    </button>

                    <button
                      type="button"
                      disabled={isSubmitted}
                      onClick={() => handleMarkItem(tpl.itemIndex, 'issue')}
                      className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed ${
                        rec.status === 'issue'
                          ? 'bg-red-700 text-white border-red-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-red-50 hover:text-red-700 hover:border-red-200'
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4" />
                      Bất thường
                    </button>

                    {!isSubmitted && !isNoteVisible && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedNotes((prev) => ({ ...prev, [tpl.itemIndex]: true }))
                        }
                        title="Thêm ghi chú hoặc ảnh"
                        aria-label="Thêm ghi chú hoặc ảnh"
                        className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Expanded Incident Note & Photo Attachment Drawer */}
                {isNoteVisible && (
                  <div className="ml-0 sm:ml-8 pt-3 space-y-3 border-t border-slate-100">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-slate-600">
                        {rec.status === 'issue' ? 'Mô tả bất thường / hướng xử lý' : 'Ghi chú bổ sung'}
                      </label>
                      <textarea
                        rows={2}
                        disabled={isSubmitted}
                        value={rec.note}
                        onChange={(e) => handleNoteChange(tpl.itemIndex, e.target.value)}
                        onBlur={handleNoteBlur}
                        placeholder={
                          tpl.requiresNoteHint ||
                          'Nhập chi tiết vị trí, tình trạng bất thường hoặc người đã được thông báo...'
                        }
                        className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-75 resize-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {!isSubmitted && (
                        <label
                          className={`min-h-[40px] px-3.5 py-2 rounded-lg border bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-2 transition-colors cursor-pointer ${
                            itemPhotos.length === 0 && rec.status === 'issue' ? 'border-red-400 ring-1 ring-red-200' : 'border-slate-300'
                          } ${
                            uploadingItem === tpl.itemIndex ? 'opacity-60 pointer-events-none' : ''
                          }`}
                        >
                          <Camera className="w-4 h-4 text-slate-600" />
                          <span>
                            {uploadingItem === tpl.itemIndex
                              ? 'Đang nén & tải ảnh...'
                              : 'Chụp / Đính kèm ảnh sự cố'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="hidden"
                            onChange={(e) => handlePhotoUpload(tpl.itemIndex, e)}
                          />
                        </label>
                      )}
                      {itemPhotos.length === 0 && rec.status === 'issue' && (
                        <span className="text-xs font-medium text-red-700">
                          Bắt buộc chụp ít nhất 1 ảnh hiện trường khi báo Bất thường.
                        </span>
                      )}
                    </div>

                    {itemPhotos.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                        {itemPhotos.map((photo) => (
                          <div
                            key={photo.photoId}
                            className="group relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100"
                          >
                            <button
                              type="button"
                              onClick={() => setLightboxPhoto(photo)}
                              className="block w-full text-left cursor-pointer"
                            >
                              <img
                                src={photo.dataUrl}
                                alt={`Ảnh sự cố mục ${tpl.itemIndex}`}
                                className="w-full h-28 object-cover"
                              />
                              <div className="px-2 py-1.5 bg-white text-[11px] font-mono text-slate-600 flex items-center justify-between">
                                <span>{formatTimeHMS(photo.capturedAt)}</span>
                                <span className="text-blue-700 font-sans font-medium">Xem</span>
                              </div>
                            </button>
                            {!isSubmitted && (
                              <button
                                type="button"
                                onClick={() => handleDeletePhoto(photo)}
                                aria-label="Xóa ảnh"
                                className="absolute top-1.5 right-1.5 w-7 h-7 rounded-md bg-slate-900/80 hover:bg-red-700 text-white flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Desktop Action Footer inside Checklist Container */}
          <div className="p-5 bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              {isSubmitted ? (
                <span>
                  Biên bản đã khóa sau khi nộp. Quản trị viên có thể xem chi tiết và xuất báo cáo tổng hợp.
                </span>
              ) : (
                <span>
                  Mỗi mục đều tự động ghi nhận giờ hoàn thành theo thời gian thực khi bạn chọn Đạt / Bất thường.
                </span>
              )}
            </div>

            {!isSubmitted && (
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => persistDraft(items, false)}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  Lưu nháp
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitClick}
                  className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  {submitting ? 'Đang nộp...' : 'Hoàn thành & Nộp báo cáo'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Instant Export / Forward + Guard's Own Recent Shifts */}
        <div className="xl:col-span-4 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">Xuất & Chuyển tiếp biên bản ca này</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Tải file PDF hoặc hình ảnh PNG theo đúng mẫu biên bản để gửi qua Zalo hoặc Email cho người không cài ứng dụng.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2.5">
              <button
                type="button"
                disabled={exporting}
                onClick={() => handleManualExport('pdf')}
                className="min-h-[44px] w-full px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-900 flex items-center justify-between transition-colors cursor-pointer disabled:opacity-60"
              >
                <span className="inline-flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-700" />
                  Xuất biên bản PDF (.pdf)
                </span>
                <Download className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={() => handleManualExport('image')}
                className="min-h-[44px] w-full px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-900 flex items-center justify-between transition-colors cursor-pointer disabled:opacity-60"
              >
                <span className="inline-flex items-center gap-2">
                  <FileImage className="w-4 h-4 text-emerald-700" />
                  Xuất hình ảnh biên bản (.png)
                </span>
                <Download className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={handleCopySummary}
                className="min-h-[44px] w-full px-4 py-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Copy className="w-4 h-4 text-slate-600" />
                Sao chép tóm tắt gửi Zalo / Email
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            <div className="px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">Lịch sử ca trực của bạn</h3>
            </div>
            {ownRecentReports.length === 0 ? (
              <div className="p-5 text-xs text-slate-500">
                Chưa có báo cáo nào được lưu bởi tài khoản này.
              </div>
            ) : (
              ownRecentReports.map((r) => (
                <button
                  key={r.reportId}
                  type="button"
                  onClick={() => {
                    setSelectedDate(r.date);
                    setSelectedShift(r.shiftType);
                  }}
                  className={`w-full px-5 py-3.5 text-left hover:bg-slate-50 transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                    r.date === selectedDate && r.shiftType === selectedShift ? 'bg-blue-50/40' : ''
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      {formatDateVN(r.date)} · {labelShiftShort(r.shiftType)}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {r.completedCount}/{r.items.length} mục · {r.submittedAt ? `Nộp ${formatTimeHM(r.submittedAt)}` : 'Nháp'}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                      r.status !== 'submitted'
                        ? 'text-slate-500'
                        : r.issueCount > 0
                          ? 'text-red-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {r.status !== 'submitted'
                      ? 'Đang làm'
                      : r.issueCount > 0
                        ? `${r.issueCount} bất thường`
                        : `Đạt ${r.items.length}/${r.items.length}`}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Confirm Incomplete Submit Modal */}
      {confirmIncompleteOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-slate-900">
                Còn {items.length - summary.completedCount} hạng mục chưa kiểm tra
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Sau khi nộp báo cáo, biên bản sẽ được khóa lại. Bạn có chắc muốn nộp báo cáo với {summary.completedCount}/{items.length} mục đã hoàn thành không?
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmIncompleteOpen(false)}
                className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Quay lại kiểm tra
              </button>
              <button
                type="button"
                onClick={executeSubmit}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Vẫn nộp báo cáo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="bg-white rounded-xl max-w-2xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                Ảnh sự cố mục {lightboxPhoto.itemIndex} · Chụp lúc{' '}
                <span className="font-mono">{formatTimeHMS(lightboxPhoto.capturedAt)}</span>
              </span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightboxPhoto.dataUrl}
              alt="Ảnh sự cố phóng to"
              className="w-full max-h-[70vh] object-contain bg-slate-900"
            />
            {lightboxPhoto.caption && (
              <p className="px-4 py-3 text-xs text-slate-700 bg-slate-50">{lightboxPhoto.caption}</p>
            )}
          </div>
        </div>
      )}

      {/* Offscreen Print Sheet for crisp PDF / PNG Export */}
      <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden="true">
        <SingleReportPrintSheet
          ref={printSheetRef}
          report={previewReport}
          photos={photos}
          buildingName={exportConfig.buildingName}
        />
      </div>
    </div>
  );
}
