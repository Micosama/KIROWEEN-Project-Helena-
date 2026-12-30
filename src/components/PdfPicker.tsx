import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { detectChapters } from '../lib/chapters.ts';
import type { LoadedBook } from '../lib/loadedBook.ts';
import { loadPdfjs } from '../lib/pdfjsLoader.ts';
import { PdfError, checkPdfFile, describePdfProblem, extractPdf } from '../lib/pdfText.ts';

interface Props {
  onLoaded: (book: LoadedBook) => void;
}

type Work = { state: 'idle' } | { state: 'reading'; name: string; page: number; total: number };

/**
 * Pick or drop a PDF. The text is read inside this browser by pdf.js. Nothing is uploaded or stored.
 * The user must confirm the book is public domain (or their own) before the picker works.
 */
export function PdfPicker({ onLoaded }: Props) {
  const [confirmed, setConfirmed] = useState(false);
  const [work, setWork] = useState<Work>({ state: 'idle' });
  const [problem, setProblem] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const signal = useRef({ aborted: false });
  const busy = work.state === 'reading';

  // Stop reading if the page is left.
  useEffect(() => {
    const s = signal.current;
    return () => {
      s.aborted = true;
    };
  }, []);

  const open = async (file: File) => {
    if (!confirmed || busy) return;
    setProblem('');
    const early = checkPdfFile(file);
    if (early) {
      setProblem(describePdfProblem(early));
      return;
    }
    signal.current = { aborted: false };
    const mine = signal.current;
    setWork({ state: 'reading', name: file.name, page: 0, total: 0 });
    try {
      const [pdfjs, buffer] = await Promise.all([loadPdfjs(), file.arrayBuffer()]);
      const r = await extractPdf(new Uint8Array(buffer), {
        pdfjs,
        signal: mine,
        onProgress: (page, total) => {
          if (!mine.aborted) setWork({ state: 'reading', name: file.name, page, total });
        },
      });
      if (mine.aborted) return;
      const chapters = detectChapters({ text: r.text, pageStarts: r.pageStarts, outline: r.outline });
      setWork({ state: 'idle' });
      onLoaded({ name: file.name, pageCount: r.pageCount, pages: r.pages, chapters });
    } catch (e) {
      if (mine.aborted) {
        setWork({ state: 'idle' });
        if (e instanceof PdfError && e.problem === 'cancelled') setProblem(describePdfProblem('cancelled'));
        return;
      }
      setWork({ state: 'idle' });
      if (e instanceof PdfError) {
        setProblem(describePdfProblem(e.problem));
        if (e.detail) console.warn('PDF problem:', e.detail); // for the developer console only
      } else {
        setProblem('I could not start the PDF reader. Check your connection and try again, or paste the chapter as text.');
      }
    }
  };

  const cancel = () => {
    signal.current.aborted = true;
    setWork({ state: 'idle' });
    setProblem(describePdfProblem('cancelled'));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void open(file);
  };

  return (
    <div>
      <label className="switch-row">
        <input
          type="checkbox"
          className="switch"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        This book is in the public domain, or it is my own.
      </label>

      <div
        className={`dropzone${over ? ' is-over' : ''}${confirmed ? '' : ' is-off'}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (confirmed) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <input
          ref={input}
          className="sr-only"
          type="file"
          accept="application/pdf,.pdf"
          tabIndex={-1}
          aria-hidden="true"
          disabled={!confirmed || busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = ''; // allow picking the same file again
            if (f) void open(f);
          }}
        />
        <button type="button" className="btn btn-primary" disabled={!confirmed || busy} onClick={() => input.current?.click()} aria-describedby="pdf-help">
          Choose a PDF
        </button>
        <span className="hint">or drop one here</span>
      </div>
      <p id="pdf-help" className="hint">
        {confirmed ? `PDFs up to 30 MB. It is read in this browser and never uploaded.` : 'Confirm above to enable.'}
      </p>

      {busy && (
        <div className="status" role="status" aria-live="polite">
          <p className="status-line">
            {work.total > 0 ? `Reading page ${work.page} of ${work.total}` : 'Opening the PDF'}
          </p>
          <progress max={work.total > 0 ? work.total : undefined} value={work.total > 0 ? work.page : undefined} aria-label="Reading the PDF" />
          <div className="actions">
            <button type="button" className="btn" onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {problem && (
        <p className="status status-warn" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
