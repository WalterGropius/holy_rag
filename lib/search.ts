// Retrieval over the in-memory Bible, no database:
//   1. fulltextSearch  — BM25-lite lexical ranking (per-language index)
//   2. vectorSearch    — cosine similarity over precomputed verse/chapter
//                        embeddings (int8), against a query embedding
//   3. getPassage      — exact reference / verse-range lookup
//
// All three are language-aware: they emit references and verse text in the
// requested language ('en' KJV / 'cs' Bible kralická). The semantic vectors are
// English-only — in Czech mode the model issues English queries (see the Czech
// system prompt) while the returned scripture is localized to Czech. Keyword
// search, by contrast, indexes each language's own text, so exact-word Czech
// lookups are fully native.

import { getStore, type Store } from './store';
import { embedQuery } from './embedder';
import { BOOKS_EN, type Lang } from './i18n';
import type { SearchHit, Verse } from './types';

// ---------------------------------------------------------------------------
// Localization helpers — swap book names / verse text by language & index.
// ---------------------------------------------------------------------------

function bookName(store: Store, bi: number, lang: Lang): string {
  if (lang === 'cs' && store.booksCS) return store.booksCS[bi];
  return store.bible.books[bi];
}

function verseText(store: Store, v: Verse, lang: Lang): string {
  if (lang === 'cs' && store.verseTextCS) {
    const cs = store.verseTextCS[v.i];
    if (cs) return cs;
  }
  return v.text;
}

function verseRef(store: Store, v: Verse, lang: Lang): string {
  if (lang === 'cs' && store.booksCS) {
    return `${store.booksCS[v.bi]} ${v.chapter}:${v.verse}`;
  }
  return v.ref; // precomputed English "Book C:V"
}

function hitFromVerse(store: Store, v: Verse, score: number, lang: Lang): SearchHit {
  return {
    ref: verseRef(store, v, lang),
    book: bookName(store, v.bi, lang),
    chapter: v.chapter,
    verse: v.verse,
    text: verseText(store, v, lang),
    score: Number(score.toFixed(4)),
  };
}

// Correct Czech plural for "verš" (verse): 1 verš, 2–4 verše, else veršů.
function csVerses(n: number): string {
  if (n === 1) return '1 verš';
  if (n >= 2 && n <= 4) return `${n} verše`;
  return `${n} veršů`;
}

// ---------------------------------------------------------------------------
// Bible-book name resolution (accepts English or Czech names + light aliases).
// ---------------------------------------------------------------------------

let bookLookup: Map<string, number> | null = null;

function norm(name: string): string {
  return name
    .toLowerCase()
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function getBookLookup(): Promise<Map<string, number>> {
  if (bookLookup) return bookLookup;
  const store = await getStore();
  const map = new Map<string, number>();
  const add = (name: string, bi: number) => {
    const n = norm(name);
    if (n && !map.has(n)) map.set(n, bi);
  };
  store.bible.books.forEach((name, bi) => add(name, bi));
  (store.booksCS ?? []).forEach((name, bi) => add(name, bi));
  // A few common alternate spellings the model may emit.
  const aliases: Array<[string, string]> = [
    ['Psalm', 'Psalms'],
    ['Song of Songs', 'Song of Solomon'],
    ['Canticles', 'Song of Solomon'],
    ['Revelations', 'Revelation'],
    ['Žalm', 'Žalmy'],
    ['Píseň Šalomounova', 'Píseň písní'],
    ['Zjevení Janovo', 'Zjevení'],
  ];
  for (const [alias, canonical] of aliases) {
    const bi = BOOKS_EN.indexOf(canonical);
    if (bi >= 0) add(alias, bi);
  }
  bookLookup = map;
  return map;
}

async function resolveBookIndex(name: string): Promise<number> {
  const map = await getBookLookup();
  return map.get(norm(name)) ?? -1;
}

// ---------------------------------------------------------------------------
// Lexical (full-text) search — a compact BM25 built lazily, per language.
// ---------------------------------------------------------------------------

interface LexIndex {
  postings: Map<string, Array<[number, number]>>; // term -> [verseIndex, tf]
  docLen: Float64Array; // token count per verse
  avgLen: number;
  N: number;
}

const lexPromises: Partial<Record<Lang, Promise<LexIndex>>> = {};

const STOP_EN = new Set(
  'the a an and or of to in on at for with is are was were be been being it its this that these those he she they them his her their thee thou thy unto shall have hath had which who whom as by from into out up down but not no nor so than then there here'.split(
    ' '
  )
);

// Czech function words + frequent archaic Kralická forms (jest, aneb, kterýž…).
const STOP_CS = new Set(
  'a i o u v k s z se si je to že co jako ale nebo do po za od při byl byla bylo byli být jsem jsi jsme jste jsou není ne ano ten ta ti ty on ona ono oni ho mu jej jeho její jejich můj tvůj náš váš svůj který která které kdo což tak pak již jen aby když protože neboť nad pod před mezi bez proti přes skrze jest aneb aniž ješto kterýž kteráž kteréž jenž an ó ovšem zajisté poněvadž tehdy tedy hle aj také ještě velmi však nyní zase více méně'.split(
    ' '
  )
);

function tokenize(text: string, lang: Lang): string[] {
  const stop = lang === 'cs' ? STOP_CS : STOP_EN;
  // Unicode-aware: keep Czech letters/digits, drop punctuation.
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length > 1 && !stop.has(tok));
}

