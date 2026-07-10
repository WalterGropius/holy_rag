// Precomputes semantic embeddings for every verse and every chapter of the
// Bible using a small, fully-local sentence-transformer (all-MiniLM-L6-v2,
// 384 dims) that runs on-device via transformers.js. No external API, no DB.
//
// Vectors are L2-normalized and quantized to int8 (scale 127) so that a
// dot product on dequantized vectors approximates cosine similarity while
// keeping the on-disk / in-memory footprint ~4x smaller than float32.
//
// Outputs (all under data/):
//   verse-embeddings.i8.bin     Int8Array [numVerses * 384]
//   chapter-embeddings.i8.bin   Int8Array [numChapters * 384]
//   embeddings-meta.json        { model, dim, numVerses, numChapters, quant }
//
// Chapter embeddings are the mean of their verse embeddings (re-normalized),
// giving a coarse, cheap semantic index over the 1,189 chapters.

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline, env } from '@xenova/transformers';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DATA_DIR = resolve(ROOT, 'data');

const MODEL = 'Xenova/all-MiniLM-L6-v2';
const DIM = 384;
const BATCH = 64;

// Load the bundled model from disk; never hit the network.
env.localModelPath = resolve(ROOT, 'models');
env.allowRemoteModels = false;
env.allowLocalModels = true;

function quantizeInto(target, offset, floatVec) {
  for (let d = 0; d < DIM; d++) {
    let q = Math.round(floatVec[d] * 127);
    if (q > 127) q = 127;
    else if (q < -127) q = -127;
    target[offset + d] = q;
  }
}

async function main() {
  console.log('Loading Bible...');
  const bible = JSON.parse(await readFile(resolve(DATA_DIR, 'bible.json'), 'utf8'));
  const { verses, chapters } = bible;

  console.log(`Loading model ${MODEL} (local)...`);
  const extractor = await pipeline('feature-extraction', MODEL);

  const numVerses = verses.length;
  const verseI8 = new Int8Array(numVerses * DIM);

  const t0 = Date.now();
  for (let i = 0; i < numVerses; i += BATCH) {
    const batch = verses.slice(i, i + BATCH);
    const texts = batch.map((v) => v.text);
    const out = await extractor(texts, { pooling: 'mean', normalize: true });
    // out.data is a flat Float32Array of length batch.length * DIM
    for (let b = 0; b < batch.length; b++) {
      const vidx = i + b;
      const src = out.data.subarray(b * DIM, b * DIM + DIM);
      quantizeInto(verseI8, vidx * DIM, src);
    }
    if (i % (BATCH * 20) === 0) {
      const pct = ((i / numVerses) * 100).toFixed(1);
      const rate = (i / ((Date.now() - t0) / 1000 || 1)).toFixed(0);
      process.stdout.write(`\r  verses ${i}/${numVerses} (${pct}%) ~${rate}/s   `);
    }
  }
  console.log(`\r  verses ${numVerses}/${numVerses} (100%) done in ${((Date.now() - t0) / 1000).toFixed(1)}s        `);

  // Build chapter embeddings = normalized mean of member verse embeddings
  // (dequantized). Cheaper and consistent with the verse space.
  console.log('Building chapter embeddings...');
  const chapterI8 = new Int8Array(chapters.length * DIM);
  for (const ch of chapters) {
    const acc = new Float64Array(DIM);
    for (let vidx = ch.verseStart; vidx <= ch.verseEnd; vidx++) {
      const base = vidx * DIM;
      for (let d = 0; d < DIM; d++) acc[d] += verseI8[base + d] / 127;
    }
    let norm = 0;
    for (let d = 0; d < DIM; d++) norm += acc[d] * acc[d];
    norm = Math.sqrt(norm) || 1;
    const f = new Float32Array(DIM);
    for (let d = 0; d < DIM; d++) f[d] = acc[d] / norm;
    quantizeInto(chapterI8, ch.ci * DIM, f);
  }

  await writeFile(resolve(DATA_DIR, 'verse-embeddings.i8.bin'), Buffer.from(verseI8.buffer));
  await writeFile(resolve(DATA_DIR, 'chapter-embeddings.i8.bin'), Buffer.from(chapterI8.buffer));
  await writeFile(
    resolve(DATA_DIR, 'embeddings-meta.json'),
    JSON.stringify({
      model: MODEL,
      dim: DIM,
      numVerses,
      numChapters: chapters.length,
      quant: 'int8/127',
      pooling: 'mean',
      normalized: true,
    })
  );

  console.log(`Wrote verse-embeddings.i8.bin (${(verseI8.length / 1e6).toFixed(1)} MB)`);
  console.log(`Wrote chapter-embeddings.i8.bin (${(chapterI8.length / 1e6).toFixed(2)} MB)`);
  console.log('Done.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
