import { useState, useRef, useEffect } from "react";
import { Globe, Volume2, ChevronUp, ChevronDown } from "lucide-react";
import { useLanguage, LANGUAGES } from "../context/LanguageContext";

export default function LanguageSelector({
  currentLang: propLang,
  onChangeLang: propChangeLang,
  onSpeak,
  speakText,
  dropUp = true,
  compact = false,
  className = "",
  title = "",
  headerLabel = "",
}) {
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef(null);
  const globalLang = useLanguage();

  const isControlled = typeof propChangeLang === "function";
  const activeLang = isControlled
    ? (propLang || "en")
    : (propLang || globalLang?.currentLang || "en");

  const handleSelect = (code) => {
    if (isControlled) {
      // Local controlled mode (e.g. Chatbot AI response language or Scanner advisory)
      propChangeLang(code);
    } else if (globalLang?.changeLanguage) {
      // Global website language mode (Sidebar website language changer)
      globalLang.changeLanguage(code);
    }
    setOpen(false);
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const buttonTitle =
    title ||
    (compact
      ? `Language: ${LANGUAGES[activeLang] || "English"}`
      : isControlled
      ? `AI Response Language: ${LANGUAGES[activeLang] || "English"}`
      : `Website Language: ${LANGUAGES[activeLang] || "English"}`);

  return (
    <div className={`relative inline-block notranslate ${className}`} translate="no" ref={dropdownRef}>
      <div className="flex items-center gap-1.5 notranslate" translate="no">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className={
            compact
              ? "w-9 h-9 rounded-xl bg-white/5 hover:bg-emerald-500/10 border border-[#1a2620] hover:border-emerald-500/30 flex items-center justify-center text-gray-400 hover:text-emerald-400 transition-all notranslate"
              : "flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-[#14211a] border border-emerald-300 dark:border-[#1e3127] text-xs font-semibold text-emerald-900 dark:text-emerald-400 hover:border-emerald-500/50 transition-all shadow-sm notranslate"
          }
          title={buttonTitle}
          translate="no"
        >
          <Globe className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 flex-shrink-0" />
          {!compact && (
            <>
              <span className="truncate max-w-[90px] notranslate" translate="no">{LANGUAGES[activeLang]?.split(" ")[0] || "English"}</span>
              {open ? (
                <ChevronUp className="w-3 h-3 text-slate-500 dark:text-gray-400 flex-shrink-0" />
              ) : (
                <ChevronDown className="w-3 h-3 text-slate-500 dark:text-gray-400 flex-shrink-0" />
              )}
            </>
          )}
        </button>

        {speakText && (
          <button
            type="button"
            onClick={onSpeak}
            className="p-1.5 rounded-lg bg-emerald-50 dark:bg-[#14211a] border border-emerald-300 dark:border-[#1e3127] text-emerald-800 dark:text-emerald-400 hover:border-emerald-500/50 hover:bg-emerald-100 dark:hover:bg-emerald-500/10 transition-all shadow-sm notranslate"
            title="Listen in selected language"
            translate="no"
          >
            <Volume2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          className={`absolute ${compact ? "left-1/2 -translate-x-1/2" : "left-0"} ${
            dropUp ? "bottom-full mb-2" : "top-full mt-2"
          } z-50 w-52 py-1.5 rounded-xl bg-white dark:bg-[#0f1712] border border-[#e2e8e5] dark:border-[#233529] shadow-xl shadow-slate-300/50 dark:shadow-2xl dark:shadow-black animate-slide-up max-h-56 overflow-y-auto notranslate`}
          translate="no"
        >
          {headerLabel && (
            <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 border-b border-[#edf2ef] dark:border-[#1e3127] mb-1 notranslate" translate="no">
              {headerLabel}
            </div>
          )}
          {Object.entries(LANGUAGES).map(([code, name]) => (
            <button
              key={code}
              type="button"
              onClick={() => handleSelect(code)}
              className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between transition-all notranslate ${
                activeLang === code
                  ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-900 dark:text-emerald-400 font-bold"
                  : "text-slate-700 dark:text-gray-300 hover:text-emerald-900 dark:hover:text-white hover:bg-emerald-50 dark:hover:bg-emerald-500/10"
              }`}
              translate="no"
            >
              <span className="truncate notranslate" translate="no">{name}</span>
              <span className="text-[10px] uppercase text-slate-400 dark:text-gray-500 ml-2 notranslate" translate="no">{code}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
