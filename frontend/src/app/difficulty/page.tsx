"use client";

import React, { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import {
  TrendingUp,
  RefreshCw,
  Sliders,
  BarChart2,
  Clock,
  Lightbulb,
  RotateCcw,
  Layers,
  Zap,
  ChevronDown,
  ChevronUp,
  Info,
  Play,
  Loader2,
  AlertCircle,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

interface LevelSummary {
  level: number;
  session_count: number;
  avg_score: number;
  avg_score_pct: number;
  label: string;
  color: string;
  avg_completion_time: number;
  avg_hints: number;
  avg_add_row: number;
  avg_retries: number;
  avg_moves: number;
}

interface DifficultyReport {
  generated_at: string;
  session_count: number;
  is_mock?: boolean;
  overall: {
    label: string;
    score: number;
    score_pct: number;
    color: string;
    description: string;
  };
  distribution: Record<string, number>;
  averages: {
    completion_time: number;
    hints_used: number;
    add_row_usage: number;
    retries: number;
    moves: number;
  };
  level_breakdown: LevelSummary[];
  weights: Record<string, number>;
}

interface CustomResult {
  label: string;
  score: number;
  score_pct: number;
  color: string;
  description: string;
  contributions: Record<string, { raw: number; normalized: number; weight: number; contribution: number }>;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const LABEL_ORDER = ["Very Easy", "Easy", "Medium", "Hard", "Very Hard"];

const LABEL_STYLES: Record<string, { badge: string; bar: string; text: string }> = {
  "Very Easy": { badge: "bg-emerald-950/50 border-emerald-700/60 text-emerald-400", bar: "bg-emerald-500", text: "text-emerald-400" },
  "Easy":      { badge: "bg-blue-950/50 border-blue-700/60 text-blue-400",           bar: "bg-blue-500",    text: "text-blue-400" },
  "Medium":    { badge: "bg-amber-950/40 border-amber-700/50 text-amber-400",         bar: "bg-amber-400",   text: "text-amber-400" },
  "Hard":      { badge: "bg-orange-950/40 border-orange-700/50 text-orange-400",      bar: "bg-orange-500",  text: "text-orange-400" },
  "Very Hard": { badge: "bg-red-950/50 border-red-700/60 text-red-400",               bar: "bg-red-500",     text: "text-red-400" },
};

const METRIC_ICONS: Record<string, React.ElementType> = {
  completion_time: Clock,
  hints_used: Lightbulb,
  add_row_usage: Layers,
  retries: RotateCcw,
  moves: Zap,
};

const METRIC_LABELS: Record<string, string> = {
  completion_time: "Completion Time",
  hints_used: "Hints Used",
  add_row_usage: "Add Row Usage",
  retries: "Retries",
  moves: "Moves",
};

const METRIC_UNITS: Record<string, string> = {
  completion_time: "s",
  hints_used: "",
  add_row_usage: "",
  retries: "",
  moves: "",
};

// ── Page ──────────────────────────────────────────────────────────────────────

export default function DifficultyPage() {
  const [report, setReport] = useState<DifficultyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expandedLevel, setExpandedLevel] = useState<number | null>(null);

  // Custom analyzer state
  const [customInputs, setCustomInputs] = useState({
    completion_time: 120,
    hints_used: 2,
    add_row_usage: 3,
    retries: 1,
    moves: 40,
  });
  const [customResult, setCustomResult] = useState<CustomResult | null>(null);
  const [customLoading, setCustomLoading] = useState(false);

  const fetchReport = useCallback(async (mock = false) => {
    setRefreshing(true);
    try {
      const res = await fetch(`${API_BASE}/api/difficulty/report?is_mock=${mock}`);
      if (res.ok) {
        const data = await res.json();
        setReport(data);
      }
    } catch (e) {
      console.error("Failed to fetch difficulty report:", e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchReport(true); // start with mock data so page is never empty
  }, [fetchReport]);

  const handleCustomAnalyze = async () => {
    setCustomLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/difficulty/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(customInputs),
      });
      if (res.ok) {
        const data = await res.json();
        setCustomResult(data);
      }
    } catch (e) {
      console.error("Custom analysis error:", e);
    } finally {
      setCustomLoading(false);
    }
  };

  const totalSessions = report?.session_count ?? 0;

  // Score bar gauge component
  const ScoreGauge = ({ pct, color }: { pct: number; color: string }) => (
    <div className="relative h-2 w-full bg-slate-800 rounded-full overflow-hidden">
      <div
        className="absolute top-0 left-0 h-full rounded-full transition-all duration-700"
        style={{ width: `${Math.min(100, pct)}%`, backgroundColor: color }}
      />
    </div>
  );

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-7xl mx-auto">

        {/* ─── Header ─── */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-amber-400" />
              Level Difficulty Analysis
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Classifies each level from <span className="text-emerald-400 font-semibold">Very Easy</span> to <span className="text-red-400 font-semibold">Very Hard</span> using completion time, hints, retries, moves, and add-row usage.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {report?.is_mock && (
              <span className="px-2 py-1 bg-amber-950/40 border border-amber-800/50 text-amber-400 text-[10px] font-bold rounded-lg">
                DEMO DATA
              </span>
            )}
            <button
              onClick={() => fetchReport(false)}
              disabled={refreshing}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 border border-slate-800 text-slate-400 rounded-xl text-xs font-semibold hover:text-white hover:bg-slate-800 transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Load Live Data
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-32">
            <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
          </div>
        ) : report ? (
          <>
            {/* ─── Overall Card ─── */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Overall difficulty */}
              <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-300 flex items-center gap-2">
                    <BarChart2 className="w-4 h-4 text-amber-400" />
                    Overall Difficulty
                  </h3>
                  <span className="text-xs text-slate-500">{totalSessions} sessions</span>
                </div>

                <div className="flex flex-col items-center gap-3 py-4">
                  {/* Big score ring */}
                  <div
                    className="w-28 h-28 rounded-full border-4 flex items-center justify-center shadow-lg"
                    style={{ borderColor: report.overall.color }}
                  >
                    <div className="text-center">
                      <p className="text-2xl font-bold text-slate-100">{report.overall.score_pct.toFixed(0)}</p>
                      <p className="text-[9px] text-slate-500 font-mono">/ 100</p>
                    </div>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full border text-xs font-bold ${LABEL_STYLES[report.overall.label]?.badge ?? "bg-slate-900 border-slate-700 text-slate-400"}`}
                  >
                    {report.overall.label}
                  </span>
                  <p className="text-slate-400 text-xs text-center leading-relaxed">{report.overall.description}</p>
                </div>
              </div>

              {/* Distribution chart */}
              <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
                <h3 className="text-sm font-bold text-slate-300 mb-5 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-cyan-400" />
                  Label Distribution
                </h3>
                <div className="space-y-3">
                  {LABEL_ORDER.map((label) => {
                    const count = report.distribution[label] ?? 0;
                    const pct = totalSessions > 0 ? (count / totalSessions) * 100 : 0;
                    const style = LABEL_STYLES[label];
                    return (
                      <div key={label}>
                        <div className="flex justify-between items-center mb-1">
                          <span className={`text-xs font-semibold ${style.text}`}>{label}</span>
                          <span className="text-slate-500 text-[10px] font-mono">{count} ({pct.toFixed(0)}%)</span>
                        </div>
                        <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-700 ${style.bar}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Metric averages */}
              <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
                <h3 className="text-sm font-bold text-slate-300 mb-5 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-violet-400" />
                  Average Metrics
                </h3>
                <div className="space-y-3.5">
                  {Object.entries(report.averages).map(([key, val]) => {
                    const Icon = METRIC_ICONS[key] ?? Info;
                    const weight = report.weights[key] ?? 0;
                    return (
                      <div key={key} className="flex items-center gap-3">
                        <div className="w-7 h-7 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center flex-shrink-0">
                          <Icon className="w-3.5 h-3.5 text-slate-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-400 text-[10px] font-semibold truncate">{METRIC_LABELS[key]}</span>
                            <span className="text-slate-200 text-[10px] font-mono flex-shrink-0">
                              {typeof val === "number" ? val.toFixed(1) : val}{METRIC_UNITS[key]}
                            </span>
                          </div>
                          <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-violet-500/70 rounded-full"
                              style={{ width: `${Math.round(weight * 100)}%` }}
                            />
                          </div>
                          <p className="text-slate-600 text-[9px] mt-0.5">Weight: {Math.round(weight * 100)}%</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* ─── Per-Level Breakdown ─── */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
              <div className="p-5 border-b border-slate-800/80">
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-cyan-400" />
                  Per-Level Difficulty Breakdown
                  <span className="ml-auto text-[10px] text-slate-500 font-normal">{report.level_breakdown.length} levels</span>
                </h3>
              </div>

              {/* Col headers */}
              <div className="hidden sm:grid grid-cols-12 px-5 py-2.5 text-[10px] font-semibold text-slate-500 uppercase tracking-widest border-b border-slate-800/40">
                <div className="col-span-1">Level</div>
                <div className="col-span-2">Label</div>
                <div className="col-span-3">Score</div>
                <div className="col-span-1 text-center">Sessions</div>
                <div className="col-span-1 text-center">Time</div>
                <div className="col-span-1 text-center">Hints</div>
                <div className="col-span-1 text-center">+Row</div>
                <div className="col-span-1 text-center">Retries</div>
                <div className="col-span-1 text-center">Moves</div>
              </div>

              <div className="divide-y divide-slate-800/40">
                {report.level_breakdown.map((lvl) => {
                  const style = LABEL_STYLES[lvl.label] ?? LABEL_STYLES["Medium"];
                  const isExpanded = expandedLevel === lvl.level;
                  return (
                    <div key={lvl.level}>
                      <div
                        className="grid grid-cols-12 px-5 py-3.5 items-center gap-2 hover:bg-slate-800/20 cursor-pointer transition-colors"
                        onClick={() => setExpandedLevel(isExpanded ? null : lvl.level)}
                      >
                        {/* Level # */}
                        <div className="col-span-1">
                          <span className="text-slate-200 font-bold text-sm">#{lvl.level}</span>
                        </div>

                        {/* Label badge */}
                        <div className="col-span-2">
                          <span className={`px-2 py-0.5 rounded border text-[9px] font-bold ${style.badge}`}>
                            {lvl.label}
                          </span>
                        </div>

                        {/* Score bar */}
                        <div className="col-span-3 flex items-center gap-2">
                          <div className="flex-1">
                            <ScoreGauge pct={lvl.avg_score_pct} color={lvl.color} />
                          </div>
                          <span className="text-slate-300 text-[10px] font-mono flex-shrink-0">
                            {lvl.avg_score_pct.toFixed(1)}
                          </span>
                        </div>

                        <div className="col-span-1 text-center text-slate-500 text-xs">{lvl.session_count}</div>
                        <div className="col-span-1 text-center text-slate-400 text-xs font-mono">{lvl.avg_completion_time.toFixed(0)}s</div>
                        <div className="col-span-1 text-center text-slate-400 text-xs font-mono">{lvl.avg_hints.toFixed(1)}</div>
                        <div className="col-span-1 text-center text-slate-400 text-xs font-mono">{lvl.avg_add_row.toFixed(1)}</div>
                        <div className="col-span-1 text-center text-slate-400 text-xs font-mono">{lvl.avg_retries.toFixed(1)}</div>
                        <div className="col-span-1 text-center flex items-center justify-center gap-1 text-slate-400 text-xs font-mono">
                          {lvl.avg_moves.toFixed(0)}
                          {isExpanded ? <ChevronUp className="w-3 h-3 text-slate-600" /> : <ChevronDown className="w-3 h-3 text-slate-600" />}
                        </div>
                      </div>

                      {/* Expanded metric bars */}
                      {isExpanded && (
                        <div className="px-5 pb-4 pt-2 bg-slate-900/20 border-t border-slate-800/30">
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                            {[
                              { key: "avg_completion_time", label: "Avg Time", val: `${lvl.avg_completion_time.toFixed(0)}s`, pct: Math.min(100, (lvl.avg_completion_time / 600) * 100) },
                              { key: "avg_hints", label: "Avg Hints", val: lvl.avg_hints.toFixed(1), pct: Math.min(100, (lvl.avg_hints / 10) * 100) },
                              { key: "avg_add_row", label: "Avg Add Row", val: lvl.avg_add_row.toFixed(1), pct: Math.min(100, (lvl.avg_add_row / 15) * 100) },
                              { key: "avg_retries", label: "Avg Retries", val: lvl.avg_retries.toFixed(1), pct: Math.min(100, (lvl.avg_retries / 5) * 100) },
                              { key: "avg_moves", label: "Avg Moves", val: lvl.avg_moves.toFixed(0), pct: Math.min(100, (lvl.avg_moves / 120) * 100) },
                            ].map(({ key, label, val, pct }) => {
                              const Icon = METRIC_ICONS[key.replace("avg_", "")] ?? Info;
                              return (
                                <div key={key} className="space-y-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <Icon className="w-3 h-3 text-slate-500" />
                                    <span className="text-[10px] text-slate-500 font-semibold">{label}</span>
                                  </div>
                                  <p className={`text-base font-bold ${style.text}`}>{val}</p>
                                  <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${style.bar}`}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        ) : null}

        {/* ─── Custom Analyzer Sandbox ─── */}
        <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
          <div className="p-5 border-b border-slate-800/80">
            <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-violet-400" />
              Difficulty Calculator — Custom Input
            </h3>
            <p className="text-slate-500 text-xs mt-1">Enter any session metrics to instantly classify its difficulty.</p>
          </div>

          <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Sliders */}
            <div className="space-y-5">
              {(
                [
                  { key: "completion_time", label: "Completion Time", unit: "s", min: 10, max: 600, step: 5 },
                  { key: "hints_used",      label: "Hints Used",      unit: "",  min: 0,  max: 10,  step: 1 },
                  { key: "add_row_usage",   label: "Add Row Usage",   unit: "",  min: 0,  max: 15,  step: 1 },
                  { key: "retries",         label: "Retries",         unit: "",  min: 0,  max: 5,   step: 1 },
                  { key: "moves",           label: "Moves",           unit: "",  min: 5,  max: 120, step: 1 },
                ] as const
              ).map(({ key, label, unit, min, max, step }) => {
                const Icon = METRIC_ICONS[key] ?? Info;
                return (
                  <div key={key} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-1.5 text-xs text-slate-400 font-semibold">
                        <Icon className="w-3.5 h-3.5 text-slate-500" />
                        {label}
                      </label>
                      <span className="text-slate-200 text-xs font-mono font-bold">
                        {customInputs[key as keyof typeof customInputs]}{unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      step={step}
                      value={customInputs[key as keyof typeof customInputs]}
                      onChange={(e) =>
                        setCustomInputs((prev) => ({ ...prev, [key]: parseInt(e.target.value) }))
                      }
                      className="w-full h-1.5 bg-slate-800 rounded-full appearance-none cursor-pointer accent-violet-500"
                    />
                    <div className="flex justify-between text-[9px] text-slate-600 font-mono">
                      <span>{min}{unit}</span>
                      <span>{max}{unit}</span>
                    </div>
                  </div>
                );
              })}

              <button
                onClick={handleCustomAnalyze}
                disabled={customLoading}
                className="w-full py-2.5 bg-gradient-to-r from-violet-600 to-indigo-600 text-white rounded-xl text-xs font-bold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {customLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {customLoading ? "Analyzing..." : "Analyze Difficulty"}
              </button>
            </div>

            {/* Result panel */}
            <div className="flex flex-col items-center justify-center">
              {customResult ? (
                <div className="w-full space-y-5">
                  {/* Label + score */}
                  <div className="text-center space-y-2">
                    <div
                      className="w-24 h-24 rounded-full border-4 flex items-center justify-center mx-auto shadow-lg"
                      style={{ borderColor: customResult.color }}
                    >
                      <div>
                        <p className="text-2xl font-bold text-slate-100">{customResult.score_pct.toFixed(0)}</p>
                        <p className="text-[9px] text-slate-500 font-mono">/ 100</p>
                      </div>
                    </div>
                    <span
                      className={`inline-block px-4 py-1 rounded-full border text-sm font-bold ${LABEL_STYLES[customResult.label]?.badge ?? "bg-slate-900 border-slate-700 text-slate-300"}`}
                    >
                      {customResult.label}
                    </span>
                    <p className="text-slate-400 text-xs">{customResult.description}</p>
                  </div>

                  {/* Contributions breakdown */}
                  <div className="space-y-2.5 bg-slate-900/40 border border-slate-800/60 rounded-xl p-4">
                    <p className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider mb-3">Feature Contributions</p>
                    {Object.entries(customResult.contributions).map(([key, c]) => {
                      const Icon = METRIC_ICONS[key] ?? Info;
                      const contribPct = (c.contribution / c.weight) * 100;
                      return (
                        <div key={key} className="flex items-center gap-2">
                          <Icon className="w-3 h-3 text-slate-500 flex-shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between mb-0.5">
                              <span className="text-slate-400 text-[10px] truncate">{METRIC_LABELS[key]}</span>
                              <span className="text-slate-300 text-[10px] font-mono flex-shrink-0">
                                {(c.contribution * 100).toFixed(1)} pts
                              </span>
                            </div>
                            <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.min(100, contribPct)}%`,
                                  backgroundColor: customResult.color,
                                  opacity: 0.85,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 text-center py-10">
                  <div className="w-16 h-16 rounded-2xl bg-violet-950/30 border border-violet-800/30 flex items-center justify-center">
                    <TrendingUp className="w-8 h-8 text-violet-500/60" />
                  </div>
                  <p className="text-slate-500 text-sm">Adjust the sliders and click</p>
                  <p className="text-slate-600 text-xs">Analyze Difficulty</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
