# ✝️ Holy RAG — The ChatGPT of the Bible

Ask anything about the Bible and get **grounded, cited** answers. Every response
is backed by real scripture retrieved through full-text **and** semantic search
over **all 31,102 verses and 1,189 chapters** of the King James Version.

- 🆓 **Free LLM** — any OpenAI-compatible endpoint (defaults to a free [Groq](https://console.groq.com) Llama model). Works with **no key** in scripture-search mode.
- 🔎 **Retrieval tools** — full-text (BM25), per-verse semantic search, per-chapter semantic search, and exact passage lookup, exposed to the model as function-calling tools.
- 🧠 **Embeddings per verse & chapter** — precomputed with a small on-device sentence-transformer (`all-MiniLM-L6-v2`, 384-d), quantized to int8.
- 🗄️ **No database** — the entire corpus + embeddings live in memory as typed arrays, loaded from bundled files.
- ☁️ **Vercel-ready** — a single Next.js app; the model, Bible text, and vectors all ship with the deployment.
- 💾 **Locally persistent conversations** — chats are saved in your browser's `localStorage`; nothing is stored server-side.

---

## How it works

```
                    ┌──────────────────────────── browser ────────────────────────────┐
                    │  Chat UI (Next.js, client)                                        │
                    │  • conversations persisted in localStorage                        │
                    └───────────────┬───────────────────────────────────────────────────┘
                                    │  POST /api/chat  (NDJSON stream)
                    ┌───────────────▼──────────── server (Vercel function) ────────────┐
                    │  RAG tool-calling loop (OpenAI-compatible LLM)                    │
                    │                                                                   │
                    │   free LLM ──calls──▶  search_scripture  (semantic, per verse)    │
                    │                        keyword_search    (BM25 full-text)         │
                    │                        search_chapters   (semantic, per chapter)  │
                    │                        get_passage       (exact reference)        │
                    │                                                                   │
                    │   in-memory store:  bible.json (7 MB)                              │
                    │                     verse-embeddings.i8.bin  (11.9 MB, int8)       │
                    │                     chapter-embeddings.i8.bin (0.46 MB, int8)      │
                    │   query embedding:  all-MiniLM-L6-v2 (bundled, runs on-device)     │
                    └───────────────────────────────────────────────────────────────────┘
```

1. The user's message goes to the free LLM with four retrieval **tools**.
2. The model decides which to call. `search_scripture` / `search_chapters` embed
   the query with the same local model that built the corpus vectors, then do a
   cosine (int8 dot-product) scan. `keyword_search` runs BM25. `get_passage`
   returns an exact reference.
3. Retrieved verses are fed back to the model, which composes an answer that
   **quotes and cites** them. Citations stream to the UI as scripture cards.
4. Without an `LLM_API_KEY`, the endpoint skips the LLM and returns the top
   semantic matches directly, so the app is fully usable out of the box.

## Run locally

```bash
npm install

# (Optional) regenerate the Bible data + embeddings from scratch.
# The repo already ships them, so you can skip this.
npm run data:build     # fetch KJV, then precompute verse + chapter embeddings

# (Optional) free conversational answers — add a key:
cp .env.example .env.local
#   set LLM_API_KEY=...   (free Groq key: https://console.groq.com/keys)

npm run dev            # http://localhost:3000
```

No key? It still runs — you get direct semantic scripture search results.

## Deploy to Vercel

1. Push this repo to GitHub and **Import** it in Vercel (framework auto-detected
   as Next.js).
2. (Optional) add an env var `LLM_API_KEY` (and optionally `LLM_BASE_URL` /
   `LLM_MODEL`) for conversational answers.
3. Deploy. The Bible text, precomputed embeddings, and the embedding model are
   all committed to the repo and bundled into the serverless function via
   `outputFileTracingIncludes`, so there's nothing else to provision — no
   database, no vector store, no external services.

## Configuration

| Env var        | Default                                   | Notes                                   |
| -------------- | ----------------------------------------- | --------------------------------------- |
| `LLM_API_KEY`  | _(empty)_                                 | Free key. Empty → retrieval-only mode.  |
| `LLM_BASE_URL` | `https://api.groq.com/openai/v1`          | Any OpenAI-compatible endpoint.         |
| `LLM_MODEL`    | `llama-3.3-70b-versatile`                 | e.g. an OpenRouter `:free` model.       |

## Project layout

```
app/
  api/chat/route.ts      # streaming RAG tool-calling loop (Node runtime)
  page.tsx, layout.tsx   # client-only chat app shell
  globals.css
components/App.tsx       # sidebar + thread + composer, localStorage persistence
lib/
  store.ts               # loads Bible + int8 embeddings into memory (cached)
  search.ts              # BM25 full-text + int8 cosine vector search + passage lookup
  embedder.ts            # runtime query embedding via bundled local model
  llm.ts                 # OpenAI-compatible client, tool defs + dispatcher
  conversations.ts       # browser localStorage conversation store
scripts/
  fetch-bible.mjs        # builds data/bible.json (KJV, public domain)
  build-embeddings.mjs   # builds verse/chapter int8 embedding files
data/                    # bible.json + *.i8.bin + embeddings-meta.json (committed)
models/                  # bundled all-MiniLM-L6-v2 ONNX (committed)
```

## Notes

- **Text**: King James Version (public domain), from
  [aruljohn/Bible-kjv](https://github.com/aruljohn/Bible-kjv).
- **Embeddings**: [`Xenova/all-MiniLM-L6-v2`](https://huggingface.co/Xenova/all-MiniLM-L6-v2)
  via [transformers.js](https://github.com/xenova/transformers.js) — runs fully
  on-device, no embedding API.
- Answers are AI-generated study aids; always verify against the cited scripture.
