import React from 'react';
import { itemNumber, reportItemRows, reportItemTitle, SHIFT_DEFINITIONS, shiftDeadline } from '../constants/checklist';
import type { IncidentPhoto, PeriodType, ShiftReport, ShiftType } from '../types';
import { formatDateVN, formatTimeHM, formatTimeHMS, labelShiftShort } from '../utils/format';

interface SingleSheetProps {
  report: ShiftReport;
  photos: IncidentPhoto[];
  buildingName: string;
}

export const SingleReportPrintSheet = React.forwardRef<HTMLDivElement, SingleSheetProps>(
  ({ report, photos, buildingName }, ref) => {
    const meta = SHIFT_DEFINITIONS[report.shiftType];
    const photosByItem = new Map<number, IncidentPhoto[]>();
    for (const p of photos) {
      const list = photosByItem.get(p.itemIndex) || [];
      list.push(p);
      photosByItem.set(p.itemIndex, list);
    }

    return (
      <div
        ref={ref}
        style={{ width: '820px', fontFamily: '"Plus Jakarta Sans", sans-serif' }}
        className="bg-white text-slate-900 p-8"
      >
        {/* Header */}
        <div className="border-b-2 border-slate-900 pb-4 mb-5 flex items-start justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-slate-500 tracking-wide">{buildingName}</p>
            <h1 className="text-xl font-bold text-slate-900 mt-1">Checklist kiểm tra của Bảo vệ</h1>
            <p className="text-sm font-semibold text-slate-800 mt-1">{meta.fullTitle}</p>
            <p className="text-xs text-slate-600 mt-0.5">({meta.scheduleRule})</p>
          </div>
          <div className="text-right text-xs space-y-1 shrink-0">
            <p className="font-mono font-semibold text-slate-900">Ngày: {formatDateVN(report.date)}</p>
            <p className="text-slate-600">
              Trạng thái:{' '}
              <span className="font-semibold text-slate-900">
                {report.status === 'submitted'
                  ? report.onTime
                    ? 'Đã nộp · Đúng hạn'
                    : 'Đã nộp · Trễ hạn'
                  : 'Đang kiểm tra'}
              </span>
            </p>
            <p className="text-slate-600">
              Kết quả:{' '}
              <span className="font-semibold text-emerald-700">{report.okCount}/{report.items.length} Đạt</span>
              {report.issueCount > 0 && (
                <span className="font-semibold text-red-700"> · {report.issueCount} Bất thường</span>
              )}
            </p>
          </div>
        </div>

        {/* Checklist Table matching PDF structure */}
        <table className="w-full border-collapse border border-slate-800 text-xs">
          <thead>
            <tr className="bg-slate-100 text-slate-900">
              <th className="border border-slate-800 px-2 py-2 text-center w-10 font-semibold">STT</th>
              <th className="border border-slate-800 px-3 py-2 text-left font-semibold">Hạng mục kiểm tra</th>
              <th className="border border-slate-800 px-2 py-2 text-center w-24 font-semibold">Kết quả</th>
              <th className="border border-slate-800 px-2 py-2 text-center w-24 font-semibold">Giờ hoàn thành</th>
              <th className="border border-slate-800 px-3 py-2 text-left w-48 font-semibold">Ghi chú & Ảnh sự cố</th>
            </tr>
          </thead>
          <tbody>
            {reportItemRows(report).map(({ tpl, rec }, pos) => {
              const itemPhotos = photosByItem.get(tpl.itemIndex) || [];
              const statusLabel =
                rec?.status === 'ok'
                  ? '☑ Đạt'
                  : rec?.status === 'issue'
                    ? '☒ Bất thường'
                    : '☐ Chưa ktra';
              const statusColor =
                rec?.status === 'ok'
                  ? 'text-emerald-700 font-semibold'
                  : rec?.status === 'issue'
                    ? 'text-red-700 font-semibold'
                    : 'text-slate-400';

              return (
                <tr key={tpl.itemIndex} className="align-top">
                  <td className="border border-slate-800 px-2 py-2.5 text-center font-mono">{pos + 1}</td>
                  <td className="border border-slate-800 px-3 py-2.5 leading-relaxed">{tpl.title}</td>
                  <td className={`border border-slate-800 px-2 py-2.5 text-center ${statusColor}`}>
                    {statusLabel}
                  </td>
                  <td className="border border-slate-800 px-2 py-2.5 text-center font-mono text-slate-700">
                    {rec?.completedAt ? formatTimeHMS(rec.completedAt) : '—'}
                  </td>
                  <td className="border border-slate-800 px-3 py-2.5 text-slate-700 leading-relaxed">
                    {rec?.note ? <p>{rec.note}</p> : <span className="text-slate-400">—</span>}
                    {itemPhotos.length > 0 && (
                      <p className="text-[11px] font-medium text-blue-700 mt-1">
                        Đính kèm {itemPhotos.length} ảnh bên dưới
                      </p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Footer Signature Row matching original PDF */}
        <div className="mt-6 pt-4 border-t border-slate-300 flex items-center justify-between text-xs">
          <div>
            <span className="text-slate-600">Người kiểm tra: </span>
            <span className="font-semibold text-slate-900">{report.guardName}</span>
            {report.guardEmail && <span className="text-slate-400 ml-2">({report.guardEmail})</span>}
          </div>
          <div>
            <span className="text-slate-600">Thời gian hoàn thành: </span>
            <span className="font-mono font-semibold text-slate-900">
              {report.submittedAt
                ? `${formatTimeHMS(report.submittedAt)} · ${formatDateVN(report.date)}`
                : 'Chưa hoàn thành'}
            </span>
          </div>
        </div>

        {report.adminNote && (
          <div className="mt-4 p-3 bg-slate-50 border border-slate-200 rounded text-xs">
            <span className="font-semibold text-slate-900">Ghi chú xử lý của Quản trị viên: </span>
            <span className="text-slate-700">{report.adminNote}</span>
            <span className="ml-2 font-medium text-emerald-700">
              ({report.incidentResolved ? 'Đã xử lý' : 'Đang theo dõi'})
            </span>
          </div>
        )}

        {/* Incident Photo Appendix */}
        {photos.length > 0 && (
          <div className="mt-6 pt-5 border-t border-slate-300">
            <h2 className="text-sm font-bold text-slate-900 mb-3">
              Ảnh hiện trường sự cố đính kèm ({photos.length} ảnh)
            </h2>
            <div className="grid grid-cols-2 gap-4">
              {photos.map((photo) => {
                const tpl = { title: reportItemTitle(report, photo.itemIndex) };
                return (
                  <div key={photo.photoId} className="border border-slate-300 rounded overflow-hidden">
                    <img
                      src={photo.dataUrl}
                      alt={`Ảnh sự cố mục ${itemNumber(report, photo.itemIndex)}`}
                      className="w-full h-48 object-cover bg-slate-100"
                    />
                    <div className="p-2.5 bg-slate-50 text-[11px] space-y-0.5">
                      <p className="font-semibold text-slate-900">
                        Mục {itemNumber(report, photo.itemIndex)} · Chụp lúc{' '}
                        <span className="font-mono">{formatTimeHMS(photo.capturedAt)}</span>
                      </p>
                      <p className="text-slate-600 line-clamp-2">{photo.caption || tpl?.title}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  },
);

SingleReportPrintSheet.displayName = 'SingleReportPrintSheet';

interface PeriodSheetProps {
  periodType: PeriodType;
  periodLabel: string;
  buildingName: string;
  reports: ShiftReport[];
  photosByReport: Record<string, IncidentPhoto[]>;
  expectedShifts: number;
  exportedBy: string;
  /** All dates of the period; monthly reports use them for the day-by-day compliance table. */
  dates?: string[];
}

const SHIFT_ORDER: ShiftType[] = ['morning', 'evening'];

/** A shift counts as missing only once its report deadline has passed. */
function isShiftDue(shiftType: ShiftType, date: string, now = new Date()): boolean {
  const deadline = shiftDeadline(shiftType, date);
  return deadline ? deadline.getTime() < now.getTime() : true;
}

function shiftCellText(r: ShiftReport | undefined, date: string, shiftType: ShiftType): { text: string; color: string } {
  if (!r) return isShiftDue(shiftType, date) ? { text: 'Không có báo cáo', color: 'text-red-700' } : { text: '—', color: 'text-slate-400' };
  if (r.status !== 'submitted') return { text: 'Chưa nộp', color: 'text-amber-700' };
  return r.onTime ? { text: 'Đúng hạn', color: 'text-emerald-700' } : { text: 'Trễ hạn', color: 'text-amber-700' };
}

/** Monthly view: one row per day, one column group per shift, so missing shifts stand out. */
function MonthlyComplianceTable({ dates, reports }: { dates: string[]; reports: ShiftReport[] }) {
  const byKey = new Map<string, ShiftReport>();
  for (const r of reports) {
    const key = `${r.date}_${r.shiftType}`;
    const prev = byKey.get(key);
    // Prefer the submitted report when several guards worked the same shift.
    if (!prev || (prev.status !== 'submitted' && r.status === 'submitted')) byKey.set(key, r);
  }
  return (
    <table className="w-full border-collapse border border-slate-800 text-[11px] mb-6">
      <thead>
        <tr className="bg-slate-100 text-slate-900">
          <th rowSpan={2} className="border border-slate-800 px-2 py-1.5 text-left font-semibold w-20">Ngày</th>
          {SHIFT_ORDER.map((t) => (
            <th key={t} colSpan={3} className="border border-slate-800 px-2 py-1.5 font-semibold">
              {labelShiftShort(t)} · hạn {SHIFT_DEFINITIONS[t].deadlineLabel}
            </th>
          ))}
        </tr>
        <tr className="bg-slate-50 text-slate-700">
          {SHIFT_ORDER.map((t) => (
            <React.Fragment key={t}>
              <th className="border border-slate-800 px-2 py-1 text-left font-medium">Bảo vệ</th>
              <th className="border border-slate-800 px-2 py-1 text-center font-medium">Tình trạng</th>
              <th className="border border-slate-800 px-2 py-1 text-center font-medium">Bất thường</th>
            </React.Fragment>
          ))}
        </tr>
      </thead>
      <tbody>
        {dates.map((d) => (
          <tr key={d}>
            <td className="border border-slate-800 px-2 py-1 font-mono">{formatDateVN(d)}</td>
            {SHIFT_ORDER.map((t) => {
              const r = byKey.get(`${d}_${t}`);
              const cell = shiftCellText(r, d, t);
              return (
                <React.Fragment key={t}>
                  <td className="border border-slate-800 px-2 py-1">{r?.guardName || ''}</td>
                  <td className={`border border-slate-800 px-2 py-1 text-center font-semibold ${cell.color}`}>
                    {cell.text}
                    {r?.submittedAt ? <span className="font-normal font-mono text-slate-600"> {formatTimeHM(r.submittedAt)}</span> : null}
                  </td>
                  <td className={`border border-slate-800 px-2 py-1 text-center font-mono ${r && r.issueCount > 0 ? 'text-red-700 font-semibold' : ''}`}>
                    {r ? r.issueCount : ''}
                  </td>
                </React.Fragment>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Per-guard totals for the period. */
function GuardStatsTable({ reports }: { reports: ShiftReport[] }) {
  const stats = new Map<string, { name: string; shifts: number; onTime: number; late: number; open: number; issues: number }>();
  for (const r of reports) {
    const s = stats.get(r.guardUid) || { name: r.guardName, shifts: 0, onTime: 0, late: 0, open: 0, issues: 0 };
    s.shifts++;
    if (r.status !== 'submitted') s.open++;
    else if (r.onTime) s.onTime++;
    else s.late++;
    s.issues += r.issueCount;
    stats.set(r.guardUid, s);
  }
  const rows = [...stats.values()].sort((a, b) => b.shifts - a.shifts || a.name.localeCompare(b.name, 'vi'));
  return (
    <table className="w-full border-collapse border border-slate-800 text-xs mb-6">
      <thead>
        <tr className="bg-slate-100 text-slate-900">
          <th className="border border-slate-800 px-2.5 py-2 text-left font-semibold">Bảo vệ</th>
          <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Số ca</th>
          <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Đúng hạn</th>
          <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Trễ hạn</th>
          <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Chưa nộp</th>
          <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Tỷ lệ đúng hạn</th>
          <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Mục bất thường</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={7} className="border border-slate-800 px-3 py-4 text-center text-slate-500">Chưa có dữ liệu.</td>
          </tr>
        ) : (
          rows.map((s) => {
            const done = s.onTime + s.late;
            return (
              <tr key={s.name + s.shifts}>
                <td className="border border-slate-800 px-2.5 py-1.5">{s.name}</td>
                <td className="border border-slate-800 px-2.5 py-1.5 text-center font-mono">{s.shifts}</td>
                <td className="border border-slate-800 px-2.5 py-1.5 text-center font-mono text-emerald-700">{s.onTime}</td>
                <td className="border border-slate-800 px-2.5 py-1.5 text-center font-mono text-amber-700">{s.late}</td>
                <td className="border border-slate-800 px-2.5 py-1.5 text-center font-mono">{s.open}</td>
                <td className="border border-slate-800 px-2.5 py-1.5 text-center font-mono">
                  {done ? `${Math.round((s.onTime / done) * 100)}%` : '—'}
                </td>
                <td className={`border border-slate-800 px-2.5 py-1.5 text-center font-mono ${s.issues ? 'text-red-700 font-semibold' : ''}`}>
                  {s.issues}
                </td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
}

export const PeriodSummaryPrintSheet = React.forwardRef<HTMLDivElement, PeriodSheetProps>(
  ({ periodType, periodLabel, buildingName, reports, photosByReport, expectedShifts, exportedBy, dates }, ref) => {
    const isMonthly = periodType === 'monthly' && Boolean(dates?.length);
    // Shifts whose deadline has passed but that have no report at all.
    const missingShifts = isMonthly
      ? dates!.reduce(
          (acc, d) =>
            acc + SHIFT_ORDER.filter((t) => isShiftDue(t, d) && !reports.some((r) => r.date === d && r.shiftType === t)).length,
          0,
        )
      : 0;
    const submitted = reports.filter((r) => r.status === 'submitted');
    const onTimeCount = submitted.filter((r) => r.onTime).length;
    const totalIssues = reports.reduce((acc, r) => acc + r.issueCount, 0);
    const completionPct = expectedShifts > 0 ? Math.min(100, Math.round((submitted.length / expectedShifts) * 100)) : 0;
    const onTimePct = submitted.length > 0 ? Math.round((onTimeCount / submitted.length) * 100) : 0;

    const issueEntries: Array<{
      report: ShiftReport;
      itemIndex: number;
      title: string;
      completedAt: string;
      note: string;
      photos: IncidentPhoto[];
    }> = [];

    for (const r of reports) {
      const reportPhotos = photosByReport[r.reportId] || [];
      for (const it of r.items) {
        if (it.status === 'issue') {
          issueEntries.push({
            report: r,
            itemIndex: itemNumber(r, it.itemIndex),
            title: reportItemTitle(r, it.itemIndex),
            completedAt: it.completedAt,
            note: it.note,
            photos: reportPhotos.filter((p) => p.itemIndex === it.itemIndex),
          });
        }
      }
    }

    return (
      <div
        ref={ref}
        style={{ width: '820px', fontFamily: '"Plus Jakarta Sans", sans-serif' }}
        className="bg-white text-slate-900 p-8"
      >
        <div className="border-b-2 border-slate-900 pb-4 mb-5 flex items-start justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-slate-500">{buildingName}</p>
            <h1 className="text-xl font-bold text-slate-900 mt-1">
              {isMonthly ? 'Báo cáo tổng hợp tháng · Checklist Bảo vệ' : 'Báo cáo tổng hợp Checklist Bảo vệ'}
            </h1>
            <p className="text-sm font-medium text-slate-700 mt-1">Kỳ tổng hợp: {periodLabel}</p>
          </div>
          <div className="text-right text-xs text-slate-600 space-y-1 shrink-0">
            <p>
              Xuất báo cáo bởi: <span className="font-semibold text-slate-900">{exportedBy}</span>
            </p>
            <p className="font-mono">
              Thời điểm xuất: {formatTimeHM(new Date().toISOString())} · {formatDateVN(new Date().toISOString().slice(0, 10))}
            </p>
          </div>
        </div>

        {/* 4-column KPI Strip */}
        <div className="grid grid-cols-4 gap-3 mb-6">
          <div className="border border-slate-300 rounded p-3">
            <p className="text-[11px] text-slate-500">Ca trực đã nộp</p>
            <p className="text-lg font-bold font-mono text-slate-900 mt-1">
              {submitted.length}/{expectedShifts}
            </p>
          </div>
          <div className="border border-slate-300 rounded p-3">
            <p className="text-[11px] text-slate-500">Tỷ lệ hoàn thành</p>
            <p className="text-lg font-bold font-mono text-slate-900 mt-1">{completionPct}%</p>
          </div>
          <div className="border border-slate-300 rounded p-3">
            <p className="text-[11px] text-slate-500">Tỷ lệ nộp đúng hạn</p>
            <p className="text-lg font-bold font-mono text-emerald-700 mt-1">{onTimePct}%</p>
          </div>
          <div className="border border-slate-300 rounded p-3">
            <p className="text-[11px] text-slate-500">Mục bất thường</p>
            <p className="text-lg font-bold font-mono text-red-700 mt-1">{totalIssues}</p>
          </div>
        </div>

        {isMonthly && (
          <>
            <p className="text-xs text-slate-700 -mt-3 mb-5">
              Ca đã quá hạn mà không có báo cáo: <span className={`font-semibold font-mono ${missingShifts ? 'text-red-700' : 'text-emerald-700'}`}>{missingShifts}</span>
              {' · '}Đã nộp trễ hạn: <span className="font-semibold font-mono text-amber-700">{submitted.length - onTimeCount}</span>
            </p>
            <h2 className="text-sm font-bold text-slate-900 mb-2">1. Tình trạng nộp báo cáo theo ngày</h2>
            <MonthlyComplianceTable dates={dates!} reports={reports} />
            <h2 className="text-sm font-bold text-slate-900 mb-2">2. Thống kê theo bảo vệ</h2>
            <GuardStatsTable reports={reports} />
          </>
        )}

        {/* Shift Compliance Table (daily / weekly) */}
        {!isMonthly && <h2 className="text-sm font-bold text-slate-900 mb-2">1. Bảng tổng hợp các ca trực</h2>}
        {!isMonthly && <table className="w-full border-collapse border border-slate-800 text-xs mb-6">
          <thead>
            <tr className="bg-slate-100 text-slate-900">
              <th className="border border-slate-800 px-2.5 py-2 text-left font-semibold">Ngày</th>
              <th className="border border-slate-800 px-2.5 py-2 text-left font-semibold">Ca trực</th>
              <th className="border border-slate-800 px-2.5 py-2 text-left font-semibold">Người kiểm tra</th>
              <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Hoàn thành</th>
              <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Giờ nộp</th>
              <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Hạn nộp</th>
              <th className="border border-slate-800 px-2.5 py-2 text-center font-semibold">Bất thường</th>
            </tr>
          </thead>
          <tbody>
            {reports.length === 0 ? (
              <tr>
                <td colSpan={7} className="border border-slate-800 px-3 py-6 text-center text-slate-500">
                  Không có báo cáo ca trực nào trong kỳ {periodLabel}.
                </td>
              </tr>
            ) : (
              reports.map((r) => (
                <tr key={r.reportId}>
                  <td className="border border-slate-800 px-2.5 py-2 font-mono">{formatDateVN(r.date)}</td>
                  <td className="border border-slate-800 px-2.5 py-2">{labelShiftShort(r.shiftType)}</td>
                  <td className="border border-slate-800 px-2.5 py-2">{r.guardName}</td>
                  <td className="border border-slate-800 px-2.5 py-2 text-center font-mono">
                    {r.completedCount}/{r.items.length}
                  </td>
                  <td className="border border-slate-800 px-2.5 py-2 text-center font-mono">
                    {r.submittedAt ? formatTimeHM(r.submittedAt) : 'Đang làm'}
                  </td>
                  <td
                    className={`border border-slate-800 px-2.5 py-2 text-center font-semibold ${
                      r.status !== 'submitted'
                        ? 'text-slate-500'
                        : r.onTime
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {r.status !== 'submitted' ? 'Chưa nộp' : r.onTime ? 'Đúng hạn' : 'Trễ hạn'}
                  </td>
                  <td
                    className={`border border-slate-800 px-2.5 py-2 text-center font-mono font-semibold ${
                      r.issueCount > 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {r.issueCount > 0
                      ? `${r.issueCount} (${r.incidentResolved ? 'Đã xử lý' : 'Chưa xử lý'})`
                      : '0'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>}

        {/* Incident Log Section */}
        <h2 className="text-sm font-bold text-slate-900 mb-2">
          {isMonthly ? '3' : '2'}. Chi tiết sự cố bất thường ({issueEntries.length})
        </h2>
        {issueEntries.length === 0 ? (
          <p className="text-xs text-slate-600 border border-slate-200 rounded p-3">
            Không ghi nhận sự cố bất thường nào trong kỳ {periodLabel}.
          </p>
        ) : (
          <div className="space-y-3">
            {issueEntries.map((entry, idx) => (
              <div key={`${entry.report.reportId}_${entry.itemIndex}_${idx}`} className="border border-slate-300 rounded p-3 text-xs space-y-2">
                <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-1.5">
                  <span className="font-semibold text-slate-900">
                    {formatDateVN(entry.report.date)} · {labelShiftShort(entry.report.shiftType)} · Mục {entry.itemIndex}
                  </span>
                  <span className="font-mono text-slate-600">
                    {entry.report.guardName} · {formatTimeHMS(entry.completedAt)}
                  </span>
                </div>
                <p className="text-slate-800 font-medium">{entry.title}</p>
                <p className="text-slate-700">
                  <span className="font-semibold">Mô tả: </span>
                  {entry.note || 'Không có mô tả chi tiết'}
                </p>
                {entry.report.adminNote && (
                  <p className="text-emerald-800">
                    <span className="font-semibold">Xử lý ({entry.report.incidentResolved ? 'Hoàn tất' : 'Đang xử lý'}): </span>
                    {entry.report.adminNote}
                  </p>
                )}
                {entry.photos.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {entry.photos.map((p) => (
                      <img
                        key={p.photoId}
                        src={p.dataUrl}
                        alt={`Ảnh sự cố mục ${entry.itemIndex}`}
                        className="w-full h-28 object-cover rounded border border-slate-200"
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  },
);

PeriodSummaryPrintSheet.displayName = 'PeriodSummaryPrintSheet';
