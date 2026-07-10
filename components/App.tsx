'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Conversation,
  UIMessage,
  Citation,
  loadConversations,
  saveConversations,
  newConversation,
  titleFrom,
  uid,
} from '@/lib/conversations';
import {
  BOOKS_EN,
  BOOKS_CS,
  LANGS,
  SUGGESTIONS,
  loadLang,
  saveLang,
  t,
  type Lang,
} from '@/lib/i18n';

export default function App() {
  const [convos, setConvos] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [lang, setLangState] = useState<Lang>('en');
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Load persisted language + conversations on mount.
  useEffect(() => {
    setLangState(loadLang());
    const loaded = loadConversations();
    if (loaded.length) {
      setConvos(loaded);
      setActiveId(loaded[0].id);
    } else {
      const c = newConversation();
      setConvos([c]);
      setActiveId(c.id);
    }
  }, []);

  // Reflect language on the document + persist it.
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.title = `Holy RAG — ${t(lang, 'tagline')}`;
    }
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    saveLang(l);
  }, []);

  // Persist conversations on change.
  useEffect(() => {
    if (convos.length) saveConversations(convos);
  }, [convos]);

  const active = useMemo(
    () => convos.find((c) => c.id === activeId),
    [convos, activeId]
  );

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [active?.messages, status, scrollToBottom]);

  const updateActive = useCallback(
    (fn: (c: Conversation) => Conversation) => {
      setConvos((prev) =>
        prev.map((c) => (c.id === activeId ? fn(c) : c))
      );
    },
    [activeId]
  );

  const startNew = useCallback(() => {
    const c = newConversation();
    setConvos((prev) => [c, ...prev]);
    setActiveId(c.id);
    setSidebarOpen(false);
  }, []);

  const deleteConvo = useCallback(
    (id: string) => {
      setConvos((prev) => {
        const next = prev.filter((c) => c.id !== id);
        if (next.length === 0) {
          const c = newConversation();
          setActiveId(c.id);
          return [c];
        }
        if (id === activeId) setActiveId(next[0].id);
        return next;
      });
    },
    [activeId]
  );

  const send = useCallback(
    async (text: string) => {
      const content = text.trim();
      if (!content || streaming) return;

      const userMsg: UIMessage = { id: uid(), role: 'user', content };
      const assistantMsg: UIMessage = {
        id: uid(),
        role: 'assistant',
        content: '',
        citations: [],
      };

      // Snapshot the history we send to the server (before mutating state).
      const priorMessages =
        active?.messages.map((m) => ({ role: m.role, content: m.content })) ?? [];

      updateActive((c) => ({
        ...c,
        title:
          c.messages.length === 0 ? titleFrom(content) : c.title,
        messages: [...c.messages, userMsg, assistantMsg],
        updatedAt: Date.now(),
      }));
      setInput('');
      setStreaming(true);
      setStatus(t(lang, 'consulting'));

      const patchAssistant = (fn: (m: UIMessage) => UIMessage) =>
        updateActive((c) => ({
          ...c,
          messages: c.messages.map((m) => (m.id === assistantMsg.id ? fn(m) : m)),
          updatedAt: Date.now(),
        }));

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [...priorMessages, { role: 'user', content }],
            lang,
          }),
        });
        if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const handleEvent = (evt: any) => {
          if (evt.type === 'token') {
            patchAssistant((m) => ({ ...m, content: m.content + evt.v }));
          } else if (evt.type === 'status') {
            setStatus(evt.v);
          } else if (evt.type === 'citation') {
            const cite: Citation = {
              ref: evt.v.ref,
              text: evt.v.text,
              score: evt.v.score,
            };
            patchAssistant((m) =>
              m.citations?.some((c) => c.ref === cite.ref)
                ? m
                : { ...m, citations: [...(m.citations ?? []), cite] }
            );
          } else if (evt.type === 'error') {
            patchAssistant((m) => ({
              ...m,
              content:
                m.content + (m.content ? '\n\n' : '') + `⚠️ ${evt.v}`,
            }));
          }
        };

        // Read the NDJSON stream.
        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let nl;
          while ((nl = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (!line) continue;
            try {
              handleEvent(JSON.parse(line));
            } catch {
              /* ignore partial */
            }
          }
        }
      } catch (err) {
        patchAssistant((m) => ({
          ...m,
          content:
            (m.content ? m.content + '\n\n' : '') +
            `⚠️ ${(err as Error).message}`,
        }));
      } finally {
        setStreaming(false);
        setStatus('');
      }
    },
    [active, streaming, updateActive, lang]
  );

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    send(input);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send(input);
    }
  };

  // Auto-grow textarea.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 180) + 'px';
  }, [input]);

  const messages = active?.messages ?? [];
  const showEmpty = messages.length === 0;
  const suggestions = SUGGESTIONS[lang];

  return (
    <div className="app">
      {sidebarOpen && (
        <div className="scrim" onClick={() => setSidebarOpen(false)} />
      )}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand">
          <span className="logo">✝️</span>
          <span className="name">
            Holy RAG
            <small>{t(lang, 'tagline')}</small>
          </span>
        </div>
        <button className="new-btn" onClick={startNew}>
          ＋ {t(lang, 'newConversation')}
        </button>
        <div className="convo-list">
          {convos.map((c) => (
            <div
              key={c.id}
              className={`convo ${c.id === activeId ? 'active' : ''}`}
              onClick={() => {
                setActiveId(c.id);
                setSidebarOpen(false);
              }}
            >
              <span className="title">
                {c.title === 'New conversation'
                  ? t(lang, 'newConversation')
                  : c.title}
              </span>
              <button
                className="del"
                title={t(lang, 'delete')}
                onClick={(e) => {
                  e.stopPropagation();
                  deleteConvo(c.id);
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <div className="sidebar-foot">{t(lang, 'sidebarFoot')}</div>
        <div className="lang-switch" role="group" aria-label={t(lang, 'language')}>
          <span className="lang-globe" aria-hidden="true">
            🌐
          </span>
          {LANGS.map((l) => (
            <button
              key={l}
              type="button"
              className={`lang-opt ${l === lang ? 'active' : ''}`}
              aria-pressed={l === lang}
              onClick={() => setLang(l)}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
      </aside>

      <main className="main">
        <button
          className="menu-btn"
          onClick={() => setSidebarOpen((v) => !v)}
          aria-label={t(lang, 'menu')}
        >
          ☰
        </button>

        <div className="messages" ref={scrollRef}>
          {showEmpty ? (
            <div className="empty">
              <h1>{t(lang, 'emptyTitle')}</h1>
              <p>{t(lang, 'emptyBody')}</p>
              <div className="suggestions">
                {suggestions.map((s, i) => (
                  <button
                    key={i}
                    className="suggestion"
                    onClick={() => send(`${s.t} ${s.b}`)}
                  >
                    <b>{s.t}</b> {s.b}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="thread">
              {messages.map((m) => (
                <MessageView key={m.id} m={m} lang={lang} />
              ))}
              {streaming && status && (
                <div className="thread-status status">
                  <span className="dots">
                    <span>•</span>
                    <span>•</span>
                    <span>•</span>
                  </span>
                  {status}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="composer-wrap">
          <form className="composer" onSubmit={onSubmit}>
            <textarea
              ref={taRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={t(lang, 'composerPlaceholder')}
              rows={1}
            />
            <button
              className="send"
              type="submit"
              disabled={streaming || !input.trim()}
              aria-label={t(lang, 'send')}
            >
              {streaming ? '…' : '↑'}
            </button>
          </form>
          <div className="composer-hint">{t(lang, 'composerHint')}</div>
        </div>
      </main>
    </div>
  );
}

function MessageView({ m, lang }: { m: UIMessage; lang: Lang }) {
  return (
    <div className={`msg ${m.role}`}>
      <div className="avatar">{m.role === 'user' ? '🧑' : '✝️'}</div>
      <div className="body">
        <div className="content">{highlightRefs(m.content)}</div>
        {m.role === 'assistant' && m.citations && m.citations.length > 0 && (
          <div className="citations">
            <div className="citations-head">{t(lang, 'citationsHead')}</div>
            {m.citations.map((c) => (
              <div className="cite" key={c.ref}>
                <div className="cite-ref">{c.ref}</div>
                <div className="cite-text">{c.text}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Highlight inline references like (John 3:16) or (Jan 3:16) / (1 Corinthians
// 13:4-7) in either language. Built from the known book names so both English
// and Czech references the model writes get styled.
const BOOK_ALT = Array.from(new Set([...BOOKS_EN, ...BOOKS_CS]))
  .sort((a, b) => b.length - a.length)
  .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');
const REF_SPLIT = new RegExp(
  `(\\((?:${BOOK_ALT})\\s\\d+:\\d+(?:-\\d+)?\\))`,
  'g'
);
const REF_TEST = new RegExp(`^\\((?:${BOOK_ALT})\\s\\d+:\\d+(?:-\\d+)?\\)$`);

function highlightRefs(text: string): React.ReactNode {
  if (!text) return text;
  const parts = text.split(REF_SPLIT);
  return parts.map((part, i) =>
    REF_TEST.test(part) ? (
      <span className="ref" key={i}>
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}
