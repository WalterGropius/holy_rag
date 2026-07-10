// Streaming RAG chat endpoint. Runs an OpenAI-compatible tool-calling loop over
// the four scripture retrieval tools, emitting NDJSON events so the client can
// show live tool activity, citations, and the streamed answer.
//
// Falls back to a pure retrieval answer when no LLM_API_KEY is configured, so
// the app is fully functional out of the box with no keys.
//
// The request carries a `lang` ('en' | 'cs'): it selects the system prompt,
// localizes tool activity + retrieval copy, and makes every returned reference
// and verse come back in that language (KJV / Bible kralická).

import { NextRequest } from 'next/server';
import {
  systemPrompt,
  chatCompletion,
  runTool,
  hasLLM,
} from '@/lib/llm';
import { vectorSearch, fulltextSearch } from '@/lib/search';
import { coerceLang, t, fmt, type Lang } from '@/lib/i18n';
import type { ChatMessage, SearchHit } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_TOOL_ROUNDS = 4;

interface ClientMessage {
  role: 'user' | 'assistant';
  content: string;
}

function encoder() {
  return new TextEncoder();
}

function ndjson(obj: unknown): Uint8Array {
  return encoder().encode(JSON.stringify(obj) + '\n');
}

export async function POST(req: NextRequest) {
  let history: ClientMessage[];
  let lang: Lang = 'en';
  try {
    const body = await req.json();
    history = Array.isArray(body?.messages) ? body.messages : [];
    lang = coerceLang(body?.lang);
  } catch {
    return new Response('Bad request', { status: 400 });
  }

  // Trim to a reasonable window of recent turns.
  const recent = history.slice(-12).filter((m) => m.content?.trim());
  const lastUser = [...recent].reverse().find((m) => m.role === 'user');
  if (!lastUser) return new Response('No user message', { status: 400 });

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(ndjson(obj));
      const allCitations = new Map<string, SearchHit>();
      const addCitations = (hits: SearchHit[]) => {
        for (const h of hits) {
          if (!allCitations.has(h.ref)) {
            allCitations.set(h.ref, h);
            send({ type: 'citation', v: h });
          }
        }
      };

      try {
        if (!hasLLM()) {
          await retrievalOnly(lastUser.content, send, addCitations, lang);
          send({ type: 'done' });
          controller.close();
          return;
        }

        const messages: ChatMessage[] = [
          { role: 'system', content: systemPrompt(lang) },
          ...recent.map((m) => ({ role: m.role, content: m.content } as ChatMessage)),
        ];

        let finalText = '';
        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
          const useTools = round < MAX_TOOL_ROUNDS - 1;
          const assistant = await chatCompletion(messages, useTools);
          messages.push(assistant);

          const toolCalls = assistant.tool_calls ?? [];
          if (toolCalls.length === 0) {
            finalText = assistant.content || '';
            break;
          }

          for (const call of toolCalls) {
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(call.function.arguments || '{}');
            } catch {
              /* ignore malformed args */
            }
            send({
              type: 'status',
              v: labelForTool(call.function.name, args, lang),
            });
            const { hits, text } = await runTool(call.function.name, args, lang);
            addCitations(hits);
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.function.name,
              content: text,
            });
          }
        }

        if (!finalText) {
          // Model kept calling tools; ask once more without tools for a summary.
          const wrap = await chatCompletion(
            [
              ...messages,
              {
                role: 'user',
                content: t(lang, 'wrapPrompt'),
              },
            ],
            false
          );
          finalText = wrap.content || t(lang, 'answerFallback');
        }

        await streamText(finalText, send);
        send({ type: 'done' });
        controller.close();
      } catch (err) {
        send({ type: 'error', v: (err as Error).message });
        // Best-effort graceful fallback to retrieval if the LLM failed.
        try {
          await retrievalOnly(lastUser.content, send, addCitations, lang);
        } catch {
          /* noop */
        }
        send({ type: 'done' });
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
}

function labelForTool(
  name: string,
  args: Record<string, unknown>,
  lang: Lang
): string {
  const q = String(args.query ?? '');
  switch (name) {
    case 'search_scripture':
      return fmt(t(lang, 'toolSearchScripture'), { q });
    case 'keyword_search':
      return fmt(t(lang, 'toolKeyword'), { q });
    case 'search_chapters':
      return fmt(t(lang, 'toolChapters'), { q });
    case 'get_passage':
      return fmt(t(lang, 'toolPassage'), {
        book: String(args.book ?? ''),
        chapter: String(args.chapter ?? ''),
      });
    default:
      return t(lang, 'toolDefault');
  }
}

async function streamText(text: string, send: (o: unknown) => void) {
  // Emit in word-ish chunks for a natural typing feel.
  const parts = text.match(/\S+\s*/g) ?? [text];
  for (const p of parts) {
    send({ type: 'token', v: p });
  }
}

async function retrievalOnly(
  query: string,
  send: (o: unknown) => void,
  addCitations: (hits: SearchHit[]) => void,
  lang: Lang
) {
  send({ type: 'status', v: fmt(t(lang, 'toolSearchScripture'), { q: query }) });
  // No LLM to translate the query into the English vector space, so in Czech
  // mode use the native Czech keyword index; English keeps semantic search.
  const hits =
    lang === 'cs'
      ? await fulltextSearch(query, 6, 'cs')
      : await vectorSearch(query, 6, 'verse', 'en');
  addCitations(hits);
  if (hits.length === 0) {
    await streamText(t(lang, 'retrievalNoMatch'), send);
    return;
  }
  const quote = (s: string) => (lang === 'cs' ? `„${s}“` : `"${s}"`);
  const intro = t(lang, 'retrievalIntro');
  const body = hits.map((h) => `• (${h.ref}) ${quote(h.text)}`).join('\n\n');
  const outro = t(lang, 'retrievalOutro');
  await streamText(intro + body + outro, send);
}
