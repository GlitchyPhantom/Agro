import React, { createContext, useContext, useState, useEffect } from "react";

const LanguageContext = createContext();

export const LANGUAGES = {
  en: "English",
  hi: "हिंदी (Hindi)",
  or: "ଓଡ଼ିଆ (Odia)",
  bn: "বাংলা (Bengali)",
  ta: "தமிழ் (Tamil)",
  te: "తెలుగు (Telugu)",
  mr: "मराठी (Marathi)",
  gu: "ગુજરાતી (Gujarati)",
  kn: "ಕನ್ನಡ (Kannada)",
  ml: "മലയാളം (Malayalam)",
  pa: "ਪੰਜਾਬੀ (Punjabi)",
};

export function LanguageProvider({ children }) {
  const [currentLang, setCurrentLang] = useState(() => {
    try {
      const saved = localStorage.getItem("agrointel-language");
      if (saved && (LANGUAGES[saved] || saved === "od")) {
        return saved === "od" ? "or" : saved;
      }
    } catch {
      // Ignore storage errors
    }
    return "en";
  });

  const changeLanguage = (code) => {
    const targetCode = code === "od" ? "or" : code;
    setCurrentLang(targetCode);
    try {
      localStorage.setItem("agrointel-language", targetCode);
    } catch {
      // Ignore storage errors
    }

    // Set Google Translate cookie
    const domain = window.location.hostname;
    if (targetCode === "en") {
      document.cookie = "googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
      document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; domain=${domain};`;
      document.cookie = "googtrans=/en/en; path=/;";
      document.cookie = `googtrans=/en/en; path=/; domain=${domain};`;
    } else {
      document.cookie = `googtrans=/en/${targetCode}; path=/;`;
      document.cookie = `googtrans=/en/${targetCode}; path=/; domain=${domain};`;
    }

    // Dispatch change event to Google Translate combo box if present
    const combo = document.querySelector(".goog-te-combo");
    if (combo) {
      combo.value = targetCode;
      combo.dispatchEvent(new Event("change"));
    } else {
      // If combo is not loaded yet or switching back to English, reload page
      window.location.reload();
    }
  };

  useEffect(() => {
    // Do not set Google Translate cookie if on the AI Advisory page
    if (typeof window !== "undefined" && (window.location.pathname === "/chat" || window.location.pathname.startsWith("/chat/"))) {
      return;
    }
    // On first mount, ensure cookie matches currentLang
    if (currentLang && currentLang !== "en") {
      const domain = window.location.hostname;
      document.cookie = `googtrans=/en/${currentLang}; path=/;`;
      document.cookie = `googtrans=/en/${currentLang}; path=/; domain=${domain};`;
    }
  }, [currentLang]);

  return (
    <LanguageContext.Provider
      value={{
        currentLang,
        changeLanguage,
        languages: LANGUAGES,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
}

