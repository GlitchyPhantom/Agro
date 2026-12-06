import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  useAudioRecorder,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  createAudioPlayer,
} from 'expo-audio';
import * as Speech from 'expo-speech';
import * as SecureStore from 'expo-secure-store';

import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { API_BASE_URL } from '../../config';

import {
  DEFAULT_USER_ID,
  PINNED_STORAGE_KEY,
  TITLES_STORAGE_KEY,
} from './constants';
import colors from '../../theme/colors';

import ChatHeader from './components/ChatHeader';
import ChatDrawer from './components/ChatDrawer';
import { LanguageModal, ActionSheetModal, RenameModal } from './components/ChatModals';
import ChatMessageFeed from './components/ChatMessageFeed';
import ChatInputBar from './components/ChatInputBar';

export default function ChatbotScreen({ navigation, route }) {
  const { user } = useAuth();
  const userId = user?.id || DEFAULT_USER_ID;

  // Chat conversation state
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState(route?.params?.initialQuery || '');
  const [loading, setLoading] = useState(false);
  const [lang, setLang] = useState('en');
  const [activeSessionId, setActiveSessionId] = useState(() => `session_${Date.now()}`);

  useEffect(() => {
    if (route?.params?.initialQuery) {
      setInput(route.params.initialQuery);
    }
  }, [route?.params?.initialQuery]);

  // Auto-scroll on keyboard show so input is never obscured
  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => {
        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 100);
      }
    );
    return () => {
      showSub.remove();
    };
  }, []);

  // Modals state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [langModalOpen, setLangModalOpen] = useState(false);

  // ── Helper: Extract Clean Title (Strictly no <think> or assistant text) ────
  const extractCleanTitle = (rawText) => {
    if (!rawText || typeof rawText !== 'string') return 'New Chat';
    // Remove closed <think>...</think> reasoning blocks completely
    let clean = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '');
    // Remove unclosed or leftover <think> tag and its contents
    clean = clean.replace(/<think>[\s\S]*/gi, '');
    // Remove closing think tag if orphaned
    clean = clean.replace(/<\/think>/gi, '');
    // Remove mode tags like [Mode: General]
    clean = clean.replace(/^\[Mode:\s*[^\]]+\]\s*/i, '');
    // Remove markdown symbols (*, #, `, _, ~, >, •, -)
    clean = clean.replace(/[*#`_~>•-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return 'New Chat';
    return clean.slice(0, 28) + (clean.length > 28 ? '...' : '');
  };

  // Chat history from Supabase
  const [chatHistory, setChatHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Long-press Action Sheet & Rename Modal
  const [actionSheetVisible, setActionSheetVisible] = useState(false);
  const [selectedChat, setSelectedChat] = useState(null);
  const [renameModalVisible, setRenameModalVisible] = useState(false);
  const [renameText, setRenameText] = useState('');

  // Persisted pinned IDs and custom titles
  const [pinnedChatIds, setPinnedChatIds] = useState([]);
  const [customTitles, setCustomTitles] = useState({});

  // Message feedback, copy, and audio states
  const [feedback, setFeedback] = useState({});
  const [copiedId, setCopiedId] = useState(null);
  const [playingAudioId, setPlayingAudioId] = useState(null);
  const [audioLoadingId, setAudioLoadingId] = useState(null);
  const [pausedAudioId, setPausedAudioId] = useState(null);
  const audioPlayerRef = useRef(null);
  const currentAudioMsgIdRef = useRef(null);
  const abortControllerRef = useRef(null);

  // Sequential chunk playback & built-in speech refs
  const audioModeRef = useRef(null); // 'speech' | 'sarvam'
  const isPlayingRef = useRef(false);
  const sarvamQueueRef = useRef([]);
  const currentChunkIndexRef = useRef(0);
  const cleanTextRef = useRef('');
  const speechLocaleRef = useRef('en-US');
  const sarvamLangRef = useRef('od');
  const hasOdiaVoiceRef = useRef(null);

  // Voice recording configuration with amplitude metering enabled for VAD
  const RECORDING_CONFIG = useMemo(
    () => ({
      ...RecordingPresets.HIGH_QUALITY,
      isMeteringEnabled: true,
    }),
    []
  );
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const audioRecorder = useAudioRecorder(RECORDING_CONFIG);

  // Dynamic Chunked STT (Pause-based Voice Activity Detection + Async Background Whisper)
  const isSessionActiveRef = useRef(false);
  const isCuttingChunkRef = useRef(false);
  const chunkIndexRef = useRef(0);
  const chunkResultsRef = useRef({});
  const hasSpokenInChunkRef = useRef(false);
  const lastVoiceTimeRef = useRef(0);
  const chunkStartTimeRef = useRef(0);
  const checkIntervalRef = useRef(null);
  const inFlightCountRef = useRef(0);
  const initialInputTextRef = useRef('');
  const baselineNoiseRef = useRef(-45);

  const flatListRef = useRef(null);

  // Stop & clear all audio playback
  const stopAudio = useCallback(() => {
    isPlayingRef.current = false;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    try {
      Speech.stop();
    } catch (e) {}
    if (audioPlayerRef.current) {
      try {
        audioPlayerRef.current.pause();
        audioPlayerRef.current.remove();
      } catch (e) {}
      audioPlayerRef.current = null;
    }
    sarvamQueueRef.current = [];
    currentChunkIndexRef.current = 0;
    currentAudioMsgIdRef.current = null;
    audioModeRef.current = null;
    setPlayingAudioId(null);
    setPausedAudioId(null);
    setAudioLoadingId(null);
  }, []);

  // Audio player & recording cleanup on unmount
  useEffect(() => {
    return () => {
      stopAudio();
      isSessionActiveRef.current = false;
      if (checkIntervalRef.current) {
        clearInterval(checkIntervalRef.current);
        checkIntervalRef.current = null;
      }
    };
  }, [stopAudio]);

  // ── Helper: Check if device has native Odia TTS voice installed ───────────
  const checkDeviceHasOdiaVoice = async () => {
    try {
      const voices = await Speech.getAvailableVoicesAsync();
      if (!Array.isArray(voices) || voices.length === 0) return false;
      return voices.some((v) => {
        const langCode = (v.language || '').toLowerCase().replace(/_/g, '-');
        const voiceName = (v.name || '').toLowerCase();
        return (
          langCode === 'or' ||
          langCode.startsWith('or-') ||
          langCode === 'ory' ||
          langCode.startsWith('ory-') ||
          voiceName.includes('odia') ||
          voiceName.includes('oriya')
        );
      });
    } catch (e) {
      console.warn('[Speech] Voice check error:', e);
      return false;
    }
  };

  // Check device native Odia TTS capability on mount
  useEffect(() => {
    checkDeviceHasOdiaVoice().then((hasVoice) => {
      hasOdiaVoiceRef.current = hasVoice;
      console.log('[TTS Check] Device has native Odia TTS:', hasVoice);
    });
  }, []);

  // ── Load Pinned & Renamed Metadata from Storage ──────────────────────────
  useEffect(() => {
    const loadStoredMetadata = async () => {
      try {
        const [rawPinned, rawTitles] = await Promise.all([
          SecureStore.getItemAsync(PINNED_STORAGE_KEY),
          SecureStore.getItemAsync(TITLES_STORAGE_KEY),
        ]);
        if (rawPinned) setPinnedChatIds(JSON.parse(rawPinned));
        if (rawTitles) setCustomTitles(JSON.parse(rawTitles));
      } catch (err) {
        console.warn('Load metadata error:', err);
      }
    };
    loadStoredMetadata();
  }, []);

  // ── Fetch Chats directly from Supabase (with chronological order & clean titles) ────
  const fetchChatsFromSupabase = useCallback(async () => {
    try {
      setLoadingHistory(true);
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true });

      if (error) {
        console.warn('[Supabase Error] fetch chats:', error.message);
        return;
      }

      if (data && data.length > 0) {
        // 1. Group raw messages by session_id
        const rawBySession = {};
        data.forEach((row, idx) => {
          const sid = row.session_id || `chat_${row.id || idx}`;
          if (!rawBySession[sid]) {
            rawBySession[sid] = [];
          }
          rawBySession[sid].push(row);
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
            const isUserA = a.sender === 'user';
            const isUserB = b.sender === 'user';
            if (isUserA && !isUserB) return -1;
            if (!isUserA && isUserB) return 1;
            return (a.id || 0) > (b.id || 0) ? 1 : -1;
          });

          // Extract clean messages array (guaranteed: question first, response second)
          const threadMessages = [];
          const messageIds = [];
          sorted.forEach((c) => {
            if (c.id) messageIds.push(c.id);
            const role = c.sender === 'user' ? 'user' : 'assistant';
            const cleanMsg = (c.message || '').replace(/^\[Mode:\s*[^\]]+\]\s*/i, '').trim();
            const content = cleanMsg || c.message;
            const isDuplicate = threadMessages.some(
              (m) => m.role === role && m.content === content
            );
            if (!isDuplicate && content) {
              threadMessages.push({
                id: c.id ? String(c.id) : `msg_${threadMessages.length}`,
                role,
                content,
              });
            }
          });

          // Thread title MUST be derived from FIRST USER QUESTION (never assistant, never <think>)
          const firstUserMsg = threadMessages.find((m) => m.role === 'user');
          const firstMsg = firstUserMsg || threadMessages[0];
          const title = extractCleanTitle(firstMsg?.content) || `Conversation ${i + 1}`;

          const lastCreatedAt = sorted[sorted.length - 1]?.created_at;
          const timestamp = lastCreatedAt ? new Date(lastCreatedAt).getTime() : 0;

          return {
            id: sid,
            title,
            messages: threadMessages,
            messageIds,
            createdAt: lastCreatedAt,
            timestamp,
          };
        });

        // Most recently updated chat at top of list
        threadList.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        setChatHistory(threadList);
      } else {
        setChatHistory([]);
      }
    } catch (err) {
      console.warn('[Supabase] fetch error:', err);
    } finally {
      setLoadingHistory(false);
    }
  }, [userId]);

  // Load chat history from Supabase on mount
  useEffect(() => {
    fetchChatsFromSupabase();
  }, [fetchChatsFromSupabase]);

  // ── New Chat ────────────────────────────────────────────────────────────
  const startNewChat = () => {
    stopAudio();
    const newSid = `session_${Date.now()}`;
    setActiveSessionId(newSid);
    setMessages([]);
    setInput('');
    setDrawerOpen(false);
  };

  // ── Load an Existing Chat Thread ────────────────────────────────────────
  const loadChatThread = (thread) => {
    stopAudio();
    setActiveSessionId(thread.id);
    const msgs = [...(thread.messages || [])];
    if (msgs[0]?.role === 'assistant' && msgs.some((m) => m.role === 'user')) {
      const userIndex = msgs.findIndex((m) => m.role === 'user');
      if (userIndex > 0) {
        const userMsg = msgs.splice(userIndex, 1)[0];
        msgs.unshift(userMsg);
      }
    }
    setMessages(msgs);
    setInput('');
    setDrawerOpen(false);
  };

  // ── Open Action Sheet on Long-Press ─────────────────────────────────────
  const handleHoldChat = (thread) => {
    setSelectedChat(thread);
    setActionSheetVisible(true);
  };

  // ── Toggle Pin / Unpin ──────────────────────────────────────────────────
  const handleTogglePin = async () => {
    if (!selectedChat) return;
    const isPinned = pinnedChatIds.includes(selectedChat.id);
    const nextPinned = isPinned
      ? pinnedChatIds.filter((id) => id !== selectedChat.id)
      : [selectedChat.id, ...pinnedChatIds];

    setPinnedChatIds(nextPinned);
    setActionSheetVisible(false);

    try {
      await SecureStore.setItemAsync(PINNED_STORAGE_KEY, JSON.stringify(nextPinned));
    } catch (err) {
      console.warn('Save pin error:', err);
    }
  };

  // ── Open Rename Dialog ──────────────────────────────────────────────────
  const handleOpenRename = () => {
    if (!selectedChat) return;
    const currentDisplayTitle = customTitles[selectedChat.id] || selectedChat.title;
    setRenameText(currentDisplayTitle);
    setActionSheetVisible(false);
    setRenameModalVisible(true);
  };

  // ── Save Renamed Chat ───────────────────────────────────────────────────
  const handleSaveRename = async () => {
    if (!selectedChat || !renameText.trim()) {
      setRenameModalVisible(false);
      return;
    }
    const trimmed = renameText.trim();
    const nextTitles = { ...customTitles, [selectedChat.id]: trimmed };
    setCustomTitles(nextTitles);
    setRenameModalVisible(false);

    try {
      await SecureStore.setItemAsync(TITLES_STORAGE_KEY, JSON.stringify(nextTitles));
    } catch (err) {
      console.warn('Save rename error:', err);
    }
  };

  // ── Delete a Chat Thread from Supabase ──────────────────────────────────
  const handleDeleteChat = () => {
    if (!selectedChat) return;
    const threadId = selectedChat.id;
    const messageIds = selectedChat.messageIds || [];
    setActionSheetVisible(false);

    Alert.alert(
      'Delete Conversation',
      'Are you sure you want to permanently delete this chat from Supabase?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              // 1. Delete by session_id from Supabase chat_messages
              if (threadId && !threadId.startsWith('chat_')) {
                const { error: sessionErr } = await supabase
                  .from('chat_messages')
                  .delete()
                  .eq('session_id', threadId);

                if (sessionErr) {
                  console.warn('[Supabase Delete session_id Error]:', sessionErr.message);
                }
              }

              // 2. Also delete any messages matching the captured row IDs
              if (messageIds.length > 0) {
                const { error: idErr } = await supabase
                  .from('chat_messages')
                  .delete()
                  .in('id', messageIds);

                if (idErr) {
                  console.warn('[Supabase Delete IDs Error]:', idErr.message);
                }
              }

              // 3. Remove from pinned & custom titles
              const nextPinned = pinnedChatIds.filter((id) => id !== threadId);
              setPinnedChatIds(nextPinned);
              SecureStore.setItemAsync(PINNED_STORAGE_KEY, JSON.stringify(nextPinned)).catch(() => null);

              const nextTitles = { ...customTitles };
              delete nextTitles[threadId];
              setCustomTitles(nextTitles);
              SecureStore.setItemAsync(TITLES_STORAGE_KEY, JSON.stringify(nextTitles)).catch(() => null);

              // 4. Update local state
              setChatHistory((prev) => prev.filter((t) => t.id !== threadId));

              // If active chat was deleted, reset to new chat
              if (activeSessionId === threadId) {
                startNewChat();
              }
            } catch (err) {
              Alert.alert('Error', 'Failed to delete chat record.');
            }
          },
        },
      ]
    );
  };

  // ── Feedback & Actions ──────────────────────────────────────────────────
  const toggleFeedback = (msgId, type) => {
    setFeedback((prev) => ({
      ...prev,
      [msgId]: prev[msgId] === type ? null : type,
    }));
  };

  const handleCopy = (msgId, text) => {
    try {
      const clean = (text || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/<think>[\s\S]*/gi, '')
        .replace(/<\/think>/gi, '')
        .trim();
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(clean || text);
      }
    } catch {}
    setCopiedId(msgId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // ── Split text into natural chunks for Sarvam fallback (<= 100 chars each) ──
  const splitTextIntoChunks = (text, maxChunkLen = 100) => {
    if (!text) return [];
    // Split on sentence & natural clause boundaries: '.', '!', '?', '।', ',', ';', '\n'
    const sentenceRegex = /[^.!?।,;\n]+[.!?।,;\n]+|[^.!?।,;\n]+$/g;
    const rawSentences = text.match(sentenceRegex) || [text];
    const chunks = [];
    let currentChunk = '';

    for (let s of rawSentences) {
      const sentence = s.trim();
      if (!sentence) continue;
      if ((currentChunk + ' ' + sentence).trim().length <= maxChunkLen) {
        currentChunk = (currentChunk + ' ' + sentence).trim();
      } else {
        if (currentChunk) chunks.push(currentChunk);
        if (sentence.length > maxChunkLen) {
          const words = sentence.split(/\s+/);
          let subChunk = '';
          for (let w of words) {
            if ((subChunk + ' ' + w).trim().length <= maxChunkLen) {
              subChunk = (subChunk + ' ' + w).trim();
            } else {
              if (subChunk) chunks.push(subChunk);
              subChunk = w;
            }
          }
          currentChunk = subChunk;
        } else {
          currentChunk = sentence;
        }
      }
    }
    if (currentChunk) chunks.push(currentChunk);
    return chunks;
  };

  // ── Play one Sarvam chunk at a time (sequential, credit-saving queue) ────
  const playSarvamChunk = async (msgId, targetLang, chunkIndex) => {
    if (!isPlayingRef.current || currentAudioMsgIdRef.current !== msgId) return;
    const queue = sarvamQueueRef.current;
    if (chunkIndex >= queue.length) {
      // Entire message completed
      isPlayingRef.current = false;
      setPlayingAudioId(null);
      setPausedAudioId(null);
      currentAudioMsgIdRef.current = null;
      sarvamQueueRef.current = [];
      return;
    }

    const chunkText = queue[chunkIndex];
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setAudioLoadingId(msgId);

    try {
      const res = await fetch(`${API_BASE_URL}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: chunkText, language: targetLang }),
        signal: controller.signal,
      });

      if (controller.signal.aborted || !isPlayingRef.current) return;

      if (res.ok) {
        const data = await res.json();
        const audioBase64 = data.audio_base64 || data.audio;
        if (audioBase64 && !controller.signal.aborted && isPlayingRef.current) {
          if (audioPlayerRef.current) {
            try {
              audioPlayerRef.current.pause();
              audioPlayerRef.current.remove();
            } catch (e) {}
            audioPlayerRef.current = null;
          }

          const audioUri = audioBase64.startsWith('data:')
            ? audioBase64
            : `data:audio/wav;base64,${audioBase64}`;
          const player = createAudioPlayer({ uri: audioUri });
          audioPlayerRef.current = player;

          player.addListener('playbackStatusUpdate', (status) => {
            if (status?.didJustFinish) {
              // Current chunk finished: ONLY fetch next chunk if user is still actively listening!
              if (currentAudioMsgIdRef.current === msgId && isPlayingRef.current) {
                const nextIndex = chunkIndex + 1;
                currentChunkIndexRef.current = nextIndex;
                playSarvamChunk(msgId, targetLang, nextIndex);
              }
            }
          });

          player.play();
          setPlayingAudioId(msgId);
          setPausedAudioId(null);
          return;
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.warn('Sarvam chunk error:', err);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setAudioLoadingId(null);
      }
    }

    // Fallback if fetch was interrupted or failed
    if (currentAudioMsgIdRef.current === msgId && isPlayingRef.current && !audioPlayerRef.current) {
      isPlayingRef.current = false;
      setPlayingAudioId(null);
      setPausedAudioId(null);
    }
  };

  // ── Fallback: Play via Sarvam API with 100-character chunking (credit-saving) ──
  const startSarvamFallback = (msgId, cleanedText, targetLang = 'od') => {
    // 100-character chunking to minimize credit usage and start playback instantly
    const chunks = splitTextIntoChunks(cleanedText, 100);
    if (!chunks.length) return;

    audioModeRef.current = 'sarvam';
    sarvamLangRef.current = targetLang;
    sarvamQueueRef.current = chunks;
    currentChunkIndexRef.current = 0;
    isPlayingRef.current = true;
    currentAudioMsgIdRef.current = msgId;

    playSarvamChunk(msgId, targetLang, 0);
  };

  // ── Clean text specifically for crystal-clear, smooth on-device TTS with natural pauses ──
  const cleanTextForSpeech = (rawText, isOdia = false) => {
    if (!rawText) return '';

    // 1. Strip reasoning blocks, code fences, links, and emojis
    let text = rawText
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/<think>[\s\S]*/gi, '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F100}-\u{1F64F}\u{1F680}-\u{1F6FF}]/gu, '')
      .replace(/AgroIntel(\s+AI\s+Assistant)?\s*[-–:]?\s*/gi, '')
      .replace(/\([a-zA-Z\s]+\)/g, '');

    // 2. Process line-by-line: insert strong pauses after headings, lists, and table rows
    const rawLines = text.split('\n');
    const processedLines = [];

    for (let rawLine of rawLines) {
      let line = rawLine.trim();
      if (!line) continue;

      // Skip markdown table dividers (e.g. |---|---|)
      if (/^[|\s:–—\u2212-]+$/.test(line) && /[-–—\u2212]{2,}/.test(line)) {
        continue;
      }

      // Convert table data rows ("| A | B | C |") into spoken clause: "A: B, C."
      if (line.includes('|')) {
        const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
        if (cells.length >= 2) {
          line = cells[0] + ': ' + cells.slice(1).join(', ');
        }
      }

      const isHeading =
        line.startsWith('#') ||
        (line.startsWith('**') && line.endsWith('**') && line.length < 55) ||
        /^(\d+[\.\)])\s+[A-Za-z\u0B00-\u0B7F\u0900-\u097F]/.test(line);

      // Strip markdown glyphs
      line = line
        .replace(/^#+\s*/, '')
        .replace(/^[•\-\*]\s*/, '')
        .replace(/^[0-9]+[\.\)]\s*/, '')
        .replace(/[*#`_~>|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (!line) continue;

      // Ensure headings and list items end with strong punctuation to force TTS breathing pause
      const lastChar = line.slice(-1);
      const isOdiaPunct = lastChar === '।' || lastChar === '!' || lastChar === '?';
      const isEngPunct = lastChar === '.' || lastChar === '!' || lastChar === '?';

      if (isOdia) {
        if (!isOdiaPunct && !isEngPunct) {
          line = line + ' । ';
        } else {
          line = line + ' ';
        }
      } else {
        if (!isEngPunct) {
          line = line + (isHeading ? '. ... ' : '. ');
        } else {
          line = line + (isHeading ? ' ... ' : ' ');
        }
      }

      processedLines.push(line);
    }

    let cleaned = processedLines.join(' ');

    cleaned = cleaned
      .replace(/[–—]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();

    // If Odia, translate common stray English agricultural terms for natural phonetic pronunciation
    if (isOdia) {
      cleaned = cleaned
        .replace(/\bseed\b/gi, 'ବିହନ')
        .replace(/\bseeds\b/gi, 'ବିହନ')
        .replace(/\bspray\b/gi, 'ସ୍ପ୍ରେ')
        .replace(/\bfertilizer\b/gi, 'ଖତ ଓ ସାର')
        .replace(/\bpesticide\b/gi, 'କୀଟନାଶକ')
        .replace(/\bfungicide\b/gi, 'ଫଙ୍ଗିସାଇଡ୍')
        .replace(/\bfarmer\b/gi, 'କୃଷକ')
        .replace(/\bhelp\b/gi, 'ସାହାଯ୍ୟ')
        .replace(/\bpH\b/g, 'ପି ଏଚ୍')
        .replace(/\bha\b/gi, 'ହେକ୍ଟର')
        .replace(/\bkg\b/gi, 'କିଲୋଗ୍ରାମ')
        .replace(/\bDAT\b/gi, 'ରୋପଣ ଦିନ')
        .replace(/\bAI\b/gi, 'ଏଆଇ')
        .replace(/\bAssistant\b/gi, 'ସହାୟକ');
    }

    return cleaned;
  };

  const handleSpeak = async (msgId, text) => {
    // 1. If currently playing this message -> PAUSE IT
    if (playingAudioId === msgId) {
      isPlayingRef.current = false;
      try {
        Speech.stop();
      } catch (e) {}
      if (audioPlayerRef.current) {
        try {
          audioPlayerRef.current.pause();
        } catch (err) {}
      }
      setPlayingAudioId(null);
      setPausedAudioId(msgId);
      return;
    }

    // 2. If currently fetching audio for this message -> CANCEL IT
    if (audioLoadingId === msgId) {
      isPlayingRef.current = false;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      setAudioLoadingId(null);
      setPlayingAudioId(null);
      setPausedAudioId(null);
      return;
    }

    // 3. If audio is paused on this exact message -> RESUME PLAYBACK
    if (currentAudioMsgIdRef.current === msgId) {
      isPlayingRef.current = true;
      if (audioModeRef.current === 'sarvam') {
        // Resume Sarvam audio player or continue from current chunk
        if (audioPlayerRef.current) {
          try {
            audioPlayerRef.current.play();
            setPlayingAudioId(msgId);
            setPausedAudioId(null);
            return;
          } catch (e) {}
        }
        playSarvamChunk(msgId, sarvamLangRef.current || 'od', currentChunkIndexRef.current || 0);
        return;
      }

      // Resume on-device Speech
      try {
        Speech.stop();
        Speech.speak(cleanTextRef.current, {
          language: speechLocaleRef.current,
          rate: 0.88,
          pitch: 1.0,
          onStart: () => setPlayingAudioId(msgId),
          onDone: () => {
            isPlayingRef.current = false;
            setPlayingAudioId(null);
            setPausedAudioId(null);
            currentAudioMsgIdRef.current = null;
          },
          onStopped: () => {
            isPlayingRef.current = false;
          },
          onError: (e) => {
            console.warn('Resume speech error:', e);
            if (speechLocaleRef.current === 'or-IN') {
              hasOdiaVoiceRef.current = false;
              startSarvamFallback(msgId, cleanTextRef.current, 'od');
            } else {
              isPlayingRef.current = false;
              setPlayingAudioId(null);
              setPausedAudioId(null);
              currentAudioMsgIdRef.current = null;
            }
          },
        });
        setPlayingAudioId(msgId);
        setPausedAudioId(null);
        return;
      } catch (err) {
        console.warn('Resume speech error:', err);
        if (speechLocaleRef.current === 'or-IN') {
          hasOdiaVoiceRef.current = false;
          startSarvamFallback(msgId, cleanTextRef.current, 'od');
          return;
        }
      }
    }

    // 4. Starting fresh speech for this or another message -> Stop previous audio
    stopAudio();

    // Smart language detection matching user requirements
    const containsOdia = /[\u0B00-\u0B7F]/.test(text);
    const containsHindi = /[\u0900-\u097F]/.test(text);
    const isOdia = containsOdia || lang === 'od';
    const isHindi = containsHindi || lang === 'hi';

    const cleaned = cleanTextForSpeech(text, isOdia);
    if (!cleaned) return;
    cleanTextRef.current = cleaned;

    // ── 5. ODIA LANGUAGE HANDLING ──────────────────────────────────────────
    // Step A: First check if the device has native Odia TTS
    // Step B: If device HAS TTS -> use expo-speech (100% Free, ₹0 Sarvam API cost)
    // Step C: If device DOES NOT HAVE TTS -> automatically fall back to Sarvam API with 100-character chunking
    if (isOdia) {
      if (hasOdiaVoiceRef.current === null) {
        hasOdiaVoiceRef.current = await checkDeviceHasOdiaVoice();
      }

      if (!hasOdiaVoiceRef.current) {
        console.log('[TTS] Device lacks native Odia TTS. Falling back to Sarvam API with 100-character chunking.');
        startSarvamFallback(msgId, cleaned, 'od');
        return;
      }

      console.log('[TTS] Device has native Odia TTS. Speaking via expo-speech (or-IN).');
      speechLocaleRef.current = 'or-IN';
      audioModeRef.current = 'speech';
      isPlayingRef.current = true;
      currentAudioMsgIdRef.current = msgId;
      setPlayingAudioId(msgId);
      setPausedAudioId(null);
      setAudioLoadingId(null);

      try {
        Speech.stop();
        Speech.speak(cleaned, {
          language: 'or-IN',
          rate: 0.88,
          pitch: 1.0,
          onStart: () => setPlayingAudioId(msgId),
          onDone: () => {
            isPlayingRef.current = false;
            setPlayingAudioId(null);
            setPausedAudioId(null);
            currentAudioMsgIdRef.current = null;
          },
          onStopped: () => {
            isPlayingRef.current = false;
          },
          onError: (e) => {
            console.warn('[Speech] Device Odia TTS failed:', e, '-> Falling back to Sarvam API with 100 chunking');
            hasOdiaVoiceRef.current = false;
            startSarvamFallback(msgId, cleaned, 'od');
          },
        });
      } catch (err) {
        console.warn('[Speech] Device Odia TTS invocation error:', err, '-> Falling back to Sarvam API with 100 chunking');
        hasOdiaVoiceRef.current = false;
        startSarvamFallback(msgId, cleaned, 'od');
      }
      return;
    }

    // ── 6. HINDI & ENGLISH ON-DEVICE SPEECH (100% Free) ───────────────────
    const speechLocale = isHindi ? 'hi-IN' : 'en-US';
    speechLocaleRef.current = speechLocale;
    audioModeRef.current = 'speech';

    isPlayingRef.current = true;
    currentAudioMsgIdRef.current = msgId;
    setPlayingAudioId(msgId);
    setPausedAudioId(null);
    setAudioLoadingId(null);

    try {
      Speech.stop();
      Speech.speak(cleaned, {
        language: speechLocale,
        rate: 0.88,
        pitch: 1.0,
        onStart: () => setPlayingAudioId(msgId),
        onDone: () => {
          isPlayingRef.current = false;
          setPlayingAudioId(null);
          setPausedAudioId(null);
          currentAudioMsgIdRef.current = null;
        },
        onStopped: () => {
          isPlayingRef.current = false;
        },
        onError: (e) => {
          console.warn('Speech error for locale', speechLocale, e);
          isPlayingRef.current = false;
          setPlayingAudioId(null);
          setPausedAudioId(null);
          currentAudioMsgIdRef.current = null;
        },
      });
    } catch (err) {
      console.warn('Speech speak error:', err);
      isPlayingRef.current = false;
      setPlayingAudioId(null);
    }
  };

  // ── Send Message ────────────────────────────────────────────────────────
  const sendMessage = async (promptOverride) => {
    const textToSend = (promptOverride || input).trim();
    if (!textToSend || loading) return;

    setInput('');
    const userMsgId = `u_${Date.now()}`;
    const userMsg = { id: userMsgId, role: 'user', content: textToSend };
    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setLoading(true);

    const currentSid = activeSessionId;

    // Send query to AI backend (backend saves both query & bot response to Supabase)
    try {
      const historyPayload = messages.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = await fetch(`${API_BASE_URL}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Id': userId,
        },
        body: JSON.stringify({
          message: textToSend,
          history: historyPayload,
          user_id: userId,
          mode: 'General',
          language: lang,
          session_id: currentSid,
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      const botReply = data.reply || data.response || 'No response received from advisor.';

      const botMsg = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: botReply,
      };

      setMessages([...updatedMessages, botMsg]);

      // Optimistically update chatHistory so drawer shows clean title immediately
      setChatHistory((prev) => {
        const cleanTitle = extractCleanTitle(textToSend);
        const existingIdx = prev.findIndex((t) => t.id === currentSid);
        if (existingIdx >= 0) {
          const updated = [...prev];
          const prevTitle = updated[existingIdx].title;
          const hasInvalidTitle =
            !prevTitle || prevTitle.startsWith('<think') || prevTitle.includes('<think');
          updated[existingIdx] = {
            ...updated[existingIdx],
            title: hasInvalidTitle ? cleanTitle : prevTitle,
            messages: [...(updated[existingIdx].messages || []), userMsg, botMsg],
            timestamp: Date.now(),
          };
          return updated.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        } else {
          return [
            {
              id: currentSid,
              title: cleanTitle,
              messages: [userMsg, botMsg],
              messageIds: [],
              createdAt: new Date().toISOString(),
              timestamp: Date.now(),
            },
            ...prev,
          ];
        }
      });

      // Refresh chats list in drawer after background DB save
      setTimeout(() => {
        fetchChatsFromSupabase();
      }, 500);
    } catch (err) {
      console.warn('[Chat Error]:', err);
      Alert.alert(
        'Backend Connection',
        `Could not reach ${API_BASE_URL}.\n\nEnsure Uvicorn is running with:\nuvicorn main:app --reload --host 0.0.0.0 --port 8000`,
        [{ text: 'OK' }]
      );
    } finally {
      setLoading(false);
    }
  };

  // ── Sync in-order transcribed chunks to input state ────────────────────
  const syncChunkResultsToInput = useCallback(() => {
    const sortedIndices = Object.keys(chunkResultsRef.current)
      .map(Number)
      .sort((a, b) => a - b);

    const fullSpokenText = sortedIndices
      .map((idx) => chunkResultsRef.current[idx])
      .filter(Boolean)
      .join(' ')
      .trim();

    if (fullSpokenText) {
      const base = initialInputTextRef.current.trim();
      const combined = base ? `${base} ${fullSpokenText}` : fullSpokenText;
      setInput(combined);
    }
  }, []);

  // ── Serialized Chunk Upload Queue (Prevents Android file lock collisions) ──
  const uploadQueueRef = useRef(Promise.resolve());

  // ── Async Background Dispatch to Groq Whisper ─────────────────────────
  const sendChunkToWhisperAsync = useCallback(
    async (uri, index) => {
      if (!uri) return;
      inFlightCountRef.current += 1;
      setIsTranscribing(true);

      const filename = `chunk_${index}.m4a`;
      const mimeType = 'audio/m4a';
      const langCode = lang === 'auto' ? '' : lang;
      const fileUri = Platform.OS === 'android' && !uri.startsWith('file://') ? `file://${uri}` : uri;

      const uploadOnce = () => {
        return new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', `${API_BASE_URL}/api/stt/upload`);
          xhr.timeout = 25000;

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                resolve(JSON.parse(xhr.responseText));
              } catch (e) {
                resolve({ transcript: xhr.responseText });
              }
            } else {
              reject(new Error(`Server returned status ${xhr.status}`));
            }
          };
          xhr.ontimeout = () => reject(new Error('STT upload timed out'));
          xhr.onerror = () => reject(new Error('Network error on STT upload'));

          const formData = new FormData();
          formData.append('file', {
            uri: fileUri,
            name: filename,
            type: mimeType,
          });
          if (langCode) {
            formData.append('language', langCode);
          }
          xhr.send(formData);
        });
      };

      try {
        let data = null;
        try {
          data = await uploadOnce();
        } catch (firstErr) {
          console.warn(`[STT Chunk #${index}] First upload attempt failed: ${firstErr.message}. Retrying in 400ms...`);
          await new Promise((r) => setTimeout(r, 400));
          data = await uploadOnce();
        }

        if (data?.transcript) {
          const text = data.transcript.trim();
          const lower = text.toLowerCase();
          const isJunk =
            lower.includes('thank you for watching') ||
            lower.includes('subtitles by') ||
            lower.includes('amara.org') ||
            lower === '.' ||
            lower === '...' ||
            lower === 'you' ||
            lower === 'bye';

          if (text && !isJunk) {
            console.log(`[Whisper Chunk #${index} Transcribed]:`, text);
            chunkResultsRef.current[index] = text;
            syncChunkResultsToInput();
          }
        }
      } catch (err) {
        console.warn(`[STT Chunk #${index} Error]:`, err.message);
      } finally {
        inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
        if (inFlightCountRef.current === 0 && !isSessionActiveRef.current) {
          setIsTranscribing(false);
        }
      }
    },
    [lang, syncChunkResultsToInput]
  );

  const enqueueChunkUpload = useCallback((uri, index) => {
    uploadQueueRef.current = uploadQueueRef.current
      .then(() => sendChunkToWhisperAsync(uri, index))
      .catch((err) => {
        console.warn(`[STT Queue Error Chunk #${index}]:`, err.message);
      });
  }, [sendChunkToWhisperAsync]);

  // ── Cut Current Chunk & Immediately Start Next Recording ───────────────
  const cutAndContinueRecording = useCallback(async () => {
    if (isCuttingChunkRef.current || !isSessionActiveRef.current) return;
    isCuttingChunkRef.current = true;

    const thisChunkIndex = chunkIndexRef.current;
    chunkIndexRef.current += 1;

    try {
      const chunkUri = audioRecorder.uri;
      await audioRecorder.stop();

      // Allow Android OS 250ms to flush AAC header and release file handle cleanly
      await new Promise((r) => setTimeout(r, 250));

      // If user is still speaking/in session, instantly start recording chunk N+1!
      if (isSessionActiveRef.current) {
        hasSpokenInChunkRef.current = false;
        lastVoiceTimeRef.current = 0;
        chunkStartTimeRef.current = Date.now();
        await audioRecorder.prepareToRecordAsync();
        audioRecorder.record();
      }

      // Fire off chunk to Whisper via queue so uploads are sequenced in order
      const targetUri = chunkUri || audioRecorder.uri;
      if (targetUri) {
        enqueueChunkUpload(targetUri, thisChunkIndex);
      }
    } catch (cutErr) {
      console.warn('[Cut Chunk Error]:', cutErr);
    } finally {
      isCuttingChunkRef.current = false;
    }
  }, [audioRecorder, enqueueChunkUpload]);

  // ── Periodic Voice Activity Detection (VAD) Ticker ─────────────────────
  const runVoiceActivityTicker = useCallback(() => {
    if (checkIntervalRef.current) {
      clearInterval(checkIntervalRef.current);
    }

    checkIntervalRef.current = setInterval(async () => {
      if (!isSessionActiveRef.current || isCuttingChunkRef.current) return;

      try {
        const status = audioRecorder.getStatus();
        if (!status || !status.isRecording) return;

        const metering = status.metering;
        const now = Date.now();
        const duration = status.durationMillis || (now - chunkStartTimeRef.current);

        // Adaptive Noise Floor Tracking
        if (metering !== undefined && metering !== null && metering > -120) {
          if (metering < baselineNoiseRef.current) {
            // Immediately lower baseline if room is quieter
            baselineNoiseRef.current = metering;
          } else {
            // Slowly adapt to rising background noise
            baselineNoiseRef.current = baselineNoiseRef.current * 0.95 + metering * 0.05;
          }
        }

        // Voice detection: phone speech is -16 to -2 dB.
        // Ambient room noise is typically -24 to -35 dB.
        // Dynamic threshold requires sound to be at least 7 dB above noise floor AND >= -18 dB.
        const speechThreshold = Math.max(-18, (baselineNoiseRef.current || -40) + 7);
        const isSpeaking = metering !== undefined && metering !== null && metering > speechThreshold;

        if (isSpeaking) {
          hasSpokenInChunkRef.current = true;
          lastVoiceTimeRef.current = now;
        }

        const silenceDuration =
          hasSpokenInChunkRef.current && lastVoiceTimeRef.current > 0
            ? now - lastVoiceTimeRef.current
            : 0;

        // CUT CONDITIONS:
        // 1. Natural Pause: User spoke in this chunk and has now paused for >= 1500ms (1.5s), with chunk >= 1000ms
        const pauseDetected = hasSpokenInChunkRef.current && silenceDuration >= 1500 && duration >= 1000;

        // 2. Max sentence ceiling: 7 seconds of continuous speech without a pause
        const safetyCeiling = duration >= 7000 && hasSpokenInChunkRef.current;

        if (pauseDetected || safetyCeiling) {
          console.log(
            `[VAD] Pause cut triggered! (silence: ${silenceDuration}ms, chunk: ${duration}ms, reason: ${pauseDetected ? 'pause' : 'max_duration'}) -> Dispatching Chunk #${chunkIndexRef.current}`
          );
          await cutAndContinueRecording();
        }
      } catch (tickerErr) {
        console.warn('[VAD Ticker Error]:', tickerErr);
      }
    }, 150);
  }, [audioRecorder, cutAndContinueRecording]);

  // ── Voice Input (STT via Groq Whisper with VAD Chunking) ───────────────
  const startVoiceRecording = async () => {
    stopAudio();
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) {
        Alert.alert('Permission Denied', 'Microphone access is required for voice input.');
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      // Initialize session tracking
      initialInputTextRef.current = input || '';
      chunkResultsRef.current = {};
      chunkIndexRef.current = 0;
      hasSpokenInChunkRef.current = false;
      lastVoiceTimeRef.current = 0;
      chunkStartTimeRef.current = Date.now();
      baselineNoiseRef.current = -45;
      isCuttingChunkRef.current = false;
      isSessionActiveRef.current = true;
      inFlightCountRef.current = 0;

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();

      setIsRecording(true);
      runVoiceActivityTicker();
    } catch (err) {
      console.warn('Voice record error:', err);
      Alert.alert('Recording Error', err.message || 'Could not access the microphone.');
      isSessionActiveRef.current = false;
      setIsRecording(false);
    }
  };

  const stopVoiceRecording = async () => {
    if (!isSessionActiveRef.current) return;
    isSessionActiveRef.current = false;
    setIsRecording(false);

    if (checkIntervalRef.current) {
      clearInterval(checkIntervalRef.current);
      checkIntervalRef.current = null;
    }

    try {
      const status = audioRecorder.getStatus();
      const duration = status?.durationMillis || (Date.now() - chunkStartTimeRef.current);
      const finalUri = audioRecorder.uri;

      await audioRecorder.stop();
      await new Promise((r) => setTimeout(r, 250));

      // If user spoke during the final segment, dispatch final chunk
      if (hasSpokenInChunkRef.current && finalUri && duration > 400) {
        const finalIndex = chunkIndexRef.current;
        chunkIndexRef.current += 1;
        enqueueChunkUpload(finalUri, finalIndex);
      }

      // Wait for all in-flight and queued chunk uploads to finish
      await uploadQueueRef.current;
    } catch (err) {
      console.warn('[Stop Voice Error]:', err);
    } finally {
      setIsTranscribing(false);
    }
  };

  // Process and sort threads: Pinned threads first, then newest
  const processedThreads = chatHistory.map((thread) => {
    const isPinned = pinnedChatIds.includes(thread.id);
    const displayTitle = customTitles[thread.id] || thread.title;
    return {
      ...thread,
      title: displayTitle,
      isPinned,
    };
  });

  const sortedThreads = [...processedThreads].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    return 0;
  });

  const isSelectedChatPinned = selectedChat ? pinnedChatIds.includes(selectedChat.id) : false;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg.primary} />

      {/* ── Minimalist Premium Header ── */}
      <ChatHeader
        onOpenDrawer={() => {
          fetchChatsFromSupabase();
          setDrawerOpen(true);
        }}
        onOpenLangModal={() => setLangModalOpen(true)}
        onNewChat={startNewChat}
        currentLang={lang}
      />

      {/* ── Language Selector Modal ── */}
      <LanguageModal
        visible={langModalOpen}
        onClose={() => setLangModalOpen(false)}
        currentLang={lang}
        onSelectLang={(code) => {
          setLang(code);
          setLangModalOpen(false);
        }}
      />

      {/* ── Slide Drawer (Chats & New Chat) ── */}
      <ChatDrawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onNewChat={startNewChat}
        threads={sortedThreads}
        activeSessionId={activeSessionId}
        loadingHistory={loadingHistory}
        onSelectThread={loadChatThread}
        onHoldThread={handleHoldChat}
      />

      {/* ── Hold/Long-Press Action Sheet Modal ── */}
      <ActionSheetModal
        visible={actionSheetVisible}
        onClose={() => setActionSheetVisible(false)}
        selectedChat={selectedChat}
        isPinned={isSelectedChatPinned}
        onTogglePin={handleTogglePin}
        onOpenRename={handleOpenRename}
        onDeleteChat={handleDeleteChat}
      />

      {/* ── Rename Conversation Modal Dialog ── */}
      <RenameModal
        visible={renameModalVisible}
        onClose={() => setRenameModalVisible(false)}
        renameText={renameText}
        onChangeRenameText={setRenameText}
        onSaveRename={handleSaveRename}
      />

      {/* ── Main Conversation Area (Starter State or Message Feed) ── */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      >
        <ChatMessageFeed
          messages={messages}
          loading={loading}
          flatListRef={flatListRef}
          onSelectSuggestion={(prompt) => sendMessage(prompt)}
          onSpeak={handleSpeak}
          playingAudioId={playingAudioId}
          audioLoadingId={audioLoadingId}
          pausedAudioId={pausedAudioId}
          feedback={feedback}
          onToggleFeedback={toggleFeedback}
          copiedId={copiedId}
          onCopy={handleCopy}
          onRetry={(prompt) => sendMessage(prompt)}
          onEditPrompt={(text) => setInput(text)}
        />

        {/* ── Floating Capsule Input Bar ── */}
        <ChatInputBar
          input={input}
          onChangeInput={setInput}
          onSend={() => sendMessage()}
          isRecording={isRecording}
          isTranscribing={isTranscribing}
          onToggleRecording={isRecording ? stopVoiceRecording : startVoiceRecording}
          loading={loading}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg.primary,
  },
});
