import { beforeAll, expect, test } from 'vitest';
import type { Tokenizer } from 'kuromoji';
import type { Chapter, Lang, Word } from '../src/types.ts';
import { loadTokenizer, parseChapter } from './parse.ts';

let tokenizer: Tokenizer;
beforeAll(async () => {
  tokenizer = await loadTokenizer();
}, 30_000);

const parse = (body: string, lang: Lang) => parseChapter(`# T\n\n${body}`, lang, tokenizer);
const words = (c: Chapter) =>
  c.blocks.flatMap((b) => ('t' in b ? b.t.filter((t): t is Word => typeof t !== 'string') : []));
const text = (c: Chapter) =>
  c.blocks
    .flatMap((b) => ('t' in b ? b.t : []))
    .map((t) => (typeof t === 'string' ? t : t.f.map((p) => p[0]).join('')))
    .join('');
const find = (c: Chapter, s: string) => words(c).find((w) => w.f.map((p) => p[0]).join('') === s);

test('English: curly quotes, italics, contractions, scene breaks', () => {
  const c = parse(`"I *don't* know..."\n\n---\n\nOK.`, 'en');
  expect(text(c)).toBe('“I don’t know…”OK.');
  expect(find(c, 'don’t')?.i).toBe(true);
  expect(c.blocks[1]).toEqual({ hr: true });
});

test('Japanese: furigana only after kanji, with a manual start mark', () => {
  const c = parse('山田｜花子《はなこ》は承認《しょうにん》した。\n\n《4件を消しました》', 'ja');
  expect(text(c)).toBe('山田花子は承認した。《4件を消しました》');
  const ruby = words(c).flatMap((w) => w.f.filter((p) => p[1]));
  expect(ruby).toEqual([
    ['花子', 'はなこ'],
    ['承認', 'しょうにん'],
  ]);
});

test('Japanese: bent words point to their dictionary form', () => {
  const c = parse('手を上げました。寂《さび》しくて泣いた。会議室は静かだ。', 'ja');
  expect(find(c, '上げました')?.b).toBe('上げる');
  expect(find(c, '寂しくて')?.b).toBe('寂しい');
  expect(find(c, '泣いた')?.b).toBe('泣く');
  expect(find(c, '会議室')).toBeTruthy();
});

test('letters and kept line breaks', () => {
  const c = parse('> Is it\n> urgent?\n\nLog  \nNew    Other', 'en');
  expect(c.blocks.map((b) => 'q' in b)).toEqual([true, false]);
  expect(text(c)).toBe('Is it urgent?Log\nNew    Other');
  expect(text(parse('記録  \n区分　解決', 'ja'))).toBe('記録\n区分　解決');
});

test('a chapter without a title is refused', () => {
  expect(() => parseChapter('No title', 'en', tokenizer)).toThrow();
});
