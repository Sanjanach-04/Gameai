"use client";

import React, { useState, useEffect, useRef } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { 
  RotateCw, 
  Camera, 
  Volume2, 
  VolumeX, 
  Power, 
  Cpu,
  MonitorPlay,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Smartphone,
  AlertCircle,
  Video,
  Square,
  Play,
  Download,
  Trash2,
  Film,
  X,
  Loader2,
  Clock,
  Sparkles,
  Trophy,
  Coins,
  Compass,
  Zap,
  Calendar,
  Flag,
  Target,
  Eye,
  Grid,
  Bot
} from "lucide-react";

interface Emulator {
  name: string;
  device_id: string | null;
  android_version: string;
  status: string;
  is_mock: boolean;
}

interface Recording {
  id: string;
  avd_name: string;
  device_id: string;
  filename: string;
  duration_seconds: number;
  created_at: string;
}

interface OCRData {
  level: string;
  coins: string;
  hints: string;
  score: string;
  best_score: string;
  reward_text: string;
  daily_reward: string;
  daily_challenge: string;
  milestone_reward: string;
}

interface CVDetection {
  label: string;
  box: [number, number, number, number]; // [x, y, w, h]
  confidence: number;
}

interface BoardCell {
  row: number;
  col: number;
  value: number | null;
  is_empty: boolean;
  box: [number, number, number, number];
}

interface BoardData {
  box: [number, number, number, number];
  rows: number;
  columns: number;
  cells: BoardCell[][];
}

interface GameState {
  state: string;
  confidence: number;
  triggers: string[];
}

