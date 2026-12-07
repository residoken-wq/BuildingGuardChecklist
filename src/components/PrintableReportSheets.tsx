import React from 'react';
import { SHIFT_DEFINITIONS } from '../constants/checklist';
import type { IncidentPhoto, PeriodType, ShiftReport } from '../types';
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
              <span className="font-semibold text-emerald-700">{report.okCount}/8 Đạt</span>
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
            {meta.items.map((tpl) => {
              const rec = report.items.find((i) => i.itemIndex === tpl.itemIndex);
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
                  <td className="border border-slate-800 px-2 py-2.5 text-center font-mono">{tpl.itemIndex}</td>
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
                const tpl = meta.items.find((t) => t.itemIndex === photo.itemIndex);
                return (
                  <div key={photo.photoId} className="border border-slate-300 rounded overflow-hidden">
                    <img
                      src={photo.dataUrl}
                      alt={`Ảnh sự cố mục ${photo.itemIndex}`}
                      className="w-full h-48 object-cover bg-slate-100"
                    />
                    <div className="p-2.5 bg-slate-50 text-[11px] space-y-0.5">
                      <p className="font-semibold text-slate-900">
                        Mục {photo.itemIndex} · Chụp lúc{' '}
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
}

export const PeriodSummaryPrintSheet = React.forwardRef<HTMLDivElement, PeriodSheetProps>(
  ({ periodLabel, buildingName, reports, photosByReport, expectedShifts, exportedBy }, ref) => {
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
      const meta = SHIFT_DEFINITIONS[r.shiftType];
      const reportPhotos = photosByReport[r.reportId] || [];
      for (const it of r.items) {
        if (it.status === 'issue') {
          const tpl = meta.items.find((t) => t.itemIndex === it.itemIndex);
          issueEntries.push({
            report: r,
            itemIndex: it.itemIndex,
            title: tpl?.title || `Hạng mục ${it.itemIndex}`,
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
              Báo cáo tổng hợp Checklist Bảo vệ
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

        {/* Shift Compliance Table */}
        <h2 className="text-sm font-bold text-slate-900 mb-2">1. Bảng tổng hợp các ca trực</h2>
        <table className="w-full border-collapse border border-slate-800 text-xs mb-6">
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
                    {r.completedCount}/8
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
        </table>

        {/* Incident Log Section */}
        <h2 className="text-sm font-bold text-slate-900 mb-2">
          2. Chi tiết sự cố bất thường ({issueEntries.length})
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
