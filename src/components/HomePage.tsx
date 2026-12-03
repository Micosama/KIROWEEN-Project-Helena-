import type { ChangeEvent } from 'react';
import { SAMPLE_NOTICES } from '../demo/notices.ts';
import type { SampleNotice } from '../demo/notices.ts';
import { ErrorBox, Ghost, PageFrame } from './Shell.tsx';

export type Status =
  | { kind: 'idle' }
  | { kind: 'working'; label: string; progress: number }
  | { kind: 'error'; title: string; message: string };

interface Props {
  status: Status;
  hasResult: boolean;
  onFile: (file: File) => void;
  onSample: (sample: SampleNotice) => void;
  onGo: (n: number) => void;
  onDismissError: () => void;
}

export function HomePage({ status, hasResult, onFile, onSample, onGo, onDismissError }: Props) {
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onFile(file);
  };

  const busy = status.kind === 'working';

  return (
    <PageFrame num={100} title="HELENA: NOTICES" band="red">
      <div className="hero">
        <Ghost />
        <p>
          Feed me a messy notice. I hand back three tidy pages: <b>101</b> summary and deadline, <b>102</b> checklist,
          <b> 103</b> contacts.
        </p>
      </div>

      {status.kind === 'error' && (
        <ErrorBox
          title={status.title}
          message={status.message}
          action={
            <button className="btn" onClick={onDismissError}>
              OK, TRY AGAIN
            </button>
          }
        />
      )}

      {busy ? (
        <div className="working" role="status">
          <p>{status.label}...</p>
          <progress value={status.progress} max={1} />
        </div>
      ) : (
        <div className="actions">
          <label className="btn big" htmlFor="cam">TAKE A PHOTO</label>
          <input id="cam" type="file" accept="image/*" capture="environment" hidden onChange={pick} />
          <label className="btn big" htmlFor="up">UPLOAD AN IMAGE</label>
          <input id="up" type="file" accept="image/*" hidden onChange={pick} />
        </div>
      )}

      <h2 className="subhead">NO NOTICE HANDY? TRY A SAMPLE (MADE UP)</h2>
      <div className="actions">
        {SAMPLE_NOTICES.map((s) => (
          <button key={s.id} className="btn" disabled={busy} onClick={() => onSample(s)}>
            {s.label}
          </button>
        ))}
      </div>

      {hasResult && (
        <p>
          Your last result is still here: <button className="link" onClick={() => onGo(101)}>go to 101</button>.
        </p>
      )}

      <p className="privacy">
        Your picture is read inside this browser. Nothing is stored or uploaded. The reader (Tesseract.js) fetches its
        engine files from a public CDN the first time, but never your picture. Samples work with no network.
      </p>

      <h2 className="subhead">COMING NEXT</h2>
      <p>
        <button className="link" onClick={() => onGo(200)}>200 DICTAPHONE</button>{' '}
        <button className="link" onClick={() => onGo(300)}>300 BOOK ROOM</button>
      </p>
    </PageFrame>
  );
}
