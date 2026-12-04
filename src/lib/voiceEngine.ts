/**
 * Reading a passage aloud, behind a small interface.
 *
 * `VoiceEngine` is all the rest of the app knows about speech. Today the only engine is the
 * browser's built-in SpeechSynthesis. To use a better in-browser voice later (for example
 * kokoro-js), write another class that implements `VoiceEngine` and return it from
 * `createEngine()`. Nothing else needs to change.
 *
 * SpeechSynthesis engine:
 *  - picks the best English voice available (see pickBestVoice)
 *  - speaks a little slower than normal (rate 0.9) with a slightly lower pitch
 *  - speaks the passage one chunk at a time with its own pause after each, so punctuation
 *    gets a real pause
 */

import { pickBestVoice, planSpeech } from './narration.ts';
import type { Chunk, VoiceInfo } from './narration.ts';

export interface NarrationHandlers {
  /** The chunk with this index (see planSpeech) is about to be spoken. */
  onChunk(index: number): void;
  /** The whole passage has been read. */
  onEnd(): void;
  /** Reading failed. `message` is safe to show to the user. */
  onError(message: string): void;
}

export interface Narration {
  stop(): void;
}

export interface VoiceEngine {
  readonly id: string;
  readonly label: string;
  /** Can this browser read aloud at all? */
  available(): boolean;
  /** Loads voices and says which one will be used, for display. */
  prepare(): Promise<{ voice: string }>;
  /** The speech plan for a passage, so the screen can highlight the chunk being read. */
  plan(text: string): Chunk[];
  /** Starts reading. Call it from a tap. */
  speak(text: string, handlers: NarrationHandlers): Narration;
}

// ------------------------------------------------- SpeechSynthesis engine

interface SynthVoice extends VoiceInfo {
  voiceURI?: string;
}
interface Utterance {
  text: string;
  lang: string;
  rate: number;
  pitch: number;
  voice: SynthVoice | null;
  onend: ((e: unknown) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
}
interface Synth {
  getVoices(): SynthVoice[];
  speak(u: Utterance): void;
  cancel(): void;
  addEventListener?(type: string, fn: () => void): void;
  removeEventListener?(type: string, fn: () => void): void;
}
type UtteranceCtor = new (text: string) => Utterance;

export interface SynthOptions {
  /** Slightly slower than normal. */
  rate?: number;
  pitch?: number;
  /** Multiplies every pause. Tests use a tiny value. */
  pauseScale?: number;
  /** Injected in tests. */
  synth?: Synth | null;
  utterance?: UtteranceCtor | null;
}

const VOICE_WAIT_MS = 1500;

export class SpeechSynthesisEngine implements VoiceEngine {
  readonly id = 'speech-synthesis';
  readonly label = "Your browser's voice";

  private readonly rate: number;
  private readonly pitch: number;
  private readonly pauseScale: number;
  private readonly synth: Synth | null;
  private readonly Utt: UtteranceCtor | null;
  private chosen: SynthVoice | null = null;

  constructor(opts: SynthOptions = {}) {
    this.rate = opts.rate ?? 0.9;
    this.pitch = opts.pitch ?? 0.95;
    this.pauseScale = opts.pauseScale ?? 1;
    const w = typeof window !== 'undefined' ? (window as unknown as { speechSynthesis?: Synth; SpeechSynthesisUtterance?: UtteranceCtor }) : {};
    this.synth = opts.synth !== undefined ? opts.synth : (w.speechSynthesis ?? null);
    this.Utt = opts.utterance !== undefined ? opts.utterance : (w.SpeechSynthesisUtterance ?? null);
  }

  available(): boolean {
    return this.synth !== null && this.Utt !== null;
  }

  private preferredLang(): string {
    const lang = typeof navigator !== 'undefined' ? navigator.language : '';
    return /^en/i.test(lang) ? lang : 'en-GB';
  }

  /** Voices load late in some browsers. Resolve as soon as there are some, or after a short wait. */
  private voices(): Promise<SynthVoice[]> | SynthVoice[] {
    const synth = this.synth;
    if (!synth) return [];
    const now = synth.getVoices();
    if (now.length > 0) return now;
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        synth.removeEventListener?.('voiceschanged', finish);
        resolve(synth.getVoices());
      };
      synth.addEventListener?.('voiceschanged', finish);
      setTimeout(finish, VOICE_WAIT_MS);
    });
  }

  async prepare(): Promise<{ voice: string }> {
    const list = await this.voices();
    this.chosen = pickBestVoice(list, this.preferredLang());
    return { voice: this.chosen ? this.chosen.name : 'your browser default voice' };
  }

  plan(text: string): Chunk[] {
    return planSpeech(text);
  }

  speak(text: string, h: NarrationHandlers): Narration {
    const synth = this.synth;
    const Utt = this.Utt;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const keep: Utterance[] = []; // some browsers drop an utterance that nothing references

    if (!synth || !Utt) {
      queueMicrotask(() => h.onError("This browser can't read aloud. You can still read the passage on screen."));
      return { stop() {} };
    }

    const chunks = planSpeech(text);
    const lang = this.preferredLang();

    const run = (voice: SynthVoice | null) => {
      if (stopped) return;
      this.chosen = voice;
      try {
        synth.cancel();
      } catch {
        /* nothing was speaking */
      }
      const next = (i: number) => {
        if (stopped) return;
        if (i >= chunks.length) {
          h.onEnd();
          return;
        }
        const u = new Utt(chunks[i].spoken);
        u.rate = this.rate;
        u.pitch = this.pitch;
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang;
        } else {
          u.lang = lang;
        }
        u.onend = () => {
          if (stopped) return;
          timer = setTimeout(() => next(i + 1), chunks[i].pauseMs * this.pauseScale);
        };
        u.onerror = (e) => {
          if (stopped) return;
          if (e.error === 'interrupted' || e.error === 'canceled') return;
          stopped = true;
          h.onError(
            e.error === 'not-allowed'
              ? 'Your browser blocked the voice. Tap Read aloud again.'
              : 'The voice stumbled. Try again, or read the passage on screen.',
          );
        };
        keep.push(u);
        h.onChunk(i);
        synth.speak(u);
      };
      next(0);
    };

    // If voices are already loaded, start inside the tap itself (some phones require that).
    const list = this.voices();
    if (Array.isArray(list)) run(pickBestVoice(list, this.preferredLang()));
    else void list.then((v) => run(pickBestVoice(v, this.preferredLang())));

    return {
      stop() {
        stopped = true;
        if (timer) clearTimeout(timer);
        try {
          synth.cancel();
        } catch {
          /* already stopped */
        }
      },
    };
  }
}

/** The one place that decides which engine the app uses. Swap this to change the voice. */
export function createEngine(): VoiceEngine {
  return new SpeechSynthesisEngine();
}
