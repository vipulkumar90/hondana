import type { Lang } from './types.ts';

export interface Entry {
  word: string;
  reading?: string;
  senses: { pos: string; meanings: string[] }[];
  source: { name: string; url: string };
}

const cache = new Map<string, Entry | null>();
const get = (url: string, init?: RequestInit) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
/** 404 means "no such word"; anything else that is not OK is a real failure. */
async function json<T>(res: Response): Promise<T | null> {
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Dictionary answered ${res.status}`);
  return (await res.json()) as T;
}

interface JotobaWord {
  reading: { kana: string; kanji?: string };
  senses: { glosses: string[]; pos: (string | Record<string, unknown>)[] }[];
}

/** Picks the entry that is the word itself, preferring the reading used in the book. */
export function pickJotoba(words: JotobaWord[], word: string, reading?: string) {
  const same = words.filter((w) => w.reading.kanji === word || w.reading.kana === word);
  // A single kana is a particle such as の, not a rare kanji that happens to be read の.
  if (/^\p{Script=Hiragana}$/u.test(word)) return same.find((w) => !w.reading.kanji);
  return same.find((w) => w.reading.kana === reading) ?? same[0];
}

async function jotoba(word: string, reading?: string): Promise<Entry | null> {
  const data = await json<{ words?: JotobaWord[] }>(
    await get('https://jotoba.de/api/search/words', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: word, language: 'English', no_english: false }),
    }),
  );
  const hit = pickJotoba(data?.words ?? [], word, reading);
  if (!hit) return null;
  return {
    word: hit.reading.kanji ?? hit.reading.kana,
    ...(hit.reading.kanji ? { reading: hit.reading.kana } : {}),
    senses: hit.senses.slice(0, 4).map((s) => ({
      pos: [...new Set(s.pos.map((p) => (typeof p === 'string' ? p : (Object.keys(p)[0] ?? ''))))]
        .join(', ')
        .toLowerCase(),
      meanings: [s.glosses.slice(0, 5).join('; ')],
    })),
    source: { name: 'Jotoba', url: `https://jotoba.de/search/0/${encodeURIComponent(word)}` },
  };
}

interface FreeDictionaryEntry {
  word: string;
  phonetic?: string;
  meanings: { partOfSpeech: string; definitions: { definition: string }[] }[];
}

async function freeDictionary(word: string): Promise<Entry | null> {
  const data = await json<FreeDictionaryEntry[]>(
    await get(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`),
  );
  const hit = data?.[0];
  if (!hit) return null;
  return {
    word: hit.word,
    ...(hit.phonetic ? { reading: hit.phonetic } : {}),
    senses: hit.meanings.slice(0, 3).map((m) => ({
      pos: m.partOfSpeech,
      meanings: m.definitions.slice(0, 2).map((d) => d.definition),
    })),
    source: { name: 'Free Dictionary API', url: 'https://dictionaryapi.dev/' },
  };
}

/** Wiktionary answers with HTML. Only its text is used, never its markup. */
const plain = (html: string) => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('style').forEach((s) => s.remove());
  return doc.body.textContent.trim();
};

async function wiktionary(word: string, lang: Lang): Promise<Entry | null> {
  const data = await json<
    Partial<Record<Lang, { partOfSpeech: string; definitions: { definition: string }[] }[]>>
  >(await get(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`));
  const senses = (data?.[lang] ?? [])
    .filter((s) => s.partOfSpeech !== 'Syllable')
    .slice(0, 3)
    .map((s) => ({
      pos: s.partOfSpeech.toLowerCase(),
      meanings: s.definitions
        .map((d) => plain(d.definition))
        .filter(Boolean)
        .slice(0, 2),
    }))
    .filter((s) => s.meanings.length);
  if (!senses.length) return null;
  return {
    word,
    senses,
    source: {
      name: 'Wiktionary, CC BY-SA',
      url: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`,
    },
  };
}

/** The forms to try, best first: "Vipul’s" also tries "vipul". */
export function forms(word: string, lang: Lang) {
  if (lang === 'ja') return [word.trim()];
  const w = word.trim().toLowerCase().replace(/’/g, "'");
  return w.endsWith("'s") ? [w, w.slice(0, -2)] : [w];
}

/** Returns null when no dictionary has the word. Throws when none could be reached. */
export async function lookUp(word: string, lang: Lang, reading?: string): Promise<Entry | null> {
  const id = `${lang}:${word}:${reading ?? ''}`;
  const known = cache.get(id);
  if (known !== undefined) return known;
  let failure: unknown;
  for (const form of forms(word, lang)) {
    const sources = [
      () => (lang === 'ja' ? jotoba(form, reading) : freeDictionary(form)),
      () => wiktionary(form, lang),
    ];
    for (const ask of sources) {
      try {
        const entry = await ask();
        if (entry) {
          cache.set(id, entry);
          return entry;
        }
      } catch (e) {
        failure = e;
      }
    }
  }
  if (failure) throw failure;
  cache.set(id, null);
  return null;
}
