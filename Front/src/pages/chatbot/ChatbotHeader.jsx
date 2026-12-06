import React from "react";
import { Sparkles, PanelLeft, Zap } from "lucide-react";

export default function ChatbotHeader({ showChatSidebar, setShowChatSidebar }) {
  return (
    <div className="h-12 border-b border-[#e2e8e5] dark:border-[#1a2620]/60 bg-white dark:bg-[#070b09]/80 backdrop-blur-xl px-4 flex items-center justify-between transition-colors">
      <div className="flex items-center gap-2">
        {!showChatSidebar && (
          <button
            onClick={() => setShowChatSidebar(true)}
            className="p-1.5 rounded-lg text-slate-600 hover:text-[#0f241a] dark:text-gray-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 transition-colors mr-1"
            title="Show chats sidebar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        )}
        <span className="text-xs font-bold text-[#0f241a] dark:text-gray-400 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#15803d]" />
          AgroIntel Intelligence
        </span>
      </div>

      <div className="flex items-center gap-2">
        <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#dcfce7] border border-[#86efac] text-[11px] text-[#14532d] font-bold">
          <Zap className="w-3.5 h-3.5 text-[#15803d]" />
          <span>Groq Llama 3.3 70B</span>
        </div>
      </div>
    </div>
  );
}
