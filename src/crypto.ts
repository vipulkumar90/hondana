// Shared by the browser and scripts/library.ts. File format: 12-byte IV followed by AES-GCM ciphertext.
export type Bytes = Uint8Array<ArrayBuffer>;
export interface KeyFile {
  salt: string;
  iterations: number;
  /** The library key, wrapped once per invite code. */
  keys: string[];
}

export const ITERATIONS = 210_000;
export const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
export const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const importAes = (raw: Bytes) =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function encrypt(raw: Bytes, data: Bytes): Promise<Bytes> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importAes(raw), data);
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv);
  out.set(new Uint8Array(ct), 12);
  return out;
}

/** Throws if the key is wrong or the data was changed. */
export async function decrypt(raw: Bytes, data: Bytes): Promise<Bytes> {
  const iv = data.subarray(0, 12);
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await importAes(raw), data.subarray(12)),
  );
}

/** Codes are read aloud and typed on phones, so case, spaces and dashes do not matter. */
export const cleanCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function codeKey(code: string, salt: Bytes, iterations: number): Promise<Bytes> {
  const base = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(cleanCode(code)),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      base,
      256,
    ),
  );
}

/** Returns the library key, or null if the code is not on the list. */
export async function unlock(code: string, file: KeyFile): Promise<Bytes | null> {
  const key = await codeKey(code, fromB64(file.salt), file.iterations);
  for (const wrapped of file.keys) {
    try {
      return await decrypt(key, fromB64(wrapped));
    } catch {
      // Not this invite; try the next one.
    }
  }
  return null;
}
