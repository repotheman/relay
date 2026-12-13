'use client'

import { useEffect, useRef, type FormEvent } from 'react'
import { LockKeyhole, MessageCircle, Send } from 'lucide-react'

export type ChatMessage = { id: string; author: string; text: string; mine: boolean; time: string }

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  messages: ChatMessage[]
  draft: string
  setDraft: (draft: string) => void
  onSubmit: (event: FormEvent) => void
}

export function ChatPanel({ open, onOpenChange, messages, draft, setDraft, onSubmit }: Props) {
  const messagesEndRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])
  return (<>
        {/* ── Chat panel ── */}
        <aside className={`relay-chat absolute inset-2 z-40 flex flex-col rounded-2xl border border-white/10 bg-[#11161d] overflow-hidden lg:static lg:z-auto lg:h-full lg:flex ${open ? '' : 'hidden'}`}>
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5 bg-[#0e1319]">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-semibold text-sm">Room Chat</h2>
                <span className="rounded-full bg-[#f5f3ef]/15 px-2 py-0.5 text-[10px] font-medium text-[#f5f3ef]">Encrypted</span>
              </div>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#82909f]">
                <LockKeyhole className="size-3 text-[#f5f3ef]" /> AES-GCM Encrypted
              </p>
            </div>
            <button
              onClick={() => onOpenChange(false)}
              className="rounded-lg p-1.5 text-[#8d96a3] hover:bg-white/5 hover:text-white transition-colors lg:hidden"
              aria-label="Close chat"
            >
              ×
            </button>
          </div>

          {/* Scrollable messages container */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5 custom-scrollbar">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-sm text-[#68727e] p-4">
                <div className="grid size-12 place-items-center rounded-2xl bg-white/[0.03] border border-white/5 mb-3">
                  <MessageCircle className="size-6 text-[#f5f3ef]" />
                </div>
                <p className="font-medium text-[#f5f3ef]">Encrypted Room Chat</p>
                <p className="mt-1 text-xs max-w-[210px] text-[#8d96a3]">
                  Messages are encrypted with the room ID. Anyone with the room ID can read them.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.mine ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-baseline gap-1.5 px-1 mb-1 text-[11px] text-[#82909f]">
                    <span className="font-medium">{msg.author}</span>
                    <span className="text-[10px] opacity-75">{msg.time}</span>
                  </div>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm break-words whitespace-pre-wrap leading-relaxed shadow-sm ${
                      msg.mine
                        ? 'bg-[#f5f3ef] text-[#0a0d12] rounded-br-xs font-normal font-sans'
                        : 'bg-white/[.08] text-white rounded-bl-xs border border-white/5'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Chat input form */}
          <form onSubmit={onSubmit} className="flex items-center gap-2 border-t border-white/10 p-3 bg-[#0e1319]">
            <input
              aria-label="Message"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type an encrypted message..."
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0b0f14] px-3.5 py-2.5 text-sm text-white placeholder-[#586370] outline-none transition-colors focus:border-[#f5f3ef]"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label="Send message"
              className="grid size-10 place-items-center rounded-xl bg-[#f5f3ef] text-[#0a0d12] disabled:opacity-40 disabled:cursor-not-allowed transition-all hover:bg-[#ffffff] active:scale-95"
            >
              <Send className="size-4" />
            </button>
          </form>
        </aside>

        {/* Mobile chat toggle */}
        <button
          onClick={() => onOpenChange(true)}
          className={`fixed bottom-24 right-4 z-30 grid size-12 place-items-center rounded-full bg-[#f5f3ef] text-[#0a0d12] lg:hidden ${open ? 'hidden' : ''}`}
          aria-label="Open chat"
        >
          <MessageCircle />
        </button>
  </>)
}
