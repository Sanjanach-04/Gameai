"use client";

import React, { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import {
  ArrowLeftRight,
  TrendingUp,
  TrendingDown,
  Minus,
  Trophy,
  Clock,
  Lightbulb,
  Layers,
  RotateCcw,
  Zap,
  Bug,
  Sparkles,
  RefreshCw,
  Loader2,
  ChevronDown,
  Info,
  Shield,
  Film,
  Coins,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

interface GameOption {
  id: number;
  title: string;
  version: string;
  package_name: string;
  session_count: number;
  bug_count: number;
}

interface MetricDelta {
  a: number | string;
  b: number | string;
  delta?: number | null;
  delta_pct?: number | null;
  winner?: "a" | "b" | "tie" | null;
  direction?: "improved" | "regressed" | "tie";
}

interface ComparisonReport {
  generated_at: string;
  is_mock?: boolean;
  game_a: { id: number; title: string; version: string; package_name: string; session_count: number };
  game_b: { id: number; title: string; version: string; package_name: string; session_count: number };
  scorecard: { a_wins: number; b_wins: number; ties: number; overall_winner: "a" | "b" | "tie" };
  metrics: Record<string, MetricDelta>;
  raw_a: Record<string, unknown>;
  raw_b: Record<string, unknown>;
  observations: string[];
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ── Metric display config ─────────────────────────────────────────────────────

const METRIC_CONFIG: Record<string, {
  label: string;
  icon: React.ElementType;
  unit: string;
  lower_is_better: boolean;
  format: (v: number) => string;
  description: string;
}> = {
  difficulty: {
    label: "Difficulty Score",
    icon: TrendingUp,
    unit: "/100",
    lower_is_better: true,
    format: (v) => v.toFixed(1),
    description: "Weighted score from time, hints, retries, add-row, and moves",
  },
  completion_time: {
    label: "Completion Time",
    icon: Clock,
    unit: "s",
    lower_is_better: true,
    format: (v) => v.toFixed(1),
    description: "Average seconds to complete a level",
  },
  coins_earned: {
    label: "Coins Earned",
    icon: Coins,
    unit: "",
    lower_is_better: false,
    format: (v) => v.toFixed(1),
    description: "Average coins earned per session",
  },
  coins_spent: {
    label: "Coins Spent",
    icon: Coins,
    unit: "",
    lower_is_better: true,
    format: (v) => v.toFixed(1),
    description: "Average coins spent per session",
  },
  hints: {
    label: "Hint Usage",
    icon: Lightbulb,
    unit: "",
    lower_is_better: true,
    format: (v) => v.toFixed(2),
    description: "Average hints used per session",
  },
  add_row: {
    label: "Add Row Usage",
    icon: Layers,
    unit: "",
    lower_is_better: true,
    format: (v) => v.toFixed(2),
    description: "Average Add Row button presses per session",
  },
  animation_score: {
    label: "Animation Health",
    icon: Film,
    unit: "/100",
    lower_is_better: false,
    format: (v) => v.toFixed(1),
    description: "Score penalised by Animation Missing + UI Overlap bugs",
  },
  performance_score: {
    label: "Performance Score",
    icon: Shield,
    unit: "/100",
    lower_is_better: false,
    format: (v) => v.toFixed(1),
    description: "Score penalised by Crash and Freeze bug count",
  },
  total_bugs: {
    label: "Total Bugs",
    icon: Bug,
    unit: "",
    lower_is_better: true,
    format: (v) => String(Math.round(v)),
    description: "All detected bugs across sessions",
  },
};

const METRIC_ORDER = [
  "difficulty", "completion_time", "coins_earned", "coins_spent",
  "hints", "add_row", "animation_score", "performance_score", "total_bugs",
];

// ── Helper components ─────────────────────────────────────────────────────────

function DeltaBadge({ m, side }: { m: MetricDelta; side: "a" | "b" }) {
  if (m.winner === "tie" || m.delta == null) {
    return <Minus className="w-3.5 h-3.5 text-slate-500" />;
  }
  const isWinner = m.winner === side;
  return isWinner ? (
    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
  ) : (
    <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
  );
}

function DeltaChip({ m }: { m: MetricDelta }) {
  if (m.delta == null || m.winner === "tie") {
    return <span className="text-slate-500 text-[10px] font-mono">—</span>;
  }
  const improved = m.direction === "improved";
  const color = improved ? "text-emerald-400" : "text-rose-400";
  const sign = m.delta > 0 ? "+" : "";
  const pct = m.delta_pct != null ? ` (${Math.abs(m.delta_pct).toFixed(1)}%)` : "";
  return (
    <span className={`text-[10px] font-mono font-bold ${color}`}>
      {improved ? "▲" : "▼"} {sign}{m.delta?.toFixed(1)}{pct}
    </span>
  );
}

function ScoreRing({ value, color, label }: { value: number; color: string; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className="w-14 h-14 rounded-full border-4 flex items-center justify-center text-base font-bold text-slate-100"
        style={{ borderColor: color }}
      >
        {value}
      </div>
      <span className="text-[9px] text-slate-500 font-semibold">{label}</span>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ApkComparisonPage() {
  const [games, setGames] = useState<GameOption[]>([]);
  const [gamesLoading, setGamesLoading] = useState(true);

  const [selectedA, setSelectedA] = useState<number | "">("");
  const [selectedB, setSelectedB] = useState<number | "">("");

  const [report, setReport] = useState<ComparisonReport | null>(null);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch game list
  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/apk-comparison/games`);
        if (res.ok) setGames(await res.json());
      } catch (e) {
        console.error("Failed to fetch games:", e);
      } finally {
        setGamesLoading(false);
      }
    };
    load();
  }, []);

  const runComparison = useCallback(async (mock = false) => {
    const a = mock ? 1 : selectedA;
    const b = mock ? 2 : selectedB;
    if (!a || !b) return;
    setComparing(true);
    setError(null);
    setReport(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/apk-comparison/compare?game_a=${a}&game_b=${b}&is_mock=${mock}`
      );
      if (res.ok) {
        setReport(await res.json());
      } else {
        const err = await res.json().catch(() => ({ detail: "Comparison failed." }));
        setError(err.detail);
      }
    } catch (e) {
      setError("Network error — make sure the backend is running.");
    } finally {
      setComparing(false);
    }
  }, [selectedA, selectedB]);

  const canCompare = selectedA !== "" && selectedB !== "" && selectedA !== selectedB;

  // Scorecard winner styles
  const winnerColor = (w: "a" | "b" | "tie") =>
    w === "b" ? "text-cyan-400 border-cyan-700/60 bg-cyan-950/30"
    : w === "a" ? "text-amber-400 border-amber-700/60 bg-amber-950/30"
    : "text-slate-400 border-slate-700 bg-slate-900";

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-7xl mx-auto">

        {/* ─── Header ─────────────────────────────────────────────────────── */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5 text-cyan-400" />
              APK Comparison
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Side-by-side QA comparison across difficulty, time, coins, hints, add-row, animations, performance, and bugs.
            </p>
          </div>
          <button
            onClick={() => runComparison(true)}
            disabled={comparing}
            className="flex items-center gap-1.5 px-3 py-2 bg-amber-950/30 border border-amber-800/50 text-amber-400 rounded-xl text-xs font-semibold hover:bg-amber-950/50 transition-all cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Load Demo Comparison
          </button>
        </div>

        {/* ─── APK Picker ──────────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_48px_1fr] gap-4 items-start">
          {/* APK A */}
          <APKCard
            slot="A"
            color="text-amber-400"
            borderColor="border-amber-700/40"
            games={games}
            loading={gamesLoading}
            selected={selectedA}
            onSelect={setSelectedA}
            disabledId={selectedB as number}
          />

          {/* VS divider */}
          <div className="hidden md:flex flex-col items-center justify-center pt-12">
            <div className="w-10 h-10 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center shadow-lg">
              <ArrowLeftRight className="w-4 h-4 text-cyan-400" />
            </div>
          </div>

          {/* APK B */}
          <APKCard
            slot="B"
            color="text-cyan-400"
            borderColor="border-cyan-700/40"
            games={games}
            loading={gamesLoading}
            selected={selectedB}
            onSelect={setSelectedB}
            disabledId={selectedA as number}
          />
        </div>

        {/* ─── Compare Button ───────────────────────────────────────────────── */}
        <div className="flex justify-center">
          <button
            onClick={() => runComparison(false)}
            disabled={!canCompare || comparing}
            className="flex items-center gap-2 px-8 py-3 bg-gradient-to-r from-cyan-600 to-blue-600 text-white rounded-2xl text-sm font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-cyan-900/20"
          >
            {comparing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowLeftRight className="w-4 h-4" />}
            {comparing ? "Analyzing..." : "Run Comparison"}
          </button>
        </div>

        {/* ─── Error ────────────────────────────────────────────────────────── */}
        {error && (
          <div className="bg-rose-950/30 border border-rose-800/50 rounded-2xl p-4 flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
            <p className="text-rose-300 text-sm">{error}</p>
          </div>
        )}

        {/* ─── Comparison Report ─────────────────────────────────────────────── */}
        {report && (
          <>
            {/* Scorecard */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-6">
                {/* Version A label */}
                <div className="text-center sm:text-left flex-1">
                  <p className="text-[10px] text-amber-400 font-bold uppercase tracking-widest mb-1">APK A — Baseline</p>
                  <p className="text-slate-100 font-bold text-lg">{report.game_a.title}</p>
                  <p className="text-slate-500 text-xs">v{report.game_a.version} · {report.game_a.session_count} sessions</p>
                </div>

                {/* Scorecard rings */}
                <div className="flex items-center gap-4">
                  <ScoreRing value={report.scorecard.a_wins} color="#f59e0b" label="A Wins" />
                  <div className="text-center">
                    <p className={`text-xs font-bold px-3 py-1 rounded-full border ${winnerColor(report.scorecard.overall_winner)}`}>
                      {report.scorecard.overall_winner === "b"
                        ? `${report.game_b.title} Wins`
                        : report.scorecard.overall_winner === "a"
                        ? `${report.game_a.title} Wins`
                        : "Tied"}
                    </p>
                    <p className="text-slate-600 text-[9px] mt-1">{report.scorecard.ties} ties</p>
                  </div>
                  <ScoreRing value={report.scorecard.b_wins} color="#22d3ee" label="B Wins" />
                </div>

                {/* Version B label */}
                <div className="text-center sm:text-right flex-1">
                  <p className="text-[10px] text-cyan-400 font-bold uppercase tracking-widest mb-1">APK B — Target</p>
                  <p className="text-slate-100 font-bold text-lg">{report.game_b.title}</p>
                  <p className="text-slate-500 text-xs">v{report.game_b.version} · {report.game_b.session_count} sessions</p>
                </div>
              </div>
            </div>

            {/* Metric comparison table */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
              {/* Col headers */}
              <div className="grid grid-cols-12 px-5 py-3 border-b border-slate-800/60 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                <div className="col-span-4">Metric</div>
                <div className="col-span-3 text-amber-400/80 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" />
                  {report.game_a.title}
                </div>
                <div className="col-span-3 text-cyan-400/80 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 inline-block" />
                  {report.game_b.title}
                </div>
                <div className="col-span-2 text-center">Δ Delta</div>
              </div>

              <div className="divide-y divide-slate-800/40">
                {METRIC_ORDER.map((key) => {
                  const cfg = METRIC_CONFIG[key];
                  const m = report.metrics[key];
                  if (!cfg || !m) return null;
                  const Icon = cfg.icon;
                  const va = typeof m.a === "number" ? cfg.format(m.a) : m.a;
                  const vb = typeof m.b === "number" ? cfg.format(m.b) : m.b;

                  return (
                    <div key={key} className="grid grid-cols-12 px-5 py-3.5 items-center hover:bg-slate-800/20 transition-colors group">
                      {/* Metric name */}
                      <div className="col-span-4 flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center flex-shrink-0">
                          <Icon className="w-3.5 h-3.5 text-slate-400" />
                        </div>
                        <div>
                          <p className="text-slate-200 text-xs font-semibold">{cfg.label}</p>
                          <p className="text-slate-600 text-[9px] hidden group-hover:block leading-tight mt-0.5">{cfg.description}</p>
                        </div>
                      </div>

                      {/* Value A */}
                      <div className="col-span-3 flex items-center gap-1.5">
                        <DeltaBadge m={m} side="a" />
                        <span className={`text-sm font-bold ${m.winner === "a" ? "text-amber-300" : "text-slate-400"}`}>
                          {va}{cfg.unit}
                        </span>
                      </div>

                      {/* Value B */}
                      <div className="col-span-3 flex items-center gap-1.5">
                        <DeltaBadge m={m} side="b" />
                        <span className={`text-sm font-bold ${m.winner === "b" ? "text-cyan-300" : "text-slate-400"}`}>
                          {vb}{cfg.unit}
                        </span>
                      </div>

                      {/* Delta chip */}
                      <div className="col-span-2 flex justify-center">
                        <DeltaChip m={m} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bug severity breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <BugBreakdownCard
                title={report.game_a.title}
                rawBugs={report.raw_a as Record<string, unknown>}
                accentColor="#f59e0b"
              />
              <BugBreakdownCard
                title={report.game_b.title}
                rawBugs={report.raw_b as Record<string, unknown>}
                accentColor="#22d3ee"
              />
            </div>

            {/* Observations */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2 border-b border-slate-800/60 pb-3">
                <Sparkles className="w-4 h-4 text-violet-400" />
                Auto-Generated Observations
              </h2>
              <ul className="space-y-2.5">
                {report.observations.map((obs, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
                    <Info className="w-3.5 h-3.5 text-violet-400 flex-shrink-0 mt-0.5" />
                    {obs}
                  </li>
                ))}
              </ul>
            </div>

            {report.is_mock && (
              <p className="text-center text-[10px] text-amber-500/60 font-semibold">
                ⚠ Showing demo comparison data. Select two real game versions and click Run Comparison for live results.
              </p>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function APKCard({
  slot, color, borderColor, games, loading, selected, onSelect, disabledId,
}: {
  slot: string;
  color: string;
  borderColor: string;
  games: GameOption[];
  loading: boolean;
  selected: number | "";
  onSelect: (id: number | "") => void;
  disabledId: number;
}) {
  const selectedGame = games.find((g) => g.id === selected);

  return (
    <div className={`bg-[#0F131E] border ${borderColor} rounded-2xl p-5 shadow-xl space-y-4`}>
      <div className="flex items-center gap-2">
        <span className={`text-[10px] font-bold uppercase tracking-widest ${color}`}>APK {slot}</span>
        {slot === "A" && <span className="text-[9px] text-slate-500">— Baseline</span>}
        {slot === "B" && <span className="text-[9px] text-slate-500">— Target (new version)</span>}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-500 text-xs">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading games...
        </div>
      ) : (
        <div className="relative">
          <select
            value={selected}
            onChange={(e) => onSelect(e.target.value === "" ? "" : parseInt(e.target.value))}
            className="w-full bg-slate-900 border border-slate-800 text-slate-200 px-4 py-2.5 rounded-xl text-sm focus:outline-none focus:border-cyan-600/50 appearance-none cursor-pointer"
          >
            <option value="">— Select a game/APK —</option>
            {games.map((g) => (
              <option key={g.id} value={g.id} disabled={g.id === disabledId}>
                {g.title} v{g.version}
              </option>
            ))}
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
        </div>
      )}

      {selectedGame && (
        <div className="space-y-1.5 text-[10px] font-mono text-slate-500 bg-slate-900/50 rounded-xl p-3 border border-slate-800/60">
          <div className="flex justify-between">
            <span>Package</span>
            <span className="text-slate-300 truncate ml-4">{selectedGame.package_name}</span>
          </div>
          <div className="flex justify-between">
            <span>Sessions</span>
            <span className="text-slate-300">{selectedGame.session_count}</span>
          </div>
          <div className="flex justify-between">
            <span>Bugs</span>
            <span className={selectedGame.bug_count > 0 ? "text-rose-400" : "text-emerald-400"}>
              {selectedGame.bug_count}
            </span>
          </div>
        </div>
      )}

      {!selectedGame && !loading && (
        <div className="flex flex-col items-center justify-center py-6 border-2 border-dashed border-slate-800 rounded-xl text-center">
          <ArrowLeftRight className={`w-6 h-6 mb-2 opacity-30 ${color}`} />
          <p className="text-slate-600 text-xs">Select a game version above</p>
        </div>
      )}
    </div>
  );
}

function BugBreakdownCard({
  title, rawBugs, accentColor,
}: {
  title: string;
  rawBugs: Record<string, unknown>;
  accentColor: string;
}) {
  const bySev = (rawBugs.bugs_by_severity as Record<string, number>) ?? {};
  const byType = (rawBugs.bug_types as Record<string, number>) ?? {};
  const total = (rawBugs.total_bugs as number) ?? 0;

  const sevConfig: Record<string, { color: string; label: string }> = {
    critical: { color: "#ef4444", label: "Critical" },
    high:     { color: "#f97316", label: "High" },
    medium:   { color: "#f59e0b", label: "Medium" },
    low:      { color: "#94a3b8", label: "Low" },
  };

  return (
    <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-5 shadow-xl space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-slate-200 flex items-center gap-2">
          <Bug className="w-3.5 h-3.5 text-rose-400" />
          {title}
        </h3>
        <span
          className="text-xs font-bold px-2 py-0.5 rounded-full border"
          style={{ color: accentColor, borderColor: accentColor + "60", background: accentColor + "15" }}
        >
          {total} bugs
        </span>
      </div>

      {total === 0 ? (
        <div className="flex items-center gap-2 py-4 justify-center">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span className="text-emerald-400 text-xs font-semibold">No bugs detected</span>
        </div>
      ) : (
        <>
          {/* Severity bars */}
          <div className="space-y-2">
            {Object.entries(sevConfig).map(([sev, cfg]) => {
              const count = bySev[sev] ?? 0;
              const pct = total > 0 ? (count / total) * 100 : 0;
              return (
                <div key={sev}>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[10px] font-semibold" style={{ color: cfg.color }}>{cfg.label}</span>
                    <span className="text-slate-500 text-[10px] font-mono">{count}</span>
                  </div>
                  <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: cfg.color }} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bug type chips */}
          {Object.keys(byType).length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/40">
              {Object.entries(byType).map(([type, count]) => (
                <span
                  key={type}
                  className="px-2 py-0.5 rounded text-[9px] font-semibold bg-slate-900 border border-slate-800 text-slate-400"
                >
                  {type} ×{count}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
