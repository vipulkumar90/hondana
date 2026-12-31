import { expect, test } from 'vitest';
import { codeKey, decrypt, encrypt, fromB64, toB64, unlock } from './crypto.ts';

test('only an invited code opens the library, however it is typed', async () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
  const wrap = async (code: string) =>
    toB64(await encrypt(await codeKey(code, fromB64(salt), 1000), key));
  const file = { salt, iterations: 1000, keys: [await wrap('AAAA-2222'), await wrap('BBBB-3333')] };
  expect(await unlock(' bbbb 3333', file)).toEqual(key);
  expect(await unlock('BBBB-3334', file)).toBeNull();
  expect(await unlock('', file)).toBeNull();
});

test('changed data is refused', async () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const box = await encrypt(key, new Uint8Array([1, 2, 3]));
  expect(await decrypt(key, box)).toEqual(new Uint8Array([1, 2, 3]));
  box[14]! ^= 1;
  await expect(decrypt(key, box)).rejects.toThrow();
});
