"use client";

import React, { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import {
  ClipboardList,
  RefreshCw,
  Download,
  FileText,
  Table2,
  FileCode2,
  FileSpreadsheet,
  Bug,
  TrendingUp,
  Clock,
  Lightbulb,
  Layers,
  RotateCcw,
  Zap,
  Coins,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Info,
  Loader2,
  ChevronDown,
  ChevronUp,
  Eye,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

interface LevelRow {
  level: number;
  sessions: number;
  avg_time: number;
  avg_hints: number;
  avg_add_row: number;
  avg_coins_earned: number;
  avg_coins_spent: number;
  difficulty_label: string;
  difficulty_score: number;
  difficulty_color: string;
}

interface BugRow {
  id?: number;
  bug_type: string;
  severity: string;
  description: string;
  device_id: string;
  detected_at: string;
}

interface ReportData {
  generated_at: string;
  total_sessions: number;
  total_levels: number;
  total_bugs: number;
  overall_difficulty: string;
  overall_difficulty_score: number;
  level_rows: LevelRow[];
  bug_rows: BugRow[];
  bugs_by_severity: Record<string, number>;
  observations: string[];
  recommendations: string[];
  is_mock?: boolean;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const DIFF_STYLES: Record<string, { badge: string; text: string }> = {
  "Very Easy": { badge: "bg-emerald-950/50 border-emerald-700/60 text-emerald-400", text: "text-emerald-400" },
  "Easy":      { badge: "bg-blue-950/50 border-blue-700/60 text-blue-400",           text: "text-blue-400" },
  "Medium":    { badge: "bg-amber-950/40 border-amber-700/50 text-amber-400",         text: "text-amber-400" },
  "Hard":      { badge: "bg-orange-950/40 border-orange-700/50 text-orange-400",      text: "text-orange-400" },
  "Very Hard": { badge: "bg-red-950/50 border-red-700/60 text-red-400",               text: "text-red-400" },
};

const SEV_STYLES: Record<string, { badge: string; dot: string }> = {
  critical: { badge: "bg-red-950/60 border-red-700/70 text-red-400",       dot: "bg-red-500" },
  high:     { badge: "bg-orange-950/50 border-orange-700/60 text-orange-400", dot: "bg-orange-500" },
  medium:   { badge: "bg-amber-950/40 border-amber-700/50 text-amber-400",   dot: "bg-amber-400" },
  low:      { badge: "bg-slate-900 border-slate-700 text-slate-400",         dot: "bg-slate-500" },
};

const EXPORT_BUTTONS = [
  { format: "pdf",   label: "PDF",   icon: FileText,        color: "text-red-400",    bg: "bg-red-950/30 border-red-800/50 hover:bg-red-950/50" },
  { format: "excel", label: "Excel", icon: FileSpreadsheet,  color: "text-emerald-400", bg: "bg-emerald-950/30 border-emerald-800/50 hover:bg-emerald-950/50" },
  { format: "csv",   label: "CSV",   icon: Table2,           color: "text-amber-400",  bg: "bg-amber-950/30 border-amber-800/50 hover:bg-amber-950/50" },
  { format: "html",  label: "HTML",  icon: FileCode2,        color: "text-violet-400", bg: "bg-violet-950/30 border-violet-800/50 hover:bg-violet-950/50" },
];

// ── Page ──────────────────────────────────────────────────────────────────────

export default function QAReportPage() {
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [expandedBug, setExpandedBug] = useState<number | null>(null);
  const [showAllObs, setShowAllObs] = useState(false);

  const fetchPreview = useCallback(async (mock = true) => {
    setRefreshing(true);
    try {
      const res = await fetch(`${API_BASE}/api/qa-report/preview?is_mock=${mock}`);
      if (res.ok) setReport(await res.json());
    } catch (e) {
      console.error("QA report preview error:", e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchPreview(true); }, [fetchPreview]);

  const handleExport = async (format: string) => {
    setExporting(format);
    try {
      const isMock = report?.is_mock ?? true;
      const url = `${API_BASE}/api/qa-report/export/${format}?is_mock=${isMock}`;
      const res = await fetch(url);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: "Export failed" }));
        alert(`Export failed: ${err.detail}`);
        return;
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      const cd = res.headers.get("content-disposition") ?? "";
      const fn = cd.match(/filename="?([^"]+)"?/)?.[1] ?? `qa_report.${format}`;
      a.download = fn;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      console.error("Export error:", e);
    } finally {
      setExporting(null);
    }
  };

  const visObs = showAllObs ? (report?.observations ?? []) : (report?.observations ?? []).slice(0, 3);

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-7xl mx-auto">

        {/* ─── Header ─────────────────────────────────────────────────────── */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-cyan-400" />
              QA Report Generator
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Comprehensive test report covering levels, difficulty, bugs, and actionable recommendations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {report?.is_mock && (
              <span className="px-2 py-1 bg-amber-950/40 border border-amber-800/50 text-amber-400 text-[10px] font-bold rounded-lg">
                DEMO DATA
              </span>
            )}
            <button
              onClick={() => fetchPreview(false)}
              disabled={refreshing}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 border border-slate-800 text-slate-400 rounded-xl text-xs font-semibold hover:text-white hover:bg-slate-800 transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Load Live Data
            </button>

            {/* Export buttons */}
            {EXPORT_BUTTONS.map(({ format, label, icon: Icon, color, bg }) => (
              <button
                key={format}
                onClick={() => handleExport(format)}
                disabled={exporting !== null || loading}
                className={`flex items-center gap-1.5 px-3 py-2 border rounded-xl text-xs font-semibold transition-all cursor-pointer disabled:opacity-40 ${bg} ${color}`}
              >
                {exporting === format ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Icon className="w-3.5 h-3.5" />
                )}
                {exporting === format ? "Generating..." : label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-32">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
          </div>
        ) : report ? (
          <>
            {/* ─── Executive Summary ─────────────────────────────────────── */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
              <div className="flex items-center gap-2 mb-5">
                <Eye className="w-4 h-4 text-cyan-400" />
                <h2 className="text-sm font-bold text-slate-200">Executive Summary</h2>
                <span className="ml-auto text-[10px] text-slate-500 font-mono">{report.generated_at}</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {[
                  { label: "Sessions", value: report.total_sessions, icon: Zap, color: "text-cyan-400" },
                  { label: "Levels Tested", value: report.total_levels, icon: Layers, color: "text-blue-400" },
                  { label: "Bugs Found", value: report.total_bugs, icon: Bug, color: report.total_bugs > 0 ? "text-rose-400" : "text-emerald-400" },
                  { label: "Difficulty", value: report.overall_difficulty, icon: TrendingUp, color: DIFF_STYLES[report.overall_difficulty]?.text ?? "text-slate-300" },
                  { label: "Diff Score", value: `${report.overall_difficulty_score.toFixed(1)}/100`, icon: BarIcon, color: "text-violet-400" },
                ].map(({ label, value, icon: Icon, color }) => (
                  <div key={label} className="bg-slate-900/50 border border-slate-800/60 rounded-xl p-4">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Icon className={`w-3.5 h-3.5 ${color}`} />
                      <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider">{label}</span>
                    </div>
                    <p className={`text-lg font-bold ${color}`}>{value}</p>
                  </div>
                ))}
              </div>

              {/* Severity chips */}
              {Object.keys(report.bugs_by_severity).length > 0 && (
                <div className="flex flex-wrap gap-2 mt-4">
                  {(["critical", "high", "medium", "low"] as const).map((s) => {
                    const count = report.bugs_by_severity[s] ?? 0;
                    if (!count) return null;
                    const st = SEV_STYLES[s];
                    return (
                      <span key={s} className={`flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${st.badge}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                        {s.charAt(0).toUpperCase() + s.slice(1)} × {count}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ─── Level Statistics ──────────────────────────────────────── */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
              <div className="p-5 border-b border-slate-800/80">
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-blue-400" />
                  Level Statistics
                </h2>
              </div>

              {/* Col headers */}
              <div className="hidden lg:grid grid-cols-12 px-5 py-2.5 text-[10px] font-semibold text-slate-500 uppercase tracking-widest border-b border-slate-800/40">
                <div className="col-span-1">Lvl</div>
                <div className="col-span-1 text-center">Sessions</div>
                <div className="col-span-2 flex items-center gap-1"><Clock className="w-3 h-3" /> Time</div>
                <div className="col-span-1 flex items-center gap-1"><Lightbulb className="w-3 h-3" /> Hints</div>
                <div className="col-span-1 flex items-center gap-1"><Layers className="w-3 h-3" /> +Row</div>
                <div className="col-span-2 text-center">Coins ±</div>
                <div className="col-span-4">Difficulty</div>
              </div>

              <div className="divide-y divide-slate-800/40">
                {report.level_rows.map((r) => {
                  const ds = DIFF_STYLES[r.difficulty_label] ?? DIFF_STYLES["Medium"];
                  const barWidth = Math.min(100, r.difficulty_score);
                  return (
                    <div key={r.level} className="grid grid-cols-12 px-5 py-3.5 items-center gap-2 hover:bg-slate-800/20 transition-colors">
                      <div className="col-span-1">
                        <span className="text-slate-200 font-bold text-sm">#{r.level}</span>
                      </div>
                      <div className="col-span-1 text-center text-slate-500 text-xs">{r.sessions}</div>
                      <div className="col-span-2 text-slate-300 text-xs font-mono">{r.avg_time.toFixed(0)}s</div>
                      <div className="col-span-1 text-slate-300 text-xs font-mono">{r.avg_hints.toFixed(1)}</div>
                      <div className="col-span-1 text-slate-300 text-xs font-mono">{r.avg_add_row.toFixed(1)}</div>
                      <div className="col-span-2 text-xs font-mono">
                        <span className="text-emerald-400">+{r.avg_coins_earned.toFixed(0)}</span>
                        <span className="text-slate-600 mx-1">/</span>
                        <span className="text-rose-400">-{r.avg_coins_spent.toFixed(0)}</span>
                      </div>
                      <div className="col-span-4 flex items-center gap-3">
                        <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${barWidth}%`, backgroundColor: r.difficulty_color }}
                          />
                        </div>
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded border flex-shrink-0 ${ds.badge}`}>
                          {r.difficulty_label}
                        </span>
                        <span className="text-slate-500 text-[10px] font-mono flex-shrink-0">{r.difficulty_score.toFixed(0)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ─── Bug Report ────────────────────────────────────────────── */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
              <div className="p-5 border-b border-slate-800/80 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Bug className="w-4 h-4 text-rose-400" />
                  Bug Report
                </h2>
                <span className="text-xs text-slate-500">{report.bug_rows.length} issues</span>
              </div>

              {report.bug_rows.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 gap-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500" />
                  <p className="text-emerald-400 text-sm font-semibold">No Bugs Detected</p>
                  <p className="text-slate-500 text-xs">All checks passed during this test run.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-800/40">
                  {report.bug_rows.map((bug, i) => {
                    const st = SEV_STYLES[bug.severity] ?? SEV_STYLES.low;
                    const isExp = expandedBug === i;
                    return (
                      <div key={i} className="group">
                        <div
                          className="flex items-start gap-3 px-5 py-3.5 hover:bg-slate-800/20 cursor-pointer transition-colors"
                          onClick={() => setExpandedBug(isExp ? null : i)}
                        >
                          <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${st.dot}`} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap mb-0.5">
                              <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${st.badge}`}>
                                {bug.severity.toUpperCase()}
                              </span>
                              <span className="text-slate-200 text-xs font-semibold">{bug.bug_type}</span>
                              <span className="text-slate-600 text-[10px] font-mono">{bug.detected_at.slice(0, 16)}</span>
                            </div>
                            <p className="text-slate-400 text-[10px] leading-relaxed line-clamp-1">{bug.description}</p>
                          </div>
                          {isExp ? <ChevronUp className="w-3.5 h-3.5 text-slate-600 flex-shrink-0 mt-1" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-600 flex-shrink-0 mt-1" />}
                        </div>
                        {isExp && (
                          <div className="px-10 pb-4 pt-1 bg-slate-900/20">
                            <p className="text-slate-300 text-xs leading-relaxed">{bug.description}</p>
                            <p className="text-slate-600 text-[10px] font-mono mt-2">Device: {bug.device_id}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ─── Observations & Recommendations ───────────────────────── */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Observations */}
              <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2 border-b border-slate-800/60 pb-3">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  Observations
                </h2>
                <ul className="space-y-3">
                  {visObs.map((obs, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
                      <Info className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                      {obs}
                    </li>
                  ))}
                </ul>
                {(report.observations.length > 3) && (
                  <button
                    onClick={() => setShowAllObs(!showAllObs)}
                    className="text-[10px] text-cyan-400 hover:underline cursor-pointer flex items-center gap-1"
                  >
                    {showAllObs ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    {showAllObs ? "Show less" : `Show ${report.observations.length - 3} more`}
                  </button>
                )}
              </div>

              {/* Recommendations */}
              <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2 border-b border-slate-800/60 pb-3">
                  <Sparkles className="w-4 h-4 text-violet-400" />
                  Recommendations
                </h2>
                <ol className="space-y-3">
                  {report.recommendations.map((rec, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
                      <span className="flex-shrink-0 w-5 h-5 rounded-full bg-violet-950/50 border border-violet-800/50 text-violet-400 text-[9px] font-bold flex items-center justify-center">
                        {i + 1}
                      </span>
                      {rec}
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            {/* ─── Export Panel ──────────────────────────────────────────── */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2 mb-5">
                <Download className="w-4 h-4 text-cyan-400" />
                Export Report
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {EXPORT_BUTTONS.map(({ format, label, icon: Icon, color, bg }) => (
                  <button
                    key={format}
                    onClick={() => handleExport(format)}
                    disabled={exporting !== null}
                    className={`flex flex-col items-center gap-3 py-5 px-4 border rounded-2xl transition-all cursor-pointer disabled:opacity-40 group ${bg}`}
                  >
                    <div className={`w-10 h-10 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform`}>
                      {exporting === format ? (
                        <Loader2 className={`w-5 h-5 animate-spin ${color}`} />
                      ) : (
                        <Icon className={`w-5 h-5 ${color}`} />
                      )}
                    </div>
                    <div className="text-center">
                      <p className={`text-sm font-bold ${color}`}>{label}</p>
                      <p className="text-slate-600 text-[10px] mt-0.5">
                        {format === "pdf" && "Print-ready"}
                        {format === "excel" && "Multi-sheet"}
                        {format === "csv" && "Raw data"}
                        {format === "html" && "Shareable"}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </DashboardLayout>
  );
}

// Minimal inline bar icon
function BarIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="currentColor">
      <rect x="1" y="8" width="3" height="7" rx="1" />
      <rect x="6" y="4" width="3" height="11" rx="1" />
      <rect x="11" y="1" width="3" height="14" rx="1" />
    </svg>
  );
}
