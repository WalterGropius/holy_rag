/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // Keep the ONNX runtime + transformers.js out of the webpack bundle so the
    // native / wasm backend loads correctly inside the serverless function.
    serverComponentsExternalPackages: ['@xenova/transformers', 'onnxruntime-node'],
    // The chat API route reads the Bible JSON, precomputed embeddings, and the
    // bundled model from disk at runtime — make sure Vercel ships those files.
    outputFileTracingIncludes: {
      '/api/**': ['./data/**/*', './models/**/*'],
    },
  },
};

export default nextConfig;
