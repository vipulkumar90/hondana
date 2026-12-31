# Hondana 本棚

A small private bookshelf for reading stories in English and Japanese.

**Live:** https://vipulkumar90.github.io/hondana/ (invite only)

- Switch between English and Japanese at any point and stay at the same place in the story.
- Tap any word to see its meaning. Japanese words are looked up in their dictionary form.
- Light and dark themes, furigana, and a bookmark that remembers where you stopped.

## How a private shelf works on a public host

GitHub Pages sites are public, so the books in `public/data` are encrypted (AES-256-GCM) before they enter this repo. Each
invite code unlocks the library key in the reader's own browser. Nothing here is readable without a code, and a check
stops publishing if any title, sentence or code appears in plain text.

Limit: a removed reader can still open old versions they had access to, because Git keeps history.

## Run it

```sh
npm install
npm run dev      # reader
npm test
```

## Run your own shelf

1. List your book folders in `library.local.json` (ignored by Git), for example `["../my-book"]`.
2. Each folder has a `book.json` (`id`, `title`, `blurb`, `cover`, `coverAlt`, `chapters`) and `chapters/01.md`,
   `chapters/01.ja.md` and so on. A chapter starts with `# Title`. `---` is a scene break, `*text*` is italic, and
   `漢字《かんじ》` adds furigana (`｜` marks where it starts when needed).
3. `npm run library invite <name>` prints a personal link. `npm run publish` encrypts, commits and pushes.
   `npm run library revoke <name>` removes a reader.

## Built with

React, TypeScript, Vite, Web Crypto and kuromoji. Meanings come from [Jotoba](https://jotoba.de),
[Free Dictionary API](https://dictionaryapi.dev) and [Wiktionary](https://en.wiktionary.org).
