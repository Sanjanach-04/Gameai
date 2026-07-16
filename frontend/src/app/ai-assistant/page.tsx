"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import {
  Bot,
  Send,
  User,
  Sparkles,
  Loader2,
  Info,
  ChevronRight,
  Database,
  Bug,
  Layers,
  TrendingUp,
  Clock,
  Lightbulb,
  RotateCcw,
  AlertTriangle,
  X,
  Copy,
  CheckCheck,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
  intent?: string;
  evidence?: string[];
  suggestions?: string[];
  timestamp: Date;
}

interface ContextSnapshot {
  total_sessions: number;
  total_levels: number;
  total_bugs: number;
  has_real_data: boolean;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ── Suggested starter prompts ─────────────────────────────────────────────────

const STARTER_PROMPTS = [
  { icon: TrendingUp,  label: "Why is Level 7 difficult?",        color: "text-amber-400",  bg: "bg-amber-950/30 border-amber-800/50 hover:bg-amber-950/50" },
  { icon: Lightbulb,  label: "Which level uses the most hints?",  color: "text-cyan-400",   bg: "bg-cyan-950/30 border-cyan-800/50 hover:bg-cyan-950/50" },
  { icon: RotateCcw,  label: "Why are users dropping off?",        color: "text-rose-400",   bg: "bg-rose-950/30 border-rose-800/50 hover:bg-rose-950/50" },
  { icon: Layers,     label: "Compare Build A and Build B.",       color: "text-blue-400",   bg: "bg-blue-950/30 border-blue-800/50 hover:bg-blue-950/50" },
  { icon: Bug,        label: "What bugs are affecting players?",   color: "text-violet-400", bg: "bg-violet-950/30 border-violet-800/50 hover:bg-violet-950/50" },
  { icon: TrendingUp, label: "Which is the hardest level overall?", color: "text-emerald-400", bg: "bg-emerald-950/30 border-emerald-800/50 hover:bg-emerald-950/50" },
];

const INTENT_LABELS: Record<string, string> = {
  level_difficulty: "Level Analysis",
  build_comparison: "Build Comparison",
  hint_analysis:    "Hint Analysis",
  player_dropoff:   "Drop-off Analysis",
  bug_analysis:     "Bug Analysis",
  general:          "General",
};

const INTENT_COLORS: Record<string, string> = {
  level_difficulty: "bg-amber-950/40 border-amber-700/50 text-amber-400",
  build_comparison: "bg-blue-950/40 border-blue-700/50 text-blue-400",
  hint_analysis:    "bg-cyan-950/40 border-cyan-700/50 text-cyan-400",
  player_dropoff:   "bg-rose-950/40 border-rose-700/50 text-rose-400",
  bug_analysis:     "bg-violet-950/40 border-violet-700/50 text-violet-400",
  general:          "bg-slate-900 border-slate-700 text-slate-400",
};

// ── Markdown-lite renderer ─────────────────────────────────────────────────────
function RenderAnswer({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  const lines = text.split("\n");

  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-slate-200">
      {lines.map((line, i) => {
        if (line.startsWith("- ") || line.startsWith("• ")) {
          const content = line.replace(/^[-•]\s+/, "");
          return (
            <div key={i} className="flex items-start gap-2">
              <span className="text-cyan-500 flex-shrink-0 mt-0.5">•</span>
              <span dangerouslySetInnerHTML={{ __html: boldify(content) }} />
            </div>
          );
        }
        if (/^\d+\.\s/.test(line)) {
          const num = line.match(/^(\d+)\./)?.[1];
          const content = line.replace(/^\d+\.\s+/, "");
          return (
            <div key={i} className="flex items-start gap-2">
              <span className="text-violet-400 flex-shrink-0 font-bold text-[10px] mt-0.5 w-4">{num}.</span>
              <span dangerouslySetInnerHTML={{ __html: boldify(content) }} />
            </div>
          );
        }
        if (line.trim() === "") return <div key={i} className="h-1" />;
        if (line.startsWith("==") || line.startsWith("**") && line.endsWith("**")) {
          return (
            <p key={i} className="font-bold text-slate-100"
              dangerouslySetInnerHTML={{ __html: boldify(line) }} />
          );
        }
        return (
          <p key={i} dangerouslySetInnerHTML={{ __html: boldify(line) }} />
        );
      })}
    </div>
  );
}

function boldify(text: string): string {
  return text.replace(/\*\*([^*]+)\*\*/g, '<strong class="text-slate-100 font-semibold">$1</strong>');
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function AiAssistantPage() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "init",
      role: "assistant",
      text: "Hello! I'm **GameQA Copilot** — your AI-powered QA analyst.\n\nI can answer questions about level difficulty, hint usage, player drop-off, bug patterns, and build comparisons — all grounded in real gameplay data from your test sessions.\n\nTry one of the starter prompts below, or type your own question.",
      timestamp: new Date(),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [context, setContext] = useState<ContextSnapshot | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load context snapshot
  useEffect(() => {
    fetch(`${API_BASE}/api/ai/context`)
      .then((r) => r.ok ? r.json() : null)
      .then((d) => d && setContext(d))
      .catch(() => {});
  }, []);

  // Auto-scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const sendMessage = useCallback(async (text: string) => {
    if (!text.trim() || loading) return;
    const userMsg: Message = {
      id: Date.now().toString(),
      role: "user",
      text: text.trim(),
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    // Build history for context
    const history = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.text,
    }));

    try {
      const res = await fetch(`${API_BASE}/api/ai/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text.trim(),
          conversation_history: history,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const assistantMsg: Message = {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          text: data.answer,
          intent: data.intent,
          evidence: data.evidence,
          suggestions: data.suggestions,
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, assistantMsg]);

        // Refresh context snapshot
        if (data.context_snapshot) {
          setContext(data.context_snapshot);
        }
      } else {
        throw new Error("API error");
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 2).toString(),
          role: "assistant",
          text: "I had trouble reaching the backend. Please make sure the server is running and try again.",
          timestamp: new Date(),
        },
      ]);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }, [loading, messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const clearChat = () => {
    setMessages([{
      id: "init-" + Date.now(),
      role: "assistant",
      text: "Chat cleared. Ask me anything about your game's QA data!",
      timestamp: new Date(),
    }]);
  };

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto flex flex-col gap-4 h-[calc(100vh-6rem)]">

        {/* ─── Header ─── */}
        <div className="flex items-center justify-between bg-[#0F131E] border border-slate-800/80 rounded-2xl px-5 py-4 shadow-xl flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-cyan-500/30 flex items-center justify-center">
              <Bot className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h1 className="font-bold text-slate-100 text-sm">GameQA Copilot</h1>
              <p className="text-[10px] text-slate-500">AI QA Assistant · Grounded in gameplay metrics</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Context indicator */}
            {context && (
              <div className="hidden sm:flex items-center gap-3 text-[10px] text-slate-500 bg-slate-900/60 border border-slate-800 rounded-xl px-3 py-2">
                <div className="flex items-center gap-1">
                  <Database className="w-3 h-3 text-cyan-500" />
                  <span>{context.total_sessions} sessions</span>
                </div>
                <div className="w-px h-3 bg-slate-700" />
                <div className="flex items-center gap-1">
                  <Layers className="w-3 h-3 text-blue-400" />
                  <span>{context.total_levels} levels</span>
                </div>
                <div className="w-px h-3 bg-slate-700" />
                <div className="flex items-center gap-1">
                  <Bug className="w-3 h-3 text-rose-400" />
                  <span>{context.total_bugs} bugs</span>
                </div>
                {!context.has_real_data && (
                  <span className="px-1.5 py-0.5 bg-amber-950/40 border border-amber-800/40 text-amber-400 rounded text-[9px] font-bold">DEMO</span>
                )}
              </div>
            )}
            <span className="flex items-center gap-1 text-[9px] font-bold text-violet-400 bg-violet-950/30 border border-violet-800/30 px-2 py-1 rounded-lg uppercase">
              <Sparkles className="w-2.5 h-2.5" />
              AI Engine
            </span>
            <button
              onClick={clearChat}
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-600 hover:text-slate-300 transition-colors cursor-pointer"
              title="Clear chat"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* ─── Chat area ─── */}
        <div className="flex-1 bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden flex flex-col">

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">

            {/* Starter prompts (shown when only the init message exists) */}
            {messages.length === 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
                {STARTER_PROMPTS.map(({ icon: Icon, label, color, bg }) => (
                  <button
                    key={label}
                    onClick={() => sendMessage(label)}
                    className={`flex items-center gap-2.5 px-4 py-3 border rounded-xl text-left text-xs font-semibold cursor-pointer transition-all ${bg} ${color}`}
                  >
                    <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                    {label}
                  </button>
                ))}
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-3 ${msg.role === "user" ? "flex-row-reverse" : ""}`}
              >
                {/* Avatar */}
                <div
                  className={`w-8 h-8 rounded-xl flex-shrink-0 flex items-center justify-center ${
                    msg.role === "user"
                      ? "bg-blue-600 text-white"
                      : "bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-cyan-500/30 text-cyan-400"
                  }`}
                >
                  {msg.role === "user" ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                </div>

                {/* Bubble */}
                <div className={`max-w-[80%] space-y-2 ${msg.role === "user" ? "items-end" : "items-start"} flex flex-col`}>
                  <div
                    className={`px-4 py-3 rounded-2xl text-xs leading-relaxed ${
                      msg.role === "user"
                        ? "bg-blue-600 text-white rounded-tr-none"
                        : "bg-[#080B11] border border-slate-800/60 rounded-tl-none"
                    }`}
                  >
                    {msg.role === "user" ? (
                      <p>{msg.text}</p>
                    ) : (
                      <RenderAnswer text={msg.text} />
                    )}
                  </div>

                  {/* Assistant metadata row */}
                  {msg.role === "assistant" && msg.intent && (
                    <div className="flex flex-wrap items-start gap-2 px-1">
                      {/* Intent badge */}
                      <span className={`text-[9px] font-bold px-2 py-0.5 rounded border ${INTENT_COLORS[msg.intent] ?? INTENT_COLORS.general}`}>
                        {INTENT_LABELS[msg.intent] ?? msg.intent}
                      </span>

                      {/* Copy button */}
                      <button
                        onClick={() => handleCopy(msg.id, msg.text)}
                        className="p-0.5 text-slate-600 hover:text-slate-300 transition-colors cursor-pointer"
                        title="Copy answer"
                      >
                        {copiedId === msg.id ? (
                          <CheckCheck className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  )}

                  {/* Evidence chips */}
                  {msg.role === "assistant" && msg.evidence && msg.evidence.length > 0 && (
                    <div className="px-1 space-y-1">
                      <p className="text-[9px] text-slate-600 uppercase font-semibold tracking-wider flex items-center gap-1">
                        <Info className="w-2.5 h-2.5" /> Evidence
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.evidence.map((ev, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 bg-slate-900/80 border border-slate-800 rounded text-[9px] text-slate-400 font-mono"
                          >
                            {ev}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Suggestion pills */}
                  {msg.role === "assistant" && msg.suggestions && msg.suggestions.length > 0 && (
                    <div className="px-1 space-y-1.5">
                      <p className="text-[9px] text-slate-600 uppercase font-semibold tracking-wider">Follow-up</p>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.suggestions.map((s, i) => {
                          const isQuestion = s.startsWith("Ask:");
                          return (
                            <button
                              key={i}
                              onClick={() => isQuestion ? sendMessage(s.replace(/^Ask:\s*/, "")) : undefined}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-semibold transition-all ${
                                isQuestion
                                  ? "bg-slate-900 border-slate-700 text-slate-300 hover:border-cyan-700/60 hover:text-cyan-300 cursor-pointer"
                                  : "bg-slate-900/50 border-slate-800 text-slate-500 cursor-default"
                              }`}
                            >
                              {isQuestion ? <ChevronRight className="w-2.5 h-2.5" /> : <Info className="w-2.5 h-2.5" />}
                              {s}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Timestamp */}
                  <p className="text-[9px] text-slate-700 px-1">
                    {msg.timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
              </div>
            ))}

            {/* Thinking indicator */}
            {loading && (
              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-xl flex-shrink-0 bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                  <Bot className="w-4 h-4 animate-pulse" />
                </div>
                <div className="px-4 py-3 bg-[#080B11] border border-slate-800/60 rounded-2xl rounded-tl-none">
                  <div className="flex items-center gap-2">
                    <Loader2 className="w-3 h-3 animate-spin text-cyan-500" />
                    <span className="text-slate-500 text-xs italic">Analysing gameplay data...</span>
                  </div>
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* ─── Input ─── */}
          <form
            onSubmit={handleSubmit}
            className="p-4 border-t border-slate-800/80 bg-slate-900/20 flex gap-3 flex-shrink-0"
          >
            <div className="flex-1 relative">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about levels, bugs, player drop-off, builds..."
                className="w-full bg-[#080B11] border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:border-cyan-600/50 pr-12"
                disabled={loading}
              />
              {input && (
                <button
                  type="button"
                  onClick={() => setInput("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600 hover:text-slate-400 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="p-2.5 bg-gradient-to-r from-cyan-600 to-blue-600 hover:opacity-90 disabled:opacity-40 text-white rounded-xl flex items-center justify-center cursor-pointer transition-all shadow-md disabled:cursor-not-allowed"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        </div>
      </div>
    </DashboardLayout>
  );
}
