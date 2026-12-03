/**
 * Speech-to-text through the browser's own speech recognition (Web Speech API).
 * Availability varies: Chrome and Edge have it, Safari partly, Firefox not at all.
 * Callers must always offer typing as an alternative.
 *
 * PRIVACY: in Chrome and Edge the audio is sent to the browser vendor's speech service
 * to be transcribed. The UI says so. Typing never leaves the device.
 */

interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  isFinal: boolean;
  [index: number]: RecognitionAlternative;
}
interface RecognitionEvent {
  resultIndex: number;
  results: { length: number; [index: number]: RecognitionResult };
}
interface RecognitionErrorEvent {
  error: string;
}
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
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

export type SpeechProblem = 'denied' | 'no-speech' | 'network' | 'other';

export interface DictationHandlers {
  /** A finished piece of text. Append it to the transcript. */
  onFinal(text: string): void;
  /** The words still being recognised. Show them, but do not keep them. */
  onInterim(text: string): void;
  onProblem(kind: SpeechProblem): void;
}

export interface Dictation {
  stop(): void;
}

/** Starts listening. Returns null if the browser has no speech recognition. */
export function startDictation(h: DictationHandlers): Dictation | null {
  const Ctor = ctor();
  if (!Ctor) return null;

  const rec = new Ctor();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = /^en/i.test(navigator.language) ? navigator.language : 'en-US';

  let wanted = true;

  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i += 1) {
      const r = e.results[i];
      const text = r[0]?.transcript ?? '';
      if (r.isFinal) h.onFinal(text.trim());
      else interim += text;
    }
    h.onInterim(interim.trim());
  };

  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      wanted = false;
      h.onProblem('denied');
    } else if (e.error === 'network') {
      wanted = false;
      h.onProblem('network');
    } else if (e.error === 'no-speech') {
      h.onProblem('no-speech');
    } else if (e.error !== 'aborted') {
      h.onProblem('other');
    }
  };

  // Browsers end recognition on their own after a pause. Keep listening until the user stops.
  rec.onend = () => {
    if (!wanted) return;
    try {
      rec.start();
    } catch {
      /* already restarting */
    }
  };

  try {
    rec.start();
  } catch {
    return null;
  }

  return {
    stop() {
      wanted = false;
      h.onInterim('');
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}
