import { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileImage,
  FileText,
  History,
  Mail,
  Save,
  Settings2,
} from 'lucide-react';
import {
  listIncidentPhotos,
  logExportHistory,
  saveExportConfig,
  sendReportEmail,
} from '../services/api';
import type {
  ExportConfig,
  ExportFormat,
  ExportHistoryRecord,
  IncidentPhoto,
  PeriodType,
  ReportRecipient,
  ShiftReport,
} from '../types';
import {
  buildPeriodSummaryText,
  exportByFormat,
  exportElementToPdfBase64,
} from '../utils/exporter';
import {
  formatDateISO,
  formatDateVN,
  getMonthBounds,
  getWeekBounds,
  labelExportFormat,
} from '../utils/format';
import { PeriodSummaryPrintSheet } from './PrintableReportSheets';

interface ExportCenterViewProps {
  reports: ShiftReport[];
  recipients: ReportRecipient[];
  exportConfig: ExportConfig;
  exportHistory: ExportHistoryRecord[];
  isAdmin: boolean;
  currentUserName: string;
  onConfigSaved: (next: ExportConfig) => void;
  onHistoryChanged: () => Promise<void>;
}

export function ExportCenterView({
  reports,
  recipients,
  exportConfig,
  exportHistory,
  isAdmin,
  currentUserName,
  onConfigSaved,
  onHistoryChanged,
}: ExportCenterViewProps) {
  const [periodType, setPeriodType] = useState<PeriodType>('daily');
  const [anchorDate, setAnchorDate] = useState(() => formatDateISO(new Date()));
  const [format, setFormat] = useState<ExportFormat>(exportConfig.defaultFormat || 'pdf');
  const [exporting, setExporting] = useState(false);
  const [photosMap, setPhotosMap] = useState<Record<string, IncidentPhoto[]>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Auto-export config form state
  const [draftConfig, setDraftConfig] = useState<ExportConfig>(exportConfig);
  const [savingConfig, setSavingConfig] = useState(false);

  const sheetRef = useRef<HTMLDivElement>(null);

  const periodInfo = useMemo(() => {
    if (periodType === 'daily') {
      return {
        start: anchorDate,
        end: anchorDate,
        dates: [anchorDate],
        label: `Ngày ${formatDateVN(anchorDate)}`,
      };
    }
    if (periodType === 'weekly') return getWeekBounds(anchorDate);
    return getMonthBounds(anchorDate);
  }, [periodType, anchorDate]);

  const matchedReports = useMemo(
    () => reports.filter((r) => r.date >= periodInfo.start && r.date <= periodInfo.end),
    [reports, periodInfo],
  );

  // Days still in the future (current month/week) are not expected yet.
  const expectedShifts = useMemo(() => {
    const today = formatDateISO(new Date());
    return Math.max(2, periodInfo.dates.filter((d) => d <= today).length * 2);
  }, [periodInfo.dates]);

  const matchedRecipients = useMemo(() => {
    const hasIssues = matchedReports.some((r) => r.issueCount > 0);
    return recipients.filter((r) => {
      if (!r.active) return false;
      if (r.scope === 'issues_only' && !hasIssues) return false;
      return true;
    });
  }, [recipients, matchedReports]);

  /** Incident photos must be loaded into the sheet before a PDF is rendered from it. */
  const loadPeriodPhotos = async () => {
    const map: Record<string, IncidentPhoto[]> = {};
    await Promise.all(
      matchedReports
        .filter((r) => r.issueCount > 0)
        .map(async (r) => {
          try {
            map[r.reportId] = await listIncidentPhotos(r.reportId);
          } catch {
            map[r.reportId] = [];
          }
        }),
    );
    setPhotosMap(map);
    await new Promise((res) => window.setTimeout(res, 150));
  };

  const handleRunExport = async (mode: 'manual' | 'auto') => {
    setExporting(true);
    setStatusMsg(null);
    try {
      await loadPeriodPhotos();

      if (!sheetRef.current) return;
      const filename = `BaoCao_TongHop_${periodType}_${periodInfo.start}_${periodInfo.end}`;
      await exportByFormat(sheetRef.current, filename, format);

      await logExportHistory({
        periodType,
        periodLabel: periodInfo.label,
        format,
        mode,
        reportCount: matchedReports.length,
        recipientCount: matchedRecipients.length,
        exportedByName: currentUserName,
      });
      await onHistoryChanged();
      setStatusMsg(
        `Đã xuất báo cáo tổng hợp (${periodInfo.label}) định dạng ${labelExportFormat(format)} gồm ${matchedReports.length} ca trực.`,
      );
    } catch {
      setStatusMsg('Xuất tệp không thành công. Vui lòng thử lại.');
    } finally {
      setExporting(false);
    }
  };

  const handleCopySummary = async () => {
    const text = buildPeriodSummaryText({
      periodType,
      periodLabel: periodInfo.label,
      buildingName: draftConfig.buildingName,
      reports: matchedReports,
      expectedShifts,
    });
    try {
      await navigator.clipboard.writeText(text);
      setStatusMsg('Đã sao chép nội dung tổng hợp để dán vào Zalo / Email cho người không cài app.');
    } catch {
      setStatusMsg('Không thể sao chép tự động trên trình duyệt này.');
    }
  };

  const [sendingEmail, setSendingEmail] = useState(false);

  const handleSendEmail = async () => {
    const toEmails = matchedRecipients.map((r) => r.email);
    if (toEmails.length === 0) {
      setStatusMsg('Không có người nhận phù hợp để gửi email.');
      return;
    }
    setSendingEmail(true);
    setStatusMsg(null);
    try {
      const bodyText = buildPeriodSummaryText({
        periodType,
        periodLabel: periodInfo.label,
        buildingName: draftConfig.buildingName,
        reports: matchedReports,
        expectedShifts,
      });
      const subject = `[Tổng hợp Checklist Bảo vệ] ${periodInfo.label} - ${draftConfig.buildingName}`;
      await loadPeriodPhotos();
      const pdfBase64 = sheetRef.current
        ? await exportElementToPdfBase64(sheetRef.current)
        : undefined;
      const res = await sendReportEmail({
        toEmails,
        subject,
        bodyText,
        pdfBase64,
        pdfFilename: `TongHop_${periodType}_${periodInfo.start}_${periodInfo.end}.pdf`,
      });
      if (res.sentCount > 0) {
        setStatusMsg(`Đã gửi email kèm PDF tới ${res.sentCount} người nhận.`);
      } else if (res.skippedCount > 0) {
        setStatusMsg('SMTP chưa cấu hình trên máy chủ. Không thể gửi email thật.');
      } else {
        setStatusMsg('Gửi email thất bại. Vui lòng kiểm tra nhật ký SMTP.');
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Không thể gửi email.');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    setStatusMsg(null);
    try {
      const saved = await saveExportConfig({
        autoExportOnSubmit: draftConfig.autoExportOnSubmit,
        emailOnSubmit: draftConfig.emailOnSubmit,
        defaultFormat: draftConfig.defaultFormat,
        dailySummaryEnabled: draftConfig.dailySummaryEnabled,
        dailySummaryTime: draftConfig.dailySummaryTime,
        weeklySummaryEnabled: draftConfig.weeklySummaryEnabled,
        weeklySummaryDay: draftConfig.weeklySummaryDay,
        monthlySummaryEnabled: draftConfig.monthlySummaryEnabled,
        buildingName: draftConfig.buildingName,
      });
      onConfigSaved(saved);
      setStatusMsg('Đã lưu cấu hình xuất báo cáo tự động.');
    } catch {
      setStatusMsg('Không thể lưu cấu hình xuất tự động.');
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <div className="space-y-6 pb-20 lg:pb-10">
      {statusMsg && (
        <div className="px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Manual Export & Forward Panel */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              Xuất báo cáo tổng hợp (PDF / Hình ảnh) & Chuyển tiếp
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Tổng hợp toàn bộ ca ngày và ca tối kèm ảnh hiện trường sự cố theo ngày, tuần hoặc tháng để tải về hoặc gửi cho người không cài ứng dụng.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">Kỳ tổng hợp</label>
              <div className="grid grid-cols-3 p-1 bg-slate-100 rounded-lg">
                {(['daily', 'weekly', 'monthly'] as PeriodType[]).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setPeriodType(pt)}
                    className={`min-h-[36px] text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      periodType === pt
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {pt === 'daily' ? 'Ngày' : pt === 'weekly' ? 'Tuần' : 'Tháng'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="export-anchor-date" className="block text-xs font-medium text-slate-700">
                {periodType === 'monthly' ? 'Chọn tháng' : 'Chọn ngày mốc'}
              </label>
              {periodType === 'monthly' ? (
                <input
                  id="export-anchor-date"
                  type="month"
                  value={anchorDate.slice(0, 7)}
                  onChange={(e) => e.target.value && setAnchorDate(`${e.target.value}-01`)}
                  className="w-full min-h-[42px] px-3 py-2 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              ) : (
                <input
                  id="export-anchor-date"
                  type="date"
                  value={anchorDate}
                  onChange={(e) => setAnchorDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">Định dạng xuất tệp</label>
            <div className="grid grid-cols-3 gap-2.5">
              {([
                { id: 'pdf', label: 'Tệp PDF (.pdf)', icon: FileText },
                { id: 'image', label: 'Hình ảnh (.png)', icon: FileImage },
                { id: 'both', label: 'Cả PDF & PNG', icon: Download },
              ] as const).map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      format === opt.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Preview Summary Box */}
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-slate-900">{periodInfo.label}</p>
              <p className="text-slate-600 font-mono tabular-nums">
                {matchedReports.length} báo cáo ca trực ·{' '}
                {matchedReports.reduce((acc, r) => acc + r.issueCount, 0)} mục bất thường
              </p>
            </div>
            <div className="text-right text-slate-600">
              <p>Người nhận đủ điều kiện</p>
              <p className="font-semibold font-mono text-slate-900">{matchedRecipients.length} email</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={exporting}
              onClick={() => handleRunExport('manual')}
              className="min-h-[44px] px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {exporting ? 'Đang tạo tệp...' : 'Xuất báo cáo ngay'}
            </button>

            <button
              type="button"
              disabled={sendingEmail}
              onClick={handleSendEmail}
              className="min-h-[44px] px-4 py-2.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Mail className="w-4 h-4" />
              {sendingEmail ? 'Đang gửi email...' : `Gửi Email (${matchedRecipients.length})`}
            </button>

            <button
              type="button"
              onClick={handleCopySummary}
              className="min-h-[44px] px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              Sao chép gửi Zalo
            </button>
          </div>
        </div>

        {/* Auto-Export Settings Panel */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Settings2 className="w-4 h-4 text-slate-600" />
            <h2 className="text-base font-semibold text-slate-900">Cấu hình xuất tự động</h2>
          </div>

          <div className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label htmlFor="building-name" className="block font-medium text-slate-700">
                Tên tòa nhà / đơn vị hiển thị trên biên bản
              </label>
              <input
                id="building-name"
                type="text"
                disabled={!isAdmin}
                value={draftConfig.buildingName}
                onChange={(e) => setDraftConfig({ ...draftConfig, buildingName: e.target.value.slice(0, 120) })}
                className="w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-65"
              />
            </div>

            <label className="flex items-start justify-between gap-4 py-2.5 border-t border-slate-100 cursor-pointer">
              <div>
                <p className="font-medium text-slate-900">Tự động gửi email khi bảo vệ nộp ca</p>
                <p className="text-slate-500 mt-0.5">
                  Gửi nội dung tổng hợp kèm biên bản PDF cho các email nhận báo cáo đang hoạt động (người chỉ nhận
                  bất thường chỉ nhận khi ca có bất thường). Nếu máy bảo vệ không tạo được PDF, hệ thống gửi bản tóm
                  tắt sau 3 phút.
                </p>
              </div>
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draftConfig.emailOnSubmit}
                onChange={(e) => setDraftConfig({ ...draftConfig, emailOnSubmit: e.target.checked })}
                className="w-4 h-4 mt-0.5 rounded border-slate-300 text-slate-900"
              />
            </label>

            <label className="flex items-start justify-between gap-4 py-2.5 border-t border-slate-100 cursor-pointer">
              <div>
                <p className="font-medium text-slate-900">Tự động xuất ngay khi bảo vệ nộp ca</p>
                <p className="text-slate-500 mt-0.5">
                  Tự động tải xuống biên bản PDF/PNG trên thiết bị ngay sau khi hoàn thành nộp checklist.
                </p>
              </div>
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draftConfig.autoExportOnSubmit}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, autoExportOnSubmit: e.target.checked })
                }
                className="w-4 h-4 mt-0.5 rounded border-slate-300 text-slate-900"
              />
            </label>

            <div className="py-2.5 border-t border-slate-100 space-y-2.5">
              <p className="font-medium text-slate-900">Lịch tổng hợp định kỳ</p>

              <div className="flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={draftConfig.dailySummaryEnabled}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, dailySummaryEnabled: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  Tổng hợp cuối ngày
                </label>
                <input
                  type="time"
                  disabled={!isAdmin || !draftConfig.dailySummaryEnabled}
                  value={draftConfig.dailySummaryTime}
                  onChange={(e) =>
                    setDraftConfig({ ...draftConfig, dailySummaryTime: e.target.value })
                  }
                  className="px-2.5 py-1 font-mono bg-slate-50 border border-slate-200 rounded-md disabled:opacity-50"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={draftConfig.weeklySummaryEnabled}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, weeklySummaryEnabled: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  Tổng hợp cuối tuần
                </label>
                <span className="font-mono text-slate-500">{draftConfig.weeklySummaryDay} · 23:30</span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={draftConfig.monthlySummaryEnabled}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, monthlySummaryEnabled: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  Tổng hợp cuối tháng
                </label>
                <span className="font-mono text-slate-500">Ngày cuối tháng · 23:30</span>
              </div>
            </div>

            {isAdmin && (
              <div className="pt-2 flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={handleSaveConfig}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingConfig ? 'Đang lưu...' : 'Lưu cấu hình'}
                </button>

                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => handleRunExport('auto')}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  Chạy thử bản xuất định kỳ
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Export History Audit Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">Lịch sử xuất báo cáo gần đây</h3>
          </div>
          <span className="text-xs font-mono text-slate-500">{exportHistory.length} lượt</span>
        </div>

        {exportHistory.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">Chưa có lượt xuất tệp nào được ghi nhận.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4 font-semibold">Kỳ báo cáo</th>
                  <th className="py-2.5 px-4 font-semibold">Định dạng</th>
                  <th className="py-2.5 px-4 font-semibold">Chế độ</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Số ca</th>
                  <th className="py-2.5 px-4 font-semibold">Người thực hiện</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {exportHistory.map((h) => (
                  <tr key={h.exportId}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{h.periodLabel}</td>
                    <td className="py-2.5 px-4 text-slate-700">{labelExportFormat(h.format)}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {h.mode === 'auto' ? 'Tự động' : 'Thủ công'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {h.reportCount}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{h.exportedByName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Offscreen Print Sheet */}
      <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden="true">
        <PeriodSummaryPrintSheet
          ref={sheetRef}
          periodType={periodType}
          periodLabel={periodInfo.label}
          buildingName={draftConfig.buildingName}
          reports={matchedReports}
          photosByReport={photosMap}
          expectedShifts={expectedShifts}
          exportedBy={currentUserName}
          dates={periodInfo.dates}
        />
      </div>
    </div>
  );
}
