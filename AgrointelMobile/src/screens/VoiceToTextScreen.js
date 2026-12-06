import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  Platform,
  Alert,
  ActivityIndicator,
  Share,
  Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  useAudioRecorder,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import * as Speech from 'expo-speech';
import { API_BASE_URL } from '../config';
import colors from '../theme/colors';

const LANGUAGES = [
  { id: 'auto', code: 'auto', label: 'Auto Detect', flag: '🌐', sample: 'Speak in any language...' },
  { id: 'hi', code: 'hi', label: 'Hindi (हिन्दी)', flag: '🇮🇳', sample: 'मेरी टमाटर की फसल में पत्तियां पीली हो रही हैं, क्या करूँ?' },
  { id: 'bn', code: 'bn', label: 'Bengali (বাংলা)', flag: '🇮🇳', sample: 'ধানের পাতায় বাদামী দাগ দেখা দিয়েছে, প্রতিকার কি?' },
  { id: 'te', code: 'te', label: 'Telugu (తెలుగు)', flag: '🇮🇳', sample: 'నా మొక్కజొన్న పంటకు పురుగుల నివారణ ఎలా చేయాలి?' },
  { id: 'ta', code: 'ta', label: 'Tamil (தமிழ்)', flag: '🇮🇳', sample: 'தக்காளி பயிரில் இலை சுருட்டை நோய் வராமல் தடுப்பது எப்படி?' },
  { id: 'mr', code: 'mr', label: 'Marathi (मराठी)', flag: '🇮🇳', sample: 'कांदा पिकावर करपा रोगाचा प्रादुर्भाव झाला आहे, उपाय सांगा.' },
  { id: 'gu', code: 'gu', label: 'Gujarati (ગુજરાતી)', flag: '🇮🇳', sample: 'કપાસના પાકમાં ગુલાબી ઇયળ નિયંત્રણ માટે શું કરવું?' },
  { id: 'kn', code: 'kn', label: 'Kannada (ಕನ್ನಡ)', flag: '🇮🇳', sample: 'ಆಲೂಗಡ್ಡೆ ಬೆಳೆ ರೋಗ ನಿಯಂತ್ರಣಕ್ಕೆ ಉತ್ತಮ ಔಷಧ ಯಾವುದು?' },
  { id: 'ml', code: 'ml', label: 'Malayalam (മലയാളം)', flag: '🇮🇳', sample: 'നെല്ലിലെ കീടങ്ങളെ നിയന്ത്രിക്കാൻ എന്താണ് ചെയ്യേണ്ടത്?' },
  { id: 'pa', code: 'pa', label: 'Punjabi (ਪੰਜਾਬੀ)', flag: '🇮🇳', sample: 'ਕਣਕ ਦੀ ਫਸਲ ਵਿੱਚ ਪੀਲੀ ਕੁੰਗੀ ਦੀ ਰੋਕਥਾਮ ਕਿਵੇਂ ਕਰੀਏ?' },
  { id: 'en', code: 'en', label: 'English', flag: '🇬🇧', sample: 'What is the recommended spray dosage for potato late blight?' },
  { id: 'or', code: 'or', label: 'Odia (ଓଡ଼ିଆ)', flag: '🇮🇳', sample: 'ଟମାଟୋ ଫସଲରେ ପତ୍ର ହଳଦିଆ ହୋଇଯାଉଛି, କଣ ପ୍ରତିକାର କରିବି?' },
];

