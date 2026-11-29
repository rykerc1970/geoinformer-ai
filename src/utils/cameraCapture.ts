import { computeScaledCaptureDimensions } from './workstationLogic';

/**
 * Downscales large phone/tablet photos to <= 1296px JPEG (~150-350 KB)
 * matching OV5647 resolution and staying well under default Nginx proxy upload limits.
 */
export async function prepareCameraImageFile(
  file: File,
  maxLongEdge = 1296,
  quality = 0.9
): Promise<File> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const dims = computeScaledCaptureDimensions(bitmap.width, bitmap.height, maxLongEdge);
    const alreadySmallJpeg =
      file.type === 'image/jpeg' &&
      dims.width === bitmap.width &&
      dims.height === bitmap.height &&
      file.size <= 750 * 1024;

    if (alreadySmallJpeg) {
      bitmap.close();
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, dims.width, dims.height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (!blob) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || `device-cam-${Date.now()}`;
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export async function captureVideoFrameToFile(
  video: HTMLVideoElement,
  maxLongEdge = 1296,
  quality = 0.92
): Promise<File | null> {
  if (!video.videoWidth || !video.videoHeight) return null;
  const dims = computeScaledCaptureDimensions(video.videoWidth, video.videoHeight, maxLongEdge);
  const canvas = document.createElement('canvas');
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, dims.width, dims.height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
  );
  if (!blob) return null;
  return new File([blob], `device-cam-${Date.now()}.jpg`, { type: 'image/jpeg' });
}
