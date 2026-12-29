import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createIndex, DOT_SCAN_WASM, dotI8, nearest } from '../lib/dot-scan.ts';

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url));
const index = createIndex(file('data/verse-embeddings.i8.bin'), file('data/chapter-embeddings.i8.bin'));
const DIM = 384;

/** What search did before: score everything, sort, cut. */
function plain(vecs: Int8Array, q: Float32Array, k: number) {
  return Array.from({ length: vecs.length / DIM }, (_, i) => ({ i, score: dotI8(vecs, i, q) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** Unit-length queries: verses nudged off their own vector, and pure noise. */
function* queries(n: number) {
  let seed = 11;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  for (let j = 0; j < n; j++) {
    const at = Math.floor(rand() * 31102) * DIM;
    const near = j % 4 === 3 ? 0 : 1;
    const q = Float32Array.from({ length: DIM }, (_, d) => (near * index.verseVecs[at + d]) / 127 + (rand() - 0.5) * 0.06);
    const len = Math.hypot(...q);
    yield q.map((x) => x / len);
  }
}

test('dot-scan.ts is the module dot-scan.hex describes', () => {
  const hex = file('lib/dot-scan.hex').toString().split('\n')
    .flatMap((l) => l.replace(/;.*/, '').replace(/^\w+:/, '').trim().split(/\s+/)).filter(Boolean);
  assert.equal(Buffer.from(DOT_SCAN_WASM, 'base64').toString('hex'), hex.join(''));
});

test('finds the verses and chapters a plain scan finds, in the same order, with the same scores', () => {
  for (const q of queries(60)) {
    assert.deepEqual(nearest(index.verseVecs, q, 8), plain(index.verseVecs, q, 8));
    assert.deepEqual(nearest(index.chapterVecs, q, 5), plain(index.chapterVecs, q, 5));
  }
});

test('takes any k', () => {
  const [q] = queries(1);
  assert.deepEqual(nearest(index.verseVecs, q, 0), []);
  assert.deepEqual(nearest(index.verseVecs, q, 200), plain(index.verseVecs, q, 200));
  assert.equal(nearest(index.chapterVecs, q, 5000).length, 1189);
});

test('refuses vectors that are not in its memory', () => {
  assert.throws(() => nearest(new Int8Array(DIM), new Float32Array(DIM), 1), /no vector scan/);
});
