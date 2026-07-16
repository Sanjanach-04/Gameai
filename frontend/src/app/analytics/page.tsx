"use client";

import React, { useState, useEffect } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { BarChart3, Cpu, Database, Activity, RefreshCw } from "lucide-react";

interface MetricData {
  test_run_id: number;
  timeline_seconds: number[];
  cpu_usage: number[];
  memory_usage_mb: number[];
  fps: number[];
  network_sent_kb: number[];
}

export default function AnalyticsPage() {
  const [metrics, setMetrics] = useState<MetricData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchMetrics = async () => {
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      const res = await fetch(`${apiBase}/api/analytics/metrics/102`);
      if (res.ok) {
        const data = await res.json();
        setMetrics(data);
      }
    } catch (e) {
      console.error("Error fetching metrics:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMetrics();
  }, []);

  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex justify-between items-center bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
          <div>
            <h2 className="text-xl font-bold text-slate-100">Performance Telemetry</h2>
            <p className="text-slate-400 text-sm mt-1">CPU, Memory, Framerates & Network throughput monitored in real-time during test execution.</p>
          </div>
          <button 
            onClick={() => { setLoading(true); fetchMetrics(); }}
            className="p-2 border border-slate-800 hover:bg-slate-800 rounded-xl text-slate-400 hover:text-slate-200 transition-all cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="text-center py-12 text-slate-500 font-medium bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl">
            Loading metrics...
          </div>
        ) : !metrics ? (
          <div className="text-center py-12 text-slate-500 font-medium bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl">
            No telemetry data found. Run a test.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* CPU Chart */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
              <h3 className="font-bold text-slate-200 flex items-center gap-2 text-sm">
                <Cpu className="w-4 h-4 text-cyan-400" />
                CPU Core Load (%)
              </h3>
              
              <div className="h-48 flex items-end justify-between gap-1.5 pt-6 relative">
                {metrics.cpu_usage.map((val, idx) => (
                  <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                    <div 
                      className="w-full bg-gradient-to-t from-blue-600/30 to-blue-400/90 rounded-t-md hover:opacity-80 transition-all relative"
                      style={{ height: `${val}%` }}
                    >
                      <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-1.5 py-0.5 bg-slate-900 border border-slate-800 rounded text-[9px] font-mono text-white opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
                        {val}%
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 font-mono">{metrics.timeline_seconds[idx]}s</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Memory Chart */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
              <h3 className="font-bold text-slate-200 flex items-center gap-2 text-sm">
                <Database className="w-4 h-4 text-cyan-400" />
                Memory RAM Utilization (MB)
              </h3>
              
              <div className="h-48 flex items-end justify-between gap-1.5 pt-6 relative">
                {metrics.memory_usage_mb.map((val, idx) => {
                  const percent = Math.round((val / 1000) * 100);
                  return (
                    <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                      <div 
                        className="w-full bg-gradient-to-t from-cyan-600/30 to-cyan-400/90 rounded-t-md hover:opacity-80 transition-all relative"
                        style={{ height: `${percent || 5}%` }}
                      >
                        <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-1.5 py-0.5 bg-slate-900 border border-slate-800 rounded text-[9px] font-mono text-white opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
                          {val} MB
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono">{metrics.timeline_seconds[idx]}s</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* FPS Chart */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
              <h3 className="font-bold text-slate-200 flex items-center gap-2 text-sm">
                <Activity className="w-4 h-4 text-cyan-400" />
                Framerate (FPS)
              </h3>
              
              <div className="h-48 flex items-end justify-between gap-1.5 pt-6 relative">
                {metrics.fps.map((val, idx) => {
                  const percent = Math.round((val / 60) * 100);
                  return (
                    <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                      <div 
                        className="w-full bg-gradient-to-t from-emerald-600/30 to-emerald-400/90 rounded-t-md hover:opacity-80 transition-all relative"
                        style={{ height: `${percent || 5}%` }}
                      >
                        <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-1.5 py-0.5 bg-slate-900 border border-slate-800 rounded text-[9px] font-mono text-white opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
                          {val} FPS
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono">{metrics.timeline_seconds[idx]}s</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Network Chart */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
              <h3 className="font-bold text-slate-200 flex items-center gap-2 text-sm">
                <BarChart3 className="w-4 h-4 text-cyan-400" />
                Network Output (KB/s)
              </h3>
              
              <div className="h-48 flex items-end justify-between gap-1.5 pt-6 relative">
                {metrics.network_sent_kb.map((val, idx) => {
                  const percent = Math.round((val / 400) * 100);
                  return (
                    <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                      <div 
                        className="w-full bg-gradient-to-t from-indigo-600/30 to-indigo-400/90 rounded-t-md hover:opacity-80 transition-all relative"
                        style={{ height: `${percent || 5}%` }}
                      >
                        <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-1.5 py-0.5 bg-slate-900 border border-slate-800 rounded text-[9px] font-mono text-white opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
                          {val} KB
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono">{metrics.timeline_seconds[idx]}s</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
