// The vector scan behind semantic search, as hand-written WebAssembly SIMD. The
// embeddings live inside its memory, so a search copies nothing but the query.
// The source of the bytes is dot-scan.hex, checked with `zero` (zerolang.ai);
// `npm test` keeps the two in step and compares searches with a plain JS scan.

export const DOT_SCAN_WASM =
  'AGFzbQEAAAABBwFgAn9/AX8DAgEABQYBAYACgAIHEQIGbWVtb3J5AgAEc2NhbgAACp0CAZoCAgV/AnsgAUUEQEEADwsgAUGA/gFLBEBBAQ8LQYAIIQMDQCADQfz/B0sEQEEBDwtBAP0RIQdBACEEA0AgACAEaiIFQeD//wdLBEBBAQ8LIARBAXQhBiAHIAX9AQAAIAb9AAAA/boB/a4BIQcgByAF/QEACCAG/QAAEP26Af2uASEHIAcgBf0BABAgBv0AACD9ugH9rgEhByAHIAX9AQAYIAb9AAAw/boB/a4BIQcgBEEgaiIEQYADSQ0ACyAHIAcgB/0NCAkKCwwNDg8AAQIDBAUGB/2uASEHIAMgByAHIAf9DQQFBgcAAQIDDA0ODwgJCgv9rgH9GwA2AgAgAEGAA2ohACADQQRqIQMgAkEBaiICIAFJDQALQQAL';

const DIM = 384;
const OUT_AT = 1024; // the query, widened to 16 bits, sits before it
const VECS_AT = 131072;
const MAX_VECS = (VECS_AT - OUT_AT) / 4; // per scan

export interface VectorIndex {
  verseVecs: Int8Array; // [numVerses * dim]
  chapterVecs: Int8Array; // [numChapters * dim]
}

interface Kernel {
  memory: WebAssembly.Memory;
  scan(at: number, n: number): number;
}

const kernels = new WeakMap<ArrayBufferLike, Kernel>();

/** Puts both sets of vectors in the kernel's memory. */
export function createIndex(verses: Uint8Array, chapters: Uint8Array): VectorIndex {
  const wasm = new WebAssembly.Module(Uint8Array.from(atob(DOT_SCAN_WASM), (c) => c.charCodeAt(0)));
  const kernel = new WebAssembly.Instance(wasm).exports as unknown as Kernel;
  const { buffer } = kernel.memory;
  // Throws a RangeError when they do not fit in 16 MiB.
  const verseVecs = new Int8Array(buffer, VECS_AT, verses.length);
  const chapterVecs = new Int8Array(buffer, VECS_AT + verses.length, chapters.length);
  verseVecs.set(verses);
  chapterVecs.set(chapters);
  kernels.set(buffer, kernel);
  return { verseVecs, chapterVecs };
}

/** Cosine similarity of vector `i` and a unit-length query. */
export function dotI8(vecs: Int8Array, i: number, q: Float32Array): number {
  let s = 0;
  for (let d = 0; d < DIM; d++) s += (vecs[i * DIM + d] / 127) * q[d];
  return s;
}

/**
 * The `k` vectors closest to `q`, best first. The kernel ranks them with the
 * query rounded to 16 bits (off by less than 0.0001); a few more than `k` are
 * then scored in full, so rounding decides nothing.
 */
export function nearest(vecs: Int8Array, q: Float32Array, k: number): Array<{ i: number; score: number }> {
  const kernel = kernels.get(vecs.buffer);
  const n = vecs.length / DIM;
  if (!kernel || q.length !== DIM || n > MAX_VECS) throw new Error(`no vector scan for ${n} x ${q.length}`);
  const query = new Int16Array(vecs.buffer, 0, DIM);
  for (let d = 0; d < DIM; d++) query[d] = Math.round(Math.max(-1, Math.min(1, q[d])) * 32767);
  if (kernel.scan(vecs.byteOffset, n) !== 0) throw new Error('vector scan refused its input');

  const dots = new Int32Array(vecs.buffer, OUT_AT, n);
  const keep = Math.min(n, k + 32);
  const best: number[] = []; // vector numbers, highest dot first
  for (let i = 0; i < n; i++) {
    if (best.length === keep) {
      if (dots[i] <= dots[best[keep - 1]]) continue;
      best.pop();
    }
    let at = best.length;
    while (at > 0 && dots[best[at - 1]] < dots[i]) at--;
    best.splice(at, 0, i);
  }
  return best
    .map((i) => ({ i, score: dotI8(vecs, i, q) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, k);
}
