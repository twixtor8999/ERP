import React, { useState, useRef, useEffect } from "react";
import { ArrowLeft, Bot, Send, Sparkles, User, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { apiClient } from "@/lib/api/client";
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
  "How much did we pay for vehicle trips on Nov 5?",
  "What is our return loss on Nov 5?",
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

export const AiAssistantPage: React.FC = () => {
  const navigate = useNavigate();
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Hello! I am your **in-house ERP AI Brain**. Ask me anything about **Profit (with/excl. GST)**, **Vehicle Trip Costs**, **Returns & Losses**, **Cash/QR Collection**, **Stock**, or an **Order No (`ORD-1040`)** — all answers come directly from live PostgreSQL.",
      suggestions: DEFAULT_PROMPTS,
    },
  ]);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const askQuestion = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: q,
    };
    setMessages((prev) => [...prev, userMsg]);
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
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: `Error: ${msg}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void askQuestion(input);
  };

  return (
    <div className="max-w-5xl mx-auto h-[calc(100vh-5.5rem)] flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-center justify-between bg-white px-4 py-3 rounded-xl border border-slate-200 shadow-2xs shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="bg-[#0f2d59] hover:bg-slate-900 text-white px-3 py-1.5 rounded-lg flex items-center gap-1.5 font-bold text-xs cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-base font-black text-slate-900 leading-tight">PK AI Assistant</h1>
              <p className="text-[11px] text-slate-500 font-medium">
                100% In-House PostgreSQL ERP Brain · Zero External APIs
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Chat Thread */}
      <div className="flex-1 overflow-y-auto bg-white rounded-xl border border-slate-200 p-4 space-y-4 shadow-2xs">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex gap-3 ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {m.role === "assistant" && (
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                <Bot className="w-4 h-4" />
              </div>
            )}

            <div
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed space-y-3 ${
                m.role === "user"
                  ? "bg-[#0f2d59] text-white rounded-tr-sm"
                  : "bg-slate-50 border border-slate-200 text-slate-700 rounded-tl-sm"
              }`}
            >
              {m.period && m.role === "assistant" && (
                <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                  {m.period}
                </div>
              )}

              <div className={m.role === "user" ? "font-medium" : ""}>
                {m.role === "assistant" ? renderFormattedText(m.text) : m.text}
              </div>

              {m.metrics && m.metrics.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  {m.metrics.map((met, idx) => (
                    <div
                      key={idx}
                      className="bg-white rounded-lg border border-slate-200 px-2.5 py-2 shadow-2xs"
                    >
                      <div className="text-[10px] font-semibold text-slate-500 truncate">
                        {met.label}
                      </div>
                      <div className="text-xs font-black text-slate-900 font-mono mt-0.5">
                        {met.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {m.suggestions && m.suggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {m.suggestions.map((sug, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void askQuestion(sug)}
                      disabled={loading}
                      className="px-2.5 py-1 rounded-full bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-[11px] font-semibold text-slate-700 hover:text-indigo-700 transition cursor-pointer"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {m.role === "user" && (
              <div className="w-8 h-8 rounded-lg bg-[#0f2d59] text-white flex items-center justify-center shrink-0 mt-0.5">
                <User className="w-4 h-4" />
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
            Querying PostgreSQL...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask e.g. 'What is Nov 5 profit with GST?' or 'Vehicle trips on Nov 5'..."
          className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-900"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-4 py-2 rounded-lg flex items-center gap-1.5 text-xs font-bold cursor-pointer transition"
        >
          <Send className="w-3.5 h-3.5" /> Ask
        </button>
      </form>
    </div>
  );
};
