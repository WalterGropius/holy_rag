// Bilingual (English / Czech) UI + server copy for Holy RAG. A single source of
// truth for every user-facing string in both languages, importable from the
// client (components/App.tsx) and the server (api route). Keep this free of any
// `window`/DOM access at module scope so it is safe on the server.

export type Lang = 'en' | 'cs';
export const LANGS: readonly Lang[] = ['en', 'cs'] as const;
export const DEFAULT_LANG: Lang = 'en';

export function isLang(x: unknown): x is Lang {
  return x === 'en' || x === 'cs';
}

export function coerceLang(x: unknown): Lang {
  return isLang(x) ? x : DEFAULT_LANG;
}

// Book names in canonical KJV order (index-aligned). The English set matches
// data/bible.json; the Czech set matches data/bible.cs.json (Bible kralická).
// Used server-side to localize references and client-side to highlight inline
// citations the model writes in prose.
export const BOOKS_EN: readonly string[] = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua',
  'Judges', 'Ruth', '1 Samuel', '2 Samuel', '1 Kings', '2 Kings',
  '1 Chronicles', '2 Chronicles', 'Ezra', 'Nehemiah', 'Esther', 'Job',
  'Psalms', 'Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Isaiah',
  'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos',
  'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai',
  'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke', 'John', 'Acts',
  'Romans', '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians',
  'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians',
  '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James',
  '1 Peter', '2 Peter', '1 John', '2 John', '3 John', 'Jude', 'Revelation',
];

export const BOOKS_CS: readonly string[] = [
  'Genesis', 'Exodus', 'Leviticus', 'Numeri', 'Deuteronomium', 'Jozue',
  'Soudců', 'Rút', '1 Samuel', '2 Samuel', '1 Královská', '2 Královská',
  '1 Paralipomenon', '2 Paralipomenon', 'Ezdráš', 'Nehemjáš', 'Ester', 'Job',
  'Žalmy', 'Přísloví', 'Kazatel', 'Píseň písní', 'Izajáš', 'Jeremjáš',
  'Pláč Jeremjášův', 'Ezechiel', 'Daniel', 'Ozeáš', 'Joel', 'Amos',
  'Abdijáš', 'Jonáš', 'Micheáš', 'Nahum', 'Habakuk', 'Sofonjáš', 'Haggeus',
  'Zacharjáš', 'Malachiáš', 'Matouš', 'Markus', 'Lukáš', 'Jan',
  'Skutky apoštolské', 'Římanům', '1 Korintským', '2 Korintským',
  'Galaťanům', 'Efezským', 'Filipským', 'Koloským', '1 Tesalonickým',
  '2 Tesalonickým', '1 Timoteovi', '2 Timoteovi', 'Titovi', 'Filemonovi',
  'Židům', 'Jakub', '1 Petr', '2 Petr', '1 Jan', '2 Jan', '3 Jan', 'Juda',
  'Zjevení',
];

export function booksFor(lang: Lang): readonly string[] {
  return lang === 'cs' ? BOOKS_CS : BOOKS_EN;
}

interface Dict {
  // Sidebar / shell
  tagline: string;
  newConversation: string;
  sidebarFoot: string;
  language: string;
  langShort: string; // code shown on the language toggle
  // Empty state
  emptyTitle: string;
  emptyBody: string;
  // Composer
  composerPlaceholder: string;
  composerHint: string;
  send: string;
  menu: string;
  delete: string;
  // Thread
  citationsHead: string;
  consulting: string;
  // Server: tool activity labels (with {q}/{book}/{chapter} placeholders)
  toolSearchScripture: string;
  toolKeyword: string;
  toolChapters: string;
  toolPassage: string;
  toolDefault: string;
  // Server: retrieval-only (no LLM key) copy
  retrievalIntro: string;
  retrievalOutro: string;
  retrievalNoMatch: string;
  // Server: LLM loop copy
  wrapPrompt: string;
  answerFallback: string;
  noScripture: string;
}

