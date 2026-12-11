import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookMarked,
  Bot,
  CheckCircle2,
  Cpu,
  Info,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { fetchSymbolicKb } from "../api";
import { formatMonthLabel } from "../format";
import {
  answerAdvisorQuestion,
  type AdvisorAnswer,
} from "../lib/localRuleSearch";
import type {
  CalculationResult,
  EmployeeProfile,
  SymbolicAdvisory,
  SymbolicKbRule,
} from "../types";

interface Props {
  open: boolean;
  onClose: () => void;
  profile: EmployeeProfile | null;
  result: CalculationResult | null;
  fallbackRules?: SymbolicKbRule[];
}

interface ChatTurn {
  id: string;
  question: string;
  answer: AdvisorAnswer;
}

const QUICK_PROMPTS: string[] = [
  "How much does a Rs. 10,000 missing GP Fund credit cost by retirement?",
  "When does my 35% commuted pension restore?",
  "What is the family pension & tax treatment?",
  "Should I submit the written LPR encashment option?",
];

const SEVERITY_BADGE: Record<
  SymbolicAdvisory["severity"],
  { label: string; badgeClass: string; chipClass: string }
> = {
  action_required: {
    label: "Action Required",
    badgeClass: "bg-rose-100 text-rose-800 ring-1 ring-rose-200",
    chipClass:
      "bg-rose-50 text-rose-900 ring-1 ring-rose-200 hover:bg-rose-100",
  },
  opportunity: {
    label: "Opportunity",
    badgeClass: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200",
    chipClass:
      "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200 hover:bg-emerald-100",
  },
  warning: {
    label: "Warning",
    badgeClass: "bg-amber-100 text-amber-800 ring-1 ring-amber-200",
    chipClass:
      "bg-amber-50 text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100",
  },
  info: {
    label: "Info",
    badgeClass: "bg-slate-100 text-slate-700 ring-1 ring-slate-200",
    chipClass:
      "bg-slate-50 text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100",
  },
};

function SeverityIcon({
  severity,
}: {
  severity: SymbolicAdvisory["severity"];
}) {
  if (severity === "action_required") {
    return <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />;
  }
  if (severity === "opportunity") {
    return <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
  }
  if (severity === "warning") {
    return <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />;
  }
  return <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />;
}

