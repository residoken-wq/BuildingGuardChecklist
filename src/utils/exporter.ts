import { SHIFT_DEFINITIONS } from '../constants/checklist';
import type { ExportFormat, PeriodType, ShiftReport } from '../types';
import { formatDateVN, formatTimeHM, formatTimeHMS, labelShiftShort } from './format';

function triggerDownload(url: string, filename: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/** Incident photos inside the sheet are downscaled to this size (px, longest side) before capture. */
const PHOTO_MAX_PX = 1000;
/** JPEG quality for PDF pages: text stays sharp, file is ~5-10x smaller than PNG. */
const PDF_JPEG_QUALITY = 0.8;
const CAPTURE_PIXEL_RATIO = 2;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Không thể tải hình ảnh.'));
    image.src = src;
  });
}

/** Fetches a (cookie-protected) photo and returns a downscaled JPEG data URL. */
async function photoToCompactDataUrl(src: string): Promise<string> {
  const res = await fetch(src, { credentials: 'include', cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blobUrl = URL.createObjectURL(await res.blob());
  try {
    const img = await loadImage(blobUrl);
    const scale = Math.min(1, PHOTO_MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * html-to-image re-downloads <img> sources on its own and silently leaves them blank when that
 * fails (e.g. photos behind the session cookie). Inline every photo as a compact data URL first,
 * wait until it is decoded, and return a function that restores the original sources.
 */
async function inlineImages(element: HTMLElement): Promise<() => void> {
  const imgs = Array.from(element.querySelectorAll('img')).filter(
    (img) => img.getAttribute('src') && !img.getAttribute('src')!.startsWith('data:'),
  );
  const originals = imgs.map((img) => img.getAttribute('src')!);
  await Promise.all(
    imgs.map(async (img, i) => {
      try {
        img.loading = 'eager';
        img.src = await photoToCompactDataUrl(originals[i]);
        await img.decode().catch(() => undefined);
      } catch (err) {
        console.warn('[export] Could not inline image', originals[i], err);
      }
    }),
  );
  return () => imgs.forEach((img, i) => img.setAttribute('src', originals[i]));
}

/** Renders the element to a JPEG/PNG data URL with photos inlined. */
async function captureElement(element: HTMLElement, type: 'png' | 'jpeg'): Promise<string> {
  const { toPng, toJpeg } = await import('html-to-image');
  const restore = await inlineImages(element);
  try {
    const opts = { pixelRatio: CAPTURE_PIXEL_RATIO, backgroundColor: '#ffffff' };
    // Safari/WebKit often paints <img> inside the SVG foreignObject only from the second render on.
    await toJpeg(element, { ...opts, pixelRatio: 0.25 }).catch(() => undefined);
    return type === 'png' ? await toPng(element, opts) : await toJpeg(element, { ...opts, quality: 0.95 });
  } finally {
    restore();
  }
}

export async function exportElementToPng(element: HTMLElement, filenameBase: string): Promise<void> {
  const dataUrl = await captureElement(element, 'png');
  triggerDownload(dataUrl, `${filenameBase}.png`);
}

async function buildPdfDoc(element: HTMLElement) {
  const { jsPDF } = await import('jspdf');
  // High-quality JPEG as the intermediate; each PDF page is re-encoded at PDF_JPEG_QUALITY below.
  const dataUrl = await captureElement(element, 'jpeg');

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Không thể tạo ảnh cho tệp PDF.'));
    image.src = dataUrl;
  });

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const usableWidth = pageWidth - margin * 2;
  const usableHeight = pageHeight - margin * 2;

  const imgHeightMm = (img.height * usableWidth) / img.width;

  if (imgHeightMm <= usableHeight) {
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ canvas.');
    ctx.drawImage(img, 0, 0);
    pdf.addImage(canvas.toDataURL('image/jpeg', PDF_JPEG_QUALITY), 'JPEG', margin, margin, usableWidth, imgHeightMm, undefined, 'FAST');
  } else {
    // Slice cleanly across multiple A4 pages using an offscreen canvas
    const pxPerMm = img.width / usableWidth;
    const pageSliceHeightPx = Math.floor(usableHeight * pxPerMm);
    let offsetY = 0;
    let pageNum = 0;

    while (offsetY < img.height) {
      const sliceHeight = Math.min(pageSliceHeightPx, img.height - offsetY);
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = sliceHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, offsetY, img.width, sliceHeight, 0, 0, img.width, sliceHeight);
        const sliceUrl = canvas.toDataURL('image/jpeg', PDF_JPEG_QUALITY);
        if (pageNum > 0) pdf.addPage();
        const sliceHeightMm = sliceHeight / pxPerMm;
        pdf.addImage(sliceUrl, 'JPEG', margin, margin, usableWidth, sliceHeightMm, undefined, 'FAST');
      }
      offsetY += sliceHeight;
      pageNum++;
    }
  }

  return pdf;
}

export async function exportElementToPdf(element: HTMLElement, filenameBase: string): Promise<void> {
  const pdf = await buildPdfDoc(element);
  pdf.save(`${filenameBase}.pdf`);
}

export async function exportElementToPdfBase64(element: HTMLElement): Promise<string> {
  const pdf = await buildPdfDoc(element);
  const dataUri = pdf.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  return commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
}

export async function exportByFormat(
  element: HTMLElement,
  filenameBase: string,
  format: ExportFormat,
): Promise<void> {
  if (format === 'pdf') {
    await exportElementToPdf(element, filenameBase);
  } else if (format === 'image') {
    await exportElementToPng(element, filenameBase);
  } else {
    await exportElementToPdf(element, filenameBase);
    await exportElementToPng(element, filenameBase);
  }
}

export function buildSingleReportSummaryText(report: ShiftReport, buildingName: string): string {
  const meta = SHIFT_DEFINITIONS[report.shiftType];
  const lines: string[] = [
    `BÁO CÁO CHECKLIST BẢO VỆ — ${buildingName.toUpperCase()}`,
    `Ngày: ${formatDateVN(report.date)} | Ca trực: ${meta.fullTitle}`,
    `Người kiểm tra: ${report.guardName}`,
    `Thời gian hoàn thành: ${report.submittedAt ? formatTimeHM(report.submittedAt) : 'Đang thực hiện'} (${
      report.status === 'submitted' ? (report.onTime ? 'Đúng hạn' : 'Trễ hạn') : 'Chưa nộp'
    })`,
    `Kết quả: ${report.okCount}/8 Đạt | ${report.issueCount} Bất thường`,
    '',
    'CHI TIẾT CÁC HẠNG MỤC:',
  ];

  for (const tpl of meta.items) {
    const item = report.items.find((i) => i.itemIndex === tpl.itemIndex);
    const statusText =
      item?.status === 'ok' ? 'ĐẠT' : item?.status === 'issue' ? 'BẤT THƯỜNG' : 'CHƯA KIỂM TRA';
    const timeText = item?.completedAt ? formatTimeHMS(item.completedAt) : '--:--';
    lines.push(`${tpl.itemIndex}. [${statusText} · ${timeText}] ${tpl.title}`);
    if (item?.note) {
      lines.push(`   Ghi chú: ${item.note}`);
    }
    if (item && item.photoCount > 0) {
      lines.push(`   Ảnh đính kèm: ${item.photoCount} ảnh (xem trong file PDF/PNG đính kèm)`);
    }
  }

  if (report.adminNote) {
    lines.push('', `Ghi chú xử lý từ Quản trị viên: ${report.adminNote}`);
  }

  return lines.join('\n');
}

export function buildPeriodSummaryText(params: {
  periodType: PeriodType;
  periodLabel: string;
  buildingName: string;
  reports: ShiftReport[];
  expectedShifts: number;
}): string {
  const { periodLabel, buildingName, reports, expectedShifts } = params;
  const submitted = reports.filter((r) => r.status === 'submitted');
  const onTimeCount = submitted.filter((r) => r.onTime).length;
  const totalIssues = reports.reduce((acc, r) => acc + r.issueCount, 0);
  const unresolvedIssues = reports.filter((r) => r.issueCount > 0 && !r.incidentResolved).length;

  const lines: string[] = [
    `BÁO CÁO TỔNG HỢP CHECKLIST BẢO VỆ — ${buildingName.toUpperCase()}`,
    `Kỳ tổng hợp: ${periodLabel}`,
    `Số ca đã nộp: ${submitted.length}/${expectedShifts} ca dự kiến`,
    `Tỷ lệ đúng hạn: ${submitted.length > 0 ? Math.round((onTimeCount / submitted.length) * 100) : 0}% (${onTimeCount}/${submitted.length})`,
    `Tổng mục bất thường: ${totalIssues} (${unresolvedIssues} ca chưa đánh dấu xử lý xong)`,
    '',
    'DANH SÁCH CA TRỰC:',
  ];

  if (reports.length === 0) {
    lines.push('(Chưa có báo cáo nào trong kỳ này)');
  } else {
    for (const r of reports) {
      lines.push(
        `- ${formatDateVN(r.date)} | ${labelShiftShort(r.shiftType)} | ${r.guardName} | Nộp lúc ${
          r.submittedAt ? formatTimeHM(r.submittedAt) : 'Chưa nộp'
        } | ${r.issueCount > 0 ? `${r.issueCount} bất thường` : 'Đạt 8/8'}`,
      );
      if (r.issueCount > 0) {
        const meta = SHIFT_DEFINITIONS[r.shiftType];
        for (const it of r.items.filter((i) => i.status === 'issue')) {
          const tpl = meta.items.find((t) => t.itemIndex === it.itemIndex);
          lines.push(
            `   * Mục ${it.itemIndex} (${formatTimeHMS(it.completedAt)}): ${tpl?.title || ''} — ${it.note || 'Không có mô tả'}`,
          );
        }
      }
    }
  }

  lines.push('', '(Đính kèm tệp PDF / hình ảnh tổng hợp chi tiết từ hệ thống An Ninh Ca Trực)');
  return lines.join('\n');
}
