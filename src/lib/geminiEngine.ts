/**
 * The natural voice: Google's Gemini text-to-speech, reached through Helena's own /api/tts function.
 *
 * It implements the same VoiceEngine interface as the browser voice and wraps that voice as its
 * fallback. On ANY failure (no key on the server, rate limit, offline, a bad answer, a blocked
 * player) it switches to the basic voice by itself and tells the screen, which shows
 * "Using the basic voice."
 *
 * Where the audio comes from, in order:
 *   1. Pre-generated demo audio in /audio (see scripts/prewarm-tts.ts), so the demo works with no quota
 *   2. Clips already made this visit, or kept on this device for the built-in public-domain demo text
 *   3. A new request to /api/tts (at most two per passage)
 */

import { planSpeech } from './narration.ts';
import type { Chunk } from './narration.ts';
import {
  DEFAULT_VOICE,
  MANIFEST_URL,
  TtsFailure,
  cacheApiStore,
  cacheKey,
  chunkAtProgress,
  memoryStore,
  parseManifest,
  planRequests,
  requestAudio,
  sha256Hex,
} from './ttsClient.ts';
import { DEFAULT_TONE, getTone } from './tones.ts';
import type { ToneId } from './tones.ts';
import type { AudioStore, FailureReason, FetchFn, Manifest, Part } from './ttsClient.ts';
import type { Narration, NarrationHandlers, SpeakOptions, VoiceEngine } from './voiceEngine.ts';

/** What the engine needs from an audio player. The browser's Audio element fits. */
export interface Player {
  src: string;
  currentTime: number;
  duration: number;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  ontimeupdate: (() => void) | null;
  play(): Promise<void>;
  pause(): void;
}

export interface GeminiOptions {
  voice?: string;
  fetchFn?: FetchFn;
  /** Clips made this visit. Nothing is written to the device. */
  session?: AudioStore;
  /** Clips kept on this device. Only used for the built-in demo passages. */
  persistent?: AudioStore | null;
  manifest?: () => Promise<Manifest | null>;
  loadStatic?: (url: string) => Promise<Blob>;
  createPlayer?: () => Player | null;
  createUrl?: (blob: Blob) => string;
  revokeUrl?: (url: string) => void;
  online?: () => boolean;
  timeoutMs?: number;
}

/** A tiny silent WAV, played inside the tap so phones allow the real audio to start a moment later. */
function silentWavUri(): string {
  const samples = 800; // 1/30 s at 24 kHz
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples * 2, true);
  let binary = '';
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return `data:audio/wav;base64,${btoa(binary)}`;
}

export class GeminiEngine implements VoiceEngine {
  readonly id = 'gemini-tts';
  readonly label = 'Natural voice (Gemini)';

  private readonly fallback: VoiceEngine;
  private readonly voice: string;
  private readonly fetchFn: FetchFn;
  private readonly session: AudioStore;
  private readonly persistent: AudioStore | null;
  private readonly manifestLoader: () => Promise<Manifest | null>;
  private readonly loadStatic: (url: string) => Promise<Blob>;
  private readonly makePlayer: () => Player | null;
  private readonly makeUrl: (blob: Blob) => string;
  private readonly dropUrl: (url: string) => void;
  private readonly isOnline: () => boolean;
  private readonly timeoutMs: number | undefined;
  private manifestPromise: Promise<Manifest | null> | null = null;

  constructor(fallback: VoiceEngine, opts: GeminiOptions = {}) {
    this.fallback = fallback;
    this.voice = opts.voice ?? DEFAULT_VOICE;
    this.fetchFn = opts.fetchFn ?? ((input, init) => fetch(input, init) as unknown as ReturnType<FetchFn>);
    this.session = opts.session ?? memoryStore();
    this.persistent = opts.persistent !== undefined ? opts.persistent : cacheApiStore();
    this.manifestLoader =
      opts.manifest ??
      (async () => {
        try {
          const res = await this.fetchFn(MANIFEST_URL);
          return res.ok ? parseManifest(await res.json()) : null;
        } catch {
          return null;
        }
      });
    this.loadStatic =
      opts.loadStatic ??
      (async (url) => {
        const res = await this.fetchFn(url);
        if (!res.ok) throw new TtsFailure('server');
        return res.blob();
      });
    this.makePlayer = opts.createPlayer ?? (() => (typeof Audio !== 'undefined' ? (new Audio() as unknown as Player) : null));
    this.makeUrl = opts.createUrl ?? ((b) => URL.createObjectURL(b));
    this.dropUrl = opts.revokeUrl ?? ((u) => URL.revokeObjectURL(u));
    this.isOnline = opts.online ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    this.timeoutMs = opts.timeoutMs;
  }

  available(): boolean {
    return this.makePlayer() !== null || this.fallback.available();
  }

  async prepare(): Promise<{ voice: string }> {
    return { voice: `${this.voice} (natural narrator)` };
  }

  plan(text: string): Chunk[] {
    return planSpeech(text);
  }

  unlock(): void {
    this.fallback.unlock?.();
  }

  private getManifest(): Promise<Manifest | null> {
    if (!this.manifestPromise) this.manifestPromise = this.manifestLoader();
    return this.manifestPromise;
  }