export const AdvisorDrawer: React.FC<Props> = ({
  open,
  onClose,
  profile,
  result,
  fallbackRules = [],
}) => {
  const [kbRules, setKbRules] = useState<SymbolicKbRule[]>(fallbackRules);
  const [kbLoaded, setKbLoaded] = useState<boolean>(false);
  const [kbError, setKbError] = useState<string | null>(null);
  const [input, setInput] = useState<string>("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (fallbackRules.length > 0 && kbRules.length === 0) {
      setKbRules(fallbackRules);
    }
  }, [fallbackRules, kbRules.length]);

  useEffect(() => {
    if (!open || kbLoaded) return;
    let cancelled = false;
    fetchSymbolicKb()
      .then((kb) => {
        if (!cancelled && Array.isArray(kb.rules)) {
          setKbRules(kb.rules);
          setKbLoaded(true);
          setKbError(null);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setKbError(err?.message || "Could not refresh /api/kb; using cached advisories.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, kbLoaded]);

  useEffect(() => {
    setTurns([]);
  }, [profile?.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 160);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      clearTimeout(focusTimer);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (turns.length > 0) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [turns]);

  const askQuestion = (questionText: string, focusRuleId?: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || !profile || !result) return;

    const answer = answerAdvisorQuestion({
      query: trimmed,
      kbRules,
      profile,
      result,
      focusRuleId,
    });

    setTurns((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${prev.length}`,
        question: trimmed,
        answer,
      },
    ]);
    setInput("");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    askQuestion(input);
  };

  const advisories = result?.advisories ?? [];

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end transition-opacity duration-200 ${
        open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
      }`}
      aria-hidden={!open}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-[1px]"
      />

      {/* Slide-over Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Sindh Symbolic Rule Advisor"
        className={`relative w-full max-w-2xl bg-slate-50 shadow-2xl border-l border-slate-200 flex flex-col h-full transition-transform duration-200 ease-out ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Header */}
        <div className="bg-white border-b border-slate-200 px-5 py-4 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Sindh Rule Advisor
                </h2>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                    <Cpu className="w-3 h-3" />
                    Offline BM25 Neuro-Symbolic · Zero API Key
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {kbRules.length > 0
                      ? `${kbRules.length} Sindh KB rules indexed (k1=1.5, b=0.75)`
                      : `${advisories.length} active advisories`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {turns.length > 0 && (
              <button
                type="button"
                onClick={() => setTurns([])}
                title="Clear conversation"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 active:scale-[0.96] transition-transform"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Rule Advisor"
              className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 active:scale-[0.96] transition-transform"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Active Profile Context Banner */}
        <div className="bg-slate-900 text-white px-5 py-3 shrink-0">
          {profile && result ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="text-slate-400">Active Profile: </span>
                <span className="font-semibold text-white">{profile.name}</span>
                <span className="text-slate-400">
                  {" "}
                  · BPS-{profile.current_bps} → BPS-{result.pay_projection.final_bps} ·
                  Retires {formatMonthLabel(result.retirement_ym)}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 tabular-nums">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Grounded in live PKR output
              </span>
            </div>
          ) : (
            <div className="text-xs text-slate-300">
              Waiting for active employee calculation...
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {kbError && (
            <div className="rounded-xl bg-amber-50 ring-1 ring-amber-200 px-3 py-2 text-xs text-amber-800">
              {kbError}
            </div>
          )}

          {/* Active Triggered Advisories Summary */}
          {advisories.length > 0 && (
            <section className="bg-white rounded-2xl p-4 shadow-sm ring-1 ring-slate-200/80 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <BookMarked className="w-3.5 h-3.5 text-indigo-600" />
                  Triggered Advisories for This Profile ({advisories.length})
                </h3>
                <span className="text-[11px] text-slate-400">
                  Click any chip to inspect
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {advisories.map((adv) => {
                  const style = SEVERITY_BADGE[adv.severity];
                  return (
                    <button
                      key={adv.rule_id}
                      type="button"
                      disabled={!profile || !result}
                      onClick={() =>
                        askQuestion(
                          `Explain ${adv.rule_id}: ${adv.title}`,
                          adv.rule_id
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-left transition-transform active:scale-[0.96] disabled:opacity-50 ${style.chipClass}`}
                    >
                      <SeverityIcon severity={adv.severity} />
                      <span className="font-mono text-[10px] font-semibold">
                        {adv.rule_id}
                      </span>
                      <span className="truncate max-w-[220px]">{adv.title}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Quick Prompt Chips */}
          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Quick Audit Questions
            </div>
            <div className="flex flex-wrap gap-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={!profile || !result}
                  onClick={() => askQuestion(prompt)}
                  className="text-left rounded-xl bg-white px-3 py-2 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:ring-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-950 active:scale-[0.96] transition-transform disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </section>

          {/* Q&A History */}
          {turns.length === 0 ? (
            <div className="rounded-2xl bg-white p-6 ring-1 ring-slate-200/80 text-center space-y-2">
              <div className="mx-auto h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900">
                Zero-Hallucination In-Browser Rule Retrieval
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Ask about GP Fund missing-credit compounding, pension restoration
                year, family pension, ITO 2001 tax exemptions, LPR 15-month
                encashment option, or early retirement penalties. Answers are
                synthesized locally from official Sindh rules and your live PKR
                calculations.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {turns.map((turn) => (
                <div key={turn.id} className="space-y-2.5 animate-enter">
                  {/* User Bubble */}
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-slate-900 text-white px-4 py-2.5 text-xs font-medium shadow-sm">
                      {turn.question}
                    </div>
                  </div>

                  {/* Grounded Advisor Card */}
                  <div className="rounded-2xl rounded-tl-sm bg-white p-4 shadow-sm ring-1 ring-slate-200/90 space-y-3">
                    <div className="text-xs font-semibold text-indigo-950 leading-relaxed">
                      {turn.answer.headline}
                    </div>

                    <div className="space-y-2 text-xs text-slate-700 leading-relaxed">
                      {turn.answer.paragraphs.map((p, idx) => (
                        <p key={idx}>{p}</p>
                      ))}
                    </div>

                    {/* Live Calculation Snapshots */}
                    {turn.answer.liveMetrics.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                        {turn.answer.liveMetrics.map((m) => (
                          <div
                            key={m.label}
                            className="rounded-xl bg-slate-50 ring-1 ring-slate-200/80 px-3 py-2"
                          >
                            <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                              {m.label}
                            </div>
                            <div className="mt-0.5 text-xs font-bold text-slate-900 tabular-nums">
                              {m.value}
                            </div>
                            {m.sub && (
                              <div className="text-[10px] text-slate-500 tabular-nums">
                                {m.sub}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Cited Rules */}
                    {turn.answer.citations.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          BM25 Cited Sindh Rules &amp; Authorities
                        </div>
                        <div className="space-y-1.5">
                          {turn.answer.citations.map((cite) => {
                            const sev = SEVERITY_BADGE[cite.severity];
                            return (
                              <div
                                key={cite.rule_id}
                                className="rounded-xl bg-slate-50/80 ring-1 ring-slate-200/70 px-3 py-2 text-[11px] space-y-1"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-white">
                                      {cite.rule_id}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${sev.badgeClass}`}
                                    >
                                      {sev.label}
                                    </span>
                                    {cite.triggered && (
                                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 text-indigo-800">
                                        Triggered
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-slate-400 tabular-nums">
                                    BM25 {cite.score.toFixed(2)}
                                  </span>
                                </div>
                                <div className="font-semibold text-slate-800">
                                  {cite.title}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  Authority: {cite.authority}
                                </div>
                                <div className="text-slate-600">
                                  {cite.recommended_action}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={scrollEndRef} />
            </div>
          )}
        </div>

        {/* Input Footer */}
        <form
          onSubmit={handleSubmit}
          className="bg-white border-t border-slate-200 px-5 py-3.5 shrink-0"
        >
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={!profile || !result}
              placeholder="Ask about GP Fund variance, restoration age, LPR option, tax..."
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!input.trim() || !profile || !result}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-4 py-2.5 text-xs font-semibold hover:bg-indigo-700 disabled:opacity-40 active:scale-[0.96] transition-transform min-h-[40px]"
            >
              <Send className="w-3.5 h-3.5" />
              Ask
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
};
