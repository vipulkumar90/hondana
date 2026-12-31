import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { lookUp, type Entry } from './dictionary.ts';
import type { Library } from './library.ts';
import { goToPlace, readPlace, savedPlace, savePlace, type Place } from './place.ts';
import { ui } from './text.ts';
import type { Block, Book, Chapter, ChapterRef, Lang, Word } from './types.ts';

interface Picked {
  word: string;
  reading?: string | undefined;
  /** Distance from the top of the page column, so wide screens can show the note beside the word. */
  top: number;
}
interface Props {
  library: Library;
  book: Book;
  chapter: ChapterRef;
  lang: Lang;
  onOtherLang: () => void;
}

/** Mounted afresh for each chapter and language; the saved place carries over. */
export function Reader({ library, book, chapter, lang, onOtherLang }: Props) {
  const t = ui[lang];
  const file = chapter.file[lang];
  const [shown, setShown] = useState<Chapter | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<Picked | null>(null);
  const column = useRef<HTMLDivElement>(null);
  const article = useRef<HTMLElement>(null);
  const marked = useRef<HTMLElement | null>(null);
  const [start] = useState<Place>(() => {
    const saved = savedPlace(book.id);
    return saved?.n === chapter.n ? saved : { n: chapter.n, scene: 0, part: 0 };
  });
  /** Where our own scrolling left the page. Until the reader moves, the saved place must not drift. */
  const parked = useRef<number | null>(null);

  const mark = useCallback((el: HTMLElement | null) => {
    marked.current?.classList.remove('on');
    el?.classList.add('on');
    marked.current = el;
  }, []);
  const close = useCallback(() => {
    marked.current?.focus({ preventScroll: true });
    mark(null);
    setPicked(null);
  }, [mark]);

  useEffect(() => {
    if (!file) return;
    let live = true;
    library.json<Chapter>(file).then(
      (loaded) => live && setShown(loaded),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [library, file, attempt]);

  useLayoutEffect(() => {
    if (!shown || !article.current) return;
    const el = article.current;
    const go = () => {
      goToPlace(el, start);
      parked.current = Math.round(window.scrollY);
    };
    go();
    // Late web fonts change line breaks, so land again unless the reader has already moved.
    let live = true;
    void document.fonts.ready.then(() => {
      if (live && parked.current === Math.round(window.scrollY)) go();
    });
    const onScroll = () => {
      if (Math.abs((parked.current ?? -9) - window.scrollY) < 2) return;
      parked.current = null;
      savePlace(book.id, readPlace(el, chapter.n));
    };
    savePlace(book.id, start);
    addEventListener('scrollend', onScroll);
    return () => {
      live = false;
      removeEventListener('scrollend', onScroll);
    };
  }, [shown, start, book.id, chapter.n]);

  const pick = useCallback(
    (el: HTMLElement) => {
      if (marked.current === el) return close();
      mark(el);
      const box = el.getBoundingClientRect();
      const top = box.top - (column.current?.getBoundingClientRect().top ?? 0);
      setPicked({ word: el.dataset.w ?? '', reading: el.dataset.r, top });
      // On phones the note covers the bottom of the screen; keep the word above it.
      const limit = window.innerHeight * 0.5;
      if (!matchMedia('(min-width: 1100px)').matches && box.bottom > limit)
        window.scrollBy({ top: box.bottom - limit + 24 });
    },
    [mark, close],
  );

  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && picked && close();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [picked, close]);

  const at = book.chapters.indexOf(chapter);
  const previous = book.chapters[at - 1];
  const next = book.chapters[at + 1];

  if (!file)
    return (
      <main className="message">
        <p>{t.missing}</p>
        <button type="button" className="primary" onClick={onOtherLang}>
          {t.readOther}
        </button>
      </main>
    );
  if (failed)
    return (
      <main className="message">
        <p role="alert">{t.offline}</p>
        <button
          type="button"
          className="primary"
          onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        >
          {t.retry}
        </button>
      </main>
    );
  if (!shown)
    return (
      <main className="message">
        <p role="status">{t.loading}</p>
      </main>
    );
  return (
    <main className="reader">
      <div className="column" ref={column}>
        <h1 lang={lang}>{shown.title.replace(/^\d+\.\s*/, '')}</h1>
        <p className="quiet hint">{t.hint}</p>
        <Article ref={article} lang={lang} blocks={shown.blocks} pick={pick} away={close} />
        <nav className="turn" aria-label={t.chapters}>
          {next ? (
            <a className="primary" href={`#/${book.id}/${next.n}`}>
              {t.next}
            </a>
          ) : (
            <p className="quiet">{t.end}</p>
          )}
          {previous && <a href={`#/${book.id}/${previous.n}`}>{t.previous}</a>}
        </nav>
        {picked && (
          <Note key={picked.word + picked.top} picked={picked} lang={lang} close={close} />
        )}
      </div>
    </main>
  );
}

const text = (w: Word) => w.f.map((p) => p[0]).join('');

/** Memoised: a chapter is thousands of words, and opening a note must not draw them again. */
const Article = memo(function Article({
  ref,
  lang,
  blocks,
  pick,
  away,
}: {
  ref: React.Ref<HTMLElement>;
  lang: Lang;
  blocks: Block[];
  pick: (el: HTMLElement) => void;
  away: () => void;
}) {
  const wordAt = (e: MouseEvent | KeyboardEvent) =>
    (e.target as HTMLElement).closest<HTMLElement>('.w');

  function onClick(e: MouseEvent) {
    // Dragging to select text is not a tap on a word.
    if (!getSelection()?.isCollapsed) return;
    const el = wordAt(e);
    if (el) pick(el);
    else away();
  }
  /** One Tab stop for the whole text; arrow keys walk through its words. */
  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    const el = wordAt(e);
    if (!el) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(el);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const words = [...e.currentTarget.querySelectorAll<HTMLElement>('.w')];
      const to = words[words.indexOf(el) + (e.key === 'ArrowRight' ? 1 : -1)];
      if (!to) return;
      el.tabIndex = -1;
      to.tabIndex = 0;
      to.focus();
    }
  }

  const firstWord = blocks.flatMap((b) => ('t' in b ? b.t : [])).find((t) => typeof t !== 'string');
  return (
    <article ref={ref} lang={lang} onClick={onClick} onKeyDown={onKeyDown}>
      {blocks.map((block, i) => {
        if ('hr' in block) return <hr key={i} />;
        const scene = blocks.slice(0, i).filter((b) => 'hr' in b).length;
        return (
          <p key={i} data-s={scene} className={block.q && 'letter'}>
            {block.t.map((token, j) => {
              if (typeof token === 'string') return token;
              return (
                <span
                  key={j}
                  className={token.i ? 'w it' : 'w'}
                  data-w={token.b ?? text(token)}
                  data-r={token.r}
                  tabIndex={token === firstWord ? 0 : -1}
                >
                  {token.f.map(([base, ruby], k) =>
                    ruby ? (
                      <ruby key={k}>
                        {base}
                        <rt>{ruby}</rt>
                      </ruby>
                    ) : (
                      base
                    ),
                  )}
                </span>
              );
            })}
          </p>
        );
      })}
    </article>
  );
});

