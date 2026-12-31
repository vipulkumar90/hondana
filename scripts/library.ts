// The private side of the library. Books stay in their own folders; only encrypted files enter this repo.
//   npm run publish                     encrypt changed chapters, commit and push
//   npm run library build               the same, without commit and push
//   npm run library invite <name>       add a reader and print their link
//   npm run library invites             print every link
//   npm run library revoke <name>       remove a reader (changes the library key and re-encrypts everything)
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import {
  codeKey,
  decrypt,
  encrypt,
  fromB64,
  ITERATIONS,
  toB64,
  type Bytes,
} from '../src/crypto.ts';
import type { Book, Both, ChapterRef, Lang } from '../src/types.ts';
import { loadTokenizer, parseChapter } from './parse.ts';

const SITE = 'https://vipulkumar90.github.io/hondana/';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'public/data');
const secretsPath = join(root, '.secrets.json');

interface Secrets {
  key: string;
  salt: string;
  invites: Record<string, { code: string; wrapped: string }>;
}
interface BookFile {
  id: string;
  title: Both;
  blurb: Both;
  cover: string;
  coverAlt: Both;
  chapters: number;
}

const random = (n: number) => toB64(new Uint8Array(randomBytes(n)));
// Losing this file only means sending new invites. If it is missing, a new library key is made.
const secrets: Secrets = existsSync(secretsPath)
  ? JSON.parse(readFileSync(secretsPath, 'utf8'))
  : { key: random(32), salt: random(16), invites: {} };

// No 0/O, 1/I/L: 16 characters from 31 are about 79 bits, too many to guess even offline.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = () =>
  Array.from(
    { length: 16 },
    (_, i) => (i && i % 4 === 0 ? '-' : '') + ALPHABET[randomInt(31)],
  ).join('');
const link = (code: string) => `${SITE}#invite=${code}`;
const wrap = async (code: string) =>
  toB64(
    await encrypt(await codeKey(code, fromB64(secrets.salt), ITERATIONS), fromB64(secrets.key)),
  );

function saveSecrets() {
  writeFileSync(secretsPath, JSON.stringify(secrets, null, 2));
  mkdirSync(dataDir, { recursive: true });
  const keys = Object.values(secrets.invites).map((i) => i.wrapped);
  writeFileSync(
    join(dataDir, 'keys.json'),
    JSON.stringify({ salt: secrets.salt, iterations: ITERATIONS, keys }),
  );
}

