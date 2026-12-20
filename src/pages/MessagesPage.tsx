import { useEffect, useState } from 'react';
import { MessageSquare, Send, ExternalLink } from 'lucide-react';
import { AuthUser, DirectMessage } from '../types/steamdrop';
import { apiRequest, TELEGRAM_URL, TELEGRAM_HANDLE, timeAgo } from '../lib/api';

interface MessagesPageProps {
  user: AuthUser;
  initialRecipient?: string;
}

export function MessagesPage({ user, initialRecipient = 'Omar' }: MessagesPageProps) {
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [toUsername, setToUsername] = useState(initialRecipient);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setToUsername(initialRecipient);
  }, [initialRecipient]);

  useEffect(() => {
    apiRequest<{ messages: DirectMessage[] }>('/api/messages')
      .then((d) => setMessages(d.messages))
      .catch(() => {});
  }, []);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!text.trim()) return;
    try {
      const res = await apiRequest<{ message: DirectMessage }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify({ toUsername: toUsername.trim(), text: text.trim() }),
      });
      setMessages((prev) => [...prev, res.message]);
      setText('');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Send failed.');
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#14C8A5]/15 text-[#14C8A5]">
            <MessageSquare className="h-5 w-5" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">Messages</h1>
            <p className="text-xs text-slate-400">Direct chat with members & owner</p>
          </div>
        </div>
        <a
          href={TELEGRAM_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="sd-press inline-flex items-center gap-1.5 rounded-xl bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-400 ring-1 ring-sky-500/35 hover:bg-sky-500/25"
        >
          <ExternalLink className="h-3.5 w-3.5" /> Telegram {TELEGRAM_HANDLE}
        </a>
      </div>

      <div className="space-y-3 rounded-[22px] border border-slate-200 bg-white p-5 dark:border-slate-700/70 dark:bg-[#1E293B]">
        <div className="max-h-80 space-y-2.5 overflow-y-auto">
          {messages.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              No messages yet. For fast payments or VIP activation, message {TELEGRAM_HANDLE} on Telegram.
            </p>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl p-3 text-sm ${
                  m.fromUid === user.id
                    ? 'ms-8 bg-[#14C8A5]/15 text-slate-900 dark:text-white'
                    : 'me-8 bg-slate-100 text-slate-800 dark:bg-[#111827] dark:text-slate-200'
                }`}
              >
                <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-bold text-[#14C8A5]">{m.fromName}</span>
                  <span>{timeAgo(m.createdAt)}</span>
                </div>
                <p>{m.text}</p>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSend} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
          <input
            value={toUsername}
            onChange={(e) => setToUsername(e.target.value)}
            placeholder="Recipient username (e.g. Omar)"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
          />
          <div className="flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a message..."
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
            />
            <button
              type="submit"
              className="sd-press inline-flex items-center gap-1.5 rounded-xl bg-[#14C8A5] px-4 py-2.5 text-sm font-extrabold text-[#0B1120]"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
          {err && <p className="text-xs font-semibold text-red-400">{err}</p>}
        </form>
      </div>
    </div>
  );
}
