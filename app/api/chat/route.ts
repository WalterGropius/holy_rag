// Streaming RAG chat endpoint. Runs an OpenAI-compatible tool-calling loop over
// the four scripture retrieval tools, emitting NDJSON events so the client can
// show live tool activity, citations, and the streamed answer.
//
// Falls back to a pure retrieval answer when no LLM_API_KEY is configured, so
// the app is fully functional out of the box with no keys.

import { NextRequest } from 'next/server';
import {
  SYSTEM_PROMPT,
  chatCompletion,
  runTool,
  hasLLM,
} from '@/lib/llm';
import { vectorSearch } from '@/lib/search';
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
  try {
    const body = await req.json();
    history = Array.isArray(body?.messages) ? body.messages : [];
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
          await retrievalOnly(lastUser.content, send, addCitations);
          send({ type: 'done' });
          controller.close();
          return;
        }

        const messages: ChatMessage[] = [
          { role: 'system', content: SYSTEM_PROMPT },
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
              v: labelForTool(call.function.name, args),
            });
            const { hits, text } = await runTool(call.function.name, args);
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
                content:
                  'Based on the scripture retrieved above, answer my question now with citations.',
              },
            ],
            false
          );
          finalText = wrap.content || 'I was unable to compose an answer.';
        }

        await streamText(finalText, send);
        send({ type: 'done' });
        controller.close();
      } catch (err) {
        send({ type: 'error', v: (err as Error).message });
        // Best-effort graceful fallback to retrieval if the LLM failed.
        try {
          await retrievalOnly(lastUser.content, send, addCitations);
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

function labelForTool(name: string, args: Record<string, unknown>): string {
  const q = String(args.query ?? args.book ?? '');
  switch (name) {
    case 'search_scripture':
      return `Searching scripture for “${q}”…`;
    case 'keyword_search':
      return `Looking up the words “${q}”…`;
    case 'search_chapters':
      return `Finding chapters about “${q}”…`;
    case 'get_passage':
      return `Reading ${args.book} ${args.chapter}…`;
    default:
      return 'Consulting scripture…';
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
  addCitations: (hits: SearchHit[]) => void
) {
  send({ type: 'status', v: `Searching scripture for “${query}”…` });
  const hits = await vectorSearch(query, 6, 'verse');
  addCitations(hits);
  if (hits.length === 0) {
    await streamText(
      'I could not find scripture matching that. Try rephrasing your question.',
      send
    );
    return;
  }
  const intro =
    'Here are the passages most relevant to your question (no LLM key configured, so this is a direct scripture search):\n\n';
  const body = hits.map((h) => `• (${h.ref}) “${h.text}”`).join('\n\n');
  const outro =
    '\n\nSet an LLM_API_KEY (e.g. a free Groq key) to get conversational, synthesized answers.';
  await streamText(intro + body + outro, send);
}
