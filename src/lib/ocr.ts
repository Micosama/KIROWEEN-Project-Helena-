/**
 * In-browser OCR (Tesseract.js). The picture never leaves the device.
 * Note: Tesseract.js downloads its engine and English language data from a
 * public CDN the first time. Self-hosting those files is on the roadmap.
 */

export interface OcrProgress {
  status: string;
  progress: number;
}

export interface OcrResult {
  text: string;
  /** 0-100 as reported by Tesseract. */
  confidence: number;
}

const MAX_SIDE = 2000;

/** Shrinks very large phone photos so OCR is faster. Falls back to the original file. */
export async function prepareImage(file: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale >= 1) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    return blob ?? file;
  } catch {
    return file;
  }
}

export async function readImage(image: Blob, onProgress: (p: OcrProgress) => void): Promise<OcrResult> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m: { status: string; progress: number }) =>
      onProgress({ status: m.status, progress: m.progress }),
  });
  try {
    const { data } = await worker.recognize(image);
    return { text: data.text, confidence: data.confidence };
  } finally {
    await worker.terminate();
  }
}

/** Friendly wording for Tesseract status strings. */
export function friendlyStatus(status: string): string {
  if (/recogni/i.test(status)) return 'Reading the text';
  if (/language|traineddata/i.test(status)) return 'Fetching the English reading glasses';
  if (/load|initiali/i.test(status)) return 'Warming up the reader';
  return 'Working on it';
}
