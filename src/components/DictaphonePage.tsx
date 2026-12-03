import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RecorderError, recordingSupported, startRecording } from '../lib/recorder.ts';
import type { Recording } from '../lib/recorder.ts';
import { speechSupported, startDictation } from '../lib/speech.ts';
import type { Dictation, SpeechProblem } from '../lib/speech.ts';
import { SAMPLE_VOICE_NOTE } from '../demo/voice.ts';
import { IconMic, IconStop } from './Icons.tsx';
import { ErrorBox, PageFrame } from './Shell.tsx';

interface Props {
  transcript: string;
  onChange: (text: string) => void;
  /** Adds a finished piece of recognised speech to the transcript. */
  onAppend: (text: string) => void;
  /** Turn the transcript into the essentials page. */
  onSubmit: () => void;
  /** Use the cached sample voice note. */
  onSample: () => void;
}

interface Problem {
  title: string;
  message: string;
}

function micProblem(kind: string): Problem {
  switch (kind) {
    case 'denied':
      return {
        title: 'The mic said no',
        message: "I can't hear you because the microphone is blocked. Allow it in your browser's site settings and tap record again, or just type what you wanted to say below.",
      };
    case 'no-mic':
      return { title: 'No microphone found', message: 'I could not find a microphone on this device. Type what you wanted to say below instead.' };
    case 'unsupported':
      return { title: "This browser can't record", message: 'Recording is not available here. Type what you wanted to say below, or try another browser.' };
    default:
      return { title: 'The tape jammed', message: 'Something went wrong starting the microphone. Tap record to try again, or type it below.' };
  }
}

function speechProblem(kind: SpeechProblem): Problem | null {
  switch (kind) {
    case 'denied':
      return { title: 'Speech-to-text was blocked', message: 'The browser would not let me turn your speech into text. The recording still works. Type what was said below.' };
    case 'network':
      return { title: "Speech-to-text can't connect", message: "Your browser's speech service could not be reached. The recording still works. Type what was said below, or try again when you are online." };
    case 'other':
      return { title: 'The words got tangled', message: 'Speech-to-text hit a snag. Keep going, or type what was said below.' };
    default:
      return null; // 'no-speech' is normal during a pause
  }
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function Reel() {
  return (
    <svg className="reel" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="29" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="32" cy="32" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <line key={a} x1="32" y1="23" x2="32" y2="7" transform={`rotate(${a} 32 32)`} />
        ))}
      </g>
    </svg>
  );
}

export function DictaphonePage({ transcript, onChange, onAppend, onSubmit, onSample }: Props) {
  const speechOk = useMemo(() => speechSupported(), []);
  const recordOk = useMemo(() => recordingSupported(), []);

  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [interim, setInterim] = useState('');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const recorder = useRef<Recording | null>(null);
  const dictation = useRef<Dictation | null>(null);
  const timer = useRef(0);
  const urlRef = useRef<string | null>(null);

  const setUrl = useCallback((url: string | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = url;
    setAudioUrl(url);
  }, []);

  const halt = useCallback(async () => {
    window.clearInterval(timer.current);
    dictation.current?.stop();
    dictation.current = null;
    setRecording(false);
    setInterim('');
    const blob = await recorder.current?.stop();
    recorder.current = null;
    if (blob) setUrl(URL.createObjectURL(blob));
  }, [setUrl]);

  // Let go of the microphone and the audio if the user leaves this page.
  useEffect(() => {
    return () => {
      window.clearInterval(timer.current);
      dictation.current?.stop();
      void recorder.current?.stop();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const start = async () => {
    setProblem(null);
    setUrl(null);
    try {
      recorder.current = await startRecording();
    } catch (e) {
      setProblem(micProblem(e instanceof RecorderError ? e.kind : 'other'));
      return;
    }
    dictation.current = startDictation({
      onFinal: onAppend,
      onInterim: setInterim,
      onProblem: (kind) => {
        const p = speechProblem(kind);
        if (p) setProblem(p);
      },
    });
    setSeconds(0);
    setRecording(true);
    timer.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
  };

  const hasText = transcript.trim().length > 0;

  return (
    <PageFrame num={200} title="Dictaphone">
      <div className={`deck${recording ? ' is-recording' : ''}`}>
        <div className="deck-window" aria-hidden="true">
          <Reel />
          <div className="tape" />
          <Reel />
        </div>
        <div className="deck-time mono" role="timer" aria-live="off">{clock(seconds)}</div>
        <button
          type="button"
          className="rec"
          aria-pressed={recording}
          aria-label={recording ? 'Stop recording' : 'Start recording'}
          onClick={() => (recording ? void halt() : void start())}
          disabled={!recordOk && !recording}
        >
          {recording ? <IconStop size={34} /> : <IconMic size={34} />}
        </button>
        <p className="deck-label">{recording ? 'Recording. Tap to stop.' : recordOk ? 'Tap to record' : 'Recording is not available here'}</p>
      </div>

      {problem && <ErrorBox title={problem.title} message={problem.message} />}

      {!speechOk && (
        <p className="note">
          This browser cannot turn speech into text. You can still record, then type what was said below. Or just type it.
        </p>
      )}

      {audioUrl && (
        <div className="playback">
          <p className="label">Play it back</p>
          <audio controls src={audioUrl} />
        </div>
      )}

      <label className="label" htmlFor="transcript">What was said (edit it, or just type it here)</label>
      <textarea
        id="transcript"
        className="share"
        rows={7}
        value={transcript}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Type or dictate here. For example: I need to call the council on Tuesday and email the form before 20 February 2027."
      />
      <p className="interim" aria-live="polite">{interim}</p>

      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={!hasText || recording} onClick={onSubmit}>
          Turn into pages
        </button>
        <button type="button" className="btn" disabled={!hasText || recording} onClick={() => { onChange(''); setUrl(null); }}>
          Clear
        </button>
      </div>

      <h2 className="subhead">No mic handy? Try a sample (made up)</h2>
      <div className="actions">
        <button type="button" className="btn" disabled={recording} onClick={onSample}>
          {SAMPLE_VOICE_NOTE.label}
        </button>
      </div>

      <p className="privacy">
        Your recording stays in this browser tab. Helena does not upload or save it, and it is gone when you close the tab or record again.
        Speech-to-text is done by your browser. In Chrome and Edge that means the audio is sent to the browser maker's speech service.
        For fully private use, type instead.
      </p>
    </PageFrame>
  );
}
