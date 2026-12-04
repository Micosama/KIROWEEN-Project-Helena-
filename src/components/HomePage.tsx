import type { ChangeEvent } from 'react';
import { SAMPLE_NOTICES } from '../demo/notices.ts';
import type { SampleNotice } from '../demo/notices.ts';
import { IconCamera, IconUpload } from './Icons.tsx';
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
    <PageFrame num={100} title="Notices">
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
            <button className="btn btn-primary" onClick={onDismissError}>
              OK, try again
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
          <input id="cam" className="sr-only" type="file" accept="image/*" capture="environment" onChange={pick} />
          <label className="btn btn-primary big" htmlFor="cam">
            <IconCamera size={20} /> Take a photo
          </label>
          <input id="up" className="sr-only" type="file" accept="image/*" onChange={pick} />
          <label className="btn big" htmlFor="up">
            <IconUpload size={20} /> Upload an image
          </label>
        </div>
      )}

      <h2 className="subhead">No notice handy? Try a sample (made up)</h2>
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

      <h2 className="subhead">Also</h2>
      <p>
        <button className="link" onClick={() => onGo(200)}>200 Dictaphone: a voice note to tasks and a letter</button>
      </p>
      <p>
        <button className="link" onClick={() => onGo(300)}>300 Book room: the tensest scene of a chapter, read aloud</button>
      </p>
    </PageFrame>
  );
}
