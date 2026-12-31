import { useEffect, useState, type FormEvent } from 'react';
import { openLibrary, takeInvite, type Library } from './library.ts';
import { savedPlace } from './place.ts';
import { Reader } from './Reader.tsx';
import { ui } from './text.ts';
import type { Book, Lang } from './types.ts';

const firstCode = takeInvite();
const other = (lang: Lang): Lang => (lang === 'en' ? 'ja' : 'en');

function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const change = () => {
      // An invite link pasted into an open tab only changes the hash.
      if (location.hash.startsWith('#invite=')) location.reload();
      else setHash(location.hash);
    };
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  const [, id, n] = hash.split('/');
  return { id, n: n ? Number(n) : undefined };
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('hondana-lang');
    if (saved === 'en' || saved === 'ja') return saved;
    return navigator.language.startsWith('ja') ? 'ja' : 'en';
  });
  const [library, setLibrary] = useState<Library | null>(null);
  const { id, n } = useRoute();
  const book = library?.books.find((b) => b.id === id);
  const chapter = book?.chapters.find((c) => c.n === n);

  useEffect(() => {
    localStorage.setItem('hondana-lang', lang);
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    document.title = book ? book.title[lang] : 'Hondana 本棚';
  }, [book, lang]);

  const t = ui[lang];
  return (
    <>
      <header className="bar">
        <a className="home" href="#/">
          {t.shelf}
        </a>
        {book && chapter && (
          <a className="crumb" href={`#/${book.id}`}>
            {book.title[lang]}
          </a>
        )}
        <div className="tools">
          <fieldset className="langs">
            <legend className="sr">{t.language}</legend>
            {(['en', 'ja'] as const).map((l) => (
              <label key={l} lang={l}>
                <input type="radio" name="lang" checked={lang === l} onChange={() => setLang(l)} />
                <span>{l === 'en' ? 'English' : '日本語'}</span>
              </label>
            ))}
          </fieldset>
          <ThemeButton lang={lang} />
        </div>
      </header>
      {!library ? (
        <Lock lang={lang} onOpen={setLibrary} />
      ) : book && chapter ? (
        <Reader
          key={`${book.id}/${chapter.n}/${lang}`}
          library={library}
          book={book}
          chapter={chapter}
          lang={lang}
          onOtherLang={() => setLang(other(lang))}
        />
      ) : book ? (
        <BookPage library={library} book={book} lang={lang} />
      ) : (
        <Shelf library={library} lang={lang} />
      )}
    </>
  );
}

function ThemeButton({ lang }: { lang: Lang }) {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="icon"
      aria-label={next === 'light' ? ui[lang].toLight : ui[lang].toDark}
      onClick={() => {
        document.documentElement.dataset.theme = next;
        localStorage.setItem('hondana-theme', next);
        setTheme(next);
      }}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        {theme === 'dark' ? (
          <path
            d="M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.7 1.7M17.3 17.3 19 19M19 5l-1.7 1.7M6.7 17.3 5 19"
            {...line}
          />
        ) : (
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" {...line} />
        )}
      </svg>
    </button>
  );
}
const line = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
} as const;

function Lock({ lang, onOpen }: { lang: Lang; onOpen: (l: Library) => void }) {
  const t = ui[lang];
  const [code, setCode] = useState(firstCode ?? '');
  const [state, setState] = useState<'idle' | 'busy' | 'wrong' | 'offline'>(
    firstCode ? 'busy' : 'idle',
  );

  const attempt = (value: string) =>
    openLibrary(value).then(
      (library) => (library ? onOpen(library) : setState('wrong')),
      () => setState('offline'),
    );
  useEffect(() => {
    if (firstCode) void attempt(firstCode);
    // Runs once, for the invite link or the code saved on this device.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    setState('busy');
    void attempt(code);
  }

  if (state === 'busy')
    return (
      <main className="lock">
        <p role="status">{t.opening}</p>
      </main>
    );
  return (
    <main className="lock">
      <h1>{t.lockTitle}</h1>
      <form onSubmit={submit}>
        <label htmlFor="code">{t.lockHelp}</label>
        <div className="row">
          <input
            id="code"
            aria-label={t.code}
            aria-describedby="code-error"
            aria-invalid={state === 'wrong'}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
          />
          <button type="submit" className="primary">
            {state === 'offline' ? t.retry : t.open}
          </button>
        </div>
        <p id="code-error" className="error" role="alert">
          {state === 'wrong' && t.wrongCode}
          {state === 'offline' && t.offline}
        </p>
      </form>
    </main>
  );
}

function Cover({ library, book, lang }: { library: Library; book: Book; lang: Lang }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let live = true;
    library.image(book.cover).then(
      (url) => live && setSrc(url),
      () => {}, // The titles below still name the book.
    );
    return () => {
      live = false;
    };
  }, [library, book.cover]);
  return (
    <div className={`cover ${src ? 'ready' : ''}`}>
      {src && <img src={src} alt={book.coverAlt[lang]} width="960" height="1440" />}
      <div className="titles">
        <span lang={lang} className={`big ${lang}`}>
          {book.title[lang]}
        </span>
        <span lang={other(lang)} className={`small ${other(lang)}`}>
          {book.title[other(lang)]}
        </span>
      </div>
    </div>
  );
}

function ReadLink({ book, lang }: { book: Book; lang: Lang }) {
  const place = savedPlace(book.id);
  const at = book.chapters.find((c) => c.n === place?.n);
  const first = book.chapters[0];
  if (!first) return null;
  return (
    <a className="primary" href={`#/${book.id}/${(at ?? first).n}`}>
      {at ? ui[lang].resume(at.n) : ui[lang].start}
    </a>
  );
}

function Shelf({ library, lang }: { library: Library; lang: Lang }) {
  const t = ui[lang];
  return (
    <main className="shelf">
      <h1 className="sr">{t.shelf}</h1>
      <ul>
        {library.books.map((book) => (
          <li key={book.id}>
            <a href={`#/${book.id}`} className="lift">
              <Cover library={library} book={book} lang={lang} />
            </a>
            <div className="about">
              <p className="blurb">{book.blurb[lang]}</p>
              <p className="quiet">{t.progress(book.chapters.length, book.planned)}</p>
              <ReadLink book={book} lang={lang} />
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

function BookPage({ library, book, lang }: { library: Library; book: Book; lang: Lang }) {
  const t = ui[lang];
  return (
    <main className="book">
      <Cover library={library} book={book} lang={lang} />
      <div>
        <h1>{book.title[lang]}</h1>
        <p className="blurb">{book.blurb[lang]}</p>
        <ReadLink book={book} lang={lang} />
        <h2>{t.chapters}</h2>
        <ol className="toc">
          {book.chapters.map((c) => {
            const shown: Lang = c.title[lang] ? lang : other(lang);
            return (
              <li key={c.n}>
                <a href={`#/${book.id}/${c.n}`} lang={shown}>
                  {c.title[shown]}
                </a>
              </li>
            );
          })}
        </ol>
        <p className="quiet">{t.progress(book.chapters.length, book.planned)}</p>
      </div>
    </main>
  );
}
