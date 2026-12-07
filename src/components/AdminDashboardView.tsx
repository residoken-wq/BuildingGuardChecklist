import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  FileImage,
  FileText,
  Mail,
  Search,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  listIncidentPhotos,
  logExportHistory,
  seedSampleShiftData,
  sendReportEmail,
} from '../services/api';
import type {
  ExportConfig,
  IncidentPhoto,
  PeriodType,
  ReportRecipient,
  ShiftReport,
  ShiftType,
} from '../types';
import {
  buildPeriodSummaryText,
  exportElementToPdf,
  exportElementToPdfBase64,
  exportElementToPng,
} from '../utils/exporter';
import {
  formatDateISO,
  formatDateVN,
  formatTimeHM,
  getMonthBounds,
  getWeekBounds,
  labelShiftShort,
  shiftDateByDays,
  shiftDateByMonths,
} from '../utils/format';
import { SHIFT_DEFINITIONS } from '../constants/checklist';
import { PeriodSummaryPrintSheet } from './PrintableReportSheets';
import { ReportDetailModal } from './ReportDetailModal';

interface AdminDashboardViewProps {
  reports: ShiftReport[];
  recipients: ReportRecipient[];
  exportConfig: ExportConfig;
  isAdmin: boolean;
  currentUserName: string;
  loading: boolean;
  onReportsChanged: () => Promise<void>;
}

