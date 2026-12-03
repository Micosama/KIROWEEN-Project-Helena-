import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  INITIAL_VIEW,
  isActive,
  joinTranscript,
  recordingExtraAllowed,
  reduce,
  turnIntoPagesHelp,
} from '../lib/dictation.ts';
import type { DictationView } from '../lib/dictation.ts';
import { recordingSupported, startRecording } from '../lib/recorder.ts';
import type { Recording } from '../lib/recorder.ts';
import { speechSupported, startDictation } from '../lib/speech.ts';
import type { Dictation } from '../lib/speech.ts';
import { SAMPLE_VOICE_NOTE } from '../demo/voice.ts';
import { IconMic, IconStop } from './Icons.tsx';
import { PageFrame } from './Shell.tsx';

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

function deckLabel(view: DictationView, supported: boolean): string {
  if (!supported) return "Dictation isn't available in this browser";
  if (view.status === 'starting') return 'Starting the mic...';
  if (isActive(view)) return 'Listening. Tap to stop.';
  return 'Tap to dictate';
}

export function DictaphonePage({ transcript, onChange, onAppend, onSubmit, onSample }: Props) {
  const speechOk = useMemo(() => speechSupported(), []);
  const extraOk = useMemo(
    () =>
      recordingExtraAllowed({
        hasSpeech: speechOk,
        hasRecorder: recordingSupported(),
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      }),
    [speechOk],
  );

  const [view, dispatch] = useReducer(reduce, undefined, () =>
    speechOk ? INITIAL_VIEW : reduce(INITIAL_VIEW, { type: 'unsupported' }),
  );
  const listening = isActive(view);

  const [interim, setInterim] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [keepRecording, setKeepRecording] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [extraNote, setExtraNote] = useState('');

  const textRef = useRef<HTMLTextAreaElement>(null);
  const dictation = useRef<Dictation | null>(null);
  const recorder = useRef<Recording | null>(null);
  const recordToken = useRef(0);
  /** Which dictation run is current, so late events from an older run are ignored. */
  const sessionId = useRef(0);
  const urlRef = useRef<string | null>(null);

  const focusText = useCallback(() => {
    window.setTimeout(() => textRef.current?.focus(), 0);
  }, []);

  const setUrl = useCallback((url: string | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = url;
    setAudioUrl(url);
  }, []);

  const finishRecording = useCallback(async () => {
    recordToken.current += 1; // cancels a recording that is still starting
    const r = recorder.current;
    recorder.current = null;
    if (!r) return;
    const blob = await r.stop();
    if (blob) setUrl(URL.createObjectURL(blob));
  }, [setUrl]);

  // A browser with no speech recognition: say so calmly and put the cursor in the text box.
  useEffect(() => {
    if (!speechOk) textRef.current?.focus();
  }, [speechOk]);

  // The clock runs only while listening.
  useEffect(() => {
    if (!listening) return;
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [listening]);

  // Keep the newest words in view while they stream in.
  useEffect(() => {
    const el = textRef.current;
    if (listening && el) el.scrollTop = el.scrollHeight;
  }, [listening, transcript, interim]);

  // Let go of the microphone and the audio if the user leaves this page.
  useEffect(() => {
    return () => {
      dictation.current?.stop();
      recordToken.current += 1;
      void recorder.current?.stop();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const start = () => {
    setUrl(null);
    setExtraNote('');
    setInterim('');
    setSeconds(0);
    dispatch({ type: 'tap-start' });

    // Dictation first and straight away: it is the main job, and browsers want it inside the tap.
    const id = (sessionId.current += 1);
    const current = () => sessionId.current === id;
    const d = startDictation({
      onStart: () => {
        if (current()) dispatch({ type: 'start' });
      },
      onFinal: (text) => {
        onAppend(text); // late words from a stopped run still belong in the text
        if (current()) dispatch({ type: 'result' });
      },
      onInterim: (text) => {
        if (!current()) return;
        setInterim(text);
        if (text) dispatch({ type: 'result' });
      },
      onError: (code) => {
        if (!current()) return;
        dispatch({ type: 'error', code });
        focusText();
      },
      onEnd: () => {
        if (!current()) return;
        dictation.current = null;
        setInterim('');
        dispatch({ type: 'end' });
        void finishRecording();
      },
    });
    if (!d) {
      dispatch({ type: 'unsupported' });
      focusText();
      return;
    }
    dictation.current = d;

    // Optional extra, only where recording and dictating can share the mic.
    if (keepRecording && extraOk) {
      const token = (recordToken.current += 1);
      startRecording().then(
        (r) => {
          if (recordToken.current !== token) void r.stop(); // the user already stopped
          else recorder.current = r;
        },
        () => setExtraNote("I couldn't keep a recording, but dictation still works."),
      );
    }
  };

  const stop = () => {
    dispatch({ type: 'tap-stop', hasText: transcript.trim().length > 0 || interim.length > 0 });
    dictation.current?.stop();
    void finishRecording();
  };

  const hasText = transcript.trim().length > 0;
  const help = turnIntoPagesHelp(hasText, listening);
  const shown = listening ? joinTranscript(transcript, interim) : transcript;

  return (
    <PageFrame num={200} title="Dictaphone">
      <div className={`deck${listening ? ' is-recording' : ''}`}>
        <div className="deck-window" aria-hidden="true">
          <Reel />
          <div className="tape" />
          <Reel />
        </div>
        <div className="deck-time mono" role="timer" aria-live="off">{clock(seconds)}</div>
        <button
          type="button"
          className="rec"
          aria-pressed={listening}
          aria-label={listening ? 'Stop dictating' : 'Start dictating'}
          onClick={listening ? stop : start}
          disabled={!speechOk}
        >
          {listening ? <IconStop size={34} /> : <IconMic size={34} />}
        </button>
        <p className="deck-label">{deckLabel(view, speechOk)}</p>
      </div>

      {view.message && (
        <p className={`status status-${view.level}`} role="status" aria-live="polite">
          {view.message}
        </p>
      )}

      {extraOk && (
        <label className="switch-row">
          <input
            type="checkbox"
            className="switch"
            checked={keepRecording}
            disabled={listening}
            onChange={(e) => setKeepRecording(e.target.checked)}
          />
          Also keep a recording to play back
        </label>
      )}
      {extraNote && <p className="hint">{extraNote}</p>}

      {audioUrl && (
        <div className="playback">
          <p className="label">Play it back</p>
          <audio controls src={audioUrl} />
        </div>
      )}

      <label className="label" htmlFor="transcript">What was said (the words appear here, or type them)</label>
      <textarea
        id="transcript"
        ref={textRef}
        className="share"
        rows={7}
        value={shown}
        readOnly={listening}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Tap the mic and speak, or type here. For example: I need to call the council on Tuesday and email the form before 20 February 2027."
      />

      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={help !== ''}
          aria-describedby="turn-help"
          onClick={onSubmit}
        >
          Turn into pages
        </button>
        {hasText && !listening && (
          <button type="button" className="btn" onClick={() => { onChange(''); setUrl(null); }}>
            Clear
          </button>
        )}
      </div>
      <p id="turn-help" className="hint">{help}</p>

      <h2 className="subhead">No mic handy? Try a sample (made up)</h2>
      <div className="actions">
        <button type="button" className="btn" disabled={listening} onClick={onSample}>
          {SAMPLE_VOICE_NOTE.label}
        </button>
      </div>

      <p className="privacy">
        Dictation listens to your microphone live and writes the words into the box. Helena does not upload or save anything.
        Speech-to-text is done by your browser. In Chrome and Edge that means the audio is sent to the browser maker's speech service.
        For fully private use, type instead.
      </p>
    </PageFrame>
  );
}
