import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { BookRoomPage } from './components/BookRoomPage.tsx';
import type { BookResult } from './components/BookRoomPage.tsx';
import { DictaphonePage } from './components/DictaphonePage.tsx';
import { HomePage } from './components/HomePage.tsx';
import { PassagePage } from './components/PassagePage.tsx';
import type { Status } from './components/HomePage.tsx';
import { OriginalPanel, Page101, Page102, Page103, Page104 } from './components/NoticePages.tsx';
import type { NoticeResult } from './components/NoticePages.tsx';
import { EmptyState, Fastext, Footer, Header, PageFrame, StitchedStrip, PAGE_INDEX } from './components/Shell.tsx';
import { EssentialsPage, LetterPage } from './components/VoicePages.tsx';
import type { VoiceResult } from './components/VoicePages.tsx';
import type { SampleNotice } from './demo/notices.ts';
import { SAMPLE_VOICE_NOTE } from './demo/voice.ts';
import { extractEssentials } from './lib/essentials.ts';
import { extractNotice } from './lib/extraction/index.ts';
import type { LoadedBook } from './lib/loadedBook.ts';
import { friendlyStatus, prepareImage, readImage } from './lib/ocr.ts';

function parsePage(hash: string): number | null {
  const m = /^#?(\d{3})$/.exec(hash);
  return m ? Number(m[1]) : null;
}

