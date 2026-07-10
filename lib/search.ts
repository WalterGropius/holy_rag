// Two retrieval tools over the in-memory Bible, no database:
//   1. fulltextSearch  — BM25-lite lexical ranking over verse tokens
//   2. vectorSearch    — cosine similarity over precomputed verse/chapter
//                        embeddings (int8), against a query embedding
//
// Both return the same SearchHit shape so the LLM tool layer is uniform.

import { getStore } from './store';
import { embedQuery } from './embedder';
import type { SearchHit, Verse } from './types';

// ---------------------------------------------------------------------------
// Lexical (full-text) search — a compact BM25 built lazily over all verses.
// ---------------------------------------------------------------------------

interface LexIndex {
  postings: Map<string, Array<[number, number]>>; // term -> [verseIndex, tf]
  docLen: Float64Array; // token count per verse
  avgLen: number;
  N: number;
}

let lexPromise: Promise<LexIndex> | null = null;

const STOP = new Set(
  'the a an and or of to in on at for with is are was were be been being it its this that these those he she they them his her their thee thou thy unto shall have hath had which who whom as by from into out up down but not no nor so than then there here'.split(
    ' '
  )
);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

async function buildLexIndex(): Promise<LexIndex> {
  const { bible } = await getStore();
  const verses = bible.verses;
  const postings = new Map<string, Array<[number, number]>>();
  const docLen = new Float64Array(verses.length);
  let total = 0;

  for (let i = 0; i < verses.length; i++) {
    const tokens = tokenize(verses[i].text);
    docLen[i] = tokens.length;
    total += tokens.length;
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const [term, count] of tf) {
      let list = postings.get(term);
      if (!list) postings.set(term, (list = []));
      list.push([i, count]);
    }
  }

  return { postings, docLen, avgLen: total / verses.length || 1, N: verses.length };
}

function getLexIndex(): Promise<LexIndex> {
  if (!lexPromise) lexPromise = buildLexIndex();
  return lexPromise;
}

function hitFromVerse(v: Verse, score: number): SearchHit {
  return {
    ref: v.ref,
    book: v.book,
    chapter: v.chapter,
    verse: v.verse,
    text: v.text,
    score: Number(score.toFixed(4)),
  };
}

export async function fulltextSearch(query: string, k = 8): Promise<SearchHit[]> {
  const { bible } = await getStore();
  const idx = await getLexIndex();
  const terms = Array.from(new Set(tokenize(query)));
  if (terms.length === 0) return [];

  const k1 = 1.5;
  const b = 0.75;
  const scores = new Map<number, number>();

  for (const term of terms) {
    const list = idx.postings.get(term);
    if (!list) continue;
    const df = list.length;
    const idf = Math.log(1 + (idx.N - df + 0.5) / (df + 0.5));
    for (const [docId, tf] of list) {
      const denom = tf + k1 * (1 - b + (b * idx.docLen[docId]) / idx.avgLen);
      const s = idf * ((tf * (k1 + 1)) / denom);
      scores.set(docId, (scores.get(docId) ?? 0) + s);
    }
  }

  return Array.from(scores.entries())
    .sort((a, b2) => b2[1] - a[1])
    .slice(0, k)
    .map(([docId, score]) => hitFromVerse(bible.verses[docId], score));
}

// ---------------------------------------------------------------------------
// Semantic (vector) search — cosine over int8 embeddings.
// ---------------------------------------------------------------------------

function dotI8(vecs: Int8Array, offset: number, q: Float32Array, dim: number): number {
  let s = 0;
  for (let d = 0; d < dim; d++) s += (vecs[offset + d] / 127) * q[d];
  return s;
}

export type VectorLevel = 'verse' | 'chapter';

export async function vectorSearch(
  query: string,
  k = 8,
  level: VectorLevel = 'verse'
): Promise<SearchHit[]> {
  const store = await getStore();
  const q = await embedQuery(query);
  const dim = store.dim;

  if (level === 'chapter') {
    const { chapters, verses } = store.bible;
    const vecs = store.chapterVecs;
    const scored = chapters.map((ch) => ({
      ch,
      score: dotI8(vecs, ch.ci * dim, q, dim),
    }));
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, k).map(({ ch, score }) => {
      const first = verses[ch.verseStart];
      const nVerses = ch.verseEnd - ch.verseStart + 1;
      return {
        ref: ch.ref,
        book: ch.book,
        chapter: ch.chapter,
        verse: 0,
        text: `${ch.ref} (${nVerses} verses) — opens: "${first.text}"`,
        score: Number(score.toFixed(4)),
      };
    });
  }

  const { verses } = store.bible;
  const vecs = store.verseVecs;
  // Full scan over 31k verses is a few ms; no ANN index needed.
  const scored: Array<{ i: number; score: number }> = new Array(verses.length);
  for (let i = 0; i < verses.length; i++) {
    scored[i] = { i, score: dotI8(vecs, i * dim, q, dim) };
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k).map(({ i, score }) => hitFromVerse(verses[i], score));
}

// ---------------------------------------------------------------------------
// Exact reference passage lookup (e.g. "John 3:16" or a whole chapter).
// ---------------------------------------------------------------------------

export async function getPassage(
  book: string,
  chapter: number,
  verseStart?: number,
  verseEnd?: number
): Promise<SearchHit[]> {
  const { bible } = await getStore();
  const bookLc = book.toLowerCase();
  const matches = bible.verses.filter(
    (v) => v.book.toLowerCase() === bookLc && v.chapter === chapter
  );
  const filtered =
    verseStart == null
      ? matches
      : matches.filter(
          (v) => v.verse >= verseStart && v.verse <= (verseEnd ?? verseStart)
        );
  return filtered.map((v) => hitFromVerse(v, 1));
}