function Note({ picked, lang, close }: { picked: Picked; lang: Lang; close: () => void }) {
  const t = ui[lang];
  const [query, setQuery] = useState({ word: picked.word, reading: picked.reading });
  const [typed, setTyped] = useState(picked.word);
  const [result, setResult] = useState<Entry | null | 'busy' | 'failed'>('busy');
  useEffect(() => {
    let live = true;
    lookUp(query.word, lang, query.reading).then(
      (entry) => live && setResult(entry),
      () => live && setResult('failed'),
    );
    return () => {
      live = false;
    };
  }, [query, lang]);

  function search(word: string) {
    setResult('busy');
    setQuery({ word, reading: undefined });
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (typed.trim()) search(typed.trim());
  }

  return (
    <aside className="note" style={{ '--top': `${picked.top}px` } as React.CSSProperties}>
      <form onSubmit={submit}>
        <input
          type="search"
          aria-label={t.lookUp}
          lang={lang}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          enterKeyHint="search"
        />
        <button type="button" className="icon" aria-label={t.close} onClick={close}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
      </form>
      <div aria-live="polite">
        {result === 'busy' && <p className="quiet">{t.loading}</p>}
        {result === null && <p>{t.noEntry(query.word)}</p>}
        {result === 'failed' && (
          <>
            <p>{t.lookupFailed}</p>
            <button type="button" className="primary" onClick={() => search(query.word)}>
              {t.retry}
            </button>
          </>
        )}
        {result && typeof result === 'object' && (
          <>
            <p className="head" lang={lang}>
              <strong>{result.word}</strong> {result.reading && <span>{result.reading}</span>}
            </p>
            <ol lang="en">
              {result.senses.map((s, i) => (
                <li key={i}>
                  <em>{s.pos}</em>
                  {s.meanings.map((m, j) => (
                    <p key={j}>{m}</p>
                  ))}
                </li>
              ))}
            </ol>
            <p className="quiet">
              {t.source}:{' '}
              <a href={result.source.url} target="_blank" rel="noreferrer">
                {result.source.name}
              </a>
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
