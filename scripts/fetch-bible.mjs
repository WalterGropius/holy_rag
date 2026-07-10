// Fetches the public-domain King James Version (KJV) Bible and consolidates it
// into a single normalized JSON file: data/bible.json
//
// Source: https://github.com/aruljohn/Bible-kjv (public domain text)
// Output shape:
//   {
//     verses: [{ i, ref, book, bi, chapter, verse, text }, ...],  // 31,102 verses
//     chapters: [{ ci, ref, book, bi, chapter, verseStart, verseEnd }, ...],
//     books: ["Genesis", ...]
//   }

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(__dirname, '..', 'data');
const RAW = 'https://raw.githubusercontent.com/aruljohn/Bible-kjv/master';

async function getJSON(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
    }
  }
}

async function main() {
  console.log('Fetching book list...');
  const books = await getJSON(`${RAW}/Books.json`);

  const verses = [];
  const chapters = [];
  let vi = 0;
  let ci = 0;

  for (let bi = 0; bi < books.length; bi++) {
    const book = books[bi];
    const fileName = book.replace(/ /g, '') + '.json';
    process.stdout.write(`  [${bi + 1}/${books.length}] ${book} ... `);
    const data = await getJSON(`${RAW}/${encodeURIComponent(fileName)}`);
    let bookVerses = 0;
    for (const ch of data.chapters) {
      const chapterNum = Number(ch.chapter);
      const verseStart = vi;
      for (const v of ch.verses) {
        const verseNum = Number(v.verse);
        const ref = `${book} ${chapterNum}:${verseNum}`;
        // collapse internal whitespace / newlines
        const text = String(v.text).replace(/\s+/g, ' ').trim();
        verses.push({ i: vi, ref, book, bi, chapter: chapterNum, verse: verseNum, text });
        vi++;
        bookVerses++;
      }
      chapters.push({
        ci,
        ref: `${book} ${chapterNum}`,
        book,
        bi,
        chapter: chapterNum,
        verseStart,
        verseEnd: vi - 1,
      });
      ci++;
    }
    console.log(`${bookVerses} verses`);
  }

  await mkdir(DATA_DIR, { recursive: true });
  const out = { books, verses, chapters };
  await writeFile(resolve(DATA_DIR, 'bible.json'), JSON.stringify(out));
  console.log(
    `\nDone. ${verses.length} verses, ${chapters.length} chapters, ${books.length} books.`
  );
  console.log(`Wrote data/bible.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
