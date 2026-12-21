import React, { useEffect, useRef, useState } from 'react';
import { Send, ShieldAlert, ShieldCheck, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { formatClock } from '../lib/ballStyle.js';

export function ChatPanel({ matchId, messages, setMessages, user, onOpenAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setNotice(null);
    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        body: { text: trimmed },
      });
      setText('');
      if (res.message) {
        setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      }
    } catch (err) {
      if (err.status === 422) {
        setNotice({ type: 'moderation', text: `Blocked by AI moderation (422): ${err.message}` });
      } else if (err.status === 429) {
        setNotice({ type: 'ratelimit', text: 'Rate limit reached (5 msgs / 10s). Wait a moment before sending again.' });
      } else {
        setNotice({ type: 'error', text: err.message });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col h-[350px]">
      <div className="mb-2 flex items-center justify-between text-[10px] text-slate-400">
        <span className="inline-flex items-center gap-1 text-emerald-400/90 font-medium">
          <ShieldCheck className="h-3 w-3" /> AI-moderated live chat
        </span>
        <span className="font-mono text-slate-500">Limit: 5 / 10s</span>
      </div>

      {/* Messages list */}
      <div
        className="flex-1 space-y-2 overflow-y-auto rounded-xl border border-borderSubtle bg-obsidian/60 p-3"
        role="log"
        aria-label="Live fan chat"
      >
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">
            Be the first fan to drop a reaction!
          </div>
        ) : (
          messages.map((m) => {
            const isMine = user && m.userId === user.id;
            return (
              <div
                key={m.id}
                className={`rounded-lg px-2.5 py-1.5 text-xs ${
                  isMine ? 'bg-emerald-500/15 border border-emerald-500/25 ml-6' : 'bg-surface border border-borderSubtle/70 mr-6'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="font-semibold text-slate-200 flex items-center gap-1">
                    {m.userName}
                    {m.userRole === 'admin' && (
                      <span className="rounded bg-amber-500/20 px-1 text-[8px] font-bold uppercase text-amber-300">
                        Admin
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-slate-500">{formatClock(m.createdAt)}</span>
                </div>
                <p className="mt-0.5 break-words text-slate-200">{m.text}</p>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Moderation / Rate limit alert */}
      {notice && (
        <div
          role="alert"
          className={`mt-2 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${
            notice.type === 'moderation'
              ? 'border-red-500/50 bg-red-500/15 text-red-200'
              : 'border-amber-500/50 bg-amber-500/15 text-amber-200'
          }`}
        >
          {notice.type === 'moderation' ? (
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Input form */}
      <form onSubmit={handleSend} className="mt-2.5 flex gap-2">
        <input
          type="text"
          value={text}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Cheer your team…' : 'Sign in to join fan chat…'}
          aria-label="Chat message"
          className="flex-1 rounded-xl border border-borderSubtle bg-surface px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || (user && !text.trim())}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-300"
          aria-label="Send message"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
