import React, { useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  ActivityIndicator,
  Animated,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export default function ChatInputBar({
  input = '',
  onChangeInput,
  onSend,
  isRecording = false,
  isTranscribing = false,
  onToggleRecording,
  loading = false,
}) {
  const hasText = input.trim().length > 0;

  // 4 Animated equalizer bars for Google-style listening animation
  const barAnim1 = useRef(new Animated.Value(6)).current;
  const barAnim2 = useRef(new Animated.Value(14)).current;
  const barAnim3 = useRef(new Animated.Value(8)).current;
  const barAnim4 = useRef(new Animated.Value(18)).current;
  const waveOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let loopAnim;
    if (isRecording) {
      Animated.timing(waveOpacity, {
        toValue: 1,
        duration: 250,
        useNativeDriver: false,
      }).start();

      loopAnim = Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(barAnim1, { toValue: 22, duration: 320, useNativeDriver: false }),
            Animated.timing(barAnim1, { toValue: 6, duration: 320, useNativeDriver: false }),
          ]),
          Animated.sequence([
            Animated.timing(barAnim2, { toValue: 28, duration: 420, useNativeDriver: false }),
            Animated.timing(barAnim2, { toValue: 8, duration: 420, useNativeDriver: false }),
          ]),
          Animated.sequence([
            Animated.timing(barAnim3, { toValue: 24, duration: 360, useNativeDriver: false }),
            Animated.timing(barAnim3, { toValue: 6, duration: 360, useNativeDriver: false }),
          ]),
          Animated.sequence([
            Animated.timing(barAnim4, { toValue: 20, duration: 280, useNativeDriver: false }),
            Animated.timing(barAnim4, { toValue: 8, duration: 280, useNativeDriver: false }),
          ]),
        ])
      );
      loopAnim.start();
    } else {
      Animated.timing(waveOpacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: false,
      }).start();
      barAnim1.setValue(6);
      barAnim2.setValue(14);
      barAnim3.setValue(8);
      barAnim4.setValue(18);
    }

    return () => {
      if (loopAnim) loopAnim.stop();
    };
  }, [isRecording]);

  let placeholderText = 'Message AgroIntel...';
  if (isRecording) {
    placeholderText = isTranscribing ? 'Typing your speech...' : 'Listening... Speak naturally';
  } else if (isTranscribing) {
    placeholderText = 'Finishing transcription with Whisper...';
  }

  return (
    <View style={styles.bottomBar}>
      {/* Google-style Listening Bar with 4-color animated waveform */}
      {isRecording && (
        <Animated.View style={[styles.googleListeningBar, { opacity: waveOpacity }]}>
          <View style={styles.googleWaveRow}>
            <Animated.View style={[styles.googleBar, { height: barAnim1, backgroundColor: '#4285F4' }]} />
            <Animated.View style={[styles.googleBar, { height: barAnim2, backgroundColor: '#EA4335' }]} />
            <Animated.View style={[styles.googleBar, { height: barAnim3, backgroundColor: '#FBBC05' }]} />
            <Animated.View style={[styles.googleBar, { height: barAnim4, backgroundColor: '#34A853' }]} />
          </View>
          <Text style={styles.googleListeningText}>
            {isTranscribing ? 'Listening & typing...' : 'Listening... Speak now'}
          </Text>
          <TouchableOpacity
            onPress={onToggleRecording}
            style={styles.googleStopChip}
            activeOpacity={0.7}
          >
            <Ionicons name="stop" size={12} color="#EF4444" />
            <Text style={styles.googleStopChipText}>Done</Text>
          </TouchableOpacity>
        </Animated.View>
      )}

      <View
        style={[
          styles.capsuleInput,
          isRecording && styles.capsuleInputRecording,
          isTranscribing && !isRecording && styles.capsuleInputTranscribing,
        ]}
      >
        {/* Left: Voice Recording Button */}
        <TouchableOpacity
          style={[
            styles.iconActionBtn,
            isRecording && styles.iconActionBtnActive,
            isTranscribing && !isRecording && styles.iconActionBtnTranscribing,
          ]}
          onPress={onToggleRecording}
          disabled={loading || (isTranscribing && !isRecording)}
          activeOpacity={0.7}
        >
          {isTranscribing && !isRecording ? (
            <ActivityIndicator size="small" color="#F59E0B" />
          ) : (
            <Ionicons
              name={isRecording ? 'stop-circle' : 'mic-outline'}
              size={22}
              color={isRecording ? '#EF4444' : '#64748B'}
            />
          )}
        </TouchableOpacity>

        {/* Input Field */}
        <TextInput
          style={styles.inputField}
          placeholder={placeholderText}
          placeholderTextColor={
            isRecording ? '#DC2626' : isTranscribing ? '#D97706' : '#94A3B8'
          }
          value={input}
          onChangeText={onChangeInput}
          multiline
          maxLength={1000}
          editable={!loading}
          returnKeyType="send"
          onSubmitEditing={hasText && !loading ? onSend : undefined}
        />

        {/* Right: Circular Send Button */}
        <TouchableOpacity
          style={[
            styles.sendCircleBtn,
            hasText && !loading && !isRecording && !isTranscribing && styles.sendCircleBtnActive,
          ]}
          onPress={onSend}
          disabled={!hasText || loading || isRecording || isTranscribing}
          activeOpacity={0.8}
        >
          {loading ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons
              name="arrow-up"
              size={18}
              color={hasText && !loading ? '#FFFFFF' : '#94A3B8'}
            />
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bottomBar: {
    paddingHorizontal: 14,
    paddingBottom: Platform.OS === 'ios' ? 10 : 10,
    paddingTop: 6,
    backgroundColor: '#F8FAFC',
  },
  googleListeningBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  googleWaveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 30,
    justifyContent: 'center',
  },
  googleBar: {
    width: 4,
    borderRadius: 2,
  },
  googleListeningText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginLeft: 8,
    flex: 1,
  },
  googleStopChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 4,
  },
  googleStopChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  capsuleInput: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingLeft: 6,
    paddingRight: 6,
    paddingVertical: 5,
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  capsuleInputRecording: {
    borderColor: '#EF4444',
    backgroundColor: '#FEF2F2',
    shadowColor: '#EF4444',
    shadowOpacity: 0.15,
  },
  capsuleInputTranscribing: {
    borderColor: '#F59E0B',
    backgroundColor: '#FFFBEB',
    shadowColor: '#F59E0B',
    shadowOpacity: 0.15,
  },
  iconActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconActionBtnActive: {
    backgroundColor: '#FEE2E2',
  },
  iconActionBtnTranscribing: {
    backgroundColor: '#FEF3C7',
  },
  inputField: {
    flex: 1,
    color: '#0F172A',
    fontSize: 14,
    maxHeight: 100,
    paddingHorizontal: 6,
    paddingVertical: Platform.OS === 'ios' ? 6 : 2,
  },
  sendCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendCircleBtnActive: {
    backgroundColor: '#16A34A',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
});