async function buildLexIndex(lang: Lang): Promise<LexIndex> {
  const store = await getStore();
  const verses = store.bible.verses;
  const postings = new Map<string, Array<[number, number]>>();
  const docLen = new Float64Array(verses.length);
  let total = 0;

  for (let i = 0; i < verses.length; i++) {
    const tokens = tokenize(verseText(store, verses[i], lang), lang);
    docLen[i] = tokens.length;
    total += tokens.length;
    const tf = new Map<string, number>();
    for (const tok of tokens) tf.set(tok, (tf.get(tok) ?? 0) + 1);
    for (const [term, count] of tf) {
      let list = postings.get(term);
      if (!list) postings.set(term, (list = []));
      list.push([i, count]);
    }
  }

  return { postings, docLen, avgLen: total / verses.length || 1, N: verses.length };
}

function getLexIndex(lang: Lang): Promise<LexIndex> {
  // In Czech mode without an overlay the text is identical to English, so the
  // English index is correct either way; only build a 'cs' index when there is
  // real Czech text to index.
  const key: Lang = lang === 'cs' ? 'cs' : 'en';
  return (lexPromises[key] ??= buildLexIndex(key));
}

export async function fulltextSearch(
  query: string,
  k = 8,
  lang: Lang = 'en'
): Promise<SearchHit[]> {
  const store = await getStore();
  const effLang: Lang = lang === 'cs' && store.verseTextCS ? 'cs' : 'en';
  const idx = await getLexIndex(effLang);
  const terms = Array.from(new Set(tokenize(query, effLang)));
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
    .map(([docId, score]) => hitFromVerse(store, store.bible.verses[docId], score, lang));
}

// ---------------------------------------------------------------------------
// Semantic (vector) search — cosine over int8 embeddings (English space).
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
  level: VectorLevel = 'verse',
  lang: Lang = 'en'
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
      const ref = `${bookName(store, ch.bi, lang)} ${ch.chapter}`;
      const opensText = verseText(store, first, lang);
      const text =
        lang === 'cs'
          ? `${ref} (${csVerses(nVerses)}) — začíná: „${opensText}“`
          : `${ref} (${nVerses} verses) — opens: "${opensText}"`;
      return {
        ref,
        book: bookName(store, ch.bi, lang),
        chapter: ch.chapter,
        verse: 0,
        text,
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
  return scored
    .slice(0, k)
    .map(({ i, score }) => hitFromVerse(store, verses[i], score, lang));
}

// ---------------------------------------------------------------------------
// Exact reference passage lookup (e.g. "John 3:16" or a whole chapter).
// ---------------------------------------------------------------------------

export async function getPassage(
  book: string,
  chapter: number,
  verseStart?: number,
  verseEnd?: number,
  lang: Lang = 'en'
): Promise<SearchHit[]> {
  const store = await getStore();
  const bi = await resolveBookIndex(book);
  if (bi < 0) return [];
  const matches = store.bible.verses.filter(
    (v) => v.bi === bi && v.chapter === chapter
  );
  const filtered =
    verseStart == null
      ? matches
      : matches.filter(
          (v) => v.verse >= verseStart && v.verse <= (verseEnd ?? verseStart)
        );
  return filtered.map((v) => hitFromVerse(store, v, 1, lang));
}
