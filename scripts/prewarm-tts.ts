/**
 * Pre-generates the natural narration for the built-in demo passages and saves it as static files
 * in public/audio, so the Book Room demo plays the natural voice even when the free quota runs out.
 *
 *   GEMINI_API_KEY=... node --experimental-strip-types --no-warnings scripts/prewarm-tts.ts
 *
 * The easy way is the "Pre-generate demo narration" workflow in GitHub Actions (see README): it runs
 * this with the repository secret GEMINI_API_KEY and commits the files.
 *
 * It uses the same code as the /api/tts function (api/tts.ts), the same passage finder and the same
 * request splitter as the app, so the files match exactly what the app asks for. The app looks them up
 * by a hash of the passage text, so if a passage ever changes it simply falls back to the live voice.
 *
 * Files are skipped if they already exist. Set FORCE=1 to make them again.
 * Never prints the key or the text.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { TtsError, MODEL, synthesize } from '../api/tts.ts';
import { FRANKENSTEIN_CHAPTERS } from '../src/demo/frankenstein.ts';
import { cleanBookText, findTopPassage } from '../src/lib/tension.ts';
import { DEFAULT_VOICE, parseManifest, planRequests, sha256Hex } from '../src/lib/ttsClient.ts';
import type { Manifest } from '../src/lib/ttsClient.ts';

declare const process: { env: Record<string, string | undefined>; exit(code: number): never };

const OUT_DIR = 'public/audio';
const MANIFEST = `${OUT_DIR}/manifest.json`;
const PAUSE_BETWEEN_REQUESTS_MS = Number(process.env.PAUSE_MS ?? 12_000);
const MAX_ATTEMPTS = 4;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withRetries(run: () => Promise<Uint8Array>): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (e) {
      const retryable = e instanceof TtsError && (e.code === 'rate-limited' || e.code === 'timeout' || e.code === 'upstream');
      if (!retryable || attempt >= MAX_ATTEMPTS) throw e;
      const asked = e instanceof TtsError && e.retryAfter ? Number(e.retryAfter) * 1000 : 0;
      const wait = Math.max(asked, 20_000 * attempt);
      console.log(`  ${e instanceof TtsError ? e.code : 'error'}, trying again in ${Math.round(wait / 1000)}s (attempt ${attempt + 1} of ${MAX_ATTEMPTS})`);
      await sleep(wait);
    }
  }
}

async function main(): Promise<void> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    console.error('GEMINI_API_KEY is not set. Add it as a repository secret (Settings, Secrets and variables, Actions) or export it.');
    process.exit(1);
  }
  const force = process.env.FORCE === '1';

  await mkdir(OUT_DIR, { recursive: true });
  let manifest: Manifest = { version: 1, model: MODEL, voice: DEFAULT_VOICE, items: {} };
  if (existsSync(MANIFEST) && !force) {
    const existing = parseManifest(JSON.parse(await readFile(MANIFEST, 'utf8')));
    if (existing && existing.voice === DEFAULT_VOICE && existing.model === MODEL) manifest = existing;
  }

  let made = 0;
  let failed = 0;
  for (const chapter of FRANKENSTEIN_CHAPTERS) {
    const passage = findTopPassage(cleanBookText(chapter.text));
    const parts = passage ? planRequests(passage.text) : null;
    if (!passage || !parts || parts.length === 0) {
      console.log(`${chapter.id}: no passage that fits in two requests, skipped`);
      failed += 1;
      continue;
    }
    const hash = await sha256Hex(passage.text);
    const names = parts.map((_, i) => `${chapter.id}-${i + 1}.wav`);
    if (!force && manifest.items[hash] && names.every((n) => existsSync(`${OUT_DIR}/${n}`))) {
      console.log(`${chapter.id}: already done`);
      continue;
    }

    try {
      for (let i = 0; i < parts.length; i += 1) {
        console.log(`${chapter.id}: making part ${i + 1} of ${parts.length}...`);
        const wav = await withRetries(() => synthesize(parts[i].text, DEFAULT_VOICE, key, undefined, 'scary'));
        await writeFile(`${OUT_DIR}/${names[i]}`, wav);
        console.log(`  saved ${names[i]} (${Math.round(wav.length / 1024)} KB)`);
        await sleep(PAUSE_BETWEEN_REQUESTS_MS);
      }
      manifest.items[hash] = names.map((n) => `/audio/${n}`);
      await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
      made += 1;
    } catch (e) {
      failed += 1;
      console.log(`${chapter.id}: failed (${e instanceof TtsError ? `${e.status} ${e.code}` : 'error'})`);
    }
  }

  console.log(`Done. ${made} new, ${failed} failed.`);
  if (made === 0 && failed > 0) process.exit(1);
}

await main();
