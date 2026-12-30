import { useMemo, useState } from 'react';
import { NO_TITLE, describeRanges, parsePageRange, textForPages } from '../lib/chapters.ts';
import type { Chapter } from '../lib/chapters.ts';
import { canDownloadAll, chapterFileName, chapterFileText, saveAllChapters, saveTextFile, textFileName } from '../lib/download.ts';
import { pageLabel, wordCount } from '../lib/loadedBook.ts';
import type { LoadedBook } from '../lib/loadedBook.ts';

/** What the reader picked, ready to score. */
export interface Pick {
  /** Where the text came from, for the FROM row. */
  source: string;
  text: string;
  /** True when the picked chapter has no heading, so the screen shows CHECK ORIGINAL. */
  checkTitle: boolean;
}

interface Props {
  book: LoadedBook;
  onPick: (pick: Pick) => void;
  onRemove: () => void;
}

type Choice = { kind: 'chapter'; index: number } | { kind: 'whole' } | { kind: 'pages' };

export function ChapterPicker({ book, onPick, onRemove }: Props) {
  const found = book.chapters.length > 0;
  const [manual, setManual] = useState(false);
  const [choice, setChoice] = useState<Choice>(found ? { kind: 'chapter', index: 1 } : { kind: 'whole' });
  const [rangeText, setRangeText] = useState('');
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState('');

  const showChapters = found && !manual;
  const wholeText = useMemo(() => book.pages.map((p) => p.trim()).filter(Boolean).join('\n\n'), [book.pages]);
  const range = useMemo(() => (choice.kind === 'pages' ? parsePageRange(rangeText, book.pageCount) : null), [choice, rangeText, book.pageCount]);

  /** The text for the current choice, or an explanation of why there is none. */
  const resolve = (): { pick: Pick; file: { name: string; text: string } } | { problem: string } => {
    if (choice.kind === 'chapter') {
      const c = book.chapters.find((x) => x.index === choice.index);
      if (!c) return { problem: 'Pick a chapter from the list.' };
      return {
        pick: { source: c.heading ? `${book.name}, ${c.heading}` : book.name, text: c.text, checkTitle: c.heading === null },
        file: { name: chapterFileName(book.name, c), text: chapterFileText(c) },
      };
    }
    if (choice.kind === 'whole') {
      return {
        pick: { source: `${book.name}, whole text`, text: wholeText, checkTitle: false },
        file: { name: textFileName(book.name, 'whole text'), text: `${wholeText}\n` },
      };
    }
    if (!range || !range.ok) return { problem: range && !range.ok ? range.message : 'Type the pages you want, for example 5-12.' };
    const text = textForPages(book.pages, range.ranges);
    if (text.trim() === '') return { problem: 'Those pages have no text. Try other pages.' };
    const label = describeRanges(range.ranges);
    return {
      pick: { source: `${book.name}, ${label}`, text, checkTitle: false },
      file: { name: textFileName(book.name, label), text: `${text}\n` },
    };
  };

  const use = () => {
    const r = resolve();
    if ('problem' in r) {
      setMessage(r.problem);
      return;
    }
    setMessage('');
    onPick(r.pick);
  };

  const download = () => {
    const r = resolve();
    if ('problem' in r) {
      setMessage(r.problem);
      return;
    }
    setMessage('');
    saveTextFile(r.file.name, r.file.text);
    setSaved(`Saved ${r.file.name}`);
  };

  const downloadAll = async () => {
    const n = await saveAllChapters(book.name, book.chapters);
    setSaved(n > 0 ? `Saved ${n} files. If some are missing, allow multiple downloads in your browser and try again.` : '');
  };

  const sel = (c: Chapter) => choice.kind === 'chapter' && choice.index === c.index;

  return (
    <div className="book-open">
      <div className="book-name">
        <div>
          <b className="book-title">{book.name}</b>
          <div className="hint">
            {book.pageCount} page{book.pageCount === 1 ? '' : 's'}, {found ? `${book.chapters.length} chapters found` : 'no chapters found'}. Kept in this tab only.
          </div>
        </div>
        <button type="button" className="btn" onClick={onRemove}>
          Remove book
        </button>
      </div>

      {showChapters ? (
        <>
          <h2 className="subhead">Chapters</h2>
          <ul className="chapters" aria-label="Chapters">
            {book.chapters.map((c) => (
              <li key={c.index}>
                <button
                  type="button"
                  className={`chapter${sel(c) ? ' is-current' : ''}`}
                  aria-pressed={sel(c)}
                  onClick={() => {
                    setChoice({ kind: 'chapter', index: c.index });
                    setMessage('');
                  }}
                >
                  <span className="chapter-num mono">{c.index}</span>
                  <span className="chapter-main">
                    <span className="chapter-title">{c.heading ?? <span className="pill">{NO_TITLE}</span>}</span>
                    <span className="hint">
                      {[pageLabel(c), `${wordCount(c.text).toLocaleString('en')} words`].filter(Boolean).join(', ')}
                      {c.confidence === 'low' && <span className="pill pill-warn">CHECK</span>}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="hint">Headings are found by simple rules and can be wrong. CHECK means the numbering looked odd. Check the original.</p>
          <button type="button" className="link" onClick={() => { setManual(true); setChoice({ kind: 'whole' }); setMessage(''); }}>
            Chapters look wrong? Use the whole text or pages instead
          </button>
        </>
      ) : (
        <>
          <h2 className="subhead">{found ? 'Whole text or pages' : 'No chapters found'}</h2>
          {!found && <p>I could not find chapter headings in this PDF. Use the whole text, or type the pages you want.</p>}
          <div className="kinds" role="group" aria-label="What to read">
            <button type="button" className={`chip${choice.kind === 'whole' ? ' is-current' : ''}`} aria-pressed={choice.kind === 'whole'} onClick={() => setChoice({ kind: 'whole' })}>
              Whole text
            </button>
            <button type="button" className={`chip${choice.kind === 'pages' ? ' is-current' : ''}`} aria-pressed={choice.kind === 'pages'} onClick={() => setChoice({ kind: 'pages' })}>
              Pages
            </button>
          </div>
          {choice.kind === 'pages' && (
            <div className="field">
              <label className="label" htmlFor="pages">Pages (1 to {book.pageCount})</label>
              <input
                id="pages"
                className="input"
                inputMode="text"
                autoComplete="off"
                placeholder="For example 5-12"
                value={rangeText}
                onChange={(e) => {
                  setRangeText(e.target.value);
                  setMessage('');
                }}
              />
              {rangeText.trim() !== '' && range && !range.ok && <p className="hint">{range.message}</p>}
            </div>
          )}
          {found && (
            <button type="button" className="link" onClick={() => { setManual(false); setChoice({ kind: 'chapter', index: 1 }); setMessage(''); }}>
              Back to the chapter list
            </button>
          )}
        </>
      )}

      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={use}>
          Find the tense passage
        </button>
        <button type="button" className="btn" onClick={download}>
          {choice.kind === 'chapter' ? 'Download chapter' : 'Download this text'}
        </button>
        {showChapters && canDownloadAll(book.chapters) && (
          <button type="button" className="btn" onClick={() => void downloadAll()}>
            Download all chapters
          </button>
        )}
      </div>
      {showChapters && canDownloadAll(book.chapters) && (
        <p className="hint">Download all saves {book.chapters.length} text files, one after another. Your browser may ask to allow multiple downloads.</p>
      )}
      <p className="hint">Files are made in this browser. Nothing is sent anywhere.</p>
      {message && (
        <p className="status status-warn" role="status">
          {message}
        </p>
      )}
      {saved && (
        <p className="hint" role="status">
          {saved}
        </p>
      )}
    </div>
  );
}
