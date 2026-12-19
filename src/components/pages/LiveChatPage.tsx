import { useEffect, useRef, useState } from 'react';
import { ArrowUp, X } from 'lucide-react';
import { ASSETS } from '../../data';
import type { ChatMessage } from '../../types';
import { SafeImage } from '../ui/Primitives';

const QUICK_REPLIES = [
  'Check MacBook Air stock',
  'Trade-in credit details',
  'Express pickup hours',
];

export function LiveChatHeader({ onClose }: { onClose: () => void }) {
  return (
    <header className="shrink-0 relative z-30 bg-light-surface-container-lowest border-b border-light-outline-variant">
      <div className="max-w-3xl mx-auto px-4 md:px-6 py-3 flex items-center gap-3">
        <SafeImage
          src={ASSETS.avatarSpecialist}
          alt="Apple Specialist Afdila"
          fallbackLabel="AF"
          className="w-10 h-10 rounded-full object-cover shrink-0 bg-light-surface-container-low"
        />
        <div className="min-w-0 flex-1 flex flex-col">
          <h1 className="truncate text-[15px] font-semibold tracking-[-0.1px] text-light-on-surface">
            Afdila
          </h1>
          <span className="text-[12px] text-light-on-tertiary-container font-medium">Online</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close live chat"
          className="inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface hover:bg-light-surface-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary transition-colors shrink-0"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}

export function LiveChatComposer({ onSendMessage }: { onSendMessage: (text: string) => void }) {
  const [draft, setDraft] = useState('');

  const submit = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    onSendMessage(clean);
    setDraft('');
  };

  return (
    <div className="shrink-0 relative z-30 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant">
      <div className="max-w-3xl mx-auto px-4 md:px-6 pt-2.5 pb-3 flex flex-col gap-2">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {QUICK_REPLIES.map((qr) => (
            <button
              key={qr}
              type="button"
              onClick={() => submit(qr)}
              className="shrink-0 min-h-[34px] px-3 rounded-full bg-light-surface-container-lowest border border-light-outline-variant hover:border-light-primary text-[12px] font-medium text-light-on-surface whitespace-nowrap transition-colors"
            >
              {qr}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(draft);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Message Apple Specialist"
            placeholder="Hello"
            className="flex-1 h-11 px-4 rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:ring-2 focus:ring-light-primary"
          />
          <button
            type="submit"
            aria-label="Send message"
            className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary shrink-0 transition-colors"
          >
            <ArrowUp className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}

interface LiveChatPageProps {
  messages: ChatMessage[];
}

export function LiveChatPage({ messages }: LiveChatPageProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  return (
    <div className="max-w-3xl mx-auto px-4 md:px-6 py-4 md:py-6 flex flex-col gap-3">
      {messages.length === 0 && (
        <div className="self-center px-4 py-2 rounded-full bg-light-surface-container text-light-on-surface-variant text-[12px] font-medium">
          Start a conversation with Apple TRX
        </div>
      )}

      {messages.map((msg) =>
        msg.sender === 'specialist' ? (
          <div key={msg.id} className="max-w-[82%] md:max-w-[70%] self-start flex flex-col gap-1">
            <div className="p-3 rounded-[16px] rounded-tl-[6px] bg-light-surface-container-lowest text-light-on-surface shadow-card-sm">
              <p className="text-[15px] leading-[21px] text-pretty">{msg.text}</p>
            </div>
            <span className="text-[12px] font-medium text-light-on-surface-variant tabular-nums">
              {msg.timestamp}
            </span>
          </div>
        ) : (
          <div key={msg.id} className="max-w-[82%] md:max-w-[70%] self-end flex flex-col items-end gap-1">
            <div className="p-3 rounded-[16px] rounded-tr-[6px] bg-light-primary text-light-on-primary shadow-card-sm">
              <p className="text-[15px] leading-[21px] text-pretty">{msg.text}</p>
            </div>
            <span className="text-[12px] font-medium text-light-on-surface-variant tabular-nums">
              {msg.timestamp}
            </span>
          </div>
        )
      )}

      <div ref={bottomRef} />
    </div>
  );
}
