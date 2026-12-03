/**
 * Live dictation through the browser's own speech recognition (Web Speech API).
 *
 * It listens to the live microphone only. It cannot transcribe a recorded file, and it must
 * not share the microphone with MediaRecorder on phones, so the screen does not record while
 * dictating unless the optional extra is allowed (see dictation.ts).
 *
 * Availability varies: Chrome and Edge have it, Safari partly, Firefox not at all. Callers
 * must always offer typing as an alternative.
 *
 * PRIVACY: in Chrome and Edge the audio is sent to the browser vendor's speech service to be
 * transcribed. The UI says so. Typing never leaves the device.
 */

import { createCollector } from './dictation.ts';
import type { ResultsLike } from './dictation.ts';

interface RecognitionEvent {
  resultIndex: number;
  results: ResultsLike;
}
interface RecognitionErrorEvent {
  error: string;
}
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechSupported(): boolean {
  return ctor() !== null;
}

export interface DictationHandlers {
  /** The microphone is open and listening. */
  onStart(): void;
  /** A finished piece of text. Append it to the transcript. */
  onFinal(text: string): void;
  /** The words still being recognised. Show them live, but do not keep them. */
  onInterim(text: string): void;
  /** Something went wrong. `code` is the browser's error code, such as "not-allowed" or "no-speech". */
  onError(code: string): void;
  /** Dictation has finished for good (not the quiet restarts the browser needs on long notes). */
  onEnd(): void;
}

export interface Dictation {
  stop(): void;
}

/** Errors after which listening again would not help. */
const FATAL = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'no-speech', 'language-not-supported']);

/** Starts listening. Returns null if the browser has no speech recognition. */
export function startDictation(h: DictationHandlers): Dictation | null {
  const Ctor = ctor();
  if (!Ctor) return null;

  const rec = new Ctor();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = navigator.language || 'en-US';

  let wanted = true;
  let announcedStart = false;
  let ended = false;
  let collect = createCollector();

  const finish = () => {
    if (ended) return;
    ended = true;
    wanted = false;
    h.onInterim('');
    h.onEnd();
  };

  rec.onstart = () => {
    // The browser ends the session after pauses and we start a new one. Say "Listening" once.
    collect = createCollector();
    if (!announcedStart) {
      announcedStart = true;
      h.onStart();
    }
  };

  rec.onresult = (e) => {
    const { finals, interim } = collect(e.results);
    for (const text of finals) h.onFinal(text);
    h.onInterim(interim);
  };

  rec.onerror = (e) => {
    if (e.error === 'aborted') return;
    if (FATAL.has(e.error)) wanted = false;
    h.onError(e.error);
  };

  rec.onend = () => {
    if (!wanted) {
      finish();
      return;
    }
    // Quiet restart so a long note is not cut off by the browser's own timeout.
    window.setTimeout(() => {
      if (!wanted) {
        finish();
        return;
      }
      try {
        rec.start();
      } catch {
        h.onError('other');
        finish();
      }
    }, 200);
  };

  try {
    rec.start();
  } catch {
    // Starting failed straight away (for example the page is not allowed to use the mic).
    window.setTimeout(() => {
      h.onError('service-not-allowed');
      finish();
    }, 0);
  }

  return {
    stop() {
      wanted = false;
      try {
        rec.stop();
      } catch {
        finish();
        return;
      }
      // Some browsers never report the end after a stop. Do not leave the screen waiting.
      window.setTimeout(finish, 2000);
    },
  };
}
