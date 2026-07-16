import React from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { Settings as SettingsIcon, Shield, Server, Bell, Key } from "lucide-react";

export default function SettingsPage() {
  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto bg-[#0F131E] border border-slate-800/80 rounded-2xl overflow-hidden shadow-xl">
        <div className="flex border-b border-slate-800/80 bg-slate-900/30">
          <div className="px-6 py-4 flex items-center gap-3">
            <SettingsIcon className="w-5 h-5 text-cyan-400" />
            <h2 className="font-bold text-slate-200 text-base">System Preferences</h2>
          </div>
        </div>

        <div className="p-6 space-y-6 text-sm">
          {/* Emulator profiles */}
          <div className="space-y-3">
            <h3 className="font-semibold text-slate-200 flex items-center gap-2">
              <Server className="w-4 h-4 text-cyan-400" />
              Emulator Cluster Configuration
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-xl space-y-1">
                <span className="text-xs font-semibold text-slate-400 block">Default Virtual Image</span>
                <span className="font-medium text-slate-200 text-xs">Android 12.0 (API 31) - x86_64</span>
              </div>
              <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-xl space-y-1">
                <span className="text-xs font-semibold text-slate-400 block">Resource Constraints</span>
                <span className="font-medium text-slate-200 text-xs">4 Cores, 4GB RAM, Vulkan Acceleration</span>
              </div>
            </div>
          </div>

          {/* API Keys */}
          <div className="space-y-3 pt-4 border-t border-slate-800/60">
            <h3 className="font-semibold text-slate-200 flex items-center gap-2">
              <Key className="w-4 h-4 text-cyan-400" />
              API Key Integrations
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">OpenAI API Key</label>
                <input 
                  type="password" 
                  disabled
                  value="••••••••••••••••••••••••••••••••••••••••"
                  className="w-full bg-[#080B11] border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-500"
                />
              </div>
            </div>
          </div>

          {/* Notifications */}
          <div className="space-y-3 pt-4 border-t border-slate-800/60">
            <h3 className="font-semibold text-slate-200 flex items-center gap-2">
              <Bell className="w-4 h-4 text-cyan-400" />
              Webhooks & Slack Alerts
            </h3>
            <div className="flex items-center justify-between p-3 bg-slate-900/40 border border-slate-850 rounded-xl">
              <div>
                <p className="font-semibold text-slate-200 text-xs">Notify on Test Failures</p>
                <p className="text-[10px] text-slate-500">Send an instant summary report payload to configured endpoint when tests crash.</p>
              </div>
              <input type="checkbox" defaultChecked className="w-4 h-4 text-cyan-500 bg-slate-950 border-slate-800 rounded cursor-pointer" />
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
