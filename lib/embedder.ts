// Runtime query embedder. Uses the exact same local model that produced the
// precomputed verse/chapter vectors, so query and corpus live in one space.
// The model is loaded from the bundled ./models directory — no network, no key.

import { join } from 'node:path';
import type { FeatureExtractionPipeline } from '@xenova/transformers';

const MODEL = 'Xenova/all-MiniLM-L6-v2';

let pipePromise: Promise<FeatureExtractionPipeline> | null = null;

async function getPipeline(): Promise<FeatureExtractionPipeline> {
  if (!pipePromise) {
    pipePromise = (async () => {
      const { pipeline, env } = await import('@xenova/transformers');
      env.localModelPath = join(process.cwd(), 'models');
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      // Single-threaded wasm/native is plenty for one short query at a time.
      return pipeline('feature-extraction', MODEL);
    })();
  }
  return pipePromise;
}

/** Embed a query string into an L2-normalized Float32 vector (dim = 384). */
export async function embedQuery(text: string): Promise<Float32Array> {
  const extractor = await getPipeline();
  const out = await extractor(text, { pooling: 'mean', normalize: true });
  return out.data as Float32Array;
}
