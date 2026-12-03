/**
 * Pure logic behind live dictation: what to tell the user at every stage, how to turn raw
 * speech-recognition events into text without repeats, and when the optional "keep a
 * recording" extra is safe to offer. No browser APIs here, so it is unit-tested.
 *
 * The browser wrapper is in speech.ts and the screen is in DictaphonePage.tsx.
 */

// -------------------------------------------------------------- messages

export type Level = 'info' | 'warn' | 'error';

export interface Problem {
  message: string;
  level: Level;
}

export const MSG = {
  starting: 'Starting the mic...',
  listening: 'Listening...',
  hearing: 'Hearing you...',
  stopped: 'Stopped listening. Check the words below, then tap Turn into pages.',
  nothingHeard: "I couldn't hear anything. Try again, or type it below.",
  unsupported: "This browser can't transcribe. Type below, or tap your keyboard's mic.",
} as const;

/** Clear, friendly text for every error code the speech recognition can report. */
export function describeProblem(code: string): Problem {
  switch (code) {
    case 'not-allowed':
      return {
        level: 'error',
        message: "The mic is blocked. Allow microphone access in your browser's site settings, then tap the mic again. Or type below.",
      };
    case 'service-not-allowed':
      return {
        level: 'error',
        message: "Your browser won't let this page use speech-to-text. It may be switched off in settings. Type below, or tap your keyboard's mic.",
      };
    case 'no-speech':
      return { level: 'warn', message: MSG.nothingHeard };
    case 'audio-capture':
      return {
        level: 'error',
        message: "I couldn't find a working microphone. Check it is connected and not in use by another app, then try again. Or type below.",
      };
    case 'network':
      return {
        level: 'error',
        message: "Speech-to-text needs your browser's speech service and couldn't reach it. Try again when you're online, or type below.",
      };
    case 'language-not-supported':
      return { level: 'error', message: MSG.unsupported };
    default:
      return { level: 'error', message: 'Speech-to-text hit a snag. Try again, or type it below.' };
  }
}

// ------------------------------------------------------- the state machine

export type Status = 'idle' | 'starting' | 'listening' | 'hearing' | 'stopped' | 'problem';

export interface DictationView {
  status: Status;
  message: string;
  level: Level;
  /** True once any words have arrived in this run. */
  heard: boolean;
}

export const INITIAL_VIEW: DictationView = { status: 'idle', message: '', level: 'info', heard: false };

export type DictationEvent =
  | { type: 'unsupported' }
  | { type: 'tap-start' }
  | { type: 'start' } // the recognition reported onstart
  | { type: 'result' } // words arrived (interim or final)
  | { type: 'error'; code: string }
  | { type: 'end' } // the recognition ended for good
  | { type: 'tap-stop'; hasText: boolean };

export function reduce(view: DictationView, event: DictationEvent): DictationView {
  switch (event.type) {
    case 'unsupported':
      return { status: 'idle', message: MSG.unsupported, level: 'info', heard: false };
    case 'tap-start':
      return { status: 'starting', message: MSG.starting, level: 'info', heard: false };
    case 'start':
      // onstart can fire again on an automatic restart: do not wipe "Hearing you..."
      return view.status === 'hearing' ? view : { ...view, status: 'listening', message: MSG.listening, level: 'info' };
    case 'result':
      return { ...view, status: 'hearing', message: MSG.hearing, level: 'info', heard: true };
    case 'error': {
      if (event.code === 'aborted') return view; // we stopped it ourselves
      const p = describeProblem(event.code);
      return { ...view, status: 'problem', message: p.message, level: p.level };
    }
    case 'end':
      // An error or a manual stop has already said what happened. Keep that message.
      if (view.status === 'problem' || view.status === 'stopped' || view.status === 'idle') return view;
      return view.heard
        ? { ...view, status: 'stopped', message: MSG.stopped, level: 'info' }
        : { ...view, status: 'problem', message: MSG.nothingHeard, level: 'warn' };
    case 'tap-stop':
      if (view.status === 'problem') return view;
      return event.hasText || view.heard
        ? { ...view, status: 'stopped', message: MSG.stopped, level: 'info' }
        : { ...view, status: 'problem', message: MSG.nothingHeard, level: 'warn' };
  }
}

/** True while the mic is open or opening. */
export function isActive(view: DictationView): boolean {
  return view.status === 'starting' || view.status === 'listening' || view.status === 'hearing';
}

// -------------------------------------------------------------- the button

/** Why "Turn into pages" is not available, or an empty string when it is. Never disabled without a reason. */
export function turnIntoPagesHelp(hasText: boolean, listening: boolean): string {
  if (listening) return 'Tap the mic to stop first.';
  if (!hasText) return 'Add some text above to enable.';
  return '';
}

// ------------------------------------------------------------ the text box

/** Final words so far plus the words still being recognised. */
export function joinTranscript(committed: string, interim: string): string {
  const a = committed.trim();
  const b = interim.trim();
  if (a && b) return `${a} ${b}`;
  return a || b;
}

/** Adds a finished piece of speech to the transcript. */
export function appendText(committed: string, piece: string): string {
  return joinTranscript(committed, piece);
}

// ------------------------------------------------- raw results to clean text

export interface ResultLike {
  isFinal: boolean;
  [index: number]: { transcript: string } | undefined;
}
export interface ResultsLike {
  length: number;
  [index: number]: ResultLike;
}

const words = (s: string): string[] => s.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * Turns the browser's growing results list into new final text and the current interim text.
 * Some browsers (notably Chrome on Android) report the same final result again, or a final
 * that repeats the previous one with a few more words on the end. Both are handled here so
 * the text box never shows doubled words. Create one collector per recognition session.
 */
export function createCollector(): (results: ResultsLike) => { finals: string[]; interim: string } {
  const emitted = new Set<number>();
  let last = '';
  return (results) => {
    const finals: string[] = [];
    let interim = '';
    for (let i = 0; i < results.length; i += 1) {
      const r = results[i];
      const text = (r[0]?.transcript ?? '').trim();
      if (!text) continue;
      if (r.isFinal) {
        if (emitted.has(i)) continue;
        emitted.add(i);
        const prev = words(last);
        const now = words(text);
        const startsWithPrev = prev.length > 0 && now.length > prev.length && prev.every((w, k) => now[k] === w);
        finals.push(startsWithPrev ? text.split(/\s+/).slice(prev.length).join(' ') : text);
        last = text;
      } else {
        interim += (interim ? ' ' : '') + text;
      }
    }
    return { finals, interim };
  };
}

// --------------------------------------------- the optional recording extra

export interface Env {
  hasSpeech: boolean;
  hasRecorder: boolean;
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
}

/**
 * Recording audio and dictating at the same time works on desktop browsers, but the two fight
 * over the microphone on phones and tablets (seen on Android). So the "keep a recording" extra
 * is only offered where both are known to run together.
 */
export function recordingExtraAllowed(env: Env): boolean {
  if (!env.hasSpeech || !env.hasRecorder) return false;
  const phoneOrTablet = /Android|iPhone|iPad|iPod|Mobile/i.test(env.userAgent);
  const ipadOs = env.platform === 'MacIntel' && (env.maxTouchPoints ?? 0) > 1;
  return !phoneOrTablet && !ipadOs;
}