  /** Finds or makes the audio for every part of the passage. Throws a TtsFailure if it cannot. */
  private async obtain(text: string, persist: boolean, tone: ToneId): Promise<{ parts: Part[]; blobs: Blob[] }> {
    const parts = planRequests(text);
    if (!parts || parts.length === 0) throw new TtsFailure('too-long');

    // 1. audio pre-generated for the built-in demo passages (made in the Scary tone only)
    const manifest = tone === DEFAULT_TONE ? await this.getManifest() : null;
    if (manifest) {
      const files = manifest.items[await sha256Hex(text)];
      if (files && files.length === parts.length) {
        try {
          return { parts, blobs: await Promise.all(files.map((f) => this.loadStatic(f))) };
        } catch {
          /* fall through to the caches and the server */
        }
      }
    }

    // 2. clips already made, then 3. the server for whatever is missing
    const keys = await Promise.all(parts.map((p) => cacheKey(this.voice, tone, p.text)));
    const blobs: Array<Blob | null> = await Promise.all(
      keys.map(async (k) => (await this.session.get(k)) ?? (this.persistent ? await this.persistent.get(k) : null)),
    );
    const missing = blobs.flatMap((b, i) => (b ? [] : [i]));
    if (missing.length > 0) {
      if (!this.isOnline()) throw new TtsFailure('offline');
      await Promise.all(
        missing.map(async (i) => {
          const blob = await requestAudio(parts[i].text, this.voice, this.fetchFn, this.timeoutMs, tone);
          blobs[i] = blob;
          await this.session.put(keys[i], blob);
          if (persist && this.persistent) await this.persistent.put(keys[i], blob);
        }),
      );
    }
    return { parts, blobs: blobs as Blob[] };
  }

  speak(text: string, h: NarrationHandlers, options: SpeakOptions = {}): Narration {
    const chunks = planSpeech(text);
    const weights = chunks.map((c) => c.text.length + c.pauseMs / 25);
    const player = this.makePlayer();
    const urls: string[] = [];
    let stopped = false;
    let fellBack = false;
    let lastChunk = -1;
    let fallbackRun: Narration | null = null;

    // Inside the tap: let phones start the real audio later, and warm up the basic voice too.
    this.fallback.unlock?.();
    if (player) {
      try {
        player.src = silentWavUri();
        void player.play().catch(() => undefined);
      } catch {
        /* unlocking is best effort */
      }
    }

    const cleanup = () => {
      if (player) {
        player.onended = null;
        player.onerror = null;
        player.ontimeupdate = null;
        try {
          player.pause();
        } catch {
          /* already stopped */
        }
      }
      urls.splice(0).forEach((u) => this.dropUrl(u));
    };

    /** Carry on, or start, with the basic voice. `fromChunk` is where the natural voice got to. */
    const toBasic = (reason: FailureReason, fromChunk: number) => {
      if (stopped || fellBack) return;
      fellBack = true;
      cleanup();
      h.onFallback?.('Using the basic voice.', reason);
      const start = chunks[fromChunk]?.start ?? 0;
      fallbackRun = this.fallback.speak(
        text.slice(start),
        { onChunk: (i) => h.onChunk(fromChunk + i), onEnd: h.onEnd, onError: h.onError },
        options,
      );
    };

    const rangeStart = (p: Part): number => {
      const i = chunks.findIndex((c) => c.start >= p.start);
      return i < 0 ? chunks.length : i;
    };

    const playPart = (blob: Blob, from: number, to: number): Promise<void> =>
      new Promise((resolve, reject) => {
        if (!player) {
          reject(new TtsFailure('playback'));
          return;
        }
        const url = this.makeUrl(blob);
        urls.push(url);
        player.onended = () => resolve();
        player.onerror = () => reject(new TtsFailure('playback'));
        player.ontimeupdate = () => {
          if (!(player.duration > 0)) return;
          const i = chunkAtProgress(weights, from, to, player.currentTime / player.duration);
          if (i !== lastChunk) {
            lastChunk = i;
            h.onChunk(i);
          }
        };
        player.src = url;
        player.currentTime = 0;
        if (from !== lastChunk) {
          lastChunk = from;
          h.onChunk(from);
        }
        player.play().catch((e: unknown) => reject(new TtsFailure(e instanceof Error && e.name === 'NotAllowedError' ? 'blocked' : 'playback')));
      });

    h.onPreparing?.();

    void (async () => {
      let got: { parts: Part[]; blobs: Blob[] };
      try {
        got = await this.obtain(text, options.persist === true, getTone(options.tone).id);
      } catch (e) {
        toBasic(e instanceof TtsFailure ? e.reason : 'server', 0);
        return;
      }
      if (stopped || fellBack) return;

      const { parts, blobs } = got;
      for (let k = 0; k < blobs.length; k += 1) {
        if (stopped || fellBack) return;
        const from = rangeStart(parts[k]);
        const to = k + 1 < parts.length ? rangeStart(parts[k + 1]) : chunks.length;
        try {
          await playPart(blobs[k], from, to);
        } catch (e) {
          toBasic(e instanceof TtsFailure ? e.reason : 'playback', Math.max(lastChunk, from));
          return;
        }
      }
      if (stopped || fellBack) return;
      cleanup();
      h.onEnd();
    })();

    return {
      stop() {
        stopped = true;
        cleanup();
        fallbackRun?.stop();
      },
    };
  }
}
