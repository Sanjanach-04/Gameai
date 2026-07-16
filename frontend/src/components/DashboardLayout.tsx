"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { 
  LayoutDashboard, 
  UploadCloud, 
  Smartphone, 
  Activity, 
  FileText, 
  BarChart3, 
  Copy, 
  Bot, 
  Settings as SettingsIcon,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Bell,
  TrendingUp,
  ClipboardList
} from "lucide-react";

interface SidebarProps {
  children: React.ReactNode;
}

export default function DashboardLayout({ children }: SidebarProps) {
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(false);

  const menuItems = [
    { name: "Dashboard", path: "/", icon: LayoutDashboard },
    { name: "Upload Game", path: "/upload", icon: UploadCloud },
    { name: "Emulator", path: "/emulator", icon: Smartphone },
    { name: "Live Testing", path: "/live-testing", icon: Activity },
    { name: "Difficulty", path: "/difficulty", icon: TrendingUp },
    { name: "QA Report", path: "/qa-report", icon: ClipboardList },
    { name: "Reports", path: "/reports", icon: FileText },
    { name: "Analytics", path: "/analytics", icon: BarChart3 },
    { name: "APK Comparison", path: "/apk-comparison", icon: Copy },
    { name: "AI Assistant", path: "/ai-assistant", icon: Bot },
    { name: "Settings", path: "/settings", icon: SettingsIcon },
  ];

  return (
    <div className="flex min-h-screen bg-[#080B11] text-slate-100 font-sans">
      {/* Sidebar Navigation */}
      <aside 
        className={`bg-[#0F131E] border-r border-slate-800/60 transition-all duration-300 ease-in-out flex flex-col justify-between z-20 ${
          isCollapsed ? "w-20" : "w-64"
        }`}
      >
        <div>
          {/* Logo Header */}
          <div className="h-16 flex items-center justify-between px-4 border-b border-slate-800/60">
            {!isCollapsed && (
              <Link href="/" className="flex items-center gap-2 font-bold text-xl tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-cyan-400 to-indigo-400">
                <ShieldCheck className="w-6 h-6 text-cyan-400" />
                <span>GameQA AI</span>
              </Link>
            )}
            {isCollapsed && (
              <Link href="/" className="mx-auto text-cyan-400">
                <ShieldCheck className="w-8 h-8" />
              </Link>
            )}
            <button 
              onClick={() => setIsCollapsed(!isCollapsed)}
              className="p-1.5 rounded-lg bg-slate-800/40 border border-slate-700/50 hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          </div>

          {/* Navigation Links */}
          <nav className="p-3 space-y-1.5">
            {menuItems.map((item) => {
              const isActive = pathname === item.path;
              const Icon = item.icon;
              return (
                <Link
                  key={item.name}
                  href={item.path}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all group relative ${
                    isActive 
                      ? "bg-gradient-to-r from-blue-600/20 to-cyan-600/20 text-cyan-400 border border-cyan-500/20 shadow-md shadow-cyan-900/10" 
                      : "text-slate-400 hover:text-white hover:bg-slate-800/30 border border-transparent"
                  }`}
                >
                  <Icon className={`w-5 h-5 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? "text-cyan-400" : "text-slate-400 group-hover:text-slate-200"}`} />
                  {!isCollapsed && <span>{item.name}</span>}
                  
                  {isCollapsed && (
                    <span className="absolute left-full ml-4 px-2.5 py-1.5 bg-[#0F131E] border border-slate-800 rounded-lg text-xs font-semibold text-white whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none shadow-xl z-50">
                      {item.name}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* User profile footer */}
        <div className="p-3 border-t border-slate-800/60 space-y-2">
          <Link
            href="/login"
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-400 hover:text-rose-300 hover:bg-rose-950/10 border border-transparent hover:border-rose-900/20 transition-all group"
          >
            <LogOut className="w-5 h-5 flex-shrink-0 group-hover:translate-x-0.5 transition-transform" />
            {!isCollapsed && <span>Logout</span>}
          </Link>
          
          <div className="flex items-center gap-3 px-3 py-2">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center font-bold text-sm text-white">
              QA
            </div>
            {!isCollapsed && (
              <div className="overflow-hidden">
                <p className="text-xs font-semibold text-slate-200 truncate">Lead Test Engineer</p>
                <p className="text-[10px] text-slate-500 truncate">admin@gameqa.ai</p>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Top Navbar */}
        <header className="h-16 border-b border-slate-800/60 bg-[#0F131E]/60 backdrop-blur-md sticky top-0 flex items-center justify-between px-6 z-10">
          <div className="flex items-center gap-4">
            <h1 className="text-lg font-semibold tracking-wide text-slate-100">
              {menuItems.find(m => m.path === pathname)?.name || "GameQA AI"}
            </h1>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              All Systems Operational
            </span>
          </div>
          
          <div className="flex items-center gap-4">
            {/* System Status Indicators */}
            <div className="hidden md:flex items-center gap-3 text-xs text-slate-400 border-r border-slate-800 pr-4">
              <div>Emulator nodes: <span className="text-cyan-400 font-mono">4/4 Online</span></div>
              <div>GPU acceleration: <span className="text-emerald-400 font-mono">Enabled</span></div>
            </div>
            
            {/* Notification Icon */}
            <button className="p-1.5 rounded-lg bg-slate-800/40 border border-slate-700/50 hover:bg-slate-800 text-slate-400 hover:text-white transition-colors relative cursor-pointer">
              <Bell className="w-4 h-4" />
              <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
            </button>
          </div>
        </header>

        {/* Content body */}
        <main className="flex-1 p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
