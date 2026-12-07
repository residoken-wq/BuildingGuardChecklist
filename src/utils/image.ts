/**
 * Compresses an uploaded/captured image file into a compact JPEG data URL
 * strictly bounded below the 220,000-byte Firestore incidentPhoto limit.
 */
export async function compressIncidentImage(file: File, maxDimension = 840): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không thể đọc tệp hình ảnh.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Tệp hình ảnh không hợp lệ.'));
    image.src = dataUrl;
  });

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.round((height * maxDimension) / width);
      width = maxDimension;
    } else {
      width = Math.round((width * maxDimension) / height);
      height = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  // Iteratively step down JPEG quality until guaranteed < 195,000 chars
  let quality = 0.72;
  let result = canvas.toDataURL('image/jpeg', quality);
  while (result.length > 195000 && quality > 0.25) {
    quality -= 0.1;
    result = canvas.toDataURL('image/jpeg', quality);
  }

  // If still large (very detailed image), downscale dimensions once more
  if (result.length > 195000) {
    const smaller = document.createElement('canvas');
    smaller.width = Math.round(width * 0.7);
    smaller.height = Math.round(height * 0.7);
    const sCtx = smaller.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#FFFFFF';
      sCtx.fillRect(0, 0, smaller.width, smaller.height);
      sCtx.drawImage(canvas, 0, 0, smaller.width, smaller.height);
      result = smaller.toDataURL('image/jpeg', 0.55);
    }
  }

  if (result.length > 215000) {
    throw new Error('Ảnh quá lớn sau khi nén. Vui lòng chụp lại với độ phân giải thấp hơn.');
  }

  return result;
}
