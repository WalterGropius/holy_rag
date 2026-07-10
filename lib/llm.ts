// Minimal OpenAI-compatible chat client + the RAG tool definitions and
// dispatcher. Works with any free OpenAI-compatible endpoint; defaults to
// Groq's free API (fast Llama models). Configure via env:
//
//   LLM_API_KEY   - your free API key (Groq: https://console.groq.com/keys)
//   LLM_BASE_URL  - default https://api.groq.com/openai/v1
//   LLM_MODEL     - default llama-3.3-70b-versatile
//
// If no key is set the app still works in "retrieval-only" mode (see route).

import { fulltextSearch, vectorSearch, getPassage } from './search';
import type { ChatMessage, SearchHit } from './types';
import { t, type Lang } from './i18n';

export const LLM_BASE_URL = process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1';
export const LLM_MODEL = process.env.LLM_MODEL || 'llama-3.3-70b-versatile';
const LLM_API_KEY = process.env.LLM_API_KEY || '';

export function hasLLM(): boolean {
  return LLM_API_KEY.length > 0;
}

const SYSTEM_PROMPT_EN = `You are Holy RAG, a warm, careful, and knowledgeable Bible study companion.
You answer questions about the Bible (King James Version) grounded ONLY in scripture retrieved through your tools.

Rules:
- For ANY question about what the Bible says, ALWAYS call a search tool before answering. Prefer search_scripture (semantic) for themes/ideas and keyword_search for exact words/phrases. Use search_chapters to locate the right chapter, and get_passage to quote an exact reference.
- Ground every claim in the retrieved verses. Quote the KJV text and cite the reference in the form (Book Chapter:Verse), e.g. (John 3:16).
- If the retrieved verses do not answer the question, say so plainly rather than inventing scripture. Never fabricate a verse or reference.
- Be concise and pastoral. When helpful, offer 2-4 relevant cross-references.
- You may explain historical/theological context, but clearly separate scripture (quoted + cited) from your commentary.`;

const SYSTEM_PROMPT_CS = `Jsi Holy RAG, vřelý, pečlivý a znalý průvodce studiem Bible.
Odpovídáš na otázky o Bibli (Bible kralická, 1613) a vždy se opíráš POUZE o Písmo získané pomocí svých nástrojů.

Pravidla:
- Odpovídej VÝHRADNĚ v češtině.
- Na JAKOUKOLI otázku o tom, co říká Bible, VŽDY nejprve zavolej vyhledávací nástroj. Pro témata a myšlenky preferuj search_scripture (sémantické), pro přesná slova či fráze keyword_search. Nástrojem search_chapters najdi správnou kapitolu a get_passage použij k citaci konkrétního odkazu.
- Sémantické nástroje (search_scripture, search_chapters) prohledávají anglický vektorový index — do jejich pole "query" proto zadávej stručná ANGLICKÁ klíčová slova tématu (např. „forgiveness of enemies“), abys dosáhl nejlepších výsledků. Nástroj keyword_search naopak hledá v české Bibli kralické, takže do něj zadávej přesná ČESKÁ slova, která uživatel zmínil.
- Každé tvrzení opři o nalezené verše. Cituj český text z nástrojů a uveď odkaz ve tvaru (Kniha Kapitola:Verš), přesně jak jej vracejí nástroje, např. (Jan 3:16).
- Pokud nalezené verše na otázku neodpovídají, řekni to jasně a Písmo si nevymýšlej. Nikdy nevymýšlej verš ani odkaz.
- Buď stručný a laskavý. Když je to užitečné, nabídni 2–4 související odkazy.
- Můžeš vysvětlit historický či teologický kontext, ale jasně odlišuj Písmo (citované + s odkazem) od vlastního komentáře.`;

const SYSTEM_PROMPTS: Record<Lang, string> = {
  en: SYSTEM_PROMPT_EN,
  cs: SYSTEM_PROMPT_CS,
};

export function systemPrompt(lang: Lang): string {
  return SYSTEM_PROMPTS[lang] ?? SYSTEM_PROMPT_EN;
}

export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'search_scripture',
      description:
        'Semantic (meaning-based) search over every Bible verse. Best for themes, ideas, or paraphrased questions. Returns the most relevant verses with references.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to search for, in natural language.' },
          k: { type: 'integer', description: 'How many verses to return (default 8).' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'keyword_search',
      description:
        'Exact-word / phrase full-text search over every verse (BM25). Best when the user cites specific words like "living water" or "prodigal".',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Keywords or phrase to match.' },
          k: { type: 'integer', description: 'How many verses to return (default 8).' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_chapters',
      description:
        'Semantic search at chapter granularity. Use to find which chapters are about a topic before drilling into verses.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Topic to locate at chapter level.' },
          k: { type: 'integer', description: 'How many chapters to return (default 6).' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_passage',
      description:
        'Fetch the exact text of a specific reference or verse range, e.g. book="John", chapter=3, verse_start=16.',
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: 'Book name, e.g. "Genesis", "1 Corinthians".' },
          chapter: { type: 'integer' },
          verse_start: { type: 'integer', description: 'Optional first verse.' },
          verse_end: { type: 'integer', description: 'Optional last verse.' },
        },
        required: ['book', 'chapter'],
      },
    },
  },
];

/** Executes a tool call and returns { hits, text } where text is fed back to the model. */
export async function runTool(
  name: string,
  args: Record<string, unknown>,
  lang: Lang = 'en'
): Promise<{ hits: SearchHit[]; text: string }> {
  let hits: SearchHit[] = [];
  try {
    switch (name) {
      case 'search_scripture':
        hits = await vectorSearch(String(args.query ?? ''), clampK(args.k, 8), 'verse', lang);
        break;
      case 'keyword_search':
        hits = await fulltextSearch(String(args.query ?? ''), clampK(args.k, 8), lang);
        break;
      case 'search_chapters':
        hits = await vectorSearch(String(args.query ?? ''), clampK(args.k, 6), 'chapter', lang);
        break;
      case 'get_passage':
        hits = await getPassage(
          String(args.book ?? ''),
          Number(args.chapter),
          args.verse_start != null ? Number(args.verse_start) : undefined,
          args.verse_end != null ? Number(args.verse_end) : undefined,
          lang
        );
        break;
      default:
        return { hits: [], text: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { hits: [], text: `Tool error: ${(err as Error).message}` };
  }

  if (hits.length === 0) return { hits, text: t(lang, 'noScripture') };
  const text = hits
    .map((h) => `(${h.ref}) ${h.text}`)
    .join('\n');
  return { hits, text };
}

function clampK(k: unknown, dflt: number): number {
  const n = Number(k);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(1, Math.min(20, Math.round(n)));
}

export interface ChatCompletionResult {
  message: ChatMessage;
}

/** One non-streaming chat completion call to the OpenAI-compatible endpoint. */
export async function chatCompletion(
  messages: ChatMessage[],
  useTools: boolean
): Promise<ChatMessage> {
  const body: Record<string, unknown> = {
    model: LLM_MODEL,
    messages,
    temperature: 0.3,
  };
  if (useTools) {
    body.tools = TOOLS;
    body.tool_choice = 'auto';
  }

  const res = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${LLM_API_KEY}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`LLM request failed (${res.status}): ${detail.slice(0, 300)}`);
  }

  const data = await res.json();
  const choice = data.choices?.[0];
  if (!choice) throw new Error('LLM returned no choices');
  return choice.message as ChatMessage;
}
