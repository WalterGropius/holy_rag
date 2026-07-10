// Loads the Bible text and precomputed embeddings from disk into memory once
// per server process (cached across warm serverless invocations). No database:
// the entire corpus lives in RAM as plain typed arrays.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Bible, EmbeddingsMeta } from './types';

export interface Store {
  bible: Bible;
  meta: EmbeddingsMeta;
  verseVecs: Int8Array; // [numVerses * dim]
  chapterVecs: Int8Array; // [numChapters * dim]
  dim: number;
}

const DATA_DIR = join(process.cwd(), 'data');

let storePromise: Promise<Store> | null = null;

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

  return { bible, meta, verseVecs, chapterVecs, dim: meta.dim };
}

export function getStore(): Promise<Store> {
  if (!storePromise) storePromise = loadStore();
  return storePromise;
}
