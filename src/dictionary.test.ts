import { expect, test } from 'vitest';
import { forms, pickJotoba } from './dictionary.ts';

const entry = (kana: string, kanji?: string) => ({
  reading: { kana, ...(kanji ? { kanji } : {}) },
  senses: [],
});

test('prefers the reading used in the book, and never a different word', () => {
  const words = [entry('じょうず', '上手'), entry('かみて', '上手'), entry('うわて', '上手な')];
  expect(pickJotoba(words, '上手', 'かみて')?.reading.kana).toBe('かみて');
  expect(pickJotoba(words, '上手')?.reading.kana).toBe('じょうず');
  expect(pickJotoba(words, '下手')).toBeUndefined();
  expect(pickJotoba([entry('の', '幅')], 'の')).toBeUndefined();
  expect(pickJotoba([entry('これ', '此れ'), entry('これ')], 'これ')?.reading.kanji).toBe('此れ');
});

test('English forms ignore capitals, curly quotes and possessives', () => {
  expect(forms('Cat’s', 'en')).toEqual(["cat's", 'cat']);
  expect(forms('Don’t', 'en')).toEqual(["don't"]);
});