export default function EmulatorPage() {
  const [emulators, setEmulators] = useState<Emulator[]>([]);
  const [selectedEmu, setSelectedEmu] = useState<Emulator | null>(null);
  const [loading, setLoading] = useState(true);
  
  // Streaming configurations
  const [timestamp, setTimestamp] = useState<number>(Date.now());
  const [isStreaming, setIsStreaming] = useState(false);
  const refreshTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Zoom configurations
  const [zoomScale, setZoomScale] = useState<number>(0.9);

  // Fullscreen elements
  const screenWrapperRef = useRef<HTMLDivElement>(null);

  // Screen Recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [recordLoading, setRecordLoading] = useState(false);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  
  // OCR states
  const [ocrData, setOcrData] = useState<OCRData | null>(null);
  const [ocrPolling, setOcrPolling] = useState(false);

  // Computer Vision states
  const [cvEnabled, setCvEnabled] = useState(false);
  const [detections, setDetections] = useState<CVDetection[]>([]);
  const [cvPolling, setCvPolling] = useState(false);

  // Puzzle Board states
  const [boardData, setBoardData] = useState<BoardData | null>(null);
  const [boardPolling, setBoardPolling] = useState(false);

  // Game State classification states
  const [gameState, setGameState] = useState<GameState | null>(null);
  
  // Replay Modal states
  const [selectedVideo, setSelectedVideo] = useState<Recording | null>(null);

  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);

  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

  // Fetch emulators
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

  // Fetch saved recordings list
  const fetchRecordings = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/emulator/recordings`);
      if (res.ok) {
        const data = await res.json();
        setRecordings(data);
      }
    } catch (e) {
      console.error("Error fetching recordings list:", e);
    }
  };

  useEffect(() => {
    fetchEmulators();
    fetchRecordings();
    const interval = setInterval(fetchEmulators, 5000);
    return () => {
      clearInterval(interval);
      if (refreshTimeoutRef.current) clearTimeout(refreshTimeoutRef.current);
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    };
  }, []);

  // Control refresh loop whenever selected emulator changes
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
      if (isRecording) {
        stopRecordingTimer();
        setIsRecording(false);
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

  // Live OCR Polling loop
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    
    if (selectedEmu && selectedEmu.status === "online") {
      const fetchOCR = async () => {
        setOcrPolling(true);
        const targetId = selectedEmu.device_id || selectedEmu.name;
        try {
          const res = await fetch(`${API_BASE}/api/emulator/ocr/${targetId}?is_mock=${selectedEmu.is_mock}`);
          if (res.ok) {
            const data = await res.json();
            setOcrData(data.data);
          }
        } catch (e) {
          console.error("Error querying live OCR hud data:", e);
        } finally {
          setOcrPolling(false);
        }
      };

      fetchOCR();
      interval = setInterval(fetchOCR, 2500);
    } else {
      setOcrData(null);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [selectedEmu?.name, selectedEmu?.status]);

  // Live CV Polling loop
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    
    if (cvEnabled && selectedEmu && selectedEmu.status === "online") {
      const fetchCV = async () => {
        setCvPolling(true);
        const targetId = selectedEmu.device_id || selectedEmu.name;
        try {
          const res = await fetch(`${API_BASE}/api/emulator/cv/${targetId}?is_mock=${selectedEmu.is_mock}`);
          if (res.ok) {
            const data = await res.json();
            setDetections(data.detections);
          }
        } catch (e) {
          console.error("Error querying computer vision details:", e);
        } finally {
          setCvPolling(false);
        }
      };

      fetchCV();
      interval = setInterval(fetchCV, 2000);
    } else {
      setDetections([]);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [cvEnabled, selectedEmu?.name, selectedEmu?.status]);

  // Live Puzzle Board Polling loop
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    
    if (selectedEmu && selectedEmu.status === "online") {
      const fetchBoard = async () => {
        setBoardPolling(true);
        const targetId = selectedEmu.device_id || selectedEmu.name;
        try {
          const res = await fetch(`${API_BASE}/api/emulator/board/${targetId}?is_mock=${selectedEmu.is_mock}`);
          if (res.ok) {
            const data = await res.json();
            setBoardData(data.board);
          }
        } catch (e) {
          console.error("Error querying puzzle grid status:", e);
        } finally {
          setBoardPolling(false);
        }
      };

      fetchBoard();
      interval = setInterval(fetchBoard, 2500);
    } else {
      setBoardData(null);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [selectedEmu?.name, selectedEmu?.status]);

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
          console.error("Error querying game state classifier details:", e);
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

  // Fullscreen trigger
  const handleFullscreen = () => {
    if (screenWrapperRef.current) {
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        screenWrapperRef.current.requestFullscreen().catch((err) => {
          console.error("Error enabling fullscreen mode:", err);
        });
      }
    }
  };

  // Capture screenshot (Direct file download from API)
  const handleCaptureScreenshot = async () => {
    if (!selectedEmu) return;
    
    const deviceId = selectedEmu.device_id || selectedEmu.name;
    const isMock = selectedEmu.is_mock;
    const ext = isMock ? "svg" : "png";
    const srcUrl = `${API_BASE}/api/emulator/screen/${deviceId}?is_mock=${isMock}&t=${timestamp}`;

    try {
      const res = await fetch(srcUrl);
      if (res.ok) {
        const blob = await res.blob();
        const blobUrl = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = `gameqa_screencap_${deviceId}_${Date.now()}.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(blobUrl);
      } else {
        alert("Failed to capture screenshot from emulator screen.");
      }
    } catch (e) {
      alert("Error downloading screenshot payload.");
    }
  };

  // Start Screen Recording
  const handleStartRecording = async () => {
    if (!selectedEmu) return;
    setRecordLoading(true);

    const deviceId = selectedEmu.device_id || selectedEmu.name;

    try {
      const res = await fetch(`${API_BASE}/api/emulator/record/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          avd_name: selectedEmu.name,
          device_id: deviceId,
          is_mock: selectedEmu.is_mock
        })
      });

      const data = await res.json();
      if (res.ok && data.status === "success") {
        setIsRecording(true);
        setRecordingTime(0);
        startRecordingTimer();
      } else {
        alert(data.message || "Failed to start screen recording.");
      }
    } catch (e) {
      alert("Error connecting to recording API.");
    } finally {
      setRecordLoading(false);
    }
  };

  // Stop Screen Recording
  const handleStopRecording = async () => {
    if (!selectedEmu) return;
    setRecordLoading(true);
    stopRecordingTimer();

    const deviceId = selectedEmu.device_id || selectedEmu.name;

    try {
      const res = await fetch(`${API_BASE}/api/emulator/record/stop`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: deviceId })
      });

      const data = await res.json();
      if (res.ok && data.status === "success") {
        setIsRecording(false);
        fetchRecordings();
        setSelectedVideo(data.recording);
      } else {
        alert(data.error || "Failed to stop screen recording.");
        setIsRecording(false);
      }
    } catch (e) {
      alert("Error pulling recording payload from device.");
      setIsRecording(false);
    } finally {
      setRecordLoading(false);
    }
  };

  const startRecordingTimer = () => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    recordingTimerRef.current = setInterval(() => {
      setRecordingTime((prev) => {
        if (prev >= 180) {
          handleStopRecording();
          return 180;
        }
        return prev + 1;
      });
    }, 1000);
  };

  const stopRecordingTimer = () => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  };

  // Download Recording Video File
  const handleDownloadVideo = (rec: Recording) => {
    const downloadUrl = `${API_BASE}/api/emulator/recordings/${rec.filename}`;
    const a = document.createElement("a");
    a.href = downloadUrl;
    a.download = rec.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // Delete Stored Recording
  const handleDeleteVideo = async (recId: string) => {
    if (!confirm("Are you sure you want to delete this recording file?")) return;
    try {
      const res = await fetch(`${API_BASE}/api/emulator/recordings/${recId}`, {
        method: "DELETE"
      });
      if (res.ok) {
        fetchRecordings();
        if (selectedVideo?.id === recId) {
          setSelectedVideo(null);
        }
      }
    } catch (e) {
      console.error("Error deleting video file:", e);
    }
  };

  // Format Duration helper
  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  // Stream source link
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
            <h2 className="text-xl font-bold text-slate-100">Live Virtual Workspace</h2>
            <p className="text-slate-400 text-sm mt-1">Select an active connected emulator to stream framebuffers and inspect UI diagnostics.</p>
          </div>
          
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <span className="text-xs text-slate-400 font-semibold flex-shrink-0 flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-cyan-400" />
              Active Target:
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

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8 items-start">
          {/* Virtual Device Display viewport */}
          <div className="lg:col-span-3 bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl flex flex-col items-center justify-center min-h-[700px] relative overflow-hidden">
            {/* Screen Zoom wrapper */}
            <div 
              ref={screenWrapperRef}
              className="relative flex flex-col items-center justify-center p-4 transition-transform duration-200 origin-center select-none"
              style={{ transform: `scale(${zoomScale})` }}
            >
              {selectedEmu ? (
                /* Virtual Android Frame */
                <div className="relative border-8 border-slate-800 rounded-[38px] bg-black w-[320px] h-[640px] shadow-2xl flex flex-col justify-between overflow-hidden">
                  {/* Camera notch cutout */}
                  <div className="absolute top-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-slate-900 border border-slate-800 z-10"></div>
                  
                  {/* Continuous Screen Stream frame */}
                  <div className="flex-1 bg-black relative flex items-center justify-center overflow-hidden">
                    <img 
                      src={getStreamUrl()} 
                      alt="Emulator Screen Stream"
                      onLoad={handleImageLoad}
                      className="w-full h-full object-fill pointer-events-none"
                    />

                    {/* CV Analysis Bounding Boxes Overlay */}
                    {cvEnabled && detections.map((det, idx) => {
                      const [x, y, w, h] = det.box;
                      const leftPct = (x / 360) * 100;
                      const topPct = (y / 640) * 100;
                      const widthPct = (w / 360) * 100;
                      const heightPct = (h / 640) * 100;

                      return (
                        <div
                          key={idx}
                          className="absolute border border-cyan-500/80 bg-cyan-500/10 rounded pointer-events-auto group z-20 transition-all hover:bg-cyan-500/25 hover:border-cyan-400 hover:scale-[1.01] shadow-[0_0_8px_rgba(6,182,212,0.4)]"
                          style={{
                            left: `${leftPct}%`,
                            top: `${topPct}%`,
                            width: `${widthPct}%`,
                            height: `${heightPct}%`,
                          }}
                          title={`${det.label} (Conf: ${Math.round(det.confidence * 100)}%)`}
                        >
                          <span className="absolute bottom-full left-0 mb-1 px-1.5 py-0.5 rounded bg-[#090d16] border border-cyan-500/50 text-[7px] font-bold text-cyan-400 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity z-30 shadow-md">
                            {det.label} ({Math.round(det.confidence * 100)}%)
                          </span>
                        </div>
                      );
                    })}

                    {/* Board Inspection Outline Overlay */}
                    {cvEnabled && boardData && (
                      <div
                        className="absolute border-2 border-dashed border-purple-500/70 bg-purple-500/5 rounded pointer-events-none z-15"
                        style={{
                          left: `${(boardData.box[0] / 360) * 100}%`,
                          top: `${(boardData.box[1] / 640) * 100}%`,
                          width: `${(boardData.box[2] / 360) * 100}%`,
                          height: `${(boardData.box[3] / 640) * 100}%`,
                        }}
                      >
                        <div className="absolute top-1 left-2 text-[7px] font-bold text-purple-400 bg-[#090d16] px-1 rounded border border-purple-500/30">
                          Puzzle Grid Board
                        </div>
                      </div>
                    )}
                    
                    {/* Active Recording indicator overlay */}
                    {isRecording && (
                      <div className="absolute top-6 left-6 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/75 border border-rose-500/30 text-[10px] font-bold text-rose-400 backdrop-blur-sm tracking-wider animate-pulse z-10">
                        <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                        REC {formatDuration(recordingTime)}
                      </div>
                    )}
                  </div>
                  
                  {/* Virtual Navigation Indicators bar */}
                  <div className="h-10 bg-black border-t border-slate-900/60 flex items-center justify-around px-12">
                    <div className="w-4 h-4 border border-slate-600 rounded rotate-45 opacity-55"></div>
                    <div className="w-4.5 h-4.5 border-2 border-slate-600 rounded-full opacity-55"></div>
                    <div className="w-4 h-4 border-2 border-slate-600 rounded opacity-55"></div>
                  </div>
                </div>
              ) : (
                /* Offline Device Viewport placeholder */
                <div className="flex flex-col items-center justify-center text-center p-8 max-w-sm space-y-4 py-24">
                  <div className="w-16 h-16 rounded-full bg-rose-950/20 border border-rose-500/20 flex items-center justify-center text-rose-400">
                    <AlertCircle className="w-8 h-8" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-200 text-sm">Sandbox Device Offline</h3>
                    <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                      There are currently no active virtual testing containers online. Go to the dashboard to power on sandbox profiles.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Quick Stream Overlays & Diagnostics Controls */}
          <div className="space-y-6">
            {/* Display toolbar widget controls */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4">
              <h3 className="font-bold text-sm text-slate-200 border-b border-slate-850 pb-3">Stream Console</h3>
              
              <div className="space-y-3">
                {/* Zoom adjustments */}
                <div className="space-y-2 text-xs">
                  <span className="font-semibold text-slate-400 block">Viewport Zoom: {Math.round(zoomScale * 100)}%</span>
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={() => setZoomScale(prev => Math.max(0.5, prev - 0.1))}
                      className="p-2 bg-slate-900 border border-slate-800 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <input 
                      type="range" 
                      min="0.5" 
                      max="1.5" 
                      step="0.1"
                      value={zoomScale}
                      onChange={(e) => setZoomScale(parseFloat(e.target.value))}
                      className="flex-1 accent-cyan-500 cursor-pointer h-1 bg-slate-950 rounded-lg appearance-none"
                    />
                    <button 
                      onClick={() => setZoomScale(prev => Math.min(1.5, prev + 0.1))}
                      className="p-2 bg-slate-900 border border-slate-800 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                
                {/* Standard ADB captures */}
                <div className="grid grid-cols-2 gap-3 text-xs pt-2">
                  <button 
                    onClick={handleFullscreen}
                    disabled={!selectedEmu}
                    className="p-3 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl flex flex-col items-center gap-1.5 transition-colors cursor-pointer text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Maximize2 className="w-4 h-4 text-cyan-400" />
                    <span>Fullscreen</span>
                  </button>
                  <button 
                    onClick={handleCaptureScreenshot}
                    disabled={!selectedEmu}
                    className="p-3 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl flex flex-col items-center gap-1.5 transition-colors cursor-pointer text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Camera className="w-4 h-4 text-cyan-400" />
                    <span>Capture Screen</span>
                  </button>
                </div>

                {/* CV Overlay Inspect button */}
                <div className="pt-2 border-t border-slate-850">
                  <button
                    onClick={() => setCvEnabled(!cvEnabled)}
                    disabled={!selectedEmu}
                    className={`w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                      cvEnabled 
                        ? "bg-cyan-500/20 hover:bg-cyan-500/25 border border-cyan-500 text-cyan-300 shadow-[0_0_8px_rgba(6,182,212,0.2)]" 
                        : "bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400"
                    }`}
                  >
                    {cvPolling || boardPolling ? (
                      <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                    {cvEnabled ? "CV Detection Overlay On" : "CV Bounding Boxes Off"}
                  </button>
                </div>

                {/* ADB Video Screen Record buttons */}
                <div className="pt-1.5">
                  {!isRecording ? (
                    <button
                      onClick={handleStartRecording}
                      disabled={!selectedEmu || recordLoading}
                      className="w-full py-2.5 bg-rose-600/10 hover:bg-rose-600/20 border border-rose-500/20 rounded-xl text-xs font-semibold text-rose-400 flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {recordLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
                      ) : (
                        <Video className="w-4 h-4 text-rose-400" />
                      )}
                      {recordLoading ? "Initializing..." : "Record Screen"}
                    </button>
                  ) : (
                    <button
                      onClick={handleStopRecording}
                      disabled={recordLoading}
                      className="w-full py-2.5 bg-rose-950/20 hover:bg-rose-900/30 border border-rose-500/50 rounded-xl text-xs font-bold text-rose-400 flex items-center justify-center gap-2 cursor-pointer transition-all animate-pulse"
                    >
                      {recordLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Square className="w-4 h-4 text-rose-400" />
                      )}
                      {recordLoading ? "Finalizing MP4..." : "Stop & Save Capture"}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Puzzle Board Grid Matrix Inspector HUD */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-850 pb-2.5">
                <h4 className="font-bold text-xs text-slate-400 uppercase tracking-wider flex items-center gap-2">
                  <Grid className="w-4 h-4 text-purple-400" />
                  Puzzle Grid Inspector
                </h4>
                {selectedEmu && boardData && (
                  <span className="flex h-2 w-2 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-purple-500" title="Board Polling Active"></span>
                  </span>
                )}
              </div>

              {boardData ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-9 gap-1 border border-slate-800 p-2 rounded-xl bg-[#080B11]/50 max-w-[250px] mx-auto overflow-hidden">
                    {boardData.cells.map((row, rIdx) => 
                      row.map((cell, cIdx) => (
                        <div
                          key={`${rIdx}-${cIdx}`}
                          className={`aspect-square w-full rounded flex items-center justify-center text-[10px] font-bold border transition-all cursor-help select-none ${
                            cell.is_empty 
                              ? "bg-slate-950/40 border-slate-900 text-slate-700 hover:bg-slate-900" 
                              : "bg-purple-950/20 border-purple-900/40 text-purple-400 hover:bg-purple-950/40"
                          }`}
                          title={`Cell: [Row ${cell.row + 1}, Col ${cell.col + 1}] Value: ${cell.value || "Empty"}`}
                        >
                          {cell.value || "·"}
                        </div>
                      ))
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono text-center">
                    Grid Size: {boardData.rows}x{boardData.columns} cells detected
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-slate-600 italic">
                  {selectedEmu ? "Scanning board grid..." : "Grid offline. Connect emulator to scan."}
                </div>
              )}
            </div>

            {/* Live Game Diagnostics OCR HUD */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-850 pb-2.5">
                <h4 className="font-bold text-xs text-slate-400 uppercase tracking-wider flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-400" />
                  Live HUD Readout (OCR)
                </h4>
                {selectedEmu && (
                  <span className="flex h-2 w-2 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" title="Live Polling Active"></span>
                  </span>
                )}
              </div>

              {/* Game State Indicator Badge */}
              {gameState && (
                <div className="p-3 bg-[#080B11]/50 border border-slate-850 rounded-xl flex items-center justify-between">
                  <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5 text-cyan-400" />
                    Game State
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border tracking-wider ${
                    gameState.state === "Victory" ? "bg-emerald-950/40 text-emerald-400 border-emerald-900/50" :
                    gameState.state === "Failure" ? "bg-rose-950/40 text-rose-400 border-rose-900/50" :
                    gameState.state === "Ads" ? "bg-yellow-950/40 text-yellow-400 border-yellow-900/50" :
                    gameState.state === "Gameplay" ? "bg-cyan-950/40 text-cyan-400 border-cyan-900/50 animate-pulse" :
                    "bg-slate-900 border-slate-800 text-slate-300"
                  }`}>
                    {gameState.state} ({Math.round(gameState.confidence * 100)}%)
                  </span>
                </div>
              )}
              
              {ocrData ? (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  {/* Level info */}
                  <div className="p-3 bg-[#080B11]/50 border border-slate-855 rounded-xl space-y-1">
                    <span className="text-[10px] text-slate-500 font-semibold flex items-center gap-1">
                      <Target className="w-3.5 h-3.5 text-cyan-400" />
                      Level
                    </span>
                    <span className="text-sm font-bold text-slate-100">{ocrData.level}</span>
                  </div>

                  {/* Score */}
                  <div className="p-3 bg-[#080B11]/50 border border-slate-855 rounded-xl space-y-1">
                    <span className="text-[10px] text-slate-500 font-semibold flex items-center gap-1">
                      <Zap className="w-3.5 h-3.5 text-yellow-400" />
                      Score
                    </span>
                    <span className="text-sm font-bold text-slate-100">{ocrData.score}</span>
                  </div>

                  {/* Coins */}
                  <div className="p-3 bg-[#080B11]/50 border border-slate-855 rounded-xl space-y-1">
                    <span className="text-[10px] text-slate-500 font-semibold flex items-center gap-1">
                      <Coins className="w-3.5 h-3.5 text-amber-500" />
                      Coins
                    </span>
                    <span className="text-sm font-bold text-slate-100">{ocrData.coins}</span>
                  </div>

                  {/* Hints */}
                  <div className="p-3 bg-[#080B11]/50 border border-slate-855 rounded-xl space-y-1">
                    <span className="text-[10px] text-slate-500 font-semibold flex items-center gap-1">
                      <Compass className="w-3.5 h-3.5 text-emerald-400" />
                      Hints
                    </span>
                    <span className="text-sm font-bold text-slate-100">{ocrData.hints}</span>
                  </div>

                  {/* Best Score (Spans 2 columns) */}
                  <div className="col-span-2 p-3 bg-[#080B11]/50 border border-slate-855 rounded-xl flex items-center justify-between">
                    <span className="text-[10px] text-slate-500 font-semibold flex items-center gap-1">
                      <Trophy className="w-3.5 h-3.5 text-yellow-500" />
                      Best Score
                    </span>
                    <span className="text-xs font-bold text-yellow-400">{ocrData.best_score}</span>
                  </div>

                  {/* Reward Text */}
                  <div className="col-span-2 p-2.5 bg-cyan-950/10 border border-cyan-900/20 rounded-xl flex justify-between items-center text-[10px]">
                    <span className="text-slate-400">Reward Text:</span>
                    <span className="font-semibold text-cyan-400 truncate max-w-[170px]">{ocrData.reward_text}</span>
                  </div>

                  {/* Daily Reward */}
                  <div className="col-span-2 p-2.5 bg-slate-900/40 border border-slate-855 rounded-xl flex justify-between items-center text-[10px]">
                    <span className="text-slate-400 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-cyan-500" /> Daily Reward:
                    </span>
                    <span className="font-semibold text-slate-200">{ocrData.daily_reward}</span>
                  </div>

                  {/* Daily Challenge */}
                  <div className="col-span-2 p-2.5 bg-slate-900/40 border border-slate-855 rounded-xl flex justify-between items-center text-[10px]">
                    <span className="text-slate-400 flex items-center gap-1">
                      <Flag className="w-3 h-3 text-cyan-500" /> Challenge:
                    </span>
                    <span className="font-semibold text-slate-200">{ocrData.daily_challenge}</span>
                  </div>

                  {/* Milestone Reward */}
                  <div className="col-span-2 p-2.5 bg-slate-900/40 border border-slate-855 rounded-xl flex justify-between items-center text-[10px]">
                    <span className="text-slate-400 flex items-center gap-1">
                      <Trophy className="w-3 h-3 text-cyan-500" /> Milestone:
                    </span>
                    <span className="font-semibold text-slate-200">{ocrData.milestone_reward}</span>
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-slate-600 italic">
                  {selectedEmu ? "Initializing scanner..." : "HUD offline. Connect emulator to scan."}
                </div>
              )}
            </div>

            {/* Saved Video Captures list */}
            <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-5 shadow-xl space-y-3.5">
              <h4 className="font-bold text-xs text-slate-400 uppercase tracking-wider flex items-center gap-2">
                <Film className="w-4 h-4 text-cyan-400" />
                Saved Video Captures
              </h4>
              
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {recordings.length === 0 ? (
                  <p className="text-xs text-slate-600 italic py-2">No screen recordings stored yet.</p>
                ) : (
                  recordings.map((rec) => (
                    <div key={rec.id} className="p-3 bg-[#080B11]/50 border border-slate-800 rounded-xl flex items-center justify-between gap-3 group hover:border-slate-700/60 transition-all">
                      <div className="overflow-hidden space-y-0.5">
                        <p className="text-xs font-semibold text-slate-300 truncate">{rec.avd_name}</p>
                        <span className="text-[10px] text-slate-500 font-mono flex items-center gap-1.5">
                          <Clock className="w-3 h-3 text-cyan-500" />
                          {formatDuration(rec.duration_seconds)}
                        </span>
                      </div>
                      
                      <div className="flex items-center gap-1.5 opacity-60 group-hover:opacity-100 transition-opacity">
                        <button 
                          onClick={() => setSelectedVideo(rec)}
                          className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white cursor-pointer"
                          title="Replay Video"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        <button 
                          onClick={() => handleDownloadVideo(rec)}
                          className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white cursor-pointer"
                          title="Download MP4"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button 
                          onClick={() => handleDeleteVideo(rec.id)}
                          className="p-1 hover:bg-rose-950/20 rounded text-slate-500 hover:text-rose-400 cursor-pointer"
                          title="Delete Recording"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* HTML5 Video Replay Modal Overlay */}
      {selectedVideo && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#0F131E] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col justify-between">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-800 bg-slate-900/30 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-200 text-sm">Video Capture Replay</h3>
                <p className="text-[10px] text-slate-500 mt-0.5">{selectedVideo.avd_name} ({formatDuration(selectedVideo.duration_seconds)})</p>
              </div>
              <button 
                onClick={() => setSelectedVideo(null)}
                className="p-1.5 rounded-lg border border-slate-800 hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            {/* Video Player */}
            <div className="aspect-[9/16] max-h-[60vh] bg-black flex items-center justify-center">
              <video 
                src={`${API_BASE}/api/emulator/recordings/${selectedVideo.filename}`} 
                controls 
                autoPlay 
                className="w-full h-full object-contain"
              />
            </div>
            
            {/* Modal Actions */}
            <div className="p-4 border-t border-slate-855 bg-slate-900/20 flex gap-3">
              <button
                onClick={() => handleDownloadVideo(selectedVideo)}
                className="flex-1 py-2.5 bg-gradient-to-r from-blue-600 to-cyan-500 hover:opacity-90 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer shadow-md"
              >
                <Download className="w-4 h-4" />
                Download MP4 Video
              </button>
              <button
                onClick={() => setSelectedVideo(null)}
                className="px-5 py-2.5 bg-slate-800 hover:bg-slate-750 text-slate-300 rounded-xl text-xs font-semibold cursor-pointer border border-transparent hover:border-slate-700/50"
              >
                Close Replay
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