export function AdminDashboardView({
  reports,
  recipients,
  exportConfig,
  isAdmin,
  currentUserName,
  loading,
  onReportsChanged,
}: AdminDashboardViewProps) {
  const [periodType, setPeriodType] = useState<PeriodType>('weekly');
  const [anchorDate, setAnchorDate] = useState(() => formatDateISO(new Date()));
  const [shiftFilter, setShiftFilter] = useState<'all' | ShiftType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'issues' | 'late'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedReport, setSelectedReport] = useState<ShiftReport | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportPhotosMap, setExportPhotosMap] = useState<Record<string, IncidentPhoto[]>>({});
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const summarySheetRef = useRef<HTMLDivElement>(null);

  const periodInfo = useMemo(() => {
    if (periodType === 'daily') {
      return {
        start: anchorDate,
        end: anchorDate,
        dates: [anchorDate],
        label: `Ngày ${formatDateVN(anchorDate)}`,
      };
    }
    if (periodType === 'weekly') {
      return getWeekBounds(anchorDate);
    }
    return getMonthBounds(anchorDate);
  }, [periodType, anchorDate]);

  const periodReports = useMemo(() => {
    return reports.filter((r) => r.date >= periodInfo.start && r.date <= periodInfo.end);
  }, [reports, periodInfo]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodReports.filter((r) => {
      if (shiftFilter !== 'all' && r.shiftType !== shiftFilter) return false;
      if (statusFilter === 'issues' && r.issueCount === 0) return false;
      if (statusFilter === 'late' && (r.status !== 'submitted' || r.onTime)) return false;
      if (q) {
        const hay = `${r.guardName} ${r.guardEmail} ${r.date} ${r.items.map((i) => i.note).join(' ')} ${r.adminNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [periodReports, shiftFilter, statusFilter, searchQuery]);

  // Expected shifts = 2 shifts/day up to today within the period
  const todayStr = formatDateISO(new Date());
  const expectedShifts = useMemo(() => {
    const elapsedDays = periodInfo.dates.filter((d) => d <= todayStr).length;
    return Math.max(2, elapsedDays * 2);
  }, [periodInfo.dates, todayStr]);

  const kpis = useMemo(() => {
    const submitted = periodReports.filter((r) => r.status === 'submitted');
    const onTimeCount = submitted.filter((r) => r.onTime).length;
    const totalIssues = periodReports.reduce((acc, r) => acc + r.issueCount, 0);
    const unresolvedCount = periodReports.filter((r) => r.issueCount > 0 && !r.incidentResolved).length;
    const completionPct =
      expectedShifts > 0 ? Math.min(100, Math.round((submitted.length / expectedShifts) * 100)) : 0;
    const onTimePct = submitted.length > 0 ? Math.round((onTimeCount / submitted.length) * 100) : 0;

    return {
      submittedCount: submitted.length,
      onTimeCount,
      completionPct,
      onTimePct,
      totalIssues,
      unresolvedCount,
    };
  }, [periodReports, expectedShifts]);

  const chartData = useMemo(() => {
    return periodInfo.dates.map((d) => {
      const dayReports = periodReports.filter((r) => r.date === d && r.status === 'submitted');
      const okShifts = dayReports.filter((r) => r.issueCount === 0).length;
      const issueShifts = dayReports.filter((r) => r.issueCount > 0).length;
      return {
        date: d,
        label: periodType === 'monthly' ? d.slice(8, 10) : `${d.slice(8, 10)}/${d.slice(5, 7)}`,
        okShifts,
        issueShifts,
      };
    });
  }, [periodInfo.dates, periodReports, periodType]);

  const navigatePeriod = (dir: -1 | 1) => {
    if (periodType === 'daily') setAnchorDate((d) => shiftDateByDays(d, dir));
    else if (periodType === 'weekly') setAnchorDate((d) => shiftDateByDays(d, dir * 7));
    else setAnchorDate((d) => shiftDateByMonths(d, dir));
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    setBannerMsg(null);
    try {
      const count = await seedSampleShiftData();
      await onReportsChanged();
      setBannerMsg(
        count > 0
          ? `Đã tạo ${count} báo cáo ca trực mẫu cho 3 ngày gần nhất.`
          : 'Dữ liệu mẫu đã tồn tại.',
      );
    } catch {
      setBannerMsg('Không thể tạo dữ liệu mẫu.');
    } finally {
      setSeeding(false);
    }
  };

  const handleQuickExport = async (fmt: 'pdf' | 'image') => {
    setExporting(true);
    setBannerMsg(null);
    try {
      // Load photos for reports that have issues so the summary sheet includes real images
      const map: Record<string, IncidentPhoto[]> = {};
      const withIssues = periodReports.filter((r) => r.issueCount > 0);
      await Promise.all(
        withIssues.map(async (r) => {
          try {
            map[r.reportId] = await listIncidentPhotos(r.reportId);
          } catch {
            map[r.reportId] = [];
          }
        }),
      );
      setExportPhotosMap(map);

      // Wait one animation frame for images to mount in offscreen print sheet
      await new Promise((res) => window.setTimeout(res, 150));
      if (!summarySheetRef.current) return;

      const filename = `TongHop_Checklist_${periodType}_${periodInfo.start}_${periodInfo.end}`;
      if (fmt === 'pdf') {
        await exportElementToPdf(summarySheetRef.current, filename);
      } else {
        await exportElementToPng(summarySheetRef.current, filename);
      }

      await logExportHistory({
        periodType,
        periodLabel: periodInfo.label,
        format: fmt,
        mode: 'manual',
        reportCount: periodReports.length,
        recipientCount: 0,
        exportedByName: currentUserName,
      }).catch(() => {});

      setBannerMsg(
        fmt === 'pdf'
          ? `Đã xuất file PDF tổng hợp (${periodInfo.label}).`
          : `Đã xuất hình ảnh PNG tổng hợp (${periodInfo.label}).`,
      );
    } catch {
      setBannerMsg('Xuất báo cáo tổng hợp không thành công.');
    } finally {
      setExporting(false);
    }
  };

  const [sendingEmail, setSendingEmail] = useState(false);

  const handleSendSummaryEmail = async () => {
    const activeEmails = recipients.filter((r) => r.active).map((r) => r.email);
    if (activeEmails.length === 0) {
      setBannerMsg('Chưa có người nhận email nào đang hoạt động.');
      return;
    }
    setSendingEmail(true);
    setBannerMsg(null);
    try {
      const bodyText = buildPeriodSummaryText({
        periodType,
        periodLabel: periodInfo.label,
        buildingName: exportConfig.buildingName,
        reports: periodReports,
        expectedShifts,
      });
      const subject = `[Tổng hợp Checklist Bảo vệ] ${periodInfo.label} - ${exportConfig.buildingName}`;
      const pdfBase64 = summarySheetRef.current
        ? await exportElementToPdfBase64(summarySheetRef.current)
        : undefined;
      const res = await sendReportEmail({
        toEmails: activeEmails,
        subject,
        bodyText,
        pdfBase64,
        pdfFilename: `TongHop_Checklist_${periodType}_${periodInfo.start}_${periodInfo.end}.pdf`,
      });
      if (res.sentCount > 0) {
        setBannerMsg(`Đã gửi email báo cáo tới ${res.sentCount} người nhận.`);
      } else if (res.skippedCount > 0) {
        setBannerMsg('SMTP chưa cấu hình trên máy chủ. Email được ghi nhận ở trạng thái bỏ qua.');
      } else {
        setBannerMsg('Gửi email thất bại. Vui lòng kiểm tra cấu hình SMTP.');
      }
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Không thể gửi email.');
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <div className="space-y-6 pb-20 lg:pb-10">
      {/* Period Selector & Quick Export Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              {(['daily', 'weekly', 'monthly'] as PeriodType[]).map((pt) => (
                <button
                  key={pt}
                  type="button"
                  onClick={() => setPeriodType(pt)}
                  className={`min-h-[36px] px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    periodType === pt
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {pt === 'daily' ? 'Theo ngày' : pt === 'weekly' ? 'Theo tuần' : 'Theo tháng'}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg bg-white p-0.5">
              <button
                type="button"
                onClick={() => navigatePeriod(-1)}
                aria-label="Kỳ trước"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-xs font-semibold text-slate-900 whitespace-nowrap font-mono tabular-nums">
                {periodInfo.label}
              </span>
              <button
                type="button"
                onClick={() => navigatePeriod(1)}
                aria-label="Kỳ sau"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setAnchorDate(formatDateISO(new Date()))}
              className="min-h-[36px] px-3 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Hôm nay
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={exporting}
              onClick={() => handleQuickExport('pdf')}
              className="min-h-[38px] px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <FileText className="w-3.5 h-3.5" />
              Xuất PDF tổng hợp
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => handleQuickExport('image')}
              className="min-h-[38px] px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <FileImage className="w-3.5 h-3.5" />
              Xuất ảnh PNG
            </button>
            <button
              type="button"
              disabled={sendingEmail}
              onClick={handleSendSummaryEmail}
              className="min-h-[38px] px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Mail className="w-3.5 h-3.5" />
              {sendingEmail ? 'Đang gửi...' : `Gửi Email (${recipients.filter((r) => r.active).length})`}
            </button>
          </div>
        </div>

        {bannerMsg && (
          <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800">
            {bannerMsg}
          </div>
        )}
      </div>

      {/* 4-Column KPI Summary Strip (Single Elevation, Hairline Dividers, Tabular Numerals) */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500">Ca trực đã nộp</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.submittedCount}
            <span className="text-sm font-normal text-slate-400"> / {expectedShifts}</span>
          </p>
          <p className="text-xs text-slate-500">Định mức 2 ca mỗi ngày (A & B)</p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500">Tỷ lệ hoàn thành</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.completionPct}%
          </p>
          <p className="text-xs text-slate-500">Trong {periodInfo.label.toLowerCase()}</p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500">Nộp đúng hạn</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {kpis.onTimePct}%
          </p>
          <p className="text-xs text-slate-500">
            {kpis.onTimeCount}/{kpis.submittedCount} ca nộp trước hạn ({SHIFT_DEFINITIONS.morning.deadlineLabel} & {SHIFT_DEFINITIONS.evening.deadlineLabel})
          </p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500">Sự cố bất thường</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums ${
              kpis.totalIssues > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {kpis.totalIssues}
          </p>
          <p className="text-xs text-slate-500">
            {kpis.unresolvedCount > 0
              ? `${kpis.unresolvedCount} ca chưa đánh dấu xử lý xong`
              : 'Không có sự cố tồn đọng'}
          </p>
        </div>
      </div>

      {/* Compliance Chart (shown for weekly/monthly) */}
      {periodType !== 'daily' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Biểu đồ hoàn thành ca trực theo ngày
              </h2>
              <p className="text-xs text-slate-500">
                Tối đa 2 ca/ngày (Ca ngày A và Ca tối B) · Tách riêng ca đạt 100% và ca có bất thường
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-900 inline-block" />
                Ca đạt chuẩn
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
                Ca có bất thường
              </span>
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#e2e8f0' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  domain={[0, 2]}
                  ticks={[0, 1, 2]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f8fafc' }}
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="okShifts" name="Ca đạt chuẩn" stackId="a" fill="#0f172a" radius={[2, 2, 0, 0]} maxBarSize={28} />
                <Bar dataKey="issueShifts" name="Ca có bất thường" stackId="a" fill="#dc2626" radius={[2, 2, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Filter & Shift Reports Data Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              {(['all', 'morning', 'evening'] as const).map((sf) => (
                <button
                  key={sf}
                  type="button"
                  onClick={() => setShiftFilter(sf)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    shiftFilter === sf
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sf === 'all' ? 'Tất cả ca' : sf === 'morning' ? 'Ca ngày (A)' : 'Ca tối (B)'}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              {(['all', 'issues', 'late'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st === 'all' ? 'Mọi trạng thái' : st === 'issues' ? 'Có bất thường' : 'Nộp trễ hạn'}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm bảo vệ, ghi chú sự cố..."
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded-md animate-pulse" />
            ))}
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900">
              Chưa có báo cáo ca trực nào trong {periodInfo.label.toLowerCase()}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Khi bảo vệ {SHIFT_DEFINITIONS.morning.shortLabel} (trước {SHIFT_DEFINITIONS.morning.deadlineLabel}) hoặc {SHIFT_DEFINITIONS.evening.shortLabel} (trước {SHIFT_DEFINITIONS.evening.deadlineLabel}) kiểm tra và nộp checklist, dữ liệu sẽ hiển thị tại đây.
            </p>
            {!import.meta.env.PROD && isAdmin && reports.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedDemo}
                className="mt-2 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Database className="w-4 h-4" />
                {seeding ? 'Đang tạo dữ liệu mẫu...' : 'Tạo 6 báo cáo mẫu (3 ngày gần nhất)'}
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-3 px-4 font-semibold">Ngày</th>
                  <th className="py-3 px-4 font-semibold">Ca trực</th>
                  <th className="py-3 px-4 font-semibold">Người kiểm tra</th>
                  <th className="py-3 px-4 font-semibold text-right">Hoàn thành</th>
                  <th className="py-3 px-4 font-semibold text-right">Giờ nộp</th>
                  <th className="py-3 px-4 font-semibold">Hạn nộp</th>
                  <th className="py-3 px-4 font-semibold">Sự cố bất thường</th>
                  <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReports.map((r) => (
                  <tr
                    key={r.reportId}
                    onClick={() => setSelectedReport(r)}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {formatDateVN(r.date)}
                    </td>
                    <td className="py-3 px-4 text-slate-800 font-medium whitespace-nowrap">
                      {labelShiftShort(r.shiftType)}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {r.guardName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {r.completedCount}/{r.items.length}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {r.submittedAt ? formatTimeHM(r.submittedAt) : 'Nháp'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {r.status !== 'submitted' ? (
                        <span className="text-slate-500">Chưa nộp</span>
                      ) : r.onTime ? (
                        <span className="text-emerald-700 font-medium">Đúng hạn</span>
                      ) : (
                        <span className="text-amber-700 font-medium">Trễ hạn</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {r.issueCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {r.issueCount} mục · {r.incidentResolved ? 'Đã xử lý' : 'Chờ xử lý'}
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-500">Không có</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedReport(r);
                        }}
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Chi tiết
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Report Detail Modal */}
      {selectedReport && (
        <ReportDetailModal
          report={selectedReport}
          isAdmin={isAdmin}
          recipients={recipients}
          exportConfig={exportConfig}
          currentUserName={currentUserName}
          onClose={() => setSelectedReport(null)}
          onMutated={onReportsChanged}
        />
      )}

      {/* Offscreen Aggregate Print Sheet */}
      <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden="true">
        <PeriodSummaryPrintSheet
          ref={summarySheetRef}
          periodType={periodType}
          periodLabel={periodInfo.label}
          buildingName={exportConfig.buildingName}
          reports={periodReports}
          photosByReport={exportPhotosMap}
          expectedShifts={expectedShifts}
          exportedBy={currentUserName}
          dates={periodInfo.dates}
        />
      </div>
    </div>
  );
}
