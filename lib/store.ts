// Loads the Bible text and precomputed embeddings from disk into memory once
// per server process (cached across warm serverless invocations). No database:
// the entire corpus lives in RAM as plain typed arrays.
//
// The Czech "Bible kralická" overlay (data/bible.cs.json) is index-aligned to
// the KJV, so its per-verse text and localized book names are applied by plain
// verse index — see scripts/fetch-bible-cs.mjs for the alignment guarantee.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Bible, EmbeddingsMeta } from './types';

export interface Store {
  bible: Bible;
  meta: EmbeddingsMeta;
  verseVecs: Int8Array; // [numVerses * dim]
  chapterVecs: Int8Array; // [numChapters * dim]
  dim: number;
  // Czech overlay (null if the file is absent or misaligned).
  verseTextCS: string[] | null; // [numVerses], aligned to bible.verses by index
  booksCS: string[] | null; // [66], aligned to bible.books by index
}

interface CzechBible {
  translation: string;
  lang: string;
  books: string[];
  verses: string[];
}

const DATA_DIR = join(process.cwd(), 'data');

let storePromise: Promise<Store> | null = null;

async function loadCzech(numVerses: number, numBooks: number): Promise<CzechBible | null> {
  try {
    const raw = await readFile(join(DATA_DIR, 'bible.cs.json'), 'utf8');
    const cs = JSON.parse(raw) as CzechBible;
    // The overlay is applied by verse index — refuse it unless it lines up
    // exactly, so we never mis-cite a verse in another verse's place.
    if (
      !Array.isArray(cs.verses) ||
      cs.verses.length !== numVerses ||
      !Array.isArray(cs.books) ||
      cs.books.length !== numBooks
    ) {
      console.warn(
        `[store] bible.cs.json misaligned (verses ${cs.verses?.length}/${numVerses}, ` +
          `books ${cs.books?.length}/${numBooks}); Czech overlay disabled.`
      );
      return null;
    }
    return cs;
  } catch {
    // Absent overlay is fine — the app runs English-only.
    return null;
  }
}

async function loadStore(): Promise<Store> {
  const [bibleRaw, metaRaw, verseBuf, chapterBuf] = await Promise.all([
    readFile(join(DATA_DIR, 'bible.json'), 'utf8'),
    readFile(join(DATA_DIR, 'embeddings-meta.json'), 'utf8'),
    readFile(join(DATA_DIR, 'verse-embeddings.i8.bin')),
    readFile(join(DATA_DIR, 'chapter-embeddings.i8.bin')),
  ]);

  const bible = JSON.parse(bibleRaw) as Bible;
  const meta = JSON.parse(metaRaw) as EmbeddingsMeta;

  // Wrap the file buffers as Int8Array views without copying.
  const verseVecs = new Int8Array(
    verseBuf.buffer,
    verseBuf.byteOffset,
    verseBuf.byteLength
  );
  const chapterVecs = new Int8Array(
    chapterBuf.buffer,
    chapterBuf.byteOffset,
    chapterBuf.byteLength
  );

  const cs = await loadCzech(bible.verses.length, bible.books.length);

  return {
    bible,
    meta,
    verseVecs,
    chapterVecs,
    dim: meta.dim,
    verseTextCS: cs?.verses ?? null,
    booksCS: cs?.books ?? null,
  };
}

export function getStore(): Promise<Store> {
  if (!storePromise) storePromise = loadStore();
  return storePromise;
}
