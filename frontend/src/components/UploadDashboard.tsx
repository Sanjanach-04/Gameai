"use client";

import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Upload, 
  Link2, 
  Play, 
  Trash2, 
  DownloadCloud, 
  RefreshCw, 
  AlertTriangle, 
  CheckCircle2, 
  Clock, 
  HelpCircle,
  FileCode,
  Globe,
  Code2,
  HardDrive,
  FolderSync,
  Smartphone,
  Check,
  Shield,
  Loader2
} from "lucide-react";

interface Game {
  id: number;
  title: string;
  game_type: string;
  package_name?: string;
  file_path?: string;
  play_store_url?: string;
  web_url?: string;
  version?: string;
  size_bytes?: number;
  status: string;
  error_message?: string;
  metadata_json?: {
    permissions?: string[];
    min_sdk?: string | number;
    target_sdk?: string | number;
  };
  created_at: string;
}

interface Emulator {
  name: string;
  device_id: string | null;
  android_version: string;
  status: string;
  is_mock: boolean;
}

export default function UploadDashboard() {
  const [games, setGames] = useState<Game[]>([]);
  const [activeTab, setActiveTab] = useState<"file" | "url">("file");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Emulators list for targeting installs
  const [emulators, setEmulators] = useState<Emulator[]>([]);
  const [selectedEmulator, setSelectedEmulator] = useState<Emulator | null>(null);
  
  // Track installation status per game_id
  // key: game_id -> status ("not_installed", "installing", "installed", "failed")
  const [installStatuses, setInstallStatuses] = useState<Record<number, string>>({});
  const [installErrors, setInstallErrors] = useState<Record<number, string>>({});

  // Track running status per game_id (in foreground or stopped)
  const [runningStatuses, setRunningStatuses] = useState<Record<number, boolean>>({});
  const [controlLoading, setControlLoading] = useState<Record<string, boolean>>({});

  // File Upload states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // URL Import states
  const [urlType, setUrlType] = useState<"apk" | "play_store" | "web">("apk");
  const [urlProvider, setUrlProvider] = useState<string>("direct");
  const [importUrl, setImportUrl] = useState("");
  const [customTitle, setCustomTitle] = useState("");

  const providers = [
    { id: "direct", name: "Direct APK URL", icon: Link2, placeholder: "https://example.com/downloads/game.apk", type: "apk" },
    { id: "gdrive", name: "Google Drive", icon: HardDrive, placeholder: "https://drive.google.com/file/d/FILE_ID/view?usp=sharing", type: "apk" },
    { id: "dropbox", name: "Dropbox", icon: FolderSync, placeholder: "https://www.dropbox.com/s/abcdef/game.apk?dl=0", type: "apk" },
    { id: "onedrive", name: "OneDrive", icon: FolderSync, placeholder: "https://1drv.ms/u/s!An_SharedLink", type: "apk" },
    { id: "github", name: "GitHub Release", icon: Code2, placeholder: "https://github.com/user/repo/releases/download/v1/game.apk", type: "apk" },
    { id: "play_store", name: "Play Store Link", icon: Play, placeholder: "https://play.google.com/store/apps/details?id=com.package", type: "play_store" },
    { id: "web_game", name: "Web Game Link", icon: Globe, placeholder: "https://html5.gamedistribution.com/game-id/", type: "web" }
  ];

  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

  // Fetch games list
  const fetchGames = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/games/`);
      if (res.ok) {
        const data = await res.json();
        setGames(data);
      }
    } catch (e) {
      console.error("Error fetching games list:", e);
    }
  };

  // Fetch active emulators
  const fetchEmulators = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/emulator/detect`);
      if (res.ok) {
        const data = await res.json();
        setEmulators(data);
        
        // Default select the first online emulator if none is selected yet
        const online = data.filter((e: Emulator) => e.status === "online");
        if (online.length > 0) {
          setSelectedEmulator((prev) => {
            // keep previous selection if it's still online
            const exists = online.find((o: Emulator) => o.name === prev?.name);
            return exists || online[0];
          });
        } else {
          setSelectedEmulator(null);
        }
      }
    } catch (e) {
      console.error("Error fetching emulators list:", e);
    }
  };

  // Fetch installation status for all ready APKs on selected emulator
  const queryInstallStatuses = async () => {
    if (!selectedEmulator) {
      setInstallStatuses({});
      return;
    }

    const deviceId = selectedEmulator.device_id || selectedEmulator.name;
    const isMock = selectedEmulator.is_mock;

    // Filter games that are of type 'apk' and are in completed state
    const readyApks = games.filter(g => g.game_type === "apk" && g.status === "completed");

    readyApks.forEach(async (game) => {
      // Don't overwrite active installing status with query results
      if (installStatuses[game.id] === "installing") return;

      try {
        const res = await fetch(
          `${API_BASE}/api/games/${game.id}/install-status?device_id=${deviceId}&is_mock=${isMock}`
        );
        if (res.ok) {
          const data = await res.json();
          setInstallStatuses(prev => ({
            ...prev,
            [game.id]: data.status // "installed" or "not_installed"
          }));
        }
      } catch (e) {
        console.error(`Error querying install status for game ${game.id}:`, e);
      }
    });
  };

  // Poll games list & emulators list
  useEffect(() => {
    fetchGames();
    fetchEmulators();
    const interval = setInterval(() => {
      const hasPending = games.some(g => g.status === "downloading" || g.status === "processing");
      if (hasPending || games.length === 0) {
        fetchGames();
      }
      fetchEmulators();
      queryInstallStatuses();
      queryRunningStatuses();
    }, 4000);
    return () => clearInterval(interval);
  }, [games.length, selectedEmulator?.name]);

  // Fetch running status for all installed APKs on selected emulator
  const queryRunningStatuses = async () => {
    if (!selectedEmulator) {
      setRunningStatuses({});
      return;
    }

    const deviceId = selectedEmulator.device_id || selectedEmulator.name;
    const isMock = selectedEmulator.is_mock;

    // Filter games that are of type 'apk', are completed, and are installed
    const installedApks = games.filter(
      g => g.game_type === "apk" && g.status === "completed" && installStatuses[g.id] === "installed"
    );

    installedApks.forEach(async (game) => {
      try {
        const res = await fetch(
          `${API_BASE}/api/games/${game.id}/run-status?device_id=${deviceId}&is_mock=${isMock}`
        );
        if (res.ok) {
          const data = await res.json();
          setRunningStatuses(prev => ({
            ...prev,
            [game.id]: data.running
          }));
        }
      } catch (e) {
        console.error(`Error querying running status for game ${game.id}:`, e);
      }
    });
  };

  // Trigger game launch
  const handleLaunchGame = async (game: Game) => {
    if (!selectedEmulator) return;
    const actKey = `launch_${game.id}`;
    setControlLoading(prev => ({ ...prev, [actKey]: true }));
    setErrorMsg("");

    const targetDevId = selectedEmulator.device_id || selectedEmulator.name;

    try {
      const res = await fetch(`${API_BASE}/api/games/${game.id}/launch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_id: targetDevId,
          is_mock: selectedEmulator.is_mock
        })
      });

      const data = await res.json();
      if (res.ok) {
        setRunningStatuses(prev => ({ ...prev, [game.id]: true }));
      } else {
        setErrorMsg(data.detail || "Failed to launch game.");
      }
    } catch (e) {
      setErrorMsg("Failed to connect to backend console launcher.");
    } finally {
      setControlLoading(prev => ({ ...prev, [actKey]: false }));
    }
  };

  // Trigger game close
  const handleCloseGame = async (game: Game) => {
    if (!selectedEmulator) return;
    const actKey = `close_${game.id}`;
    setControlLoading(prev => ({ ...prev, [actKey]: true }));
    setErrorMsg("");

    const targetDevId = selectedEmulator.device_id || selectedEmulator.name;

    try {
      const res = await fetch(`${API_BASE}/api/games/${game.id}/close`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_id: targetDevId,
          is_mock: selectedEmulator.is_mock
        })
      });

      const data = await res.json();
      if (res.ok) {
        setRunningStatuses(prev => ({ ...prev, [game.id]: false }));
      } else {
        setErrorMsg(data.detail || "Failed to close game.");
      }
    } catch (e) {
      setErrorMsg("Failed to connect to backend console close trigger.");
    } finally {
      setControlLoading(prev => ({ ...prev, [actKey]: false }));
    }
  };

  // Trigger game restart
  const handleRestartGame = async (game: Game) => {
    if (!selectedEmulator) return;
    const actKey = `restart_${game.id}`;
    setControlLoading(prev => ({ ...prev, [actKey]: true }));
    setErrorMsg("");

    const targetDevId = selectedEmulator.device_id || selectedEmulator.name;

    try {
      const res = await fetch(`${API_BASE}/api/games/${game.id}/restart`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_id: targetDevId,
          is_mock: selectedEmulator.is_mock
        })
      });

      const data = await res.json();
      if (res.ok) {
        setRunningStatuses(prev => ({ ...prev, [game.id]: true }));
      } else {
        setErrorMsg(data.detail || "Failed to restart game.");
      }
    } catch (e) {
      setErrorMsg("Failed to connect to backend console restart trigger.");
    } finally {
      setControlLoading(prev => ({ ...prev, [actKey]: false }));
    }
  };

  // Query install & run status whenever selected emulator or games list updates
  useEffect(() => {
    queryInstallStatuses();
    queryRunningStatuses();
  }, [selectedEmulator?.name, selectedEmulator?.status, games, JSON.stringify(installStatuses)]);

  // Auto-install uploaded APKs
  // If a game just transitions to 'completed', and we have an online emulator, trigger auto-install!
  const prevGamesRef = useRef<Game[]>([]);
  useEffect(() => {
    if (selectedEmulator && emulators.some(e => e.status === "online" && e.name === selectedEmulator.name)) {
      const newlyCompleted = games.filter(g => {
        const wasNotCompleted = !prevGamesRef.current.some(prevG => prevG.id === g.id && prevG.status === "completed");
        return g.game_type === "apk" && g.status === "completed" && wasNotCompleted;
      });

      newlyCompleted.forEach(g => {
        console.log(`Auto-deploying newly uploaded game: ${g.title}`);
        triggerInstall(g, selectedEmulator);
      });
    }
    prevGamesRef.current = games;
  }, [games, selectedEmulator]);

  // Drag and Drop
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg("");
    setSuccessMsg("");
    if (e.target.files && e.target.files[0]) {
      validateAndSetFile(e.target.files[0]);
    }
  };

  const validateAndSetFile = (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext !== "apk" && ext !== "xapk") {
      setErrorMsg("Invalid file type. Only .apk or .xapk packages are supported.");
      setSelectedFile(null);
      return;
    }
    if (file.size > 500 * 1024 * 1024) {
      setErrorMsg("File size exceeds limit of 500MB.");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  // Upload file handler
  const uploadBinaryFile = () => {
    if (!selectedFile) return;

    setErrorMsg("");
    setSuccessMsg("");
    setIsUploading(true);
    setUploadProgress(0);

    const formData = new FormData();
    formData.append("file", selectedFile);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/api/games/upload`, true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        setUploadProgress(percent);
      }
    };

    xhr.onload = () => {
      setIsUploading(false);
      if (xhr.status === 200) {
        setSuccessMsg(`"${selectedFile.name}" successfully uploaded and registered.`);
        setSelectedFile(null);
        fetchGames();
      } else {
        try {
          const err = JSON.parse(xhr.responseText);
          setErrorMsg(err.detail || "Failed to process game package on server.");
        } catch {
          setErrorMsg("Failed to upload file. Server returned an error.");
        }
      }
    };

    xhr.onerror = () => {
      setIsUploading(false);
      setErrorMsg("Network error occurred during upload.");
    };

    xhr.send(formData);
  };

  // URL Import handler
  const handleUrlImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importUrl) {
      setErrorMsg("Please enter a valid URL.");
      return;
    }

    if (urlType === "play_store" && !importUrl.includes("play.google.com")) {
      setErrorMsg("Please enter a valid Google Play Store URL.");
      return;
    }

    setErrorMsg("");
    setSuccessMsg("");
    setLoading(true);

    const formData = new URLSearchParams();
    formData.append("url", importUrl);
    formData.append("game_type", urlType);
    if (customTitle) formData.append("title", customTitle);

    try {
      const res = await fetch(`${API_BASE}/api/games/import-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: formData.toString()
      });

      const data = await res.json();
      if (res.ok) {
        setSuccessMsg(
          urlType === "apk" 
            ? "Game import initiated in background. Fetching package..."
            : `Game details imported successfully.`
        );
        setImportUrl("");
        setCustomTitle("");
        fetchGames();
      } else {
        setErrorMsg(data.detail || "Failed to process URL import.");
      }
    } catch (e) {
      setErrorMsg("Error communicating with server.");
    } finally {
      setLoading(false);
    }
  };

  // Delete Game Handler
  const handleDeleteGame = async (gameId: number) => {
    if (!confirm("Are you sure you want to delete this game? This will also remove the APK binary from storage.")) {
      return;
    }
    
    try {
      const res = await fetch(`${API_BASE}/api/games/${gameId}`, {
        method: "DELETE"
      });
      if (res.ok) {
        fetchGames();
      } else {
        alert("Failed to delete game record.");
      }
    } catch (e) {
      console.error("Error deleting game:", e);
    }
  };

  // Trigger installation onto target device
  const triggerInstall = async (game: Game, emu: Emulator) => {
    const gameId = game.id;
    setInstallStatuses(prev => ({ ...prev, [gameId]: "installing" }));
    setInstallErrors(prev => {
      const copy = { ...prev };
      delete copy[gameId];
      return copy;
    });

    const targetDevId = emu.device_id || emu.name;

    try {
      const res = await fetch(`${API_BASE}/api/games/${gameId}/install`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_id: targetDevId,
          is_mock: emu.is_mock
        })
      });

      const data = await res.json();
      if (res.ok) {
        setInstallStatuses(prev => ({ ...prev, [gameId]: "installed" }));
      } else {
        setInstallStatuses(prev => ({ ...prev, [gameId]: "failed" }));
        setInstallErrors(prev => ({ ...prev, [gameId]: data.detail || "Installation failed." }));
      }
    } catch (e) {
      setInstallStatuses(prev => ({ ...prev, [gameId]: "failed" }));
      setInstallErrors(prev => ({ ...prev, [gameId]: "Failed to contact deployment backend." }));
    }
  };

  // Format size helper
  const formatBytes = (bytes?: number) => {
    if (!bytes) return "N/A";
    const k = 1024;
    const dm = 2;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  };

  const formatDateTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  };

  const renderStatusBadge = (status: string, error?: string) => {
    switch (status) {
      case "completed":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Ready
          </span>
        );
      case "downloading":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20 animate-pulse">
            <DownloadCloud className="w-3.5 h-3.5 animate-bounce" />
            Downloading
          </span>
        );
      case "processing":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 animate-pulse">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            Analyzing
          </span>
        );
      case "failed":
        return (
          <span 
            title={error || "Unknown Error"} 
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20 cursor-help"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Failed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-500/10 text-slate-400 border border-slate-500/20">
            <Clock className="w-3.5 h-3.5" />
            Queued
          </span>
        );
    }
  };

  const renderInstallStatusBadge = (gameId: number) => {
    const status = installStatuses[gameId] || "not_installed";
    const error = installErrors[gameId];

    switch (status) {
      case "installed":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950/40 text-emerald-400 border border-emerald-900/30">
            <Check className="w-3 h-3" />
            Installed
          </span>
        );
      case "installing":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-950/40 text-blue-400 border border-blue-900/30 animate-pulse">
            <Loader2 className="w-3 h-3 animate-spin" />
            Deploying
          </span>
        );
      case "failed":
        return (
          <span 
            title={error || "Installation Failed"} 
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-950/40 text-rose-400 border border-rose-900/30 cursor-help"
          >
            <AlertTriangle className="w-3 h-3" />
            Failed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-900 text-slate-500 border border-slate-800">
            Not Deployed
          </span>
        );
    }
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Top Banner Alert Feedback */}
      <AnimatePresence>
        {errorMsg && (
          <motion.div 
            initial={{ opacity: 0, y: -15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm flex items-center gap-2.5"
          >
            <AlertTriangle className="w-5 h-5 flex-shrink-0" />
            <span>{errorMsg}</span>
          </motion.div>
        )}
        {successMsg && (
          <motion.div 
            initial={{ opacity: 0, y: -15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
            <span>{successMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Upload Panels */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl overflow-hidden shadow-xl">
            <div className="flex border-b border-slate-800/80 bg-slate-900/30">
              <button
                onClick={() => { setActiveTab("file"); setErrorMsg(""); setSuccessMsg(""); }}
                className={`flex-1 py-4 text-sm font-semibold tracking-wide border-b-2 transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  activeTab === "file" 
                    ? "border-cyan-500 text-cyan-400 bg-cyan-950/5" 
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <Upload className="w-4 h-4" />
                Upload Game File
              </button>
              <button
                onClick={() => { setActiveTab("url"); setErrorMsg(""); setSuccessMsg(""); }}
                className={`flex-1 py-4 text-sm font-semibold tracking-wide border-b-2 transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  activeTab === "url" 
                    ? "border-cyan-500 text-cyan-400 bg-cyan-950/5" 
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <Link2 className="w-4 h-4" />
                Import using URL
              </button>
            </div>

            <div className="p-6">
              {activeTab === "file" ? (
                <div className="space-y-5">
                  <div
                    onDragOver={handleDragOver}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-xl p-8 flex flex-col items-center justify-center gap-4 cursor-pointer transition-all ${
                      selectedFile 
                        ? "border-cyan-500/60 bg-cyan-500/[0.02]" 
                        : "border-slate-800 hover:border-slate-700 bg-slate-900/10"
                    }`}
                  >
                    <input 
                      type="file" 
                      ref={fileInputRef} 
                      onChange={handleFileChange} 
                      accept=".apk,.xapk"
                      className="hidden" 
                    />
                    
                    <div className="w-12 h-12 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-400">
                      <Upload className="w-6 h-6 text-cyan-400" />
                    </div>

                    <div className="text-center">
                      <p className="font-semibold text-slate-200">
                        {selectedFile ? "File selected successfully" : "Drag & Drop game file here"}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        Supports APK or XAPK packages (Max 500MB)
                      </p>
                    </div>
                  </div>

                  {selectedFile && (
                    <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-cyan-950/30 border border-cyan-500/20 flex items-center justify-center flex-shrink-0 text-cyan-400">
                          <FileCode className="w-5 h-5" />
                        </div>
                        <div className="overflow-hidden">
                          <p className="text-sm font-semibold text-slate-200 truncate">{selectedFile.name}</p>
                          <p className="text-xs text-slate-500 mt-0.5">{formatBytes(selectedFile.size)}</p>
                        </div>
                      </div>
                      
                      <button 
                        onClick={() => setSelectedFile(null)} 
                        className="text-xs font-medium text-rose-400 hover:underline px-2.5 py-1.5 rounded-lg hover:bg-rose-500/10 transition-all cursor-pointer"
                        disabled={isUploading}
                      >
                        Remove
                      </button>
                    </div>
                  )}

                  {isUploading && (
                    <div className="space-y-2">
                      <div className="flex justify-between text-xs font-semibold text-slate-400">
                        <span>Uploading pack to sandbox...</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                        <div 
                          className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-150" 
                          style={{ width: `${uploadProgress}%` }}
                        ></div>
                      </div>
                    </div>
                  )}

                  <button
                    onClick={uploadBinaryFile}
                    disabled={!selectedFile || isUploading}
                    className={`w-full py-3 rounded-xl font-semibold tracking-wide text-sm transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg ${
                      selectedFile && !isUploading
                        ? "bg-gradient-to-r from-blue-600 to-cyan-500 hover:opacity-90 text-white shadow-cyan-950/20"
                        : "bg-slate-800 text-slate-500 cursor-not-allowed shadow-none"
                    }`}
                  >
                    <Upload className="w-4 h-4" />
                    Upload Package
                  </button>
                </div>
              ) : (
                <form onSubmit={handleUrlImport} className="space-y-5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {providers.map((p) => {
                      const isSelected = urlProvider === p.id;
                      const Icon = p.icon;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setUrlProvider(p.id);
                            setUrlType(p.type as any);
                            setImportUrl("");
                            setErrorMsg("");
                          }}
                          className={`p-2.5 border rounded-xl text-xs font-semibold flex flex-col items-center gap-1.5 transition-all text-center cursor-pointer ${
                            isSelected 
                              ? "border-cyan-500/40 bg-cyan-950/15 text-cyan-400" 
                              : "border-slate-800 bg-slate-900/10 text-slate-400 hover:text-slate-200 hover:bg-slate-800/30"
                          }`}
                        >
                          <Icon className={`w-4 h-4 ${isSelected ? "text-cyan-400 animate-pulse" : "text-slate-400"}`} />
                          <span className="truncate max-w-full">{p.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-400 mb-1.5">Game Title (Optional)</label>
                      <input 
                        type="text" 
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        placeholder="e.g. Candy Crush Saga"
                        className="w-full bg-[#080B11] border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-cyan-500/60"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-400 mb-1.5">Paste Import URL</label>
                      <input 
                        type="url" 
                        required
                        value={importUrl}
                        onChange={(e) => setImportUrl(e.target.value)}
                        placeholder={providers.find(p => p.id === urlProvider)?.placeholder}
                        className="w-full bg-[#080B11] border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-cyan-500/60 font-mono"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || !importUrl}
                    className={`w-full py-3 rounded-xl font-semibold tracking-wide text-sm transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg ${
                      importUrl && !loading
                        ? "bg-gradient-to-r from-blue-600 to-cyan-500 hover:opacity-90 text-white shadow-cyan-950/20"
                        : "bg-slate-800 text-slate-500 cursor-not-allowed shadow-none"
                    }`}
                  >
                    <DownloadCloud className="w-4 h-4" />
                    {loading ? "Registering Link..." : "Import Game"}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Upload Guidance */}
        <div className="space-y-6">
          <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-5">
            <h3 className="font-bold text-base text-slate-200 flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-cyan-400" />
              Upload Guidance
            </h3>
            
            <div className="space-y-4 text-sm text-slate-400">
              <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-xl">
                <p className="font-semibold text-xs text-slate-300">Supported Packages</p>
                <p className="text-xs mt-1">Direct APK or XAPK zipped bundle packages. Non-packaged files will be rejected.</p>
              </div>
              
              <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-xl">
                <p className="font-semibold text-xs text-slate-300">Auto-Installation</p>
                <p className="text-xs mt-1">Newly completed APK uploads will automatically install onto the currently selected online emulator device.</p>
              </div>

              <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-xl">
                <p className="font-semibold text-xs text-slate-300">Manual Deployment</p>
                <p className="text-xs mt-1">Select an active sandbox device below to query install states and push packages.</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Target Device Selector and Game Library Card Table */}
      <div className="bg-[#0F131E] border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-bold text-base text-slate-200">Registered Game Libraries</h3>
            <p className="text-xs text-slate-500">Deploy, inspect and delete testing packages in active sandboxes.</p>
          </div>
          
          <div className="flex items-center gap-3">
            {/* Target Emulator Dropdown Selector */}
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400 font-semibold flex items-center gap-1">
                <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                Target device:
              </span>
              <select
                value={selectedEmulator?.name || ""}
                onChange={(e) => {
                  const emu = emulators.find(o => o.name === e.target.value);
                  setSelectedEmulator(emu || null);
                }}
                className="bg-[#080B11] border border-slate-800 text-slate-200 px-3 py-1.5 rounded-lg focus:outline-none focus:border-cyan-500/50"
              >
                {emulators.filter(e => e.status === "online").length === 0 ? (
                  <option value="">No online emulators</option>
                ) : (
                  emulators.filter(e => e.status === "online").map(e => (
                    <option key={e.name} value={e.name}>{e.name} {e.is_mock ? "(Mock)" : ""}</option>
                  ))
                )}
              </select>
            </div>
            
            <button 
              onClick={() => { fetchGames(); fetchEmulators(); }}
              className="p-1.5 rounded-lg border border-slate-800 hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs font-semibold tracking-wider text-slate-400 uppercase bg-slate-900/10">
                <th className="py-4 px-6">App Details</th>
                <th className="py-4 px-6">Package Name</th>
                <th className="py-4 px-6">Version</th>
                <th className="py-4 px-6">Size</th>
                <th className="py-4 px-6">Permissions</th>
                <th className="py-4 px-6">Status</th>
                <th className="py-4 px-6 text-center">Installation</th>
                <th className="py-4 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-sm">
              {games.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-6 text-center text-slate-500 font-medium">
                    No games uploaded or registered yet. Upload an APK or paste a URL above.
                  </td>
                </tr>
              ) : (
                games.map((game) => {
                  const isApkType = game.game_type === "apk" && game.status === "completed";
                  const instStatus = installStatuses[game.id] || "not_installed";
                  
                  // Extract permissions list
                  const perms = game.metadata_json?.permissions || [];
                  const displayPerms = perms.map(p => p.split(".").pop()).join(", ");

                  return (
                    <tr key={game.id} className="hover:bg-slate-800/10 transition-colors">
                      {/* App Name */}
                      <td className="py-4 px-6 font-semibold text-slate-200">
                        {game.title}
                      </td>
                      {/* Package Name */}
                      <td className="py-4 px-6 font-mono text-xs text-slate-400">
                        {game.package_name || "—"}
                      </td>
                      {/* Version */}
                      <td className="py-4 px-6 text-xs text-slate-300">
                        {game.version || "—"}
                      </td>
                      {/* Size */}
                      <td className="py-4 px-6 text-xs text-slate-400">
                        {formatBytes(game.size_bytes)}
                      </td>
                      {/* Permissions */}
                      <td className="py-4 px-6 text-xs text-slate-400 max-w-[150px] truncate" title={displayPerms || "None"}>
                        {perms.length === 0 ? (
                          <span className="text-slate-600">—</span>
                        ) : (
                          <span className="flex items-center gap-1 text-slate-400">
                            <Shield className="w-3 h-3 text-cyan-500 flex-shrink-0" />
                            {perms.length} check{perms.length !== 1 && "s"}
                          </span>
                        )}
                      </td>
                      {/* Status */}
                      <td className="py-4 px-6 text-xs">
                        {renderStatusBadge(game.status, game.error_message)}
                      </td>
                      {/* Installation Status / Install Button */}
                      <td className="py-4 px-6 text-center">
                        {isApkType ? (
                          <div className="flex items-center justify-center gap-3">
                            {instStatus === "installed" ? (
                              <div className="flex items-center gap-2">
                                {runningStatuses[game.id] ? (
                                  <>
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950/40 text-emerald-400 border border-emerald-900/30 flex items-center gap-1 animate-pulse">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                                      Active
                                    </span>
                                    <button
                                      onClick={() => handleCloseGame(game)}
                                      disabled={controlLoading[`close_${game.id}`] || controlLoading[`restart_${game.id}`]}
                                      className="px-2 py-1 bg-rose-950/20 hover:bg-rose-900/20 border border-rose-900/30 text-rose-400 rounded text-[10px] font-semibold transition-all cursor-pointer disabled:opacity-50"
                                    >
                                      {controlLoading[`close_${game.id}`] ? "Stopping..." : "Close"}
                                    </button>
                                    <button
                                      onClick={() => handleRestartGame(game)}
                                      disabled={controlLoading[`close_${game.id}`] || controlLoading[`restart_${game.id}`]}
                                      className="px-2 py-1 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 rounded text-[10px] font-semibold transition-all cursor-pointer disabled:opacity-50"
                                    >
                                      {controlLoading[`restart_${game.id}`] ? "Rebooting..." : "Restart"}
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    {renderInstallStatusBadge(game.id)}
                                    <button
                                      onClick={() => handleLaunchGame(game)}
                                      disabled={controlLoading[`launch_${game.id}`]}
                                      className="px-2.5 py-1 bg-cyan-600/15 hover:bg-cyan-600/25 border border-cyan-500/30 text-cyan-400 rounded text-[10px] font-bold transition-all cursor-pointer disabled:opacity-50"
                                    >
                                      {controlLoading[`launch_${game.id}`] ? "Launching..." : "Launch"}
                                    </button>
                                  </>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-3">
                                {renderInstallStatusBadge(game.id)}
                                {instStatus !== "installing" && (
                                  <button
                                    onClick={() => selectedEmulator && triggerInstall(game, selectedEmulator)}
                                    disabled={!selectedEmulator}
                                    className={`px-2.5 py-1 rounded text-[10px] font-bold border transition-all cursor-pointer ${
                                      selectedEmulator 
                                        ? "bg-cyan-600/15 border-cyan-500/30 text-cyan-400 hover:bg-cyan-600/25"
                                        : "bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed"
                                    }`}
                                  >
                                    Deploy
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-600 font-medium">Not Deployable</span>
                        )}
                      </td>
                      {/* Actions */}
                      <td className="py-4 px-6 text-right">
                        <button
                          onClick={() => handleDeleteGame(game.id)}
                          className="p-1.5 hover:bg-rose-950/20 text-slate-500 hover:text-rose-400 rounded-lg border border-transparent hover:border-rose-900/20 transition-all cursor-pointer inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
