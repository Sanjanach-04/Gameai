"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { 
  Play, 
  Square, 
  Bot, 
  Terminal, 
  ShieldAlert,
  Smartphone,
  ChevronLeft,
  Home,
  Menu,
  Clock,
  Touchpad,
  MousePointer,
  HelpCircle,
  Eye,
  AlertCircle,
  Loader2,
  Bug,
  Camera,
  XCircle,
  Activity,
  Zap,
  Image as ImageIcon
} from "lucide-react";

interface Emulator {
  name: string;
  device_id: string | null;
  android_version: string;
  status: string;
  is_mock: boolean;
}

interface ActionLog {
  time: string;
  action: string;
  status: "success" | "failed" | "pending";
}

interface GameState {
  state: string;
  confidence: number;
  triggers: string[];
}

interface AgentLog {
  time: string;
  text: string;
  level: string; // "info" | "warning" | "error" | "success"
}

interface BugReport {
  id?: number;
  bug_type: string;
  severity: "critical" | "high" | "medium" | "low";
  description: string;
  screenshot_url?: string | null;
  screenshot_path?: string | null;
  metadata_json?: Record<string, unknown>;
  detected_at: string;
}

export default function LiveTestingPage() {
  const [emulators, setEmulators] = useState<Emulator[]>([]);
  const [selectedEmu, setSelectedEmu] = useState<Emulator | null>(null);
  const [loading, setLoading] = useState(true);

  // Live Screen Stream properties
  const [timestamp, setTimestamp] = useState<number>(Date.now());
  const [isStreaming, setIsStreaming] = useState(false);
  const refreshTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Mouse coordinate trackers for HUD
  const [hoverCoord, setHoverCoord] = useState<{ x: number; y: number } | null>(null);

  // Gesture gesture trackers
  const dragStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  // Controls Modifiers
  const [touchMode, setTouchMode] = useState<"tap" | "double_tap" | "long_press">("tap");

  // Interaction logs
  const [actionLogs, setActionLogs] = useState<ActionLog[]>([]);

  // Live Game State classification states
  const [gameState, setGameState] = useState<GameState | null>(null);

  // AI Agent states
  const [agentRunning, setAgentRunning] = useState(false);
  const [agentLogs, setAgentLogs] = useState<AgentLog[]>([]);
  const [agentLoading, setAgentLoading] = useState(false);

  // Bug Monitor states
  const [bugMonitorRunning, setBugMonitorRunning] = useState(false);
  const [bugMonitorLoading, setBugMonitorLoading] = useState(false);
  const [bugReports, setBugReports] = useState<BugReport[]>([]);
  const [bugCount, setBugCount] = useState(0);
  const [selectedBug, setSelectedBug] = useState<BugReport | null>(null);
  const [activeSeverityFilter, setActiveSeverityFilter] = useState<string>("all");

  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

  // Fetch emulators list
  const fetchEmulators = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/emulator/detect`);
      if (res.ok) {
        const data = await res.json();
        setEmulators(data);
        const online = data.filter((e: Emulator) => e.status === "online");
        if (online.length > 0) {
          setSelectedEmu((prev) => {
            const exists = online.find((o: Emulator) => o.name === prev?.name);
            return exists || online[0];
          });
        } else {
          setSelectedEmu(null);
        }
      }
    } catch (e) {
      console.error("Error checking emulators:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEmulators();
    const interval = setInterval(fetchEmulators, 5000);
    return () => {
      clearInterval(interval);
      if (refreshTimeoutRef.current) clearTimeout(refreshTimeoutRef.current);
    };
  }, []);

  // Screen refresh frame loops
  useEffect(() => {
    if (selectedEmu && selectedEmu.status === "online") {
      setIsStreaming(true);
      triggerNextFrame();
    } else {
      setIsStreaming(false);
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
        refreshTimeoutRef.current = null;
      }
    }
  }, [selectedEmu?.name, selectedEmu?.status]);

  const triggerNextFrame = () => {
    if (refreshTimeoutRef.current) clearTimeout(refreshTimeoutRef.current);
    refreshTimeoutRef.current = setTimeout(() => {
      setTimestamp(Date.now());
    }, 150);
  };

  const handleImageLoad = () => {
    if (isStreaming) {
      triggerNextFrame();
    }
  };

  // Live Game State classification loop
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    
    if (selectedEmu && selectedEmu.status === "online") {
      const fetchGameState = async () => {
        const targetId = selectedEmu.device_id || selectedEmu.name;
        try {
          const res = await fetch(`${API_BASE}/api/emulator/game-state/${targetId}?is_mock=${selectedEmu.is_mock}`);
          if (res.ok) {
            const data = await res.json();
            setGameState(data.game_state);
          }
        } catch (e) {
          console.error("Error querying game state classifier in manual workspace:", e);
        }
      };

      fetchGameState();
      interval = setInterval(fetchGameState, 2500);
    } else {
      setGameState(null);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [selectedEmu?.name, selectedEmu?.status]);

  // AI Agent status polling loop
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;

    if (selectedEmu && selectedEmu.status === "online") {
      const checkStatus = async () => {
        const targetId = selectedEmu.device_id || selectedEmu.name;
        try {
          const res = await fetch(`${API_BASE}/api/emulator/agent/status/${targetId}`);
          if (res.ok) {
            const data = await res.json();
            setAgentRunning(data.status === "running");
            setAgentLogs(data.logs || []);
          }
        } catch (e) {
          console.error("Error polling agent solver status:", e);
        }
      };

      checkStatus();
      interval = setInterval(checkStatus, 2000);
    } else {
      setAgentRunning(false);
      setAgentLogs([]);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [selectedEmu?.name, selectedEmu?.status]);

  // Bug Monitor polling loop
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;

    if (selectedEmu && selectedEmu.status === "online") {
      const checkBugStatus = async () => {
        const targetId = selectedEmu.device_id || selectedEmu.name;
        try {
          const res = await fetch(`${API_BASE}/api/bugs/status/${targetId}`);
          if (res.ok) {
            const data = await res.json();
            setBugMonitorRunning(data.running);
            setBugReports(data.bugs || []);
            setBugCount(data.bug_count || 0);
          }
        } catch (e) {
          console.error("Error polling bug monitor:", e);
        }
      };

      checkBugStatus();
      interval = setInterval(checkBugStatus, 2500);
    } else {
      setBugMonitorRunning(false);
      setBugReports([]);
      setBugCount(0);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [selectedEmu?.name, selectedEmu?.status]);

  // Add Log Helper
  const addLog = (action: string, status: "success" | "failed" | "pending") => {
    const timeStr = new Date().toLocaleTimeString();
    setActionLogs((prev) => [
      { time: timeStr, action, status },
      ...prev.slice(0, 49) // Keep last 50 logs
    ]);
  };

  // Coordinates resolution helper
  const getScaledCoordinates = (e: React.MouseEvent<HTMLImageElement>): { x: number; y: number } => {
    const img = e.currentTarget;
    const rect = img.getBoundingClientRect();
    
    // Calculate click offset relative to target image layout
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;

    // Scale to match 360x640 standard layout matrix
    const scaledX = Math.round((offsetX / rect.width) * 360);
    const scaledY = Math.round((offsetY / rect.height) * 640);

    return { x: Math.max(0, Math.min(scaledX, 360)), y: Math.max(0, Math.min(scaledY, 640)) };
  };

  // Hover coordinate mapping
  const handleMouseMove = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!selectedEmu) return;
    const coords = getScaledCoordinates(e);
    setHoverCoord(coords);
  };

  const handleMouseLeave = () => {
    setHoverCoord(null);
  };

  // Capture Mouse Gesture inputs (Down & Up)
  const handleMouseDown = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!selectedEmu || e.button !== 0 || agentRunning) return; // Ignore input when agent is solving
    const coords = getScaledCoordinates(e);
    dragStartRef.current = {
      x: coords.x,
      y: coords.y,
      time: Date.now()
    };
  };

  const handleMouseUp = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!selectedEmu || !dragStartRef.current || agentRunning) return;
    const start = dragStartRef.current;
    dragStartRef.current = null;

    const end = getScaledCoordinates(e);
    const timeDelta = Date.now() - start.time;
    
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    const deviceId = selectedEmu.device_id || selectedEmu.name;
    const isMock = selectedEmu.is_mock;

    if (distance >= 18) {
      // SWIPE gesture
      const duration = Math.min(1000, Math.max(150, timeDelta));
      addLog(`Swipe: (${start.x}, ${start.y}) -> (${end.x}, ${end.y})`, "pending");

      try {
        const res = await fetch(`${API_BASE}/api/emulator/input/swipe`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            device_id: deviceId,
            x1: start.x,
            y1: start.y,
            x2: end.x,
            y2: end.y,
            duration: duration,
            is_mock: isMock
          })
        });
        if (res.ok) {
          addLog(`Swiped (${start.x}, ${start.y}) to (${end.x}, ${end.y})`, "success");
        } else {
          addLog("Swipe action failed.", "failed");
        }
      } catch (err) {
        addLog("Swipe connection error.", "failed");
      }
    } else {
      // TAP / DOUBLE TAP / LONG PRESS gesture
      if (touchMode === "long_press" || (timeDelta > 750 && touchMode === "tap")) {
        // LONG PRESS
        addLog(`Long Press at (${start.x}, ${start.y})`, "pending");
        try {
          const res = await fetch(`${API_BASE}/api/emulator/input/long-press`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              device_id: deviceId,
              x: start.x,
              y: start.y,
              duration: 1000,
              is_mock: isMock
            })
          });
          if (res.ok) {
            addLog(`Long Pressed (${start.x}, ${start.y})`, "success");
          } else {
            addLog("Long press failed.", "failed");
          }
        } catch (err) {
          addLog("Long press connection error.", "failed");
        }
      } else if (touchMode === "double_tap") {
        // DOUBLE TAP
        addLog(`Double Tap at (${start.x}, ${start.y})`, "pending");
        try {
          const res = await fetch(`${API_BASE}/api/emulator/input/double-tap`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              device_id: deviceId,
              x: start.x,
              y: start.y,
              is_mock: isMock
            })
          });
          if (res.ok) {
            addLog(`Double Tapped (${start.x}, ${start.y})`, "success");
          } else {
            addLog("Double tap failed.", "failed");
          }
        } catch (err) {
          addLog("Double tap connection error.", "failed");
        }
      } else {
        // SIMPLE TAP
        addLog(`Tap at (${start.x}, ${start.y})`, "pending");
        try {
          const res = await fetch(`${API_BASE}/api/emulator/input/tap`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              device_id: deviceId,
              x: start.x,
              y: start.y,
              is_mock: isMock
            })
          });
          if (res.ok) {
            addLog(`Tapped (${start.x}, ${start.y})`, "success");
          } else {
            addLog("Tap failed.", "failed");
          }
        } catch (err) {
          addLog("Tap connection error.", "failed");
        }
      }
    }
  };

  // Send Soft Keyevent navigation controls
  const handleKeyevent = async (key: "BACK" | "HOME" | "RECENTS") => {
    if (!selectedEmu || agentRunning) return;
    addLog(`Keyevent: ${key}`, "pending");

    const deviceId = selectedEmu.device_id || selectedEmu.name;
    const isMock = selectedEmu.is_mock;

    try {
      const res = await fetch(`${API_BASE}/api/emulator/input/keyevent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_id: deviceId,
          key: key,
          is_mock: isMock
        })
      });
      if (res.ok) {
        addLog(`Sent navigation command: ${key}`, "success");
      } else {
        addLog(`Keyevent ${key} failed.`, "failed");
      }
    } catch (e) {
      addLog("Keyevent connection error.", "failed");
    }
  };

  // Start AI Gameplay Agent loop
  const handleRunAITest = async () => {
    if (!selectedEmu) return;
    setAgentLoading(true);
    const targetId = selectedEmu.device_id || selectedEmu.name;

    try {
      const res = await fetch(`${API_BASE}/api/emulator/agent/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_id: targetId,
          is_mock: selectedEmu.is_mock
        })
      });
      if (res.ok) {
        setAgentRunning(true);
      } else {
        alert("Failed to start gameplay agent thread.");
      }
    } catch (e) {
      console.error(e);
    } finally {
      setAgentLoading(false);
    }
  };

  // Stop AI Gameplay Agent loop
  const handleStopAITest = async () => {
    if (!selectedEmu) return;
    setAgentLoading(true);
    const targetId = selectedEmu.device_id || selectedEmu.name;

    try {
      const res = await fetch(`${API_BASE}/api/emulator/agent/stop`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: targetId })
      });
      if (res.ok) {
        setAgentRunning(false);
      } else {
        alert("Failed to stop gameplay agent thread.");
      }
    } catch (e) {
      console.error(e);
    } finally {
      setAgentLoading(false);
    }
  };

  // Start Bug Monitor
  const handleStartBugMonitor = async () => {
    if (!selectedEmu) return;
    setBugMonitorLoading(true);
    const targetId = selectedEmu.device_id || selectedEmu.name;
    try {
      const res = await fetch(
        `${API_BASE}/api/bugs/start/${targetId}?is_mock=${selectedEmu.is_mock}`,
        { method: "POST" }
      );
      if (res.ok) {
        setBugMonitorRunning(true);
      }
    } catch (e) {
      console.error("Bug monitor start error:", e);
    } finally {
      setBugMonitorLoading(false);
    }
  };

  // Stop Bug Monitor
  const handleStopBugMonitor = async () => {
    if (!selectedEmu) return;
    setBugMonitorLoading(true);
    const targetId = selectedEmu.device_id || selectedEmu.name;
    try {
      const res = await fetch(`${API_BASE}/api/bugs/stop/${targetId}`, { method: "POST" });
      if (res.ok) {
        setBugMonitorRunning(false);
      }
    } catch (e) {
      console.error("Bug monitor stop error:", e);
    } finally {
      setBugMonitorLoading(false);
    }
  };

  const severityColor = (s: string) => ({
    critical: "bg-red-950/50 border-red-700/60 text-red-400",
    high:     "bg-orange-950/40 border-orange-700/50 text-orange-400",
    medium:   "bg-amber-950/40 border-amber-700/50 text-amber-400",
    low:      "bg-slate-900 border-slate-700 text-slate-400",
  }[s] ?? "bg-slate-900 border-slate-700 text-slate-400");

  const severityDot = (s: string) => ({
    critical: "bg-red-500",
    high:     "bg-orange-500",
    medium:   "bg-amber-400",
    low:      "bg-slate-500",
  }[s] ?? "bg-slate-500");

  const filteredBugs = activeSeverityFilter === "all"
    ? bugReports
    : bugReports.filter((b) => b.severity === activeSeverityFilter);

  const getStreamUrl = () => {
    if (!selectedEmu) return "";
    const targetId = selectedEmu.device_id || selectedEmu.name;
    return `${API_BASE}/api/emulator/screen/${targetId}?is_mock=${selectedEmu.is_mock}&t=${timestamp}`;
  };

  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Control Banner */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl">
          <div>
            <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <Touchpad className="w-5 h-5 text-cyan-400" />
              Manual Tester &amp; Live Control Panel
            </h2>
            <p className="text-slate-400 text-sm mt-1">Interact directly with connected emulators. Tap, swipe, and use soft-navigation buttons.</p>
          </div>
          
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <span className="text-xs text-slate-400 font-semibold flex-shrink-0 flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-cyan-400" />
              Focus Device:
            </span>
            <select
              value={selectedEmu?.name || ""}
              onChange={(e) => {
                const emu = emulators.find(o => o.name === e.target.value);
                setSelectedEmu(emu || null);
              }}
              className="bg-[#080B11] border border-slate-800 text-slate-200 px-4 py-2 rounded-xl text-sm focus:outline-none focus:border-cyan-500/50 w-full sm:w-60"
            >
              {emulators.filter(e => e.status === "online").length === 0 ? (
                <option value="">No active devices found</option>
              ) : (
                emulators.filter(e => e.status === "online").map(e => (
                  <option key={e.name} value={e.name}>{e.name} {e.is_mock ? "(Mock)" : ""}</option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Dual Panel (Left Col: AI Monitor log / Bug Monitor / Action logs) */}
          <div className="lg:col-span-2 space-y-6">
            {/* AI Exploration logs widget */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
                <h3 className="font-bold text-slate-200 flex items-center gap-2 text-sm">
                  <Bot className="w-5 h-5 text-cyan-400" />
                  AI Agent Exploration Logs
                </h3>
                <span className={`text-xs px-2 py-0.5 border rounded font-bold tracking-wider ${
                  agentRunning 
                    ? "bg-cyan-950/40 border-cyan-800 text-cyan-400 animate-pulse" 
                    : "bg-slate-900 border-slate-800 text-slate-500"
                }`}>
                  {agentRunning ? "AGENT ACTIVE" : "AGENT IDLE"}
                </span>
              </div>
              
              <div className="space-y-2.5 font-mono text-xs max-h-72 overflow-y-auto bg-slate-950/60 p-4 border border-slate-800 rounded-xl max-h-[300px] h-[300px]">
                {agentLogs.length === 0 ? (
                  <div className="text-slate-600 italic">No AI Gameplay loops registered. Click Run AI Test below...</div>
                ) : (
                  agentLogs.map((l, i) => (
                    <div key={i} className="flex gap-4 items-start">
                      <span className="text-slate-500 flex-shrink-0 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-cyan-500" /> {l.time}
                      </span>
                      <span className={
                        l.level === "success" ? "text-emerald-400 font-semibold" :
                        l.level === "error" ? "text-rose-400 font-semibold" :
                        l.level === "warning" ? "text-amber-400 font-semibold" : "text-slate-300"
                      }>
                        {l.text}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* ── Bug Monitor Panel ── */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
              {/* Header */}
              <div className="flex items-center justify-between p-5 border-b border-slate-800/80">
                <div className="flex items-center gap-2">
                  <Bug className="w-5 h-5 text-rose-400" />
                  <h3 className="font-bold text-slate-200 text-sm">Automated Bug Monitor</h3>
                  {bugCount > 0 && (
                    <span className="ml-1 px-1.5 py-0.5 bg-rose-950/60 border border-rose-800/60 text-rose-400 text-[9px] font-bold rounded-full">
                      {bugCount} BUGS
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {/* Severity summary chips */}
                  {["critical","high","medium","low"].map((s) => {
                    const c = bugReports.filter(b => b.severity === s).length;
                    if (c === 0) return null;
                    return (
                      <button
                        key={s}
                        onClick={() => setActiveSeverityFilter(activeSeverityFilter === s ? "all" : s)}
                        className={`px-2 py-0.5 rounded text-[9px] font-bold border cursor-pointer transition-all ${
                          activeSeverityFilter === s ? severityColor(s) : "bg-slate-900 border-slate-800 text-slate-500 hover:text-white"
                        }`}
                      >
                        {s.toUpperCase()} ×{c}
                      </button>
                    );
                  })}
                  {/* Monitor toggle */}
                  {!bugMonitorRunning ? (
                    <button
                      onClick={handleStartBugMonitor}
                      disabled={!selectedEmu || bugMonitorLoading}
                      className="px-3 py-1.5 bg-rose-600/20 border border-rose-500/40 text-rose-400 rounded-lg text-[10px] font-bold hover:bg-rose-600/30 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      {bugMonitorLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Activity className="w-3 h-3" />}
                      Monitor
                    </button>
                  ) : (
                    <button
                      onClick={handleStopBugMonitor}
                      disabled={bugMonitorLoading}
                      className="px-3 py-1.5 bg-rose-700/30 border border-rose-500/60 text-rose-300 rounded-lg text-[10px] font-bold hover:bg-rose-700/40 transition-all flex items-center gap-1.5 cursor-pointer animate-pulse"
                    >
                      {bugMonitorLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <XCircle className="w-3 h-3" />}
                      Stop
                    </button>
                  )}
                </div>
              </div>

              {/* Bug Feed */}
              <div className="max-h-[280px] overflow-y-auto">
                {filteredBugs.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 text-center">
                    <ShieldAlert className="w-8 h-8 text-slate-700 mb-2" />
                    <p className="text-slate-600 text-xs italic">
                      {bugMonitorRunning ? "Monitoring... no bugs detected yet." : "Start the monitor to begin automated bug detection."}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/60">
                    {filteredBugs.map((bug, i) => (
                      <div
                        key={i}
                        className={`p-4 flex items-start gap-3 hover:bg-slate-800/20 transition-colors cursor-pointer group ${
                          selectedBug === bug ? "bg-slate-800/30" : ""
                        }`}
                        onClick={() => setSelectedBug(selectedBug === bug ? null : bug)}
                      >
                        {/* Severity dot */}
                        <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${severityDot(bug.severity)}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${severityColor(bug.severity)}`}>
                              {bug.severity.toUpperCase()}
                            </span>
                            <span className="text-slate-200 text-xs font-semibold truncate">{bug.bug_type}</span>
                            {bug.screenshot_url && (
                              <span title="Screenshot captured">
                                <Camera className="w-3 h-3 text-slate-500 flex-shrink-0" />
                              </span>
                            )}
                          </div>
                          <p className="text-slate-400 text-[10px] leading-relaxed line-clamp-2">{bug.description}</p>
                          <p className="text-slate-600 text-[9px] mt-1 font-mono">
                            {new Date(bug.detected_at).toLocaleTimeString()}
                          </p>

                          {/* Expanded detail */}
                          {selectedBug === bug && (
                            <div className="mt-3 space-y-2">
                              {bug.metadata_json && Object.keys(bug.metadata_json).length > 0 && (
                                <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                                  <p className="text-[9px] text-slate-500 font-semibold uppercase mb-1.5">Metadata</p>
                                  <pre className="text-[9px] text-slate-400 font-mono whitespace-pre-wrap overflow-auto max-h-24">
                                    {JSON.stringify(bug.metadata_json, null, 2)}
                                  </pre>
                                </div>
                              )}
                              {bug.screenshot_url && (
                                <div className="flex items-center gap-2 text-[10px] text-cyan-400">
                                  <ImageIcon className="w-3 h-3" />
                                  <a
                                    href={`${API_BASE}${bug.screenshot_url}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="hover:underline truncate"
                                  >
                                    View Screenshot
                                  </a>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        <Zap className="w-3.5 h-3.5 text-slate-700 flex-shrink-0 group-hover:text-rose-500 transition-colors mt-0.5" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Shell Log / Manual clicks log streams */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
              <h3 className="font-bold text-slate-200 flex items-center gap-2 text-sm border-b border-slate-800/80 pb-3">
                <Terminal className="w-5 h-5 text-cyan-400" />
                Manual Tester Click Stream (Logcat)
              </h3>
              <div className="space-y-2 font-mono text-xs max-h-52 overflow-y-auto bg-slate-950/60 p-4 border border-slate-800 rounded-xl h-[160px]">
                {actionLogs.length === 0 ? (
                  <div className="text-slate-650 italic">Waiting for clicks / gestures on device frame...</div>
                ) : (
                  actionLogs.map((log, idx) => (
                    <div key={idx} className="flex justify-between items-start gap-4">
                      <span className="text-slate-500 flex-shrink-0">[{log.time}]</span>
                      <span className="flex-1 text-slate-400 text-left">{log.action}</span>
                      <span className={`font-semibold ${
                        log.status === "success" ? "text-emerald-400" :
                        log.status === "failed" ? "text-rose-500" : "text-amber-500"
                      }`}>
                        {log.status.toUpperCase()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Device Stream view (Right Col) */}
          <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl flex flex-col justify-between h-fit space-y-5">
            <div className="flex justify-between items-center border-b border-slate-850 pb-2">
              <h3 className="font-bold text-slate-200 text-sm">Device Viewport</h3>
              {agentRunning && (
                <span className="text-[9px] font-bold text-cyan-400 bg-cyan-950/20 border border-cyan-900/40 rounded px-1.5 py-0.5 animate-pulse">
                  INPUT INHIBITED
                </span>
              )}
            </div>
            
            {/* Viewport stream wrapper */}
            <div className="relative flex flex-col items-center justify-center p-2 select-none">
              {selectedEmu ? (
                /* Virtual Android Frame */
                <div className="relative border-8 border-slate-850 rounded-[38px] bg-black w-[260px] h-[520px] shadow-2xl flex flex-col justify-between overflow-hidden">
                  <div className="absolute top-2 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-slate-900 border border-slate-800 z-10"></div>
                  
                  <div className={`flex-1 bg-black relative flex items-center justify-center ${agentRunning ? "cursor-not-allowed opacity-90" : "cursor-crosshair"}`}>
                    <img 
                      src={getStreamUrl()} 
                      alt="Emulator Control Viewport"
                      onLoad={handleImageLoad}
                      onMouseMove={handleMouseMove}
                      onMouseLeave={handleMouseLeave}
                      onMouseDown={handleMouseDown}
                      onMouseUp={handleMouseUp}
                      className="w-full h-full object-fill pointer-events-none"
                    />

                    {hoverCoord && !agentRunning && (
                      <div className="absolute bottom-4 right-4 bg-slate-950/80 border border-slate-800 px-2 py-0.5 rounded text-[8px] font-mono text-cyan-400 z-10">
                        X:{hoverCoord.x} Y:{hoverCoord.y}
                      </div>
                    )}
                  </div>
                  
                  <div className="h-10 bg-black border-t border-slate-900/60 flex items-center justify-around px-6">
                    <button 
                      onClick={() => handleKeyevent("BACK")}
                      disabled={agentRunning}
                      className="p-1.5 hover:bg-slate-900 rounded-full text-slate-650 hover:text-slate-200 transition-colors disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button 
                      onClick={() => handleKeyevent("HOME")}
                      disabled={agentRunning}
                      className="p-1.5 hover:bg-slate-900 rounded-full text-slate-650 hover:text-slate-200 transition-colors disabled:opacity-30 cursor-pointer"
                    >
                      <Home className="w-4 h-4" />
                    </button>
                    <button 
                      onClick={() => handleKeyevent("RECENTS")}
                      disabled={agentRunning}
                      className="p-1.5 hover:bg-slate-900 rounded-full text-slate-650 hover:text-slate-200 transition-colors disabled:opacity-30 cursor-pointer"
                    >
                      <Menu className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="py-20 text-center text-xs text-slate-600 italic">
                  Device Stream Offline.
                </div>
              )}
            </div>

            {/* Game state dashboard */}
            {gameState && (
              <div className="p-3.5 bg-[#080B11]/50 border border-slate-855 rounded-xl space-y-2 text-xs">
                <div className="flex justify-between items-center text-[10px]">
                  <span className="text-slate-500 font-semibold uppercase tracking-wider flex items-center gap-1">
                    <Bot className="w-3.5 h-3.5 text-cyan-500" /> State
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                    gameState.state === "Victory" ? "bg-emerald-950/40 text-emerald-400 border-emerald-900/50" :
                    gameState.state === "Failure" ? "bg-rose-950/40 text-rose-400 border-rose-900/50" :
                    gameState.state === "Ads" ? "bg-yellow-950/40 text-yellow-400 border-yellow-900/50" :
                    gameState.state === "Gameplay" ? "bg-cyan-950/40 text-cyan-400 border-cyan-900/50 animate-pulse" :
                    "bg-slate-900 border-slate-800 text-slate-300"
                  }`}>
                    {gameState.state}
                  </span>
                </div>
                <div className="flex justify-between items-center text-[10px] text-slate-500 font-mono">
                  <span>Confidence:</span>
                  <span className="text-slate-300 font-semibold">{Math.round(gameState.confidence * 100)}%</span>
                </div>
              </div>
            )}

            {/* Click modifier toggle panel */}
            <div className="p-3 bg-slate-900/50 border border-slate-855 rounded-xl space-y-2">
              <span className="text-[10px] text-slate-500 font-semibold block uppercase tracking-wider">Click Mode:</span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={() => setTouchMode("tap")}
                  disabled={agentRunning}
                  className={`py-1.5 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer disabled:opacity-30 ${
                    touchMode === "tap"
                      ? "bg-cyan-600/15 border-cyan-500/50 text-cyan-400"
                      : "bg-slate-950 border-slate-850 text-slate-500 hover:text-white"
                  }`}
                >
                  Tap
                </button>
                <button
                  onClick={() => setTouchMode("double_tap")}
                  disabled={agentRunning}
                  className={`py-1.5 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer disabled:opacity-30 ${
                    touchMode === "double_tap"
                      ? "bg-cyan-600/15 border-cyan-500/50 text-cyan-400"
                      : "bg-slate-950 border-slate-850 text-slate-500 hover:text-white"
                  }`}
                >
                  Double
                </button>
                <button
                  onClick={() => setTouchMode("long_press")}
                  disabled={agentRunning}
                  className={`py-1.5 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer disabled:opacity-30 ${
                    touchMode === "long_press"
                      ? "bg-cyan-600/15 border-cyan-500/50 text-cyan-400"
                      : "bg-slate-950 border-slate-850 text-slate-500 hover:text-white"
                  }`}
                >
                  Long
                </button>
              </div>
            </div>

            {/* AI solver run triggers */}
            <div className="grid grid-cols-2 gap-4">
              {!agentRunning ? (
                <button
                  onClick={handleRunAITest}
                  disabled={!selectedEmu || agentLoading}
                  className="py-2.5 bg-gradient-to-r from-blue-600 to-cyan-500 text-white rounded-xl text-xs font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-md"
                >
                  {agentLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  {agentLoading ? "Starting..." : "Run AI Test"}
                </button>
              ) : (
                <button
                  onClick={handleStopAITest}
                  disabled={agentLoading}
                  className="py-2.5 bg-rose-600/20 border border-rose-500/30 text-rose-400 rounded-xl text-xs font-semibold hover:bg-rose-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer animate-pulse"
                >
                  {agentLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-rose-400" />
                  )}
                  {agentLoading ? "Aborting..." : "Stop Test"}
                </button>
              )}
              <button 
                onClick={() => setActionLogs([])}
                disabled={actionLogs.length === 0 || agentRunning}
                className="py-2.5 bg-slate-900 text-slate-400 border border-slate-800 rounded-xl text-xs font-semibold hover:text-white hover:bg-slate-800 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                Clear Clicks
              </button>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
