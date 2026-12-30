/**
 * Loads pdf.js in the browser, only when someone picks a PDF, so it adds nothing to the first load.
 * The legacy build is used because it also runs on older phones. The worker file is bundled by Vite
 * and served from this site, so no PDF engine code is fetched from anywhere else.
 */

import type { PdfjsLike } from './pdfText.ts';

interface PdfjsModule extends PdfjsLike {
  GlobalWorkerOptions: { workerSrc: string };
}

let loading: Promise<PdfjsLike> | null = null;

export function loadPdfjs(): Promise<PdfjsLike> {
  if (!loading) {
    loading = (async () => {
      const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfjsModule;
      const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')) as { default: string };
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    })();
    loading.catch(() => {
      loading = null; // allow a retry after a failed load
    });
  }
  return loading;
}
