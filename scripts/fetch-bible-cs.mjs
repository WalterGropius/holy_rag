// Fetches the public-domain Czech "Bible kralická" (1613) and writes an
// index-aligned per-verse overlay for the bundled KJV: data/bible.cs.json
//
// Source: getbible.net v2 "bkr" — Czech Bible Kralicka (public domain, 1613).
//   https://api.getbible.net/v2/bkr.json
//
// The Kralická aligns 1:1 by verse index with the bundled KJV
// (data/bible.json): identical 66-book order, 1,189 chapters, 31,102 verses.
// We ASSERT that alignment here and fail loudly if it ever drifts, so the
// overlay can be applied by plain verse index at runtime — no ref matching,
// no versification guesswork.
//
// Output shape (data/bible.cs.json):
//   {
//     translation: "Bible kralická (1613)",
//     lang: "cs",
//     books:  ["Genesis", …, "Zjevení"],   // 66 Czech book names, KJV order
//     verses: ["Na počátku…", …]            // 31,102 strings aligned to KJV verse i
//   }

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(__dirname, '..', 'data');
const SOURCE = 'https://api.getbible.net/v2/bkr.json';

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
  console.log('Loading bundled KJV (data/bible.json) for alignment check...');
  const kjv = JSON.parse(await readFile(resolve(DATA_DIR, 'bible.json'), 'utf8'));

  console.log(`Fetching Czech Bible kralická from ${SOURCE} ...`);
  const bkr = await getJSON(SOURCE);

  const books = bkr.books.map((b) => String(b.name));
  const verses = [];
  for (const bk of bkr.books) {
    for (const ch of bk.chapters) {
      for (const v of ch.verses) {
        // collapse internal whitespace / newlines, mirror fetch-bible.mjs
        verses.push(String(v.text).replace(/\s+/g, ' ').trim());
      }
    }
  }

  // --- Assert 1:1 index alignment with the KJV, or refuse to write. ---
  if (books.length !== kjv.books.length) {
    throw new Error(
      `Book count mismatch: KJV ${kjv.books.length} vs Kralická ${books.length}`
    );
  }
  if (verses.length !== kjv.verses.length) {
    throw new Error(
      `Verse count mismatch: KJV ${kjv.verses.length} vs Kralická ${verses.length}. ` +
        `The overlay is index-aligned and must match exactly.`
    );
  }
  // Re-flatten Kralická with structural coordinates and compare to the KJV.
  let idx = 0;
  for (let bi = 0; bi < bkr.books.length; bi++) {
    for (const ch of bkr.books[bi].chapters) {
      for (const v of ch.verses) {
        const k = kjv.verses[idx];
        if (k.bi !== bi || k.chapter !== ch.chapter || k.verse !== v.verse) {
          throw new Error(
            `Alignment drift at index ${idx}: KJV ${k.ref} (bi${k.bi} ${k.chapter}:${k.verse}) ` +
              `!= Kralická bi${bi} ${ch.chapter}:${v.verse}. Aborting.`
          );
        }
        idx++;
      }
    }
  }
  const blank = verses.filter((t) => !t).length;
  if (blank) throw new Error(`${blank} blank Czech verses — refusing to write.`);

  await mkdir(DATA_DIR, { recursive: true });
  const out = {
    translation: 'Bible kralická (1613)',
    lang: 'cs',
    books,
    verses,
  };
  await writeFile(resolve(DATA_DIR, 'bible.cs.json'), JSON.stringify(out));
  console.log(
    `\nDone. ${verses.length} verses, ${books.length} books — perfectly aligned to the KJV.`
  );
  console.log('Wrote data/bible.cs.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
