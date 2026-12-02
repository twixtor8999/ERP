import React, { useState, useRef, useEffect } from "react";
import { ArrowLeft, Bot, Send, Sparkles, User, Loader2 } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth.store";
import { isWildcardAdmin } from "@/lib/permissions/screenAccess";
import { toast } from "sonner";

interface AiMetric {
  label: string;
  value: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  period?: string;
  metrics?: AiMetric[];
  suggestions?: string[];
}

const DEFAULT_PROMPTS = [
  "What is today's profit?",
  "What is Nov 5 profit?",
  "What is Nov 5 profit with GST?",
  "Vehicle trips on Nov 5",
  "Returns on Nov 5",
  "Current stock summary",
];

function renderFormattedText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, idx) =>
    p.startsWith("**") && p.endsWith("**") ? (
      <strong key={idx} className="font-bold text-slate-900">
        {p.slice(2, -2)}
      </strong>
    ) : (
      <React.Fragment key={idx}>{p}</React.Fragment>
    )
  );
}

function RobotAvatar() {
  return (
    <svg viewBox="0 0 64 64" className="w-11 h-11 sm:w-14 sm:h-14" fill="none" aria-hidden="true">
      {/* Antenna */}
      <line x1="32" y1="6" x2="32" y2="14" stroke="#A5F3FC" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="5" r="3.5" fill="#22D3EE" />
      {/* Head */}
      <rect x="12" y="14" width="40" height="32" rx="11" fill="#FFFFFF" />
      {/* Visor */}
      <rect x="17" y="21" width="30" height="16" rx="6" fill="#0F2D59" />
      {/* Eyes */}
      <circle cx="25" cy="29" r="3" fill="#22D3EE" />
      <circle cx="39" cy="29" r="3" fill="#22D3EE" />
      {/* Smile */}
      <path d="M26 41c2.5 2 9.5 2 12 0" stroke="#4F46E5" strokeWidth="2.5" strokeLinecap="round" />
      {/* Ears */}
      <rect x="7" y="24" width="5" height="10" rx="2.5" fill="#A5F3FC" />
      <rect x="52" y="24" width="5" height="10" rx="2.5" fill="#A5F3FC" />
    </svg>
  );
}

export const FloatingAiAssistant: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Hi! I am your **PK AI ERP Brain**. Ask about **Profit (with/excl. GST)**, **Vehicle Trip Costs**, **Returns**, **Cash/QR**, **Stock**, or an **Order No (`ORD-1040`)**.",
      suggestions: DEFAULT_PROMPTS,
    },
  ]);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, loading, isOpen]);

  if (!isWildcardAdmin(user)) {
    return null;
  }

  const askQuestion = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || loading) return;

    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: q }]);
    setInput("");
    setLoading(true);

    try {
      const res = await apiClient.post<{
        answer: string;
        period?: string;
        metrics?: AiMetric[];
        suggestions?: string[];
      }>("/api/v1/admin/ai-assistant/query", { question: q });

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: res.data.answer,
          period: res.data.period,
          metrics: res.data.metrics || [],
          suggestions: res.data.suggestions || [],
        },
      ]);
    } catch (err: any) {
      const msg = err?.response?.data?.detail || "Failed to query ERP AI Assistant";
      toast.error(msg);
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: "assistant", text: `Error: ${msg}` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void askQuestion(input);
  };

  if (!isOpen) {
    return (
      <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="group flex items-center gap-2 focus:outline-none cursor-pointer"
          aria-label="Open PK AI Assistant"
        >
          <span className="px-3.5 py-1.5 rounded-full bg-white border border-indigo-300 shadow-lg text-sm font-black text-indigo-700 animate-bounce">
            Hi!
          </span>
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#0f2d59] to-indigo-600 shadow-2xl hover:shadow-xl border-2 border-cyan-300/80 flex items-center justify-center transition-transform group-hover:scale-105">
            <RobotAvatar />
          </div>
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-2 sm:inset-auto sm:bottom-5 sm:right-5 sm:w-[410px] sm:h-[560px] sm:max-h-[85vh] z-50 flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
      {/* Header with Back arrow */}
      <div className="flex items-center justify-between gap-2 bg-[#0f2d59] text-white px-3 py-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition cursor-pointer shrink-0"
            aria-label="Back from AI Assistant"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="w-4 h-4 text-cyan-300 shrink-0" />
            <span className="text-xs font-black truncate">PK AI Assistant</span>
          </div>
        </div>
        <span className="text-[10px] font-semibold text-cyan-200 shrink-0">Live DB</span>
      </div>

      {/* Chat Thread */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-slate-50/50">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex gap-2 ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {m.role === "assistant" && (
              <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                <Bot className="w-3.5 h-3.5" />
              </div>
            )}

            <div
              className={`max-w-[85%] rounded-2xl px-3 py-2.5 text-xs leading-relaxed space-y-2 ${
                m.role === "user"
                  ? "bg-[#0f2d59] text-white rounded-tr-sm"
                  : "bg-white border border-slate-200 text-slate-700 rounded-tl-sm shadow-2xs"
              }`}
            >
              {m.period && m.role === "assistant" && (
                <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                  {m.period}
                </div>
              )}

              <div>{m.role === "assistant" ? renderFormattedText(m.text) : m.text}</div>

              {m.metrics && m.metrics.length > 0 && (
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  {m.metrics.map((met, idx) => (
                    <div
                      key={idx}
                      className="bg-slate-50 rounded-lg border border-slate-200 px-2 py-1.5"
                    >
                      <div className="text-[10px] font-semibold text-slate-500 truncate">
                        {met.label}
                      </div>
                      <div className="text-[11px] font-black text-slate-900 font-mono">
                        {met.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {m.suggestions && m.suggestions.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {m.suggestions.map((sug, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void askQuestion(sug)}
                      disabled={loading}
                      className="px-2 py-0.5 rounded-full bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-[10px] font-semibold text-slate-700 hover:text-indigo-700 transition cursor-pointer"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {m.role === "user" && (
              <div className="w-7 h-7 rounded-lg bg-[#0f2d59] text-white flex items-center justify-center shrink-0 mt-0.5">
                <User className="w-3.5 h-3.5" />
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
            Reading PostgreSQL...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 bg-white p-2.5 border-t border-slate-200 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about profit, trips, returns..."
          className="flex-1 min-w-0 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-900"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-3 py-2 rounded-lg flex items-center gap-1 text-xs font-bold cursor-pointer transition shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};
