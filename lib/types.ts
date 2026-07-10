export interface Verse {
  i: number;
  ref: string; // e.g. "John 3:16"
  book: string;
  bi: number; // book index 0..65
  chapter: number;
  verse: number;
  text: string;
}

export interface Chapter {
  ci: number;
  ref: string; // e.g. "John 3"
  book: string;
  bi: number;
  chapter: number;
  verseStart: number; // inclusive verse index
  verseEnd: number; // inclusive verse index
}

export interface Bible {
  books: string[];
  verses: Verse[];
  chapters: Chapter[];
}

export interface EmbeddingsMeta {
  model: string;
  dim: number;
  numVerses: number;
  numChapters: number;
  quant: string;
  pooling: string;
  normalized: boolean;
}

export interface SearchHit {
  ref: string;
  book: string;
  chapter: number;
  verse: number;
  text: string;
  score: number;
}

export type ChatRole = 'user' | 'assistant' | 'system' | 'tool';

export interface ChatMessage {
  role: ChatRole;
  content: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
