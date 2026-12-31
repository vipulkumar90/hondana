import { decrypt, unlock, type Bytes, type KeyFile } from './crypto.ts';
import type { Book } from './types.ts';

const CODE = 'hondana-code';

/** An invite link carries its code after the #, which browsers never send to a server. */
export function takeInvite(): string | null {
  const m = /^#invite=(.+)$/.exec(location.hash);
  if (m?.[1]) {
    history.replaceState(null, '', location.pathname);
    return decodeURIComponent(m[1]);
  }
  return localStorage.getItem(CODE);
}

async function load(file: string): Promise<Bytes> {
  // "no-cache" asks the server if the file changed, so new chapters show up at once.
  const res = await fetch(`./data/${file}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export interface Library {
  books: Book[];
  json: <T>(file: string) => Promise<T>;
  image: (file: string) => Promise<string>;
}

/** Returns null for a code that is not on the list. Throws when the files cannot be loaded. */
export async function openLibrary(code: string): Promise<Library | null> {
  const keys = JSON.parse(new TextDecoder().decode(await load('keys.json'))) as KeyFile;
  const key = await unlock(code, keys);
  if (!key) {
    localStorage.removeItem(CODE);
    return null;
  }
  localStorage.setItem(CODE, code);
  const cache = new Map<string, Promise<unknown>>();
  function once<T>(file: string, make: (b: Bytes) => Promise<T>): Promise<T> {
    let p = cache.get(file) as Promise<T> | undefined;
    if (!p) {
      p = load(file)
        .then((b) => decrypt(key!, b))
        .then(make);
      p.catch(() => cache.delete(file));
      cache.set(file, p);
    }
    return p;
  }
  const json = <T>(file: string) =>
    once(
      file,
      (b) =>
        new Response(
          new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip')),
        ).json() as Promise<T>,
    );
  const image = (file: string) =>
    once(file, async (b) => URL.createObjectURL(new Blob([b], { type: 'image/webp' })));
  return { books: await json<Book[]>('library.bin'), json, image };
}
