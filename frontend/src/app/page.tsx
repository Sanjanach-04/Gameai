"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import DashboardLayout from "@/components/DashboardLayout";
import { 
  Smartphone, 
  UploadCloud, 
  Activity, 
  FileText, 
  RefreshCw, 
  Flame, 
  ShieldAlert,
  ServerCrash,
  Play,
  Square,
  RotateCcw
} from "lucide-react";

interface Emulator {
  name: string;
  device_id: string | null;
  android_version: string;
  status: string;
  is_mock: boolean;
}

interface BootState {
  progress: number;
  details: string;
}

export default function DashboardHome() {
  const [emulators, setEmulators] = useState<Emulator[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  
  // Track action loadings: key = action_name_avdname e.g. "start_Pixel_6"
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});
  
  // Track active boot progresses: key = avd_name
  const [bootProgress, setBootProgress] = useState<Record<string, BootState>>({});
  
  // Keep track of polling timers to clear on unmount
  const pollTimersRef = useRef<Record<string, NodeJS.Timeout>>({});

  const stats = [
    { 
      name: "Connected Devices", 
      value: emulators.filter(e => e.status === "online" || bootProgress[e.name]?.progress > 0).length + " / " + emulators.length, 
      sub: emulators.some(e => e.status === "online" || bootProgress[e.name]?.progress > 0) ? "Active virtual sandboxes online" : "No active emulators connected", 
      icon: Smartphone, 
      color: "text-cyan-400 bg-cyan-950/20 border-cyan-500/20" 
    },
    { name: "Active Test Runs", value: "0 Running", sub: "Exploratory AI active", icon: Activity, color: "text-blue-400 bg-blue-950/20 border-blue-500/20" },
    { name: "Bugs Identified", value: "14 Found", sub: "9 Critical crash dumps", icon: ShieldAlert, color: "text-rose-400 bg-rose-950/20 border-rose-500/20" },
    { name: "Games Library", value: "Dashboard Library", sub: "APK/Play Store/Web", icon: UploadCloud, color: "text-emerald-400 bg-emerald-950/20 border-emerald-500/20" },
  ];

  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

  // Fetch emulators list
  const fetchEmulators = async () => {
    setErrorMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/emulator/detect`);
      if (res.ok) {
        const data = await res.json();
        setEmulators(data);
      } else {
        setErrorMsg("Failed to query emulator detection endpoint.");
      }
    } catch (e) {
      setErrorMsg("Failed to connect to API backend server.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEmulators();
    return () => {
      // Clear all active timers on unmount
      Object.values(pollTimersRef.current).forEach(clearInterval);
    };
  }, []);

  // Poll boot status for a booting AVD
  const startBootPolling = (avdName: string, deviceId: string | null, isMock: boolean) => {
    // Clear existing timer if any
    if (pollTimersRef.current[avdName]) {
      clearInterval(pollTimersRef.current[avdName]);
    }

    const timer = setInterval(async () => {
      try {
        const devIdParam = deviceId ? `&device_id=${deviceId}` : "";
        const res = await fetch(
          `${API_BASE}/api/emulator/boot-status?name=${avdName}&is_mock=${isMock}${devIdParam}`
        );
        if (res.ok) {
          const data = await res.json();
          if (data.status === "completed" || data.progress >= 100) {
            clearInterval(timer);
            delete pollTimersRef.current[avdName];
            
            // Clear progress overlay
            setBootProgress((prev) => {
              const copy = { ...prev };
              delete copy[avdName];
              return copy;
            });
            
            // Refresh list
            fetchEmulators();
          } else {
            setBootProgress((prev) => ({
              ...prev,
              [avdName]: {
                progress: data.progress,
                details: data.details || "Booting system..."
              }
            }));
          }
        }
      } catch (e) {
        console.error(`Error polling boot status for ${avdName}:`, e);
      }
    }, 1500);

    pollTimersRef.current[avdName] = timer;
  };

  // Start emulator action
  const handleStart = async (emu: Emulator) => {
    const actKey = `start_${emu.name}`;
    setActionLoading((prev) => ({ ...prev, [actKey]: true }));
    setErrorMsg("");

    try {
      const res = await fetch(`${API_BASE}/api/emulator/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: emu.name, is_mock: emu.is_mock })
      });
      const data = await res.json();
      
      if (res.ok && data.status === "success") {
        // Initialize local boot progress state
        setBootProgress((prev) => ({
          ...prev,
          [emu.name]: { progress: 10, details: "Starting virtual hypervisor..." }
        }));
        // Start polling boot status
        startBootPolling(emu.name, emu.device_id, emu.is_mock);
      } else {
        setErrorMsg(data.message || "Failed to start emulator.");
      }
    } catch (e) {
      setErrorMsg("Network error occurred while launching emulator.");
    } finally {
      setActionLoading((prev) => ({ ...prev, [actKey]: false }));
    }
  };

  // Stop emulator action
  const handleStop = async (emu: Emulator) => {
    const actKey = `stop_${emu.name}`;
    setActionLoading((prev) => ({ ...prev, [actKey]: true }));
    setErrorMsg("");

    try {
      const res = await fetch(`${API_BASE}/api/emulator/stop`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: emu.name,
          device_id: emu.device_id,
          is_mock: emu.is_mock
        })
      });
      const data = await res.json();
      
      if (res.ok && data.status === "success") {
        // Clear any active polling
        if (pollTimersRef.current[emu.name]) {
          clearInterval(pollTimersRef.current[emu.name]);
          delete pollTimersRef.current[emu.name];
        }
        setBootProgress((prev) => {
          const copy = { ...prev };
          delete copy[emu.name];
          return copy;
        });
        
        fetchEmulators();
      } else {
        setErrorMsg(data.message || "Failed to stop emulator.");
      }
    } catch (e) {
      setErrorMsg("Network error occurred while terminating emulator.");
    } finally {
      setActionLoading((prev) => ({ ...prev, [actKey]: false }));
    }
  };

  // Restart emulator action
  const handleRestart = async (emu: Emulator) => {
    const actKey = `restart_${emu.name}`;
    setActionLoading((prev) => ({ ...prev, [actKey]: true }));
    setErrorMsg("");

    try {
      const res = await fetch(`${API_BASE}/api/emulator/restart`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: emu.name,
          device_id: emu.device_id,
          is_mock: emu.is_mock
        })
      });
      const data = await res.json();
      
      if (res.ok && data.status === "success") {
        setBootProgress((prev) => ({
          ...prev,
          [emu.name]: { progress: 10, details: "Initiating reboot sequence..." }
        }));
        startBootPolling(emu.name, emu.device_id, emu.is_mock);
      } else {
        setErrorMsg(data.message || "Failed to restart emulator.");
      }
    } catch (e) {
      setErrorMsg("Network error occurred while restarting emulator.");
    } finally {
      setActionLoading((prev) => ({ ...prev, [actKey]: false }));
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-8 max-w-6xl mx-auto">
        {/* Welcome Section */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-gradient-to-r from-blue-950/20 via-slate-900/10 to-cyan-950/10 p-6 border border-slate-800/80 rounded-2xl">
          <div>
            <h2 className="text-xl font-bold text-slate-100">Welcome to GameQA AI Console</h2>
            <p className="text-slate-400 text-sm mt-1">Deploy, monitor, and run automated AI-driven regression tests on Android APK/XAPKs.</p>
          </div>
          <Link 
            href="/upload"
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:opacity-90 transition-opacity text-sm font-semibold tracking-wide text-white shadow-lg cursor-pointer"
          >
            Upload Game APK
          </Link>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.name} className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-5 shadow-xl flex items-start justify-between">
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{s.name}</span>
                  <p className="text-2xl font-bold text-slate-100">{s.value}</p>
                  <span className="text-[11px] text-slate-400 block">{s.sub}</span>
                </div>
                <div className={`p-2.5 border rounded-xl flex items-center justify-center ${s.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
              </div>
            );
          })}
        </div>

        {/* Display System Errors */}
        {errorMsg && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm">
            {errorMsg}
          </div>
        )}

        {/* Lower Dashboard panels */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Emulator Detection & Controls Widget */}
          <div className="lg:col-span-2 bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
              <h3 className="font-bold text-slate-200 flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-cyan-400" />
                Android Studio Emulators
              </h3>
              <button 
                onClick={() => { setLoading(true); fetchEmulators(); }}
                className="p-1.5 rounded-lg border border-slate-800 hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer flex items-center gap-1 text-xs font-semibold"
                disabled={loading}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                Scan Hosts
              </button>
            </div>
            
            {loading ? (
              <div className="py-8 text-center text-slate-500 text-sm">
                Scanning host environment for virtual devices...
              </div>
            ) : emulators.length === 0 ? (
              <div className="py-8 text-center text-slate-500 text-sm">
                No local Android Studio emulators detected.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/50">
                {emulators.map((emu, idx) => {
                  const booting = bootProgress[emu.name];
                  const isOnline = emu.status === "online" || (booting && booting.progress > 0);
                  const startLoading = actionLoading[`start_${emu.name}`];
                  const stopLoading = actionLoading[`stop_${emu.name}`];
                  const restartLoading = actionLoading[`restart_${emu.name}`];

                  return (
                    <div key={idx} className="py-4 space-y-3">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-3">
                          <div className={`w-2.5 h-2.5 rounded-full ${
                            booting ? "bg-cyan-400 animate-pulse" : (emu.status === "online" ? "bg-emerald-400 animate-pulse" : "bg-slate-600")
                          }`}></div>
                          <div>
                            <span className="font-semibold text-slate-200">{emu.name}</span>
                            {emu.is_mock && (
                              <span className="text-[10px] text-slate-500 ml-2 italic">(Sandbox Profile)</span>
                            )}
                          </div>
                        </div>
                        
                        <div className="flex items-center gap-6">
                          <div className="text-right hidden sm:block">
                            <span className="text-xs text-slate-400 block font-mono">
                              ID: {booting ? "Booting..." : (emu.device_id || "Disconnected")}
                            </span>
                            <span className="text-[10px] text-slate-500 block">Android v{emu.android_version}</span>
                          </div>
                          
                          <span className={`px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                            booting 
                              ? "bg-cyan-950/40 text-cyan-400 border border-cyan-900/30"
                              : (emu.status === "online" 
                                  ? "bg-emerald-950/40 text-emerald-400 border border-emerald-900/30"
                                  : "bg-slate-900 text-slate-500 border border-slate-800")
                          }`}>
                            {booting ? "booting" : emu.status}
                          </span>
                        </div>
                      </div>

                      {/* Boot Progress Bar */}
                      {booting && (
                        <div className="p-3 bg-slate-900/40 border border-slate-800/80 rounded-xl space-y-1.5">
                          <div className="flex justify-between text-[10px] font-semibold text-slate-400">
                            <span className="animate-pulse">{booting.details}</span>
                            <span>{booting.progress}%</span>
                          </div>
                          <div className="h-1.5 w-full bg-slate-950 rounded-full overflow-hidden">
                            <div 
                              className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-300" 
                              style={{ width: `${booting.progress}%` }}
                            ></div>
                          </div>
                        </div>
                      )}

                      {/* Controls Buttons */}
                      <div className="flex items-center gap-2.5 pt-1">
                        {!isOnline ? (
                          <button
                            onClick={() => handleStart(emu)}
                            disabled={startLoading}
                            className="px-3.5 py-1.5 bg-cyan-600/10 hover:bg-cyan-600/20 border border-cyan-500/20 text-cyan-400 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                          >
                            <Play className={`w-3.5 h-3.5 ${startLoading ? "animate-pulse" : ""}`} />
                            {startLoading ? "Starting..." : "Start Emulator"}
                          </button>
                        ) : (
                          <>
                            <button
                              onClick={() => handleStop(emu)}
                              disabled={stopLoading || booting !== undefined}
                              className="px-3.5 py-1.5 bg-rose-600/10 hover:bg-rose-600/20 border border-rose-500/20 text-rose-400 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                            >
                              <Square className={`w-3.5 h-3.5 ${stopLoading ? "animate-pulse" : ""}`} />
                              {stopLoading ? "Stopping..." : "Stop"}
                            </button>
                            <button
                              onClick={() => handleRestart(emu)}
                              disabled={restartLoading || booting !== undefined}
                              className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-750 border border-slate-750 text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                            >
                              <RotateCcw className={`w-3.5 h-3.5 ${restartLoading ? "animate-spin" : ""}`} />
                              {restartLoading ? "Restarting..." : "Restart"}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick AI Diagnostics Insight */}
          <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
            <h3 className="font-bold text-slate-200 flex items-center gap-2">
              <Flame className="w-5 h-5 text-rose-400 animate-pulse" />
              AI Agent Insights
            </h3>
            
            <div className="p-3 bg-rose-500/[0.02] border border-rose-500/10 rounded-xl space-y-2 text-xs">
              <div className="flex items-center justify-between text-rose-400 font-semibold">
                <span>Recent System Crash Alert</span>
                <span className="px-1.5 py-0.5 bg-rose-950/20 rounded border border-rose-800/30 text-[10px] uppercase">Critical</span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                App crash reported in Subway Surfers v2.3.1. Heap overflow detected on Level transition due to garbage collector pause.
              </p>
            </div>
            
            <div className="p-3 bg-emerald-500/[0.02] border border-emerald-500/10 rounded-xl space-y-2 text-xs">
              <div className="flex items-center justify-between text-emerald-400 font-semibold">
                <span>Optimization Diagnostic</span>
                <span className="px-1.5 py-0.5 bg-emerald-950/20 rounded border border-emerald-800/30 text-[10px] uppercase">Pass</span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                Average FPS on Pixel 6 stabilized at 58.7fps. RAM overhead is within acceptable limits.
              </p>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
