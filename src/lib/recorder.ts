/**
 * Records the microphone with MediaRecorder. The audio stays in memory as a Blob so the
 * user can play it back. It is never uploaded or saved, and it is gone when the page closes
 * or the user starts again.
 */

export type RecorderProblem = 'denied' | 'no-mic' | 'unsupported' | 'other';

export class RecorderError extends Error {
  kind: RecorderProblem;
  constructor(kind: RecorderProblem) {
    super(kind);
    this.kind = kind;
  }
}

export interface Recording {
  /** Stops recording and resolves with the audio (or null if nothing was captured). */
  stop(): Promise<Blob | null>;
}

export function recordingSupported(): boolean {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

function pickMime(): string | undefined {
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return undefined;
}

export async function startRecording(): Promise<Recording> {
  if (!recordingSupported()) throw new RecorderError('unsupported');

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new RecorderError('denied');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new RecorderError('no-mic');
    throw new RecorderError('other');
  }

  const mime = pickMime();
  const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  recorder.start();

  const release = () => stream.getTracks().forEach((t) => t.stop());

  return {
    stop() {
      return new Promise<Blob | null>((resolve) => {
        if (recorder.state === 'inactive') {
          release();
          resolve(chunks.length > 0 ? new Blob(chunks, { type: recorder.mimeType }) : null);
          return;
        }
        recorder.onstop = () => {
          release();
          resolve(chunks.length > 0 ? new Blob(chunks, { type: recorder.mimeType }) : null);
        };
        recorder.stop();
      });
    },
  };
}
