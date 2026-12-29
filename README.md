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
- 🌍 **Bilingual (English / Čeština)** — a language switch in the bottom-left flips the whole app — UI, answers, references, and scripture — between the King James Version and the Czech **Bible kralická** (1613, public domain).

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

## Languages (English & Czech)

A language toggle in the **bottom-left corner** switches the entire experience
between English and Czech. The choice is remembered in `localStorage` (and the
Czech UI is offered automatically on first visit if the browser prefers `cs`).

Switching to Czech changes, in one click:

- **the UI** — every label, hint, suggestion, and status message (`lib/i18n.ts`);
- **the scripture** — verse text and book names come from the **Bible kralická**
  (`Jan 3:16`, `Žalmy 23:1`, …) instead of the KJV;
- **the answers** — the assistant is prompted to reply in Czech and to quote the
  Kralická text it retrieves.

### Bible text: an aligned per-verse overlay, not a re-embed

The Czech text ships as `data/bible.cs.json` — an index-aligned overlay of the
KJV. This works because the Bible kralická and the KJV share the **exact same
versification**: identical 66-book order, 1,189 chapters, and 31,102 verses, so
`verses[i]` in each file is the same reference. `scripts/fetch-bible-cs.mjs`
asserts this alignment and refuses to write if it ever drifts, and the store
disables the overlay unless the counts match — so a verse is never shown in
another verse's place.

**We deliberately reuse the existing English semantic index rather than
re-embedding the Czech corpus:**

- **Semantic search** runs on the English MiniLM vectors. In Czech mode the model
  issues concise *English* topic queries (it's told to in the Czech system
  prompt) and answers from the Czech verse text fed back to it — full retrieval
  quality, grounded and cited in Czech, with no second model.
- **Keyword search** *is* native per-language: a Czech BM25 index (Unicode
  tokenizer + Czech stop-words) is built over the Kralická text, so exact-word
  Czech lookups need no embeddings at all.

This keeps the deployment lean (the overlay adds ~4 MB of text and **zero** extra
model weight or vectors). Re-embedding with a multilingual model — which would
mainly help the no-LLM-key retrieval-only mode do *semantic* Czech search —
remains a clean, additive follow-up: drop in a Czech vector file and select it by
language in `lib/search.ts`.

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
components/App.tsx       # sidebar + thread + composer, localStorage persistence, language switch
lib/
  store.ts               # loads Bible + int8 embeddings (+ Czech overlay) into memory (cached)
  search.ts              # BM25 full-text + int8 cosine vector search + passage lookup (language-aware)
  dot-scan.ts            # the vector scan: WebAssembly SIMD, with the embeddings in its memory
  dot-scan.hex           # its source: machine code, checked with zerolang (`npm test` compares both)
  embedder.ts            # runtime query embedding via bundled local model
  llm.ts                 # OpenAI-compatible client, tool defs + dispatcher, per-language prompts
  i18n.ts                # EN/CS UI + server strings, book names, language persistence
  conversations.ts       # browser localStorage conversation store
scripts/
  fetch-bible.mjs        # builds data/bible.json (KJV, public domain)
  fetch-bible-cs.mjs     # builds data/bible.cs.json (Bible kralická, KJV-aligned overlay)
  build-embeddings.mjs   # builds verse/chapter int8 embedding files
data/                    # bible.json + bible.cs.json + *.i8.bin + embeddings-meta.json (committed)
models/                  # bundled all-MiniLM-L6-v2 ONNX (committed)
```

## Notes

- **Text**: King James Version (public domain), from
  [aruljohn/Bible-kjv](https://github.com/aruljohn/Bible-kjv). Czech text is the
  **Bible kralická** (1613, public domain), via
  [getbible.net](https://getbible.net) (`bkr`).
- **Embeddings**: [`Xenova/all-MiniLM-L6-v2`](https://huggingface.co/Xenova/all-MiniLM-L6-v2)
  via [transformers.js](https://github.com/xenova/transformers.js) — runs fully
  on-device, no embedding API.
- Answers are AI-generated study aids; always verify against the cited scripture.