async function build() {
  const key = fromB64(secrets.key);
  const kept = new Set(['keys.json']);
  const needles: string[] = [secrets.key, ...Object.values(secrets.invites).map((i) => i.code)];
  let changed = 0;
  mkdirSync(dataDir, { recursive: true });

  /** Encrypts under a meaningless file name. Unchanged content keeps its old file, so Git stays quiet. */
  async function put(name: string, data: Uint8Array) {
    const file =
      name === 'library'
        ? 'library.bin'
        : createHmac('sha256', key).update(name).digest('hex').slice(0, 20) + '.bin';
    const path = join(dataDir, file);
    kept.add(file);
    const bytes: Bytes = new Uint8Array(data);
    const old = existsSync(path)
      ? await decrypt(key, new Uint8Array(readFileSync(path))).catch(() => null)
      : null;
    if (!old || Buffer.compare(old, bytes) !== 0) {
      writeFileSync(path, await encrypt(key, bytes));
      changed++;
    }
    return file;
  }
  const json = (value: unknown) => gzipSync(JSON.stringify(value));

  const tokenizer = await loadTokenizer();
  const folders: string[] = JSON.parse(readFileSync(join(root, 'library.local.json'), 'utf8'));
  const books: Book[] = [];
  for (const folder of folders) {
    const dir = resolve(root, folder);
    const {
      chapters: planned,
      cover,
      ...info
    }: BookFile = JSON.parse(readFileSync(join(dir, 'book.json'), 'utf8'));
    needles.push(info.title.en, info.title.ja, info.blurb.en, info.blurb.ja);
    const chapters = new Map<number, ChapterRef>();
    // Only 01.md and 01.ja.md style names are read. Notes and drafts (02.draft.md) are never touched.
    for (const name of readdirSync(join(dir, 'chapters')).sort()) {
      const m = /^(\d+)(\.ja)?\.md$/.exec(name);
      if (!m) continue;
      const n = Number(m[1]);
      const lang: Lang = m[2] ? 'ja' : 'en';
      const source = readFileSync(join(dir, 'chapters', name), 'utf8');
      const chapter = parseChapter(source, lang, tokenizer);
      needles.push(
        ...source
          .split('\n')
          .filter((l) => l.length > 30)
          .map((l) => l.trim().slice(0, 30)),
      );
      const ref = chapters.get(n) ?? { n, title: {}, file: {} };
      ref.title[lang] = chapter.title;
      ref.file[lang] = await put(`${info.id}/${n}/${lang}`, json(chapter));
      chapters.set(n, ref);
    }
    const image = await sharp(join(dir, cover))
      .resize({ width: 960 })
      .webp({ quality: 82 })
      .toBuffer();
    books.push({
      ...info,
      planned,
      cover: await put(`${info.id}/cover`, image),
      chapters: [...chapters.values()].sort((a, b) => a.n - b.n),
    });
  }
  await put('library', json(books));
  for (const file of readdirSync(dataDir)) if (!kept.has(file)) rmSync(join(dataDir, file));
  checkLeaks(needles);
  console.log(
    `${books.length} book(s), ${changed} encrypted file(s) changed. No readable text found in the repo.`,
  );
}

/** Stops if any title, sentence or code is readable in a file that Git would publish. */
function checkLeaks(needles: string[]) {
  const files = git('ls-files', '-co', '--exclude-standard', '-z').split('\0').filter(Boolean);
  for (const file of files) {
    if (!existsSync(join(root, file))) continue;
    const text = readFileSync(join(root, file), 'utf8');
    const hit = needles.find((n) => text.includes(n));
    if (hit)
      throw new Error(
        `Private text found in ${file}: "${hit.slice(0, 12)}…". Nothing was published.`,
      );
  }
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

function push() {
  git('add', '--', 'public/data');
  if (!git('diff', '--cached', '--name-only', '--', 'public/data').trim()) {
    console.log('Nothing new to publish.');
    return;
  }
  git('commit', '-m', 'chore: update library', '--', 'public/data');
  git('push');
  console.log(`Published. ${SITE} updates in about a minute.`);
}

const [command = 'build', name] = process.argv.slice(2);
const needName = () => {
  if (!name) throw new Error(`Usage: npm run library ${command} <name>`);
  return name;
};
if (command === 'build' || command === 'publish') {
  if (!existsSync(secretsPath)) saveSecrets();
  await build();
  if (command === 'publish') push();
} else if (command === 'invite') {
  const who = needName();
  if (secrets.invites[who]) throw new Error(`${who} already has an invite.`);
  const code = newCode();
  secrets.invites[who] = { code, wrapped: await wrap(code) };
  saveSecrets();
  console.log(`${who}\n${link(code)}\nRun "npm run publish" to switch it on.`);
} else if (command === 'invites') {
  for (const [who, { code }] of Object.entries(secrets.invites))
    console.log(`${who}\t${link(code)}`);
} else if (command === 'revoke') {
  const who = needName();
  if (!secrets.invites[who]) throw new Error(`No invite for ${who}.`);
  delete secrets.invites[who];
  secrets.key = random(32);
  for (const invite of Object.values(secrets.invites)) invite.wrapped = await wrap(invite.code);
  saveSecrets();
  await build();
  console.log(
    `${who} removed. Run "npm run publish". Old versions they already had access to stay readable to them.`,
  );
} else throw new Error(`Unknown command: ${command}`);
