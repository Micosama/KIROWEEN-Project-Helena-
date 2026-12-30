import { useState } from 'react';
import { FRANKENSTEIN_CHAPTERS, FRANKENSTEIN_SOURCE } from '../demo/frankenstein.ts';
import type { LoadedBook } from '../lib/loadedBook.ts';
import { cleanBookText, findTopPassage } from '../lib/tension.ts';
import type { Passage } from '../lib/tension.ts';
import { ChapterPicker } from './ChapterPicker.tsx';
import type { Pick } from './ChapterPicker.tsx';
import { PdfPicker } from './PdfPicker.tsx';
import { PageFrame } from './Shell.tsx';

export interface BookResult {
  /** Where the text came from, for display. */
  source: string;
  passage: Passage;
  /** True for the built-in public-domain chapters, false for text the user pasted or opened from a PDF. */
  bundled: boolean;
  /** True when the chapter has no heading found in the book, so the screen shows CHECK ORIGINAL. */
  checkTitle?: boolean;
}

/** Chapter 5, the cached demo passage. */
const QUICK_DEMO = FRANKENSTEIN_CHAPTERS[1];
const MIN_PASTE_CHARS = 200;

interface Props {
  onResult: (result: BookResult) => void;
  /** The PDF the user opened, kept in memory by App. */
  loaded: LoadedBook | null;
  onLoaded: (book: LoadedBook) => void;
  onRemove: () => void;
}

export function BookRoomPage({ onResult, loaded, onLoaded, onRemove }: Props) {
  const [chapterId, setChapterId] = useState(FRANKENSTEIN_CHAPTERS[1].id);
  const [pasted, setPasted] = useState('');
  const [problem, setProblem] = useState('');

  const fromChapter = (id: string) => {
    const chapter = FRANKENSTEIN_CHAPTERS.find((c) => c.id === id) ?? QUICK_DEMO;
    const passage = findTopPassage(cleanBookText(chapter.text));
    if (!passage) {
      setProblem('I could not find a passage in that chapter. Try another one.');
      return;
    }
    setProblem('');
    onResult({ source: `${chapter.title}, ${FRANKENSTEIN_SOURCE.author}`, passage, bundled: true });
  };

  const fromPaste = () => {
    const passage = findTopPassage(cleanBookText(pasted));
    if (!passage) {
      setProblem('That is too short for me to find a scene in. Paste a whole chapter, or pick one above.');
      return;
    }
    setProblem('');
    onResult({ source: 'Your pasted text', passage, bundled: false });
  };

  const fromPick = (pick: Pick) => {
    const passage = findTopPassage(cleanBookText(pick.text));
    if (!passage) {
      setProblem('That is too short for me to find a scene in. Pick a longer chapter or more pages.');
      return;
    }
    setProblem('');
    onResult({ source: pick.source, passage, bundled: false, checkTitle: pick.checkTitle });
  };

  const pasteHelp = pasted.trim().length < MIN_PASTE_CHARS ? `Paste at least ${MIN_PASTE_CHARS} characters to enable.` : '';

  return (
    <PageFrame num={300} title="Book room">
      <p>
        Pick a chapter or paste one. I find the tensest scene with simple rules, show it as a page, and read it aloud.
      </p>

      <h2 className="subhead">Demo: {FRANKENSTEIN_SOURCE.title}</h2>
      <p className="hint">By {FRANKENSTEIN_SOURCE.author}. {FRANKENSTEIN_SOURCE.note}</p>
      <div className="kinds" role="group" aria-label="Chapter">
        {FRANKENSTEIN_CHAPTERS.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`chip${c.id === chapterId ? ' is-current' : ''}`}
            aria-pressed={c.id === chapterId}
            onClick={() => setChapterId(c.id)}
          >
            {c.title.replace('Frankenstein, ', '')}
          </button>
        ))}
      </div>
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={() => fromChapter(chapterId)}>
          Find the tense passage
        </button>
        <button type="button" className="btn" onClick={() => fromChapter(QUICK_DEMO.id)}>
          Quick demo
        </button>
      </div>

      <h2 className="subhead">Or open a PDF</h2>
      {loaded ? (
        <ChapterPicker book={loaded} onPick={fromPick} onRemove={onRemove} />
      ) : (
        <PdfPicker onLoaded={onLoaded} />
      )}

      <h2 className="subhead">Or paste a chapter</h2>
      <label className="label" htmlFor="paste">Public-domain texts only</label>
      <textarea
        id="paste"
        className="share"
        rows={6}
        value={pasted}
        onChange={(e) => setPasted(e.target.value)}
        placeholder="Paste a chapter here, for example from gutenberg.org."
      />
      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={pasteHelp !== ''}
          aria-describedby="paste-help"
          onClick={fromPaste}
        >
          Find the tense passage in my text
        </button>
        {pasted.length > 0 && (
          <button type="button" className="btn" onClick={() => setPasted('')}>
            Clear
          </button>
        )}
      </div>
      <p id="paste-help" className="hint">{pasteHelp}</p>
      {problem && (
        <p className="status status-warn" role="status">
          {problem}
        </p>
      )}

      <p className="privacy">
        Helena cannot check copyright, so please use only books that are in the public domain, or your own.
        PDFs and pasted text are read inside this browser. They are never uploaded and never saved: a PDF stays in memory until you remove it or close the tab.
        Reading aloud uses your browser's own voice unless you switch the natural voice on, which sends only the passage being read to Google.
      </p>
    </PageFrame>
  );
}
