export type Lang = 'en' | 'ja';
export type Both = Record<Lang, string>;

/** A tappable word. `f` is its text cut into [text, furigana?] parts. */
export interface Word {
  f: [string, string?][];
  /** Dictionary form, when it differs from the text. */
  b?: string;
  /** Reading of the dictionary form, when known. */
  r?: string;
  i?: true;
}
/** Plain strings are spaces and punctuation. */
export type Token = string | Word;
export type Block = { hr: true } | { t: Token[]; /** A quoted letter. */ q?: true };
export interface Chapter {
  title: string;
  blocks: Block[];
}
export interface ChapterRef {
  n: number;
  title: Partial<Both>;
  file: Partial<Both>;
}
export interface Book {
  id: string;
  title: Both;
  blurb: Both;
  cover: string;
  coverAlt: Both;
  /** Planned number of chapters. */
  planned: number;
  chapters: ChapterRef[];
}
