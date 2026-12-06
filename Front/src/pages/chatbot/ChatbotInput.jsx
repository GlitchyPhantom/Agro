import React from "react";
import LanguageSelector from "../../components/LanguageSelector";
import { Mic, MicOff, Send, Loader2 } from "lucide-react";

export default function ChatbotInput({
  input,
  setInput,
  handleKeyDown,
  sendMessage,
  lang,
  setLang,
  recording,
  toggleRecording,
  loading,
}) {
  return (
    <div className="p-4 bg-transparent notranslate" translate="no">
      <div className="max-w-3xl mx-auto">
        <div className="chat-input-box bg-white dark:bg-[#0e1612] border border-[#e2e8e5] dark:border-[#1a2620] focus-within:border-[#15803d] rounded-2xl p-3 shadow-xl shadow-slate-200/50 dark:shadow-2xl dark:shadow-black/80 transition-all notranslate" translate="no">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="How can I help you today?"
            rows={2}
            className="w-full bg-transparent text-[#0f241a] dark:text-white text-xs sm:text-sm placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none resize-none px-1 py-1 notranslate"
            translate="no"
          />

          {/* Controls Bar inside Prompt Card: Left: 🌐 Language Selector (AI Chat Response Language) | Right: 🎙️ Mic & 🚀 Send */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#edf2ef] dark:border-[#17241d] mt-2 notranslate" translate="no">
            <div>
              <LanguageSelector
                currentLang={lang}
                onChangeLang={setLang}
                title={`AI Chatbot Response Language: ${lang}`}
                headerLabel="AI Response Language"
              />
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={toggleRecording}
                className={`p-2 rounded-xl border transition-all ${
                  recording
                    ? "bg-red-500/20 border-red-500/40 text-red-600 dark:text-red-400 animate-pulse"
                    : "bg-[#f0f5f2] border-[#d1dcd6] text-slate-600 hover:text-[#0f241a] hover:border-[#15803d] dark:bg-[#14211a] dark:border-[#1e3127] dark:text-gray-400 dark:hover:text-white"
                }`}
                title={recording ? "Stop recording" : "Voice input"}
              >
                {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => sendMessage()}
                disabled={loading || !input.trim()}
                className="p-2.5 rounded-xl bg-[#15803d] hover:bg-[#166534] text-white font-bold disabled:opacity-40 transition-all shadow-md shadow-emerald-900/20 cursor-pointer"
                title="Send message"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                ) : (
                  <Send className="w-4 h-4 text-white" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