function usePage(): [number, (n: number) => void] {
  const [page, setPage] = useState(() => parsePage(window.location.hash) ?? 100);
  useEffect(() => {
    const onHash = () => setPage(parsePage(window.location.hash) ?? 100);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const go = useCallback((n: number) => {
    window.location.hash = String(n);
  }, []);
  return [page, go];
}

function About({ onGo }: { onGo: (n: number) => void }) {
  return (
    <PageFrame num={199} title="About and privacy">
      <p>Helena pulls the essentials out of messy things and shows them as short numbered teletext pages.</p>
      <h2 className="subhead">Privacy</h2>
      <ul className="plain">
        <li>Everything is processed in your browser.</li>
        <li>Pictures, recordings, transcripts, pasted text and PDFs are not stored or uploaded. Close the tab and they are gone. A PDF is read in your browser, and the downloads you make are built there too.</li>
        <li>Notices, voice notes and tension scores are read by simple rules, so they can be wrong. The one AI service is the optional natural narration in the Book Room: it sends only the passage being read to Google's Gemini through Helena's server (never the whole book), and falls back to your browser's voice if it fails.</li>
        <li>Phone numbers and emails are masked in the shareable view (page 104).</li>
        <li>The OCR engine files come from a public CDN on first use. Your picture does not.</li>
        <li>Speech-to-text is done by your browser. In Chrome and Edge the audio goes to the browser maker's speech service. Type instead for fully private use.</li>
      </ul>
      <h2 className="subhead">Page index</h2>
      <ul className="plain">
        {PAGE_INDEX.map((p) => (
          <li key={p.num}>
            <button className="link" onClick={() => onGo(p.num)}>{p.num} {p.label}</button>
          </li>
        ))}
      </ul>
    </PageFrame>
  );
}

export default function App() {
  const [page, go] = usePage();
  const [result, setResult] = useState<NoticeResult | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  // Voice note: what is in the text box on 200, and the pages built from it for 201 and 202.
  const [voiceDraft, setVoiceDraft] = useState('');
  const [voice, setVoice] = useState<VoiceResult | null>(null);
  // Book room: the tense passage found on 300, shown on 301.
  const [book, setBook] = useState<BookResult | null>(null);
  // A PDF the user opened. Memory only: never written to storage, gone when removed or when the tab closes.
  const [loadedBook, setLoadedBook] = useState<LoadedBook | null>(null);

  // Free the previous picture from memory whenever it is replaced.
  useEffect(() => {
    return () => {
      if (result && !result.isSample) URL.revokeObjectURL(result.imageUrl);
    };
  }, [result]);

  const handleFile = useCallback(
    async (file: File) => {
      setStatus({ kind: 'working', label: 'Looking at your picture', progress: 0 });
      const imageUrl = URL.createObjectURL(file);
      try {
        const prepared = await prepareImage(file);
        const ocr = await readImage(prepared, (p) =>
          setStatus({ kind: 'working', label: friendlyStatus(p.status), progress: p.progress }),
        );
        if (ocr.text.replace(/\s/g, '').length < 12) {
          URL.revokeObjectURL(imageUrl);
          setStatus({
            kind: 'error',
            title: 'The ghost squinted',
            message:
              'I could read almost nothing. Try better light, hold the phone steady, and fill the frame with the notice. Then try again.',
          });
          return;
        }
        setResult({
          extraction: extractNotice(ocr.text, { ocrConfidence: ocr.confidence }),
          imageUrl,
          rawText: ocr.text,
          ocrConfidence: ocr.confidence,
          isSample: false,
        });
        setStatus({ kind: 'idle' });
        go(101);
      } catch {
        URL.revokeObjectURL(imageUrl);
        setStatus({
          kind: 'error',
          title: 'The ghost dropped its glasses',
          message:
            'The reader could not start. The first scan needs a network connection to fetch its engine files. Connect and try again, or try a sample notice, which works offline.',
        });
      }
    },
    [go],
  );

  const loadSample = useCallback(
    (sample: SampleNotice) => {
      setStatus({ kind: 'idle' });
      setResult({
        extraction: extractNotice(sample.text),
        imageUrl: sample.imageUrl,
        rawText: sample.text,
        ocrConfidence: null,
        isSample: true,
      });
      go(101);
    },
    [go],
  );

  const home = useCallback(() => go(100), [go]);

  const submitVoice = useCallback(
    (text: string) => {
      setVoice({ transcript: text, essentials: extractEssentials(text) });
      go(201);
    },
    [go],
  );

  let body: ReactNode;
  const noticePage = page >= 101 && page <= 104;
  if (page === 100) {
    body = (
      <HomePage
        status={status}
        hasResult={result !== null}
        onFile={handleFile}
        onSample={loadSample}
        onGo={go}
        onDismissError={() => setStatus({ kind: 'idle' })}
      />
    );
  } else if (noticePage && !result) {
    body = (
      <PageFrame num={page} title="Nothing here yet">
        <EmptyState
          message="This page is empty. Give me a notice first and I will fill it in."
          action={
            <button className="btn btn-primary" onClick={home}>
              Go to 100 and add a notice
            </button>
          }
        />
      </PageFrame>
    );
  } else if (noticePage && result) {
    const pageBody =
      page === 101 ? (
        <Page101 result={result} />
      ) : page === 102 ? (
        <Page102 result={result} onHome={home} />
      ) : page === 103 ? (
        <Page103 result={result} />
      ) : (
        <Page104 result={result} />
      );
    body = (
      <div className="split">
        {pageBody}
        <OriginalPanel result={result} />
      </div>
    );
  } else if (page === 199) {
    body = <About onGo={go} />;
  } else if (page === 200) {
    body = (
      <DictaphonePage
        transcript={voiceDraft}
        onChange={setVoiceDraft}
        onAppend={(t) => setVoiceDraft((d) => (d.trim() ? `${d.trim()} ${t}` : t))}
        onSubmit={() => submitVoice(voiceDraft)}
        onSample={() => {
          setVoiceDraft(SAMPLE_VOICE_NOTE.transcript);
          submitVoice(SAMPLE_VOICE_NOTE.transcript);
        }}
      />
    );
  } else if (page === 201) {
    body = <EssentialsPage voice={voice} onGo={go} />;
  } else if (page === 202) {
    body = <LetterPage voice={voice} onGo={go} />;
  } else if (page === 300) {
    body = (
      <BookRoomPage
        loaded={loadedBook}
        onLoaded={setLoadedBook}
        onRemove={() => {
          setLoadedBook(null);
          setBook((b) => (b && !b.bundled ? null : b));
        }}
        onResult={(r) => {
          setBook(r);
          go(301);
        }}
      />
    );
  } else if (page === 301) {
    body = <PassagePage book={book} onGo={go} />;
  } else {
    body = (
      <PageFrame num={page} title="Page not found">
        <EmptyState
          message={`Page ${page} does not exist. The ghost hid it. Try 100 (home) or 199 (about).`}
          action={
            <button className="btn btn-primary" onClick={home}>
              Go to 100
            </button>
          }
        />
      </PageFrame>
    );
  }

  return (
    <div className="tt">
      <Header page={page} onGo={go} />
      <main className="tt-main">{body}</main>
      <Fastext page={page} onGo={go} />
      <StitchedStrip />
      <Footer page={page} />
    </div>
  );
}
