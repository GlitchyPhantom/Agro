import { useState, useRef, useEffect } from "react";
import { useAuth } from "../../context/AuthContext";
import { Loader2 } from "lucide-react";
import ChatbotSidebar from "./ChatbotSidebar";
import ChatbotHeader from "./ChatbotHeader";
import FeatureCards from "./FeatureCards";
import ChatMessageItem from "./ChatMessageItem";
import ChatbotInput from "./ChatbotInput";

const API = import.meta.env.VITE_API_URL || "";

export default function Chatbot() {
  const { user } = useAuth();
  const userId = user?.id || user?.email || "guest";
  const getCleanName = () => {
    const raw = user?.user_metadata?.full_name || user?.user_metadata?.name;
    if (raw && typeof raw === "string" && raw.toLowerCase() !== "null" && raw.trim() !== "") {
      return raw.trim();
    }
    if (user?.email && typeof user.email === "string" && user.email.toLowerCase() !== "null") {
      const namePart = user.email.split("@")[0];
      if (namePart && namePart.toLowerCase() !== "null") {
        return namePart;
      }
    }
    return "Farmer";
  };
  const userName = getCleanName();

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [lang, setLang] = useState(() => {
    try {
      return localStorage.getItem("agrointel-chat-language") || "en";
    } catch {
      return "en";
    }
  });

  const handleSetLang = (newLang) => {
    setLang(newLang);
    try {
      localStorage.setItem("agrointel-chat-language", newLang);
    } catch {
      // Ignore storage errors
    }
  };

  // Strictly prevent Google Translate and browser auto-translate on the AI Advisory page
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;

    html.classList.add("notranslate");
    html.setAttribute("translate", "no");
    body.classList.add("notranslate");
    body.setAttribute("translate", "no");

    let meta = document.querySelector('meta[name="google"][content="notranslate"]');
    let addedMeta = false;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "google";
      meta.content = "notranslate";
      document.head.appendChild(meta);
      addedMeta = true;
    }

    return () => {
      html.classList.remove("notranslate");
      html.removeAttribute("translate");
      body.classList.remove("notranslate");
      body.removeAttribute("translate");
      if (addedMeta && meta && meta.parentNode) {
        meta.parentNode.removeChild(meta);
      }
    };
  }, []);
  const [recording, setRecording] = useState(false);
  const [activeChatId, setActiveChatId] = useState(() => {
    try {
      return sessionStorage.getItem("agrointel-active-chat-id") || null;
    } catch {
      return null;
    }
  });

  const handleSetActiveChatId = (id) => {
    setActiveChatId(id);
    try {
      if (id) {
        sessionStorage.setItem("agrointel-active-chat-id", id);
      } else {
        sessionStorage.removeItem("agrointel-active-chat-id");
      }
    } catch {
      // Ignore storage errors
    }
  };

  const extractCleanTitle = (rawText) => {
    if (!rawText || typeof rawText !== "string") return "New Chat";
    // Remove closed <think>...</think> reasoning blocks completely
    let clean = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "");
    // Remove unclosed or leftover <think> tag and its contents
    clean = clean.replace(/<think>[\s\S]*/gi, "");
    // Remove closing think tag if orphaned
    clean = clean.replace(/<\/think>/gi, "");
    // Remove mode tags like [Mode: General]
    clean = clean.replace(/^\[Mode:\s*[^\]]+\]\s*/i, "");
    // Remove markdown symbols (*, #, `, _, ~, >, •, -)
    clean = clean.replace(/[*#`_~>•-]/g, " ").replace(/\s+/g, " ").trim();
    if (!clean) return "New Chat";
    return clean.slice(0, 26) + (clean.length > 26 ? "..." : "");
  };

  const [chatHistory, setChatHistory] = useState([]);
  const [showChatSidebar, setShowChatSidebar] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [chatsOpen, setChatsOpen] = useState(true);
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [playingIndex, setPlayingIndex] = useState(null);
  const [audioLoadingIndex, setAudioLoadingIndex] = useState(null);

  const messagesEnd = useRef(null);
  const mediaRecorderRef = useRef(null);
  const activeAudioRef = useRef(null);

  const stopAudio = () => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    setPlayingIndex(null);
    setAudioLoadingIndex(null);
  };

  // Fetch stored user chats from Database on mount and group by session_id
  useEffect(() => {
    const fetchStoredHistory = async () => {
      if (!userId || userId === "guest") return;
      try {
        const res = await fetch(`${API}/api/chat/history`, {
          headers: {
            "Content-Type": "application/json",
            "X-User-Id": userId,
          },
        });
        if (res.ok) {
          const data = await res.json();
          if (data.chats && data.chats.length > 0) {
            // 1. Group raw messages by session_id
            const rawBySession = {};
            data.chats.forEach((c) => {
              const sid = c.session_id || `chat_${c.id || Math.random()}`;
              if (!rawBySession[sid]) {
                rawBySession[sid] = [];
              }
              rawBySession[sid].push(c);
            });

            // 2. Build properly ordered threads
            const threadList = Object.entries(rawBySession).map(([sid, rawMsgs], i) => {
              // Chronological sort: earlier timestamps first;
              // Within matching/close timestamps, 'user' MUST strictly precede 'assistant'
              const sorted = [...rawMsgs].sort((a, b) => {
                const timeA = new Date(a.created_at || 0).getTime();
                const timeB = new Date(b.created_at || 0).getTime();
                if (Math.abs(timeA - timeB) > 1000) {
                  return timeA - timeB;
                }
                const isUserA = a.sender === "user";
                const isUserB = b.sender === "user";
                if (isUserA && !isUserB) return -1;
                if (!isUserA && isUserB) return 1;
                return (a.id || 0) > (b.id || 0) ? 1 : -1;
              });

              // Extract clean messages array (guaranteed: question first, response second)
              const threadMessages = [];
              sorted.forEach((c) => {
                const role = c.sender === "user" ? "user" : "assistant";
                const cleanMsg = (c.message || "").replace(/^\[Mode:\s*[^\]]+\]\s*/i, "").trim();
                const content = cleanMsg || c.message;
                const isDuplicate = threadMessages.some(
                  (m) => m.role === role && m.content === content
                );
                if (!isDuplicate && content) {
                  threadMessages.push({ role, content });
                }
              });

              // The thread title MUST be derived from the FIRST USER QUESTION (never assistant, never <think>)
              const firstUserMsg = threadMessages.find((m) => m.role === "user");
              const firstMsg = firstUserMsg || threadMessages[0];
              const title = extractCleanTitle(firstMsg?.content) || `Chat ${i + 1}`;

              const lastCreatedAt = sorted[sorted.length - 1]?.created_at;
              const date = lastCreatedAt ? new Date(lastCreatedAt).toLocaleDateString() : "Recent";
              const timestamp = lastCreatedAt ? new Date(lastCreatedAt).getTime() : 0;

              return {
                id: sid,
                title,
                messages: threadMessages,
                date,
                timestamp,
              };
            });

            // Most recently updated chat at top of sidebar
            threadList.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            setChatHistory(threadList);

            // Restore active thread messages on refresh if saved in sessionStorage
            const savedActiveId = sessionStorage.getItem("agrointel-active-chat-id");
            if (savedActiveId) {
              const activeThread = threadList.find((t) => t.id === savedActiveId);
              if (activeThread && activeThread.messages && activeThread.messages.length > 0) {
                setMessages(activeThread.messages);
                setActiveChatId(activeThread.id);
              }
            }
          } else {
            setChatHistory([]);
          }
        }
      } catch (err) {
        console.log("[DB Info] Loaded local chat state:", err);
      }
    };

    fetchStoredHistory();
  }, [userId]);

  const scrollToBottom = () => {
    messagesEnd.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleNewChat = () => {
    stopAudio();
    setMessages([]);
    handleSetActiveChatId(null);
    setInput("");
  };

  const loadChatThread = (chat) => {
    stopAudio();
    handleSetActiveChatId(chat.id);
    if (chat.messages && chat.messages.length > 0) {
      // Fail-safe ordering: ensure user question comes before assistant response
      const msgs = [...chat.messages];
      if (msgs[0]?.role === "assistant" && msgs.some((m) => m.role === "user")) {
        const userIndex = msgs.findIndex((m) => m.role === "user");
        if (userIndex > 0) {
          const userMsg = msgs.splice(userIndex, 1)[0];
          msgs.unshift(userMsg);
        }
      }
      setMessages(msgs);
    } else if (chat.query) {
      const cleanQ = (chat.query || "").replace(/^\[Mode:\s*[^\]]+\]\s*/i, "");
      setMessages([
        { role: "user", content: cleanQ },
        { role: "assistant", content: chat.response || "No response recorded." },
      ]);
    }
  };

  const deleteChatThread = async (e, chatId) => {
    e.stopPropagation();
    setChatHistory((prev) => prev.filter((c) => c.id !== chatId));
    if (activeChatId === chatId) {
      handleNewChat();
    }
    try {
      await fetch(`${API}/api/chat/thread/${chatId}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          "X-User-Id": userId,
        },
      });
    } catch (err) {
      console.error("Delete thread DB error:", err);
    }
  };

  const handleSaveEdit = (idx, newText) => {
    const updatedMessages = messages.slice(0, idx);
    setMessages(updatedMessages);
    sendMessage(newText);
  };

  const copyToClipboard = (text, idx) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(idx);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const sendMessage = async (textToSubmit) => {
    const text = textToSubmit || input;
    if (!text.trim()) return;

    // A new thread starts if messages is empty or activeChatId is null
    const isNewThread = messages.length === 0 || !activeChatId;
    const currentSessionId = isNewThread ? `session_${Date.now()}` : activeChatId;

    if (isNewThread) {
      handleSetActiveChatId(currentSessionId);
    }

    const userMsg = { role: "user", content: text };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      // Direct post to AI endpoint with native language parameter and automatic Supabase storage
      const res = await fetch(`${API}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-User-Id": userId,
        },
        body: JSON.stringify({
          message: text,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          user_id: userId,
          language: lang,
          session_id: String(currentSessionId),
        }),
      });

      if (!res.ok) throw new Error("Chat failed");
      const data = await res.json();
      const reply = data.reply;

      const assistantMsg = { role: "assistant", content: reply };
      setMessages((prev) => [...prev, assistantMsg]);

      // Update sidebar threads state with complete messages list
      setChatHistory((prev) => {
        const existingIdx = prev.findIndex((c) => c.id === currentSessionId);
        const cleanDisplayTitle = extractCleanTitle(text);

        if (existingIdx >= 0) {
          const updated = [...prev];
          const prevTitle = updated[existingIdx].title;
          const hasInvalidTitle = !prevTitle || prevTitle.startsWith("<think") || prevTitle.includes("<think");
          updated[existingIdx] = {
            ...updated[existingIdx],
            title: hasInvalidTitle ? cleanDisplayTitle : prevTitle,
            messages: [...(updated[existingIdx].messages || []), userMsg, assistantMsg],
          };
          return updated;
        } else {
          return [
            {
              id: currentSessionId,
              title: cleanDisplayTitle,
              messages: [userMsg, assistantMsg],
              date: "Just now",
            },
            ...prev,
          ];
        }
      });
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "Sorry, I couldn't process your request. Please try again." },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const speakText = async (text, idx) => {
    if (!text) return;

    // Toggle stop if already playing or loading audio for this message
    if (playingIndex === idx || audioLoadingIndex === idx) {
      stopAudio();
      return;
    }

    // Stop any active audio playback before starting new speech
    stopAudio();

    // Clean Markdown formatting & think tags before audio playback
    let cleanText = text
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .replace(/```[\s\S]*?```/g, "")
      .replace(/[*#`_~>-]/g, " ")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleanText) return;

    // Smart language detection to conserve Sarvam API credits
    const containsHindi = /[\u0900-\u097F]/.test(cleanText);
    const containsOdia = /[\u0B00-\u0B7F]/.test(cleanText);

    let targetLang = lang;
    if (containsHindi) targetLang = "hi";
    else if (containsOdia) targetLang = "od";

    // 1. ENGLISH: Use Chrome / Browser built-in SpeechSynthesis TTS (saves Sarvam credits!)
    if (targetLang === "en" && !containsHindi && !containsOdia) {
      try {
        if ("speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(cleanText.slice(0, 500));
          utterance.lang = "en-US";
          utterance.rate = 1.0;
          utterance.pitch = 1.0;
          utterance.onstart = () => setPlayingIndex(idx);
          utterance.onend = () => setPlayingIndex(null);
          utterance.onerror = () => setPlayingIndex(null);
          window.speechSynthesis.speak(utterance);
          return;
        }
      } catch (err) {
        console.error("Browser SpeechSynthesis error:", err);
      }
    }

    // 2. INDIC LANGUAGES (Hindi, Odia, etc.): Use Sarvam AI TTS API
    try {
      setAudioLoadingIndex(idx);
      // Limit to max 400 characters per request to save Sarvam API 100 credits!
      const textToSpeak = cleanText.slice(0, 400);

      const res = await fetch(`${API}/api/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: textToSpeak, language: targetLang }),
      });

      setAudioLoadingIndex(null);

      if (res.ok) {
        const data = await res.json();
        if (data.audio) {
          const audio = new Audio(`data:audio/wav;base64,${data.audio}`);
          activeAudioRef.current = audio;
          setPlayingIndex(idx);

          audio.onended = () => {
            setPlayingIndex(null);
            activeAudioRef.current = null;
          };
          audio.onerror = (e) => {
            console.error("Audio playback error:", e);
            setPlayingIndex(null);
            activeAudioRef.current = null;
          };

          await audio.play();
        }
      } else {
        console.error("Sarvam TTS request error:", await res.text());
      }
    } catch (e) {
      setAudioLoadingIndex(null);
      setPlayingIndex(null);
      console.error("Sarvam TTS error:", e);
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      const chunks = [];

      mediaRecorder.ondataavailable = (e) => chunks.push(e.data);
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });

        const reader = new FileReader();
        reader.onload = async () => {
          const base64 = reader.result.split(",")[1];
          try {
            const res = await fetch(`${API}/api/stt`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ audio: base64, language: lang }),
            });
            if (res.ok) {
              const data = await res.json();
              if (data.transcript) {
                setInput(data.transcript);
              }
            }
          } catch (e) {
            console.error("STT error:", e);
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorder.start();
      mediaRecorderRef.current = mediaRecorder;
      setRecording(true);

      setTimeout(() => {
        if (mediaRecorder.state === "recording") {
          mediaRecorder.stop();
          setRecording(false);
        }
      }, 10000);
    } catch (e) {
      console.error("Microphone error:", e);
    }
  };

  const filteredChats = chatHistory.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="h-screen bg-[#070b09] flex overflow-hidden font-sans text-gray-100 notranslate" translate="no">
      {/* Compact Secondary AI Sidebar */}
      <ChatbotSidebar
        showChatSidebar={showChatSidebar}
        setShowChatSidebar={setShowChatSidebar}
        searchOpen={searchOpen}
        setSearchOpen={setSearchOpen}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        handleNewChat={handleNewChat}
        chatsOpen={chatsOpen}
        setChatsOpen={setChatsOpen}
        filteredChats={filteredChats}
        activeChatId={activeChatId}
        loadChatThread={loadChatThread}
        deleteChatThread={deleteChatThread}
      />

      {/* Main Chat Workspace */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#070b09] relative">
        {/* Top Floating AI Engine Header */}
        <ChatbotHeader
          showChatSidebar={showChatSidebar}
          setShowChatSidebar={setShowChatSidebar}
        />

        {/* Workspace Content / Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <div className="max-w-3xl mx-auto space-y-4">
            {messages.length === 0 ? (
              <FeatureCards userName={userName} onSelectPrompt={sendMessage} />
            ) : (
              messages.map((msg, i) => (
                <ChatMessageItem
                  key={i}
                  msg={msg}
                  index={i}
                  copiedIndex={copiedIndex}
                  onCopy={copyToClipboard}
                  onRetry={sendMessage}
                  onEdit={setInput}
                  onSaveEdit={handleSaveEdit}
                  onSpeak={speakText}
                  isPlaying={playingIndex === i}
                  isLoadingAudio={audioLoadingIndex === i}
                />
              ))
            )}

            {loading && (
              <div className="flex justify-start animate-fade-in py-2">
                <div className="flex items-center gap-2 text-gray-400 text-xs">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Thinking...</span>
                </div>
              </div>
            )}

            <div ref={messagesEnd} />
          </div>
        </div>

        {/* Elevated Prompt Box Component */}
        <ChatbotInput
          input={input}
          setInput={setInput}
          handleKeyDown={handleKeyDown}
          sendMessage={sendMessage}
          lang={lang}
          setLang={handleSetLang}
          recording={recording}
          toggleRecording={toggleRecording}
          loading={loading}
        />
      </div>
    </div>
  );
}