export const MESSAGES: Record<Lang, Dict> = {
  en: {
    tagline: 'The ChatGPT of the Bible',
    newConversation: 'New conversation',
    sidebarFoot:
      'Answers are grounded in the King James Version via full-text & semantic search. Conversations are saved only in your browser.',
    language: 'Language',
    langShort: 'EN',
    emptyTitle: 'Ask anything about the Bible',
    emptyBody:
      'Every answer is grounded in scripture and cited, using full-text and semantic search across all 31,102 verses and 1,189 chapters of the King James Version.',
    composerPlaceholder: 'Ask about a verse, theme, story, or teaching…',
    composerHint:
      'Holy RAG can make mistakes. Always verify with the cited scripture.',
    send: 'Send',
    menu: 'Menu',
    delete: 'Delete',
    citationsHead: 'Scripture referenced',
    consulting: 'Consulting scripture…',
    toolSearchScripture: 'Searching scripture for “{q}”…',
    toolKeyword: 'Looking up the words “{q}”…',
    toolChapters: 'Finding chapters about “{q}”…',
    toolPassage: 'Reading {book} {chapter}…',
    toolDefault: 'Consulting scripture…',
    retrievalIntro:
      'Here are the passages most relevant to your question (no LLM key configured, so this is a direct scripture search):\n\n',
    retrievalOutro:
      '\n\nSet an LLM_API_KEY (e.g. a free Groq key) to get conversational, synthesized answers.',
    retrievalNoMatch:
      'I could not find scripture matching that. Try rephrasing your question.',
    wrapPrompt:
      'Based on the scripture retrieved above, answer my question now with citations.',
    answerFallback: 'I was unable to compose an answer.',
    noScripture: 'No matching scripture found.',
  },
  cs: {
    tagline: 'ChatGPT nad Biblí',
    newConversation: 'Nová konverzace',
    sidebarFoot:
      'Odpovědi vycházejí z Bible kralické (1613) prostřednictvím fulltextového a sémantického vyhledávání. Konverzace se ukládají pouze ve vašem prohlížeči.',
    language: 'Jazyk',
    langShort: 'CS',
    emptyTitle: 'Zeptejte se na cokoli z Bible',
    emptyBody:
      'Každá odpověď vychází z Písma a je opatřena citací — díky fulltextovému a sémantickému vyhledávání ve všech 31 102 verších a 1 189 kapitolách Bible kralické.',
    composerPlaceholder: 'Zeptejte se na verš, téma, příběh nebo učení…',
    composerHint:
      'Holy RAG se může mýlit. Vždy si ověřte citované Písmo.',
    send: 'Odeslat',
    menu: 'Nabídka',
    delete: 'Smazat',
    citationsHead: 'Citované Písmo',
    consulting: 'Nahlížím do Písma…',
    toolSearchScripture: 'Hledám v Písmu „{q}“…',
    toolKeyword: 'Vyhledávám slova „{q}“…',
    toolChapters: 'Hledám kapitoly o „{q}“…',
    toolPassage: 'Čtu {book} {chapter}…',
    toolDefault: 'Nahlížím do Písma…',
    retrievalIntro:
      'Zde jsou pasáže nejrelevantnější k vaší otázce (není nastaven klíč k LLM, jde tedy o přímé vyhledávání v Písmu):\n\n',
    retrievalOutro:
      '\n\nNastavením proměnné LLM_API_KEY (např. bezplatný klíč Groq) získáte konverzační, souhrnné odpovědi.',
    retrievalNoMatch:
      'Nenašel jsem odpovídající Písmo. Zkuste prosím otázku přeformulovat.',
    wrapPrompt:
      'Na základě výše nalezeného Písma nyní odpověz na mou otázku a uveď citace.',
    answerFallback: 'Nepodařilo se mi sestavit odpověď.',
    noScripture: 'Nebylo nalezeno odpovídající Písmo.',
  },
};

export function t(lang: Lang, key: keyof Dict): string {
  return (MESSAGES[lang] ?? MESSAGES.en)[key];
}

/** Fill {name} placeholders in a template string. */
export function fmt(
  tmpl: string,
  vars: Record<string, string | number>
): string {
  return tmpl.replace(/\{(\w+)\}/g, (_, k) =>
    vars[k] == null ? '' : String(vars[k])
  );
}

export interface Suggestion {
  t: string;
  b: string;
}

export const SUGGESTIONS: Record<Lang, Suggestion[]> = {
  en: [
    { t: 'What does the Bible say about', b: 'forgiving your enemies?' },
    { t: 'Explain the parable of', b: 'the prodigal son.' },
    { t: 'Find verses about', b: 'hope in times of fear.' },
    { t: 'Compare faith and works', b: 'in the book of James.' },
  ],
  cs: [
    { t: 'Co říká Bible o', b: 'odpuštění nepřátelům?' },
    { t: 'Vysvětli podobenství o', b: 'marnotratném synu.' },
    { t: 'Najdi verše o', b: 'naději v časech strachu.' },
    { t: 'Porovnej víru a skutky', b: 'v listu Jakubově.' },
  ],
};

// ---------------------------------------------------------------------------
// Client-side language persistence (guarded — safe to import on the server).
// ---------------------------------------------------------------------------

const LANG_KEY = 'holy-rag:lang:v1';

export function loadLang(): Lang {
  if (typeof window === 'undefined') return DEFAULT_LANG;
  try {
    const saved = window.localStorage.getItem(LANG_KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* ignore */
  }
  // First visit: honor the browser's preferred language.
  try {
    if (navigator.language?.toLowerCase().startsWith('cs')) return 'cs';
  } catch {
    /* ignore */
  }
  return DEFAULT_LANG;
}

export function saveLang(lang: Lang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* quota / private mode — ignore */
  }
}
