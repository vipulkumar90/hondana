// Turns a chapter's Markdown into blocks of tappable words.
// Supported: "# Title", "---" scene breaks, *italics*, "> " for letters, two spaces at a line end to keep the break,
// and furigana as 漢字《かんじ》 or ｜漢字《かんじ》.
import { fileURLToPath } from 'node:url';
import kuromoji, { type Morpheme, type Tokenizer } from 'kuromoji';
import type { Block, Chapter, Lang, Token, Word } from '../src/types.ts';

export const loadTokenizer = () =>
  new Promise<Tokenizer>((resolve, reject) =>
    kuromoji
      .builder({
        dicPath: fileURLToPath(new URL('../node_modules/kuromoji/dict', import.meta.url)),
      })
      .build((error, tokenizer) => (error ? reject(error) : resolve(tokenizer))),
  );

const curly = (s: string) =>
  s
    .replace(/\.\.\./g, '…')
    .replace(/(^|[\s([*—])"/g, '$1“')
    .replace(/"/g, '”')
    .replace(/(^|[\s([*—“])'/g, '$1‘')
    .replace(/'/g, '’');

function english(text: string): Token[] {
  return curly(text)
    .split('*')
    .flatMap((part, i) =>
      part
        .split(/(\p{L}+(?:’\p{L}+)*)/u)
        .map((s, j): Token => (j % 2 ? { f: [[s]], ...(i % 2 ? { i: true as const } : {}) } : s))
        .filter((t) => t !== ''),
    );
}

const RUBY =
  /(?:｜([^《｜]+)|([\p{Script=Han}々]+))《([\p{Script=Hiragana}\p{Script=Katakana}ー]+)》/gu;
const hasKanji = (s: string) => /\p{Script=Han}/u.test(s);
const hiragana = (s: string) =>
  s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** True when this piece only makes sense as the end of the word before it: 食べ+まし+た, 会議+室. */
const isTail = (m: Morpheme, prev: Morpheme) =>
  prev.pos !== '記号' &&
  prev.pos !== '助詞' &&
  ((m.pos === '助動詞' && !/^(です|でし|だ|だっ|な|なら|に|で)$/.test(m.surface_form)) ||
    (m.pos === '助詞' &&
      /^(て|で|ば)$/.test(m.surface_form) &&
      /^(動詞|助動詞|形容詞)$/.test(prev.pos)) ||
    (m.pos_detail_1 === '接尾' && (m.pos === '名詞' || m.pos === '動詞')));

function japanese(source: string, tokenizer: Tokenizer): Token[] {
  const ruby: { start: number; end: number; reading: string }[] = [];
  let text = '';
  let last = 0;
  for (const m of source.matchAll(RUBY)) {
    const base = m[1] ?? m[2] ?? '';
    text += source.slice(last, m.index) + base;
    ruby.push({ start: text.length - base.length, end: text.length, reading: m[3] ?? '' });
    last = m.index + m[0].length;
  }
  text += source.slice(last);

  const groups: { start: number; end: number; parts: Morpheme[] }[] = [];
  let at = 0;
  for (const m of tokenizer.tokenize(text)) {
    const end = at + m.surface_form.length;
    const group = groups.at(-1);
    const prev = group?.parts.at(-1);
    const insideRuby = ruby.some((r) => r.start < at && at < r.end);
    if (group && prev && (insideRuby || isTail(m, prev))) {
      group.end = end;
      group.parts.push(m);
    } else groups.push({ start: at, end, parts: [m] });
    at = end;
  }

  return groups.map(({ start, end, parts }): Token => {
    const surface = text.slice(start, end);
    if (parts[0]?.pos === '記号' || !/[\p{L}\p{N}]/u.test(surface)) return surface;
    // The dictionary form is every noun-like piece, or the first piece's own dictionary form if it bends.
    const head = parts[0]!;
    const bends = head.pos === '動詞' || head.pos === '形容詞';
    const stem = parts.filter((p) => p.pos === '名詞' || p.pos === '接頭詞');
    const base = bends
      ? head.basic_form
      : stem.length > 1
        ? stem.map((p) => p.surface_form).join('')
        : head.basic_form === '*'
          ? head.surface_form
          : head.basic_form;
    const f: Word['f'] = [];
    let i = start;
    for (const r of ruby) {
      if (r.start < start || r.end > end) continue;
      if (r.start > i) f.push([text.slice(i, r.start)]);
      f.push([text.slice(r.start, r.end), r.reading]);
      i = r.end;
    }
    if (i < end) f.push([text.slice(i, end)]);
    const word: Word = { f };
    if (base !== surface) word.b = base;
    const single = parts.length === 1 && base === surface;
    if (single && head.reading && hasKanji(surface)) word.r = hiragana(head.reading);
    return word;
  });
}

export function parseChapter(markdown: string, lang: Lang, tokenizer: Tokenizer): Chapter {
  const [first = '', ...rest] = markdown
    .replace(/\r/g, '')
    .trim()
    .split(/\n{2,}/);
  if (!first.startsWith('# ')) throw new Error('A chapter must start with "# Title".');
  const blocks = rest.map((p): Block => {
    if (p.trim() === '---') return { hr: true };
    const quote = p.startsWith('> ');
    const line = (quote ? p.replace(/^> ?/gm, '') : p)
      .replace(/( {2,})?\n/g, (_, kept) => (kept ? '\n' : lang === 'en' ? ' ' : ''))
      .trim();
    const t = lang === 'en' ? english(line) : japanese(line, tokenizer);
    return quote ? { t, q: true } : { t };
  });
  return { title: lang === 'en' ? curly(first.slice(2)) : first.slice(2), blocks };
}
