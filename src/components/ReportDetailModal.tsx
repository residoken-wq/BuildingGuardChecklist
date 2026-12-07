import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  FileImage,
  FileText,
  Mail,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { itemNumber, reportItemRows, SHIFT_DEFINITIONS } from '../constants/checklist';
import {
  adminDeleteReport,
  adminUpdateReportFollowup,
  listIncidentPhotos,
  logExportHistory,
  sendReportEmail,
} from '../services/api';
import type { ExportConfig, IncidentPhoto, ReportRecipient, ShiftReport } from '../types';
import {
  buildSingleReportSummaryText,
  exportElementToPdf,
  exportElementToPdfBase64,
  exportElementToPng,
} from '../utils/exporter';
import { formatDateVN, formatTimeHM, formatTimeHMS, labelShiftShort } from '../utils/format';
import { SingleReportPrintSheet } from './PrintableReportSheets';

interface ReportDetailModalProps {
  report: ShiftReport;
  isAdmin: boolean;
  recipients: ReportRecipient[];
  exportConfig: ExportConfig;
  currentUserName: string;
  onClose: () => void;
  onMutated: () => Promise<void>;
}

export function ReportDetailModal({
  report,
  isAdmin,
  recipients,
  exportConfig,
  currentUserName,
  onClose,
  onMutated,
}: ReportDetailModalProps) {
  const [photos, setPhotos] = useState<IncidentPhoto[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(true);
  const [adminNote, setAdminNote] = useState(report.adminNote || '');
  const [incidentResolved, setIncidentResolved] = useState(Boolean(report.incidentResolved));
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [lightbox, setLightbox] = useState<IncidentPhoto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const sheetRef = useRef<HTMLDivElement>(null);
  const meta = SHIFT_DEFINITIONS[report.shiftType];

  useEffect(() => {
    setLoadingPhotos(true);
    listIncidentPhotos(report.reportId)
      .then(setPhotos)
      .catch(() => setPhotos([]))
      .finally(() => setLoadingPhotos(false));
  }, [report.reportId]);

  const handleSaveFollowup = async () => {
    setSavingAdmin(true);
    setNotice(null);
    try {
      await adminUpdateReportFollowup(report.reportId, {
        incidentResolved,
        adminNote,
      });
      await onMutated();
      setNotice('Đã cập nhật trạng thái xử lý & ghi chú quản trị.');
    } catch {
      setNotice('Không thể lưu cập nhật. Vui lòng thử lại.');
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleReopenReport = async () => {
    setSavingAdmin(true);
    setNotice(null);
    try {
      await adminUpdateReportFollowup(report.reportId, {
        incidentResolved,
        adminNote,
        status: 'in_progress',
      });
      await onMutated();
      setNotice('Đã mở khóa báo cáo để bảo vệ chỉnh sửa bổ sung.');
    } catch {
      setNotice('Không thể mở khóa báo cáo.');
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleDelete = async () => {
    setSavingAdmin(true);
    try {
      await adminDeleteReport(report.reportId);
      await onMutated();
      onClose();
    } catch {
      setNotice('Không thể xóa báo cáo.');
      setSavingAdmin(false);
    }
  };

  const handleExport = async (fmt: 'pdf' | 'image') => {
    if (!sheetRef.current) return;
    setExporting(true);
    try {
      const filename = `Checklist_${report.date}_${report.shiftType === 'morning' ? 'CaA' : 'CaB'}`;
      if (fmt === 'pdf') {
        await exportElementToPdf(sheetRef.current, filename);
      } else {
        await exportElementToPng(sheetRef.current, filename);
      }
      await logExportHistory({
        periodType: 'single',
        periodLabel: `${formatDateVN(report.date)} · ${labelShiftShort(report.shiftType)}`,
        format: fmt,
        mode: 'manual',
        reportCount: 1,
        recipientCount: 0,
        exportedByName: currentUserName,
      }).catch(() => {});
      setNotice(fmt === 'pdf' ? 'Đã tải xuống tệp PDF biên bản.' : 'Đã tải xuống ảnh PNG biên bản.');
    } catch {
      setNotice('Xuất tệp không thành công.');
    } finally {
      setExporting(false);
    }
  };

  const handleCopy = async () => {
    const text = buildSingleReportSummaryText(report, exportConfig.buildingName);
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Đã sao chép nội dung báo cáo để gửi nhanh qua Zalo / Email.');
    } catch {
      setNotice('Không thể sao chép tự động.');
    }
  };

  const eligibleRecipients = recipients.filter(
    (r) => r.active && (r.scope === 'all' || (r.scope === 'issues_only' && report.issueCount > 0)),
  );
  const [sendingEmail, setSendingEmail] = useState(false);

  const handleSendEmail = async () => {
    const toEmails = eligibleRecipients.map((r) => r.email);
    if (toEmails.length === 0) {
      setNotice('Không có người nhận phù hợp để gửi email.');
      return;
    }
    setSendingEmail(true);
    setNotice(null);
    try {
      const subject = `[Checklist Bảo vệ] ${formatDateVN(report.date)} - ${labelShiftShort(report.shiftType)} (${
        report.issueCount > 0 ? `${report.issueCount} bất thường` : `Đạt ${report.items.length}/${report.items.length}`
      })`;
      const bodyText = buildSingleReportSummaryText(report, exportConfig.buildingName);
      const pdfBase64 = sheetRef.current
        ? await exportElementToPdfBase64(sheetRef.current)
        : undefined;
      const res = await sendReportEmail({
        toEmails,
        subject,
        bodyText,
        pdfBase64,
        pdfFilename: `Checklist_${report.date}_${report.shiftType}.pdf`,
      });
      if (res.sentCount > 0) {
        setNotice(`Đã gửi email báo cáo tới ${res.sentCount} người nhận.`);
      } else if (res.skippedCount > 0) {
        setNotice('SMTP chưa cấu hình trên máy chủ.');
      } else {
        setNotice('Gửi email thất bại.');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Không thể gửi email.');
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-800">{formatDateVN(report.date)}</span>
              <span aria-hidden="true">·</span>
              <span>{labelShiftShort(report.shiftType)}</span>
              <span aria-hidden="true">·</span>
              <span>{report.guardName}</span>
              {report.submittedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">Nộp lúc {formatTimeHM(report.submittedAt)}</span>
                </>
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-900">{meta.fullTitle}</h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => handleExport('pdf')}
              className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <FileText className="w-3.5 h-3.5" />
              Xuất PDF
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => handleExport('image')}
              className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <FileImage className="w-3.5 h-3.5" />
              Xuất ảnh PNG
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Sao chép
            </button>
            <button
              type="button"
              disabled={sendingEmail}
              onClick={handleSendEmail}
              className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Mail className="w-3.5 h-3.5" />
              {sendingEmail ? 'Đang gửi...' : `Gửi Email (${eligibleRecipients.length})`}
            </button>
          </div>

          <div className="text-xs font-medium">
            {report.status !== 'submitted' ? (
              <span className="text-slate-600">Đang kiểm tra ({report.completedCount}/{report.items.length})</span>
            ) : report.issueCount > 0 ? (
              <span className="text-red-700">
                {report.issueCount} bất thường · {report.incidentResolved ? 'Đã xử lý' : 'Chưa xử lý'}
              </span>
            ) : (
              <span className="text-emerald-700">
                Đạt {report.items.length}/{report.items.length} · {report.onTime ? 'Đúng hạn' : 'Trễ hạn'}
              </span>
            )}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {notice && (
            <div className="px-4 py-2.5 rounded-lg bg-slate-100 text-xs font-medium text-slate-800">
              {notice}
            </div>
          )}

          {/* 8-Item Inspection Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-semibold w-10 text-center">STT</th>
                    <th className="py-2.5 px-3 font-semibold">Hạng mục kiểm tra</th>
                    <th className="py-2.5 px-3 font-semibold w-28">Kết quả</th>
                    <th className="py-2.5 px-3 font-semibold w-24 text-right">Hoàn thành</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportItemRows(report).map(({ tpl, rec }, pos) => {
                    const itemPhotos = photos.filter((p) => p.itemIndex === tpl.itemIndex);
                    return (
                      <tr key={tpl.itemIndex} className="align-top">
                        <td className="py-3 px-3 text-center font-mono text-slate-400">
                          {String(pos + 1).padStart(2, '0')}
                        </td>
                        <td className="py-3 px-3 space-y-2">
                          <p className="text-slate-900 leading-relaxed">{tpl.title}</p>
                          {rec?.note && (
                            <p className="text-slate-700 bg-slate-50 border border-slate-200/80 rounded-md px-2.5 py-1.5">
                              <span className="font-semibold">Ghi chú: </span>
                              {rec.note}
                            </p>
                          )}
                          {itemPhotos.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {itemPhotos.map((p) => (
                                <button
                                  key={p.photoId}
                                  type="button"
                                  onClick={() => setLightbox(p)}
                                  className="group rounded-lg overflow-hidden border border-slate-200 w-24 h-20 relative cursor-pointer"
                                >
                                  <img
                                    src={p.dataUrl}
                                    alt={`Ảnh sự cố mục ${pos + 1}`}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                  />
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {rec?.status === 'ok' && (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Đạt
                            </span>
                          )}
                          {rec?.status === 'issue' && (
                            <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Bất thường
                            </span>
                          )}
                          {(!rec || rec.status === 'pending') && (
                            <span className="text-slate-400">Chưa kiểm tra</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {rec?.completedAt ? (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              {formatTimeHMS(rec.completedAt)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {loadingPhotos && (
            <p className="text-xs text-slate-500">Đang tải ảnh sự cố đính kèm...</p>
          )}

          {/* Admin Follow-up Panel */}
          {isAdmin && (
            <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/70 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Theo dõi & Xử lý từ Quản trị viên
                </h3>
                {report.issueCount > 0 && (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={incidentResolved}
                      onChange={(e) => setIncidentResolved(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    Đánh dấu toàn bộ sự cố trong ca này đã được xử lý
                  </label>
                )}
              </div>

              <textarea
                rows={2}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value.slice(0, 500))}
                placeholder="Ghi nhận hướng xử lý, bộ phận tiếp nhận (VD: Kỹ thuật, BP H&A) hoặc nhận xét ca trực..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {report.status === 'submitted' && (
                    <button
                      type="button"
                      disabled={savingAdmin}
                      onClick={handleReopenReport}
                      className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Mở khóa cho bảo vệ sửa
                    </button>
                  )}

                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa báo cáo
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingAdmin}
                        onClick={handleDelete}
                        className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
                      >
                        Xác nhận xóa
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="min-h-[38px] px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={savingAdmin}
                  onClick={handleSaveFollowup}
                  className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  Lưu xử lý
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Lightbox */}
        {lightbox && (
          <div
            className="fixed inset-0 z-60 bg-slate-950/85 flex items-center justify-center p-4"
            onClick={() => setLightbox(null)}
          >
            <div
              className="bg-white rounded-xl max-w-2xl w-full overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">
                  Mục {itemNumber(report, lightbox.itemIndex)} · Chụp lúc <span className="font-mono">{formatTimeHMS(lightbox.capturedAt)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <img
                src={lightbox.dataUrl}
                alt="Ảnh sự cố phóng to"
                className="w-full max-h-[70vh] object-contain bg-slate-900"
              />
              {lightbox.caption && (
                <p className="px-4 py-3 text-xs text-slate-700 bg-slate-50">{lightbox.caption}</p>
              )}
            </div>
          </div>
        )}

        {/* Offscreen Print Sheet */}
        <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden="true">
          <SingleReportPrintSheet
            ref={sheetRef}
            report={{ ...report, adminNote, incidentResolved }}
            photos={photos}
            buildingName={exportConfig.buildingName}
          />
        </div>
      </div>
    </div>
  );
}