export default function VoiceToTextScreen({ navigation }) {
  const [selectedLang, setSelectedLang] = useState(LANGUAGES[0]);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcription, setTranscription] = useState('');
  const [detectedModel, setDetectedModel] = useState('');
  const [detectedLang, setDetectedLang] = useState('');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isPlayingTTS, setIsPlayingTTS] = useState(false);

  // Timer reference
  const timerRef = useRef(null);

  // Pulse animation for recording
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const rippleAnim = useRef(new Animated.Value(0)).current;

  // Audio recorder from expo-audio with amplitude metering
  const RECORDING_CONFIG = useMemo(
    () => ({
      ...RecordingPresets.HIGH_QUALITY,
      isMeteringEnabled: true,
    }),
    []
  );
  const recorder = useAudioRecorder(RECORDING_CONFIG);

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
  const initialTextRef = useRef('');
  const baselineNoiseRef = useRef(-45);
  const uploadQueueRef = useRef(Promise.resolve());

  useEffect(() => {
    if (isRecording) {
      // Pulse animation loop
      Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(pulseAnim, {
              toValue: 1.15,
              duration: 700,
              useNativeDriver: true,
            }),
            Animated.timing(pulseAnim, {
              toValue: 1,
              duration: 700,
              useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.timing(rippleAnim, {
              toValue: 1,
              duration: 1400,
              useNativeDriver: true,
            }),
            Animated.timing(rippleAnim, {
              toValue: 0,
              duration: 0,
              useNativeDriver: true,
            }),
          ]),
        ])
      ).start();

      // Seconds counter
      timerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      pulseAnim.setValue(1);
      rippleAnim.setValue(0);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (checkIntervalRef.current) clearInterval(checkIntervalRef.current);
      isSessionActiveRef.current = false;
      try {
        Speech.stop();
      } catch (e) {}
    };
  }, [isRecording]);

  const formatTimer = (totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // ── Sync in-order transcribed chunks to state ──────────────────────────
  const syncChunkResultsToState = useCallback(() => {
    const sortedIndices = Object.keys(chunkResultsRef.current)
      .map(Number)
      .sort((a, b) => a - b);

    const fullSpokenText = sortedIndices
      .map((idx) => chunkResultsRef.current[idx])
      .filter(Boolean)
      .join(' ')
      .trim();

    if (fullSpokenText) {
      const base = initialTextRef.current.trim();
      const combined = base ? `${base} ${fullSpokenText}` : fullSpokenText;
      setTranscription(combined);
    }
  }, []);

  // ── Async Background Dispatch to Groq Whisper ─────────────────────────
  const sendChunkToWhisperAsync = useCallback(
    async (uri, index) => {
      if (!uri) return;
      inFlightCountRef.current += 1;
      setIsTranscribing(true);

      const langCode = selectedLang.code === 'auto' ? '' : selectedLang.code;
      const filename = `chunk_${index}.m4a`;
      const mimeType = 'audio/m4a';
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
            lower === '.' ||
            lower === '...' ||
            lower === 'you';

          if (text && !isJunk) {
            chunkResultsRef.current[index] = text;
            syncChunkResultsToState();
            if (data.model) setDetectedModel(data.model);
            if (data.language) setDetectedLang(data.language);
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
    [selectedLang.code, syncChunkResultsToState]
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
      const chunkUri = recorder.uri;
      await recorder.stop();

      // Allow Android OS 250ms to flush AAC header and release file handle cleanly
      await new Promise((r) => setTimeout(r, 250));

      if (isSessionActiveRef.current) {
        hasSpokenInChunkRef.current = false;
        lastVoiceTimeRef.current = 0;
        chunkStartTimeRef.current = Date.now();
        await recorder.prepareToRecordAsync();
        recorder.record();
      }

      const targetUri = chunkUri || recorder.uri;
      if (targetUri) {
        enqueueChunkUpload(targetUri, thisChunkIndex);
      }
    } catch (cutErr) {
      console.warn('[Cut Chunk Error]:', cutErr);
    } finally {
      isCuttingChunkRef.current = false;
    }
  }, [recorder, enqueueChunkUpload]);

  // ── Periodic Voice Activity Detection (VAD) Ticker ─────────────────────
  const runVoiceActivityTicker = useCallback(() => {
    if (checkIntervalRef.current) {
      clearInterval(checkIntervalRef.current);
    }

    checkIntervalRef.current = setInterval(async () => {
      if (!isSessionActiveRef.current || isCuttingChunkRef.current) return;

      try {
        const status = recorder.getStatus();
        if (!status || !status.isRecording) return;

        const metering = status.metering;
        const now = Date.now();
        const duration = status.durationMillis || (now - chunkStartTimeRef.current);

        // Adaptive Noise Floor Tracking
        if (metering !== undefined && metering !== null && metering > -120) {
          if (metering < baselineNoiseRef.current) {
            baselineNoiseRef.current = metering;
          } else {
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
  }, [recorder, cutAndContinueRecording]);

  const handleStartRecording = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Microphone Permission Required',
          'Please allow microphone access to record your voice for speech recognition.'
        );
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      setRecordingSeconds(0);
      initialTextRef.current = transcription || '';
      chunkResultsRef.current = {};
      chunkIndexRef.current = 0;
      hasSpokenInChunkRef.current = false;
      lastVoiceTimeRef.current = 0;
      chunkStartTimeRef.current = Date.now();
      baselineNoiseRef.current = -45;
      isCuttingChunkRef.current = false;
      isSessionActiveRef.current = true;
      inFlightCountRef.current = 0;

      await recorder.prepareToRecordAsync();
      recorder.record();
      setIsRecording(true);
      runVoiceActivityTicker();
    } catch (err) {
      console.error('Failed to start recording:', err);
      Alert.alert('Recording Error', err.message || 'Could not access the microphone.');
      isSessionActiveRef.current = false;
      setIsRecording(false);
    }
  };

  const handleStopRecording = async () => {
    if (!isSessionActiveRef.current) return;
    isSessionActiveRef.current = false;
    setIsRecording(false);

    if (checkIntervalRef.current) {
      clearInterval(checkIntervalRef.current);
      checkIntervalRef.current = null;
    }

    try {
      const status = recorder.getStatus();
      const duration = status?.durationMillis || (Date.now() - chunkStartTimeRef.current);
      const finalUri = recorder.uri;

      await recorder.stop();
      await new Promise((r) => setTimeout(r, 250));

      if (hasSpokenInChunkRef.current && finalUri && duration > 400) {
        const finalIndex = chunkIndexRef.current;
        chunkIndexRef.current += 1;
        enqueueChunkUpload(finalUri, finalIndex);
      }

      await uploadQueueRef.current;
    } catch (err) {
      console.error('Failed to stop/transcribe recording:', err);
      Alert.alert('Transcription Failed', err.message || 'Could not process audio.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleShare = async () => {
    if (!transcription.trim()) return;
    try {
      await Share.share({
        message: transcription,
        title: 'AgroIntel Voice Transcription',
      });
    } catch (e) {}
  };

  const handleSpeakTTS = () => {
    if (!transcription.trim()) return;

    if (isPlayingTTS) {
      Speech.stop();
      setIsPlayingTTS(false);
      return;
    }

    setIsPlayingTTS(true);
    // Determine language tag for expo-speech
    let speechLang = 'en-US';
    if (selectedLang.id === 'hi') speechLang = 'hi-IN';
    else if (selectedLang.id === 'bn') speechLang = 'bn-IN';
    else if (selectedLang.id === 'te') speechLang = 'te-IN';
    else if (selectedLang.id === 'ta') speechLang = 'ta-IN';
    else if (selectedLang.id === 'mr') speechLang = 'mr-IN';
    else if (selectedLang.id === 'gu') speechLang = 'gu-IN';
    else if (selectedLang.id === 'kn') speechLang = 'kn-IN';
    else if (selectedLang.id === 'ml') speechLang = 'ml-IN';
    else if (selectedLang.id === 'pa') speechLang = 'pa-IN';
    else if (selectedLang.id === 'or') speechLang = 'or-IN';

    Speech.speak(transcription, {
      language: speechLang,
      rate: 1.0,
      onDone: () => setIsPlayingTTS(false),
      onStopped: () => setIsPlayingTTS(false),
      onError: () => setIsPlayingTTS(false),
    });
  };

  const handleSendToChat = () => {
    if (!transcription.trim()) return;
    navigation.navigate('Chat', { initialQuery: transcription });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg.primary} />

      {/* Screen Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          activeOpacity={0.7}
        >
          <Ionicons name="arrow-back" size={22} color={colors.text.primary} />
        </TouchableOpacity>

        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>Voice to Text (STT)</Text>
          <View style={styles.badgeRow}>
            <View style={styles.modelBadge}>
              <Ionicons name="flash" size={11} color="#34D399" />
              <Text style={styles.modelBadgeText}>Groq Whisper v3 • Free</Text>
            </View>
          </View>
        </View>

        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Language Selection Header */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionLabel}>SPOKEN LANGUAGE</Text>
          <Text style={styles.sectionSub}>Select language or use Auto-Detect</Text>
        </View>

        {/* Horizontal Language Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.langList}
        >
          {LANGUAGES.map((lang) => {
            const isSelected = selectedLang.id === lang.id;
            return (
              <TouchableOpacity
                key={lang.id}
                style={[styles.langChip, isSelected && styles.langChipActive]}
                onPress={() => {
                  if (!isRecording && !isTranscribing) {
                    setSelectedLang(lang);
                  }
                }}
                activeOpacity={0.7}
                disabled={isRecording || isTranscribing}
              >
                <Text style={styles.langFlag}>{lang.flag}</Text>
                <Text
                  style={[
                    styles.langChipText,
                    isSelected && styles.langChipTextActive,
                  ]}
                >
                  {lang.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Microphone Recording Stage */}
        <View style={styles.recordingStage}>
          {/* Outer Ripple circle during recording */}
          {isRecording && (
            <Animated.View
              style={[
                styles.rippleCircle,
                {
                  transform: [
                    {
                      scale: rippleAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [1, 1.85],
                      }),
                    },
                  ],
                  opacity: rippleAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.6, 0],
                  }),
                },
              ]}
            />
          )}

          {/* Main Mic Button with Pulsing Scale */}
          <Animated.View
            style={[
              styles.micButtonWrap,
              { transform: [{ scale: pulseAnim }] },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.micButton,
                isRecording && styles.micButtonRecording,
                isTranscribing && styles.micButtonTranscribing,
              ]}
              onPress={isRecording ? handleStopRecording : handleStartRecording}
              disabled={isTranscribing}
              activeOpacity={0.8}
            >
              {isTranscribing ? (
                <ActivityIndicator size="large" color="#FFFFFF" />
              ) : (
                <Ionicons
                  name={isRecording ? 'stop' : 'mic'}
                  size={46}
                  color="#FFFFFF"
                />
              )}
            </TouchableOpacity>
          </Animated.View>

          {/* Status Text / Timer */}
          {isRecording ? (
            <View style={styles.statusBox}>
              <View style={styles.liveIndicator}>
                <View style={styles.liveDot} />
                <Text style={styles.liveText}>LISTENING (SPEAK NOW)</Text>
              </View>
              <Text style={styles.timerText}>{formatTimer(recordingSeconds)}</Text>
              <Text style={styles.timerHint}>Tap square to stop & transcribe</Text>
            </View>
          ) : isTranscribing ? (
            <View style={styles.statusBox}>
              <Text style={styles.statusTitleTranscribing}>
                Transcribing with Whisper...
              </Text>
              <Text style={styles.timerHint}>Processing speech in real-time</Text>
            </View>
          ) : (
            <View style={styles.statusBox}>
              <Text style={styles.statusTitle}>Tap Microphone to Speak</Text>
              <Text style={styles.timerHint}>
                Target: {selectedLang.label} ({selectedLang.flag})
              </Text>
            </View>
          )}
        </View>

        {/* Transcription Output Card */}
        <View style={styles.outputCard}>
          <View style={styles.outputHeader}>
            <View style={styles.outputHeaderLeft}>
              <Ionicons name="document-text-outline" size={18} color="#10B981" />
              <Text style={styles.outputTitle}>TRANSCRIPTION RESULT</Text>
            </View>
            {detectedModel ? (
              <View style={styles.speedBadge}>
                <Ionicons name="checkmark-circle" size={12} color="#10B981" />
                <Text style={styles.speedBadgeText}>Fast Whisper</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.outputBody}>
            {transcription ? (
              <Text style={styles.transcriptText}>{transcription}</Text>
            ) : (
              <Text style={styles.transcriptPlaceholder}>
                Your spoken text will appear here. Tap the microphone above, speak
                in your chosen language, and Groq Whisper will transcribe it
                instantly.
              </Text>
            )}
          </View>

          {/* Action Toolbar */}
          {transcription ? (
            <View style={styles.outputActions}>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={handleShare}
                activeOpacity={0.7}
              >
                <Ionicons name="share-outline" size={16} color="#34D399" />
                <Text style={styles.actionBtnText}>Share / Copy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionBtn}
                onPress={handleSpeakTTS}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={isPlayingTTS ? 'stop-circle-outline' : 'volume-high-outline'}
                  size={16}
                  color="#60A5FA"
                />
                <Text style={styles.actionBtnText}>
                  {isPlayingTTS ? 'Stop Audio' : 'Listen'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, styles.actionBtnPrimary]}
                onPress={handleSendToChat}
                activeOpacity={0.7}
              >
                <Ionicons name="chatbubble-ellipses-outline" size={16} color="#FFFFFF" />
                <Text style={styles.actionBtnTextPrimary}>Ask AI Chat</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* Practice / Sample Phrases to Test */}
        <View style={styles.sampleSection}>
          <View style={styles.sampleHeader}>
            <Ionicons name="sparkles-outline" size={16} color="#F59E0B" />
            <Text style={styles.sampleTitle}>TRY READING THIS SAMPLE</Text>
          </View>
          <View style={styles.sampleCard}>
            <Text style={styles.sampleText}>"{selectedLang.sample}"</Text>
            <Text style={styles.sampleHint}>
              Press mic, read this sentence aloud, and check how accurately it transcribes!
            </Text>
          </View>
        </View>

        {/* Technology Highlights */}
        <View style={styles.techInfoCard}>
          <View style={styles.techInfoRow}>
            <Ionicons name="hardware-chip-outline" size={20} color="#10B981" />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.techTitle}>Groq Whisper Large v3</Text>
              <Text style={styles.techDesc}>
                High-accuracy multilingual speech recognition running at blazing
                inference speed with zero API costs.
              </Text>
            </View>
          </View>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg.primary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
    backgroundColor: colors.bg.card,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bg.elevated,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  headerTitleWrap: {
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text.primary,
    letterSpacing: 0.3,
  },
  badgeRow: {
    marginTop: 3,
  },
  modelBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    gap: 4,
  },
  modelBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
    letterSpacing: 0.2,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  sectionHeader: {
    marginBottom: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#15803D',
    letterSpacing: 1.2,
  },
  sectionSub: {
    fontSize: 12,
    color: colors.text.muted,
    marginTop: 2,
  },
  langList: {
    gap: 8,
    paddingBottom: 14,
  },
  langChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.card,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border.default,
    gap: 6,
  },
  langChipActive: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  langFlag: {
    fontSize: 14,
  },
  langChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text.secondary,
  },
  langChipTextActive: {
    color: '#15803D',
    fontWeight: '700',
  },

  // Recording Stage
  recordingStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    position: 'relative',
  },
  rippleCircle: {
    position: 'absolute',
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    borderWidth: 2,
    borderColor: 'rgba(239, 68, 68, 0.5)',
  },
  micButtonWrap: {
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
  micButton: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: '#16A34A',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 4,
    borderColor: '#4ADE80',
  },
  micButtonRecording: {
    backgroundColor: '#EF4444',
    borderColor: '#F87171',
    shadowColor: '#EF4444',
  },
  micButtonTranscribing: {
    backgroundColor: '#F59E0B',
    borderColor: '#FBBF24',
    shadowColor: '#F59E0B',
  },
  statusBox: {
    alignItems: 'center',
    marginTop: 18,
  },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 6,
    marginBottom: 6,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444',
  },
  liveText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#DC2626',
    letterSpacing: 0.8,
  },
  timerText: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.text.primary,
    fontVariant: ['tabular-nums'],
  },
  statusTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text.primary,
  },
  statusTitleTranscribing: {
    fontSize: 16,
    fontWeight: '700',
    color: '#D97706',
  },
  timerHint: {
    fontSize: 12,
    color: colors.text.muted,
    marginTop: 4,
  },

  // Output Card
  outputCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  outputHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
    paddingBottom: 10,
    marginBottom: 12,
  },
  outputHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  outputTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.text.primary,
    letterSpacing: 0.8,
  },
  speedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    gap: 4,
  },
  speedBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
  },
  outputBody: {
    minHeight: 80,
    justifyContent: 'center',
  },
  transcriptText: {
    fontSize: 16,
    color: colors.text.primary,
    lineHeight: 24,
    fontWeight: '500',
  },
  transcriptPlaceholder: {
    fontSize: 13,
    color: colors.text.muted,
    lineHeight: 20,
    fontStyle: 'italic',
  },
  outputActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: colors.border.default,
    paddingTop: 12,
    marginTop: 12,
    gap: 8,
    flexWrap: 'wrap',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.elevated,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
    gap: 5,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.primary,
  },
  actionBtnPrimary: {
    backgroundColor: '#16A34A',
    borderColor: '#15803D',
  },
  actionBtnTextPrimary: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // Sample Section
  sampleSection: {
    marginBottom: 16,
  },
  sampleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  sampleTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#D97706',
    letterSpacing: 0.8,
  },
  sampleCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 14,
  },
  sampleText: {
    fontSize: 14,
    color: colors.text.primary,
    fontWeight: '600',
    lineHeight: 20,
  },
  sampleHint: {
    fontSize: 11,
    color: colors.text.muted,
    marginTop: 6,
  },

  // Tech Info
  techInfoCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 14,
  },
  techInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  techTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.primary,
  },
  techDesc: {
    fontSize: 11,
    color: colors.text.muted,
    marginTop: 2,
    lineHeight: 16,
  },
});
