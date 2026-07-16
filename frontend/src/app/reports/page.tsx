"use client";

import React, { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import {
  Bug,
  FileText,
  RefreshCw,
  Download,
  Filter,
  Camera,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  AlertTriangle,
  AlertCircle,
  Info,
  Loader2,
  Image as ImageIcon,
  Clock,
  Search,
  BarChart2,
  X,
} from "lucide-react";

interface BugReport {
  id: number;
  device_id: string;
  bug_type: string;
  severity: "critical" | "high" | "medium" | "low";
  description: string;
  screenshot_url?: string | null;
  metadata_json?: Record<string, unknown>;
  detected_at: string;
  test_run_id?: number | null;
}

interface BugSummary {
  total: number;
  by_type: Record<string, number>;
  by_severity: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const SEVERITY_CONFIG = {
  critical: {
    label: "Critical",
    icon: AlertCircle,
    badge: "bg-red-950/60 border-red-700/70 text-red-400",
    dot: "bg-red-500",
    glow: "shadow-red-900/30",
    stat: "bg-red-950/30 border-red-800/40 text-red-300",
  },
  high: {
    label: "High",
    icon: AlertTriangle,
    badge: "bg-orange-950/50 border-orange-700/60 text-orange-400",
    dot: "bg-orange-500",
    glow: "shadow-orange-900/20",
    stat: "bg-orange-950/30 border-orange-800/40 text-orange-300",
  },
  medium: {
    label: "Medium",
    icon: ShieldAlert,
    badge: "bg-amber-950/40 border-amber-700/50 text-amber-400",
    dot: "bg-amber-400",
    glow: "shadow-amber-900/10",
    stat: "bg-amber-950/20 border-amber-800/30 text-amber-300",
  },
  low: {
    label: "Low",
    icon: Info,
    badge: "bg-slate-900 border-slate-700 text-slate-400",
    dot: "bg-slate-500",
    glow: "",
    stat: "bg-slate-900 border-slate-800 text-slate-400",
  },
};

const ALL_BUG_TYPES = [
  "Crash",
  "Freeze",
  "Missing Popup",
  "Incorrect Reward",
  "Hint Not Added",
  "Coin Not Updated",
  "Impossible Board",
  "Animation Missing",
  "UI Overlap",
];

export default function ReportsPage() {
  const [reports, setReports] = useState<BugReport[]>([]);
  const [summary, setSummary] = useState<BugSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Screenshot modal
  const [screenshotModal, setScreenshotModal] = useState<string | null>(null);

  // Expanded row
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setRefreshing(true);
    try {
      const params = new URLSearchParams();
      if (severityFilter !== "all") params.set("severity", severityFilter);
      if (typeFilter !== "all") params.set("bug_type", typeFilter);
      params.set("limit", "200");

      const [repRes, sumRes] = await Promise.all([
        fetch(`${API_BASE}/api/bugs/reports?${params}`),
        fetch(`${API_BASE}/api/bugs/summary`),
      ]);

      if (repRes.ok) {
        const data = await repRes.json();
        setReports(data);
      }
      if (sumRes.ok) {
        const data = await sumRes.json();
        setSummary(data);
      }
    } catch (e) {
      console.error("Failed to fetch bug reports:", e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [severityFilter, typeFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredReports = reports.filter((r) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      r.bug_type.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      r.device_id.toLowerCase().includes(q)
    );
  });

  const handleExport = () => {
    const json = JSON.stringify(filteredReports, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bug_reports_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const SeverityIcon = ({ sev }: { sev: string }) => {
    const cfg = SEVERITY_CONFIG[sev as keyof typeof SEVERITY_CONFIG];
    if (!cfg) return null;
    const Icon = cfg.icon;
    return <Icon className="w-3.5 h-3.5 flex-shrink-0" />;
  };

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-7xl mx-auto">
        {/* ─── Page Header ─── */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <Bug className="w-5 h-5 text-rose-400" />
              Bug Reports
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Automated bug detection results — screenshots, metadata, and severity rankings.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={fetchData}
              disabled={refreshing}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 border border-slate-800 text-slate-400 rounded-xl text-xs font-semibold hover:text-white hover:bg-slate-800 transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              onClick={handleExport}
              disabled={filteredReports.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 bg-cyan-700/20 border border-cyan-600/40 text-cyan-400 rounded-xl text-xs font-semibold hover:bg-cyan-700/30 transition-all cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
          </div>
        </div>

        {/* ─── Summary Stat Cards ─── */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
            {/* Total */}
            <div className="col-span-2 bg-[#0F131E] border border-slate-800/80 rounded-2xl p-5 flex items-center gap-4 shadow-lg">
              <div className="w-10 h-10 rounded-xl bg-rose-950/40 border border-rose-800/40 flex items-center justify-center flex-shrink-0">
                <BarChart2 className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <p className="text-2xl font-bold text-slate-100">{summary.total}</p>
                <p className="text-xs text-slate-500 font-semibold">Total Bugs Found</p>
              </div>
            </div>

            {/* By Severity */}
            {(["critical", "high", "medium", "low"] as const).map((s) => {
              const cfg = SEVERITY_CONFIG[s];
              const Icon = cfg.icon;
              const count = summary.by_severity[s] ?? 0;
              return (
                <div
                  key={s}
                  onClick={() => setSeverityFilter(severityFilter === s ? "all" : s)}
                  className={`bg-[#0F131E] border rounded-2xl p-4 flex flex-col gap-1.5 shadow cursor-pointer transition-all hover:scale-[1.02] ${
                    severityFilter === s
                      ? `border-current ${cfg.badge}`
                      : "border-slate-800/80 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <Icon className={`w-3.5 h-3.5 ${severityFilter === s ? "" : "text-slate-500"}`} />
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">{cfg.label}</span>
                  </div>
                  <p className={`text-xl font-bold ${severityFilter === s ? "" : "text-slate-200"}`}>{count}</p>
                </div>
              );
            })}
          </div>
        )}

        {/* ─── Bug Type Distribution ─── */}
        {summary && summary.total > 0 && (
          <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-5 shadow-xl">
            <h3 className="text-sm font-bold text-slate-300 mb-4 flex items-center gap-2">
              <Filter className="w-4 h-4 text-cyan-400" />
              Bug Type Breakdown
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {ALL_BUG_TYPES.map((bt) => {
                const count = summary.by_type[bt] ?? 0;
                const isActive = typeFilter === bt;
                return (
                  <button
                    key={bt}
                    onClick={() => setTypeFilter(isActive ? "all" : bt)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all text-left ${
                      isActive
                        ? "bg-cyan-950/40 border-cyan-700/60 text-cyan-300"
                        : count > 0
                        ? "bg-slate-900/80 border-slate-800 text-slate-300 hover:border-slate-600"
                        : "bg-slate-900/30 border-slate-800/40 text-slate-600 cursor-default"
                    }`}
                    disabled={count === 0}
                  >
                    <span className="truncate">{bt}</span>
                    <span className={`ml-1.5 text-[10px] font-bold ${isActive ? "text-cyan-400" : count > 0 ? "text-slate-400" : "text-slate-700"}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ─── Table Controls ─── */}
        <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
          {/* Table header bar */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 border-b border-slate-800/80">
            <div className="flex items-center gap-3">
              <FileText className="w-4 h-4 text-slate-400" />
              <h3 className="text-sm font-bold text-slate-200">
                {filteredReports.length === reports.length
                  ? `${reports.length} Reports`
                  : `${filteredReports.length} of ${reports.length} Reports`}
              </h3>
              {(severityFilter !== "all" || typeFilter !== "all" || searchQuery) && (
                <button
                  onClick={() => {
                    setSeverityFilter("all");
                    setTypeFilter("all");
                    setSearchQuery("");
                  }}
                  className="flex items-center gap-1 px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-400 rounded text-[10px] hover:text-white cursor-pointer"
                >
                  <X className="w-2.5 h-2.5" /> Clear Filters
                </button>
              )}
            </div>

            {/* Search input */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
              <input
                type="text"
                placeholder="Search bugs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-900 border border-slate-800 text-slate-300 placeholder-slate-600 rounded-xl text-xs focus:outline-none focus:border-cyan-600/50"
              />
            </div>
          </div>

          {/* Table */}
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />
            </div>
          ) : filteredReports.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <ShieldAlert className="w-10 h-10 text-slate-700 mb-3" />
              <p className="text-slate-500 text-sm font-semibold">No Bug Reports Found</p>
              <p className="text-slate-600 text-xs mt-1">
                Run the Bug Monitor from the Live Testing page to start detecting issues.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/50">
              {/* Col headers */}
              <div className="hidden sm:grid grid-cols-12 px-5 py-2.5 text-[10px] font-semibold text-slate-500 uppercase tracking-widest">
                <div className="col-span-1">Sev</div>
                <div className="col-span-2">Type</div>
                <div className="col-span-5">Description</div>
                <div className="col-span-2">Device</div>
                <div className="col-span-1">SS</div>
                <div className="col-span-1">Time</div>
              </div>

              {filteredReports.map((report) => {
                const cfg = SEVERITY_CONFIG[report.severity] ?? SEVERITY_CONFIG.low;
                const isExpanded = expandedId === report.id;

                return (
                  <div key={report.id} className="group">
                    {/* Main row */}
                    <div
                      className="grid grid-cols-12 px-5 py-3.5 items-center gap-2 hover:bg-slate-800/20 cursor-pointer transition-colors"
                      onClick={() => setExpandedId(isExpanded ? null : report.id)}
                    >
                      {/* Severity badge */}
                      <div className="col-span-1">
                        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${cfg.badge}`}>
                          <SeverityIcon sev={report.severity} />
                          <span className="hidden lg:block">{cfg.label}</span>
                        </span>
                      </div>

                      {/* Bug type */}
                      <div className="col-span-2">
                        <span className="text-slate-200 text-xs font-semibold">{report.bug_type}</span>
                      </div>

                      {/* Description */}
                      <div className="col-span-5">
                        <p className="text-slate-400 text-xs line-clamp-1">{report.description}</p>
                      </div>

                      {/* Device */}
                      <div className="col-span-2">
                        <span className="text-slate-500 text-[10px] font-mono truncate block">{report.device_id}</span>
                      </div>

                      {/* Screenshot indicator */}
                      <div className="col-span-1 flex justify-center">
                        {report.screenshot_url ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setScreenshotModal(`${API_BASE}${report.screenshot_url}`);
                            }}
                            className="p-1 rounded hover:bg-cyan-950/40 text-slate-600 hover:text-cyan-400 transition-colors cursor-pointer"
                            title="View Screenshot"
                          >
                            <Camera className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span className="text-slate-700">—</span>
                        )}
                      </div>

                      {/* Time + expand */}
                      <div className="col-span-1 flex items-center justify-between gap-1">
                        <span className="text-slate-600 text-[9px] font-mono">
                          {new Date(report.detected_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-3 h-3 text-slate-600 flex-shrink-0" />
                        ) : (
                          <ChevronDown className="w-3 h-3 text-slate-600 flex-shrink-0" />
                        )}
                      </div>
                    </div>

                    {/* Expanded detail row */}
                    {isExpanded && (
                      <div className="px-5 pb-4 pt-2 bg-slate-900/30 border-t border-slate-800/40">
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          {/* Full description */}
                          <div>
                            <p className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider mb-1.5">Full Description</p>
                            <p className="text-slate-300 text-xs leading-relaxed">{report.description}</p>
                            <div className="mt-3 flex flex-wrap gap-2 text-[10px] text-slate-500">
                              {report.test_run_id && (
                                <span className="px-2 py-0.5 bg-slate-900 border border-slate-800 rounded font-mono">
                                  Run #{report.test_run_id}
                                </span>
                              )}
                              <span className="px-2 py-0.5 bg-slate-900 border border-slate-800 rounded font-mono flex items-center gap-1">
                                <Clock className="w-2.5 h-2.5" />
                                {new Date(report.detected_at).toLocaleString()}
                              </span>
                            </div>
                          </div>

                          {/* Metadata */}
                          {report.metadata_json && Object.keys(report.metadata_json).length > 0 && (
                            <div>
                              <p className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider mb-1.5">Evidence Metadata</p>
                              <pre className="text-[10px] text-slate-400 font-mono whitespace-pre-wrap overflow-auto max-h-32 bg-slate-950/60 border border-slate-800 rounded-lg p-3 leading-relaxed">
                                {JSON.stringify(report.metadata_json, null, 2)}
                              </pre>
                            </div>
                          )}

                          {/* Screenshot preview */}
                          {report.screenshot_url && (
                            <div className="lg:col-span-2">
                              <p className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider mb-1.5">Screenshot Evidence</p>
                              <div
                                className="relative w-40 h-24 rounded-lg overflow-hidden border border-slate-800 cursor-pointer group/thumb"
                                onClick={() => setScreenshotModal(`${API_BASE}${report.screenshot_url}`)}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={`${API_BASE}${report.screenshot_url}`}
                                  alt={`Screenshot for ${report.bug_type}`}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).style.display = "none";
                                  }}
                                />
                                <div className="absolute inset-0 bg-slate-900/60 flex items-center justify-center opacity-0 group-hover/thumb:opacity-100 transition-opacity">
                                  <ImageIcon className="w-5 h-5 text-white" />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ─── Screenshot Full-Screen Modal ─── */}
      {screenshotModal && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-6"
          onClick={() => setScreenshotModal(null)}
        >
          <div
            className="relative max-w-sm w-full bg-[#0F131E] border border-slate-700 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-800">
              <h4 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <Camera className="w-4 h-4 text-cyan-400" />
                Bug Screenshot Evidence
              </h4>
              <button
                onClick={() => setScreenshotModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={screenshotModal}
              alt="Bug screenshot"
              className="w-full object-contain max-h-[70vh]"
            />
            <div className="p-3 text-center">
              <a
                href={screenshotModal}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-cyan-400 hover:underline"
              >
                Open in new tab ↗
              </a>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
