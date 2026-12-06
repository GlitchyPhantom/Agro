import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Image,
  ActivityIndicator,
  Alert,
  Modal,
  FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import * as Speech from 'expo-speech';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useDrawer } from '../context/DrawerContext';
import { supabase } from '../lib/supabase';
import { API_BASE_URL } from '../config';
import colors from '../theme/colors';

export default function ScannerScreen() {
  const { user } = useAuth();
  const navigation = useNavigation();
  const route = useRoute();
  const { openDrawer } = useDrawer();

  // Params from navigation (e.g. from FarmPlots or PlotTimeline)
  const routeParams = route.params || {};

  const [imageUri, setImageUri] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [lang, setLang] = useState('en');
  const [translatedAdvisory, setTranslatedAdvisory] = useState(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Scan Mode: 'plot' (attached to specific farm plot) vs 'other' (quick / general scan)
  const initialMode = routeParams.mode || (routeParams.plotId ? 'plot' : 'plot');
  const [scanMode, setScanMode] = useState(initialMode);

  // Farm Plots state
  const [plots, setPlots] = useState([]);
  const [selectedPlotId, setSelectedPlotId] = useState(routeParams.plotId || '');
  const [plotPickerVisible, setPlotPickerVisible] = useState(false);

  // Re-Scan & Follow-Up State
  const [rescanScanId, setRescanScanId] = useState(routeParams.rescanScanId || null);
  const [targetDisease, setTargetDisease] = useState(routeParams.targetDisease || null);

  // Shed inventory deduction
  const [isDeducting, setIsDeducting] = useState(false);
  const [deductedStatus, setDeductedStatus] = useState(null);

  // Sync route params when navigated with new params
  useEffect(() => {
    if (routeParams.plotId) {
      setSelectedPlotId(routeParams.plotId);
      setScanMode('plot');
    }
    if (routeParams.mode) {
      setScanMode(routeParams.mode);
    }
    if (routeParams.rescanScanId) {
      setRescanScanId(routeParams.rescanScanId);
    }
    if (routeParams.targetDisease) {
      setTargetDisease(routeParams.targetDisease);
    }
  }, [routeParams.plotId, routeParams.mode, routeParams.rescanScanId, routeParams.targetDisease]);

  // Stop speech on unmount
  useEffect(() => {
    return () => {
      try {
        Speech.stop();
      } catch (e) { }
    };
  }, []);

  // Fetch plots for personalized treatment
  useEffect(() => {
    async function loadPlots() {
      if (!user?.id) return;
      try {
        const { data, error } = await supabase
          .from('farm_plots')
          .select('*')
          .eq('user_id', user.id);
        if (!error && data && data.length > 0) {
          setPlots(data);
          if (routeParams.plotId) {
            setSelectedPlotId(routeParams.plotId);
          } else if (!selectedPlotId) {
            setSelectedPlotId(data[0].id);
          }
        }
      } catch (err) {
        console.warn('Could not load plots in scanner:', err);
      }
    }
    loadPlots();
  }, [user?.id, routeParams.plotId]);

  const pickImage = async (useCamera = false) => {
    try {
      let res;
      if (useCamera) {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Denied', 'Camera permission is needed to take crop photos.');
          return;
        }
        res = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [4, 3],
          quality: 0.85,
        });
      } else {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Denied', 'Gallery permission is needed to select crop photos.');
          return;
        }
        res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [4, 3],
          quality: 0.85,
        });
      }

      if (!res.canceled && res.assets && res.assets.length > 0) {
        setImageUri(res.assets[0].uri);
        setResult(null);
        setTranslatedAdvisory(null);
        setDeductedStatus(null);
        try {
          Speech.stop();
        } catch (e) { }
        setIsSpeaking(false);
      }
    } catch (err) {
      console.warn('Image pick error:', err);
    }
  };

  const handleScan = async () => {
    if (!imageUri) return;
    setLoading(true);

    try {
      const filename = imageUri.split('/').pop() || 'leaf.jpg';
      const match = /\.(\w+)$/.exec(filename);
      const type = match ? `image/${match[1].toLowerCase()}` : 'image/jpeg';

      const currentPlot = plots.find((p) => p.id === selectedPlotId);

      const headers = {};
      if (user?.id) headers['X-User-Id'] = user.id;
      headers['X-Scan-Mode'] = scanMode;

      if (scanMode === 'plot' && selectedPlotId) {
        headers['X-Plot-Id'] = selectedPlotId;
        if (currentPlot?.plot_name) {
          headers['X-Plot-Name'] = encodeURIComponent(currentPlot.plot_name);
        }
        if (currentPlot?.crop) {
          headers['X-Plot-Crop'] = encodeURIComponent(currentPlot.crop);
        }
      } else {
        headers['X-Plot-Name'] = encodeURIComponent('Other');
      }

      // Prepare Native FormData
      const formData = new FormData();
      formData.append('file', {
        uri: imageUri,
        name: filename,
        type,
      });
      formData.append('scan_mode', scanMode);

      if (scanMode === 'plot' && selectedPlotId) {
        formData.append('plot_id', selectedPlotId);
        if (currentPlot?.plot_name) formData.append('plot_name', currentPlot.plot_name);
        if (currentPlot?.crop) formData.append('plot_crop', currentPlot.crop);
      } else {
        formData.append('plot_name', 'Other');
      }

      let data;
      try {
        const res = await fetch(`${API_BASE_URL}/api/predict`, {
          method: 'POST',
          headers,
          body: formData,
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || `Server returned status ${res.status}`);
        }

        data = await res.json();
      } catch (fetchErr) {
        console.warn('Fetch failed, trying XHR fallback:', fetchErr.message);

        // React Native XMLHttpRequest fallback
        data = await new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', `${API_BASE_URL}/api/predict`);
          if (user?.id) xhr.setRequestHeader('X-User-Id', user.id);
          xhr.setRequestHeader('X-Scan-Mode', scanMode);
          if (scanMode === 'plot' && selectedPlotId) {
            xhr.setRequestHeader('X-Plot-Id', selectedPlotId);
            if (currentPlot?.plot_name) {
              xhr.setRequestHeader('X-Plot-Name', encodeURIComponent(currentPlot.plot_name));
            }
            if (currentPlot?.crop) {
              xhr.setRequestHeader('X-Plot-Crop', encodeURIComponent(currentPlot.crop));
            }
          } else {
            xhr.setRequestHeader('X-Plot-Name', encodeURIComponent('Other'));
          }

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                resolve(JSON.parse(xhr.responseText));
              } catch (e) {
                resolve(xhr.responseText);
              }
            } else {
              try {
                const errJson = JSON.parse(xhr.responseText);
                reject(new Error(errJson.detail || `Server error (${xhr.status})`));
              } catch (e) {
                reject(new Error(`Server error (${xhr.status})`));
              }
            }
          };

          xhr.onerror = () => {
            reject(new Error('Network error. Check backend connection.'));
          };

          xhr.send(formData);
        });
      }

      setResult(data);

      // Step 3: Zero-Question Re-Scan Cure Logic (Exact match to Website)
      if (rescanScanId && user?.id) {
        const isHealthyLeaf =
          data.is_healthy || (data.primary_disease || '').toLowerCase().includes('healthy');

        if (isHealthyLeaf) {
          const curedAt = new Date().toISOString();

          // Patch backend status
          try {
            await fetch(`${API_BASE_URL}/api/history/${rescanScanId}/status`, {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                'X-User-Id': user.id,
              },
              body: JSON.stringify({ status: 'cured', cured_at: curedAt }),
            });
          } catch (e) { }

          // Update Supabase detection advisory
          try {
            const { data: row } = await supabase
              .from('detections')
              .select('advisory')
              .eq('id', rescanScanId)
              .single();

            let adv = {};
            if (row?.advisory) {
              adv = typeof row.advisory === 'object' ? { ...row.advisory } : JSON.parse(row.advisory || '{}');
            }
            adv.status = 'cured';
            adv.cured_at = curedAt;

            await supabase
              .from('detections')
              .update({ advisory: adv })
              .eq('id', rescanScanId);
          } catch (e) { }

          Alert.alert(
            '🎉 Cured Confirmed!',
            `Excellent news! ${targetDisease || 'Disease'} is confirmed CURED and automatically updated on your plot timeline!`,
            [
              {
                text: 'View Plot Timeline',
                onPress: () => {
                  if (data.plot_id || selectedPlotId) {
                    navigation.navigate('PlotTimeline', {
                      plotId: data.plot_id || selectedPlotId,
                      plotName: currentPlot?.plot_name || 'Plot',
                    });
                  }
                },
              },
              { text: 'OK', style: 'cancel' },
            ]
          );
        } else {
          Alert.alert(
            '🔬 Still in Observation',
            `Leaf still shows symptoms (${data.primary_disease?.replace(/___/g, ' - ')?.replace(/_/g, ' ')}). Kept in observation on your plot timeline.`
          );
        }
      }
    } catch (err) {
      Alert.alert('Scan Failed', err.message || 'Could not analyze image. Check backend connection.');
    } finally {
      setLoading(false);
    }
  };

  const handleLangChange = async (newLang) => {
    setLang(newLang);
    if (!result?.advisory || newLang === 'en') {
      setTranslatedAdvisory(null);
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/api/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: result.advisory,
          source_lang: 'en',
          target_lang: newLang,
        }),
      });
      if (res.ok) {
        const trans = await res.json();
        setTranslatedAdvisory(trans.translated_text);
      }
    } catch (err) {
      console.warn('Translation error:', err);
    }
  };

  const handleSpeak = (textToSpeak) => {
    if (!textToSpeak) return;

    if (isSpeaking) {
      try {
        Speech.stop();
      } catch (e) { }
      setIsSpeaking(false);
      return;
    }

    setIsSpeaking(true);
    const speechLang = lang === 'hi' ? 'hi-IN' : lang === 'te' ? 'te-IN' : lang === 'ta' ? 'ta-IN' : 'en-US';

    Speech.speak(textToSpeak, {
      language: speechLang,
      rate: 0.95,
      onDone: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false),
      onStopped: () => setIsSpeaking(false),
    });
  };

  const parseAdvisory = (text) => {
    if (!text) return null;
    try {
      const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  };

  const getDeductibleInfo = (pres) => {
    if (!pres || !pres.has_in_stock_remedy) return null;
    if (pres.deductible_item && pres.deductible_item.item_name) {
      return pres.deductible_item;
    }
    const matched = pres.matched_items?.[0] || 'Stored Medicine';
    const instr = pres.in_stock_instructions || '';
    const match = instr.match(/(\d+(?:\.\d+)?)\s*(g|kg|ml|l|liters|gm)\b/i);
    return {
      item_name: matched,
      dosage_amount: match ? parseFloat(match[1]) : 150,
      dosage_unit: match ? match[2].toLowerCase() : 'g',
    };
  };

  const handleDeductFromShed = async (deductible) => {
    if (!deductible || !user?.id) {
      if (!user?.id) Alert.alert('Sign In Needed', 'Please sign in to deduct medicines from your shed inventory.');
      return;
    }
    setIsDeducting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/inventory/deduct`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Id': user.id,
        },
        body: JSON.stringify({
          item_name: deductible.item_name,
          amount: deductible.dosage_amount,
          unit: deductible.dosage_unit || 'g',
          plot_id: selectedPlotId || result?.plot_id,
          scan_id: result?.scan_id,
          disease_name: result?.primary_disease,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setDeductedStatus({
          deducted: true,
          amount: deductible.dosage_amount,
          unit: deductible.dosage_unit || 'g',
          itemName: deductible.item_name,
          remaining: data.remaining_quantity,
        });
        Alert.alert(
          '✔️ Inventory Deducted',
          `Successfully deducted ${deductible.dosage_amount}${deductible.dosage_unit || 'g'} of ${deductible.item_name} from your shed.\n\nRemaining stock in shed: ${data.remaining_quantity} ${data.item?.unit || 'g'}.`
        );
      } else {
        const err = await res.json();
        Alert.alert('Deduction Error', err.detail || 'Could not deduct from inventory.');
      }
    } catch (e) {
      console.error('Deduction error:', e);
      Alert.alert('Connection Error', 'Network error connecting to shed inventory.');
    } finally {
      setIsDeducting(false);
    }
  };

  const renderMobileChemicalOptions = (treatments, matchedItems = []) => {
    if (!treatments) return null;
    const list = Array.isArray(treatments) ? treatments : [treatments];
    const matchedList = (matchedItems || []).map((m) => m.toLowerCase());

    return list.map((item, idx) => {
      const cleanText = item.replace(/^Option\s*\d+\s*:\s*/i, '').trim();
      const isMatched = matchedList.some((m) =>
        cleanText.toLowerCase().includes(m) || m.includes(cleanText.toLowerCase().split(' ')[0])
      );

      return (
        <View key={idx}>
          <View
            style={[
              styles.chemOptionCard,
              isMatched && styles.chemOptionCardMatched,
            ]}
          >
            <View style={styles.chemOptionHeader}>
              <View
                style={[
                  styles.chemOptionBadge,
                  isMatched && styles.chemOptionBadgeMatched,
                ]}
              >
                <Text
                  style={[
                    styles.chemOptionBadgeText,
                    isMatched && styles.chemOptionBadgeTextMatched,
                  ]}
                >
                  Option {idx + 1}
                </Text>
              </View>
              {isMatched ? (
                <View style={styles.chemInShedBadge}>
                  <Ionicons name="checkmark-circle" size={13} color="#15803D" />
                  <Text style={styles.chemInShedBadgeText}>
                    🟢 IN YOUR SHED (Recommended)
                  </Text>
                </View>
              ) : (
                <Text style={styles.chemBackupText}>Alternative Choice (Backup)</Text>
              )}
            </View>
            <Text style={styles.chemOptionBody}>{cleanText}</Text>
          </View>

          {idx < list.length - 1 && (
            <View style={styles.orDividerWrap}>
              <View style={styles.orDividerLine} />
              <View style={styles.orBadge}>
                <Text style={styles.orBadgeText}>— OR —</Text>
              </View>
              <View style={styles.orDividerLine} />
            </View>
          )}
        </View>
      );
    });
  };

  const resetScan = () => {
    setImageUri(null);
    setResult(null);
    setTranslatedAdvisory(null);
    setDeductedStatus(null);
    try {
      Speech.stop();
    } catch (e) { }
    setIsSpeaking(false);
  };

  const parsedAdv = result?.advisory ? parseAdvisory(result.advisory) : null;
  const diseaseName = result?.primary_disease || result?.disease || '';
  const isHealthy =
    result?.is_healthy ||
    diseaseName.toLowerCase().includes('healthy') ||
    result?.severity?.toLowerCase() === 'healthy';

  const selectedPlot = plots.find((p) => p.id === selectedPlotId) || result?.plot_info;
  const pres = parsedAdv?.personalized_prescription;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg.primary} />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerLeftWrap}>
          <TouchableOpacity
            style={styles.hamburgerBtn}
            onPress={openDrawer}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="menu-outline" size={24} color={colors.text.primary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle} numberOfLines={1}>Disease Scanner</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Re-Scan / Follow-Up Active Banner (when following up from Plot Timeline) */}
        {!result && rescanScanId && (
          <View style={styles.rescanBanner}>
            <View style={styles.rescanIconBox}>
              <Text style={{ fontSize: 18 }}>🔬</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rescanBannerTitle}>Follow-Up Re-Scan: Checking Recovery</Text>
              <Text style={styles.rescanBannerSub}>
                Target Disease: <Text style={styles.rescanDiseaseText}>{targetDisease || 'Disease'}</Text>. If this leaf scan is healthy, it will automatically be marked as <Text style={styles.rescanCuredText}>CURED</Text> on your plot timeline without asking any questions.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.cancelRescanBtn}
              onPress={() => {
                setRescanScanId(null);
                setTargetDisease(null);
              }}
              activeOpacity={0.7}
            >
              <Ionicons name="close" size={14} color="#15803D" />
            </TouchableOpacity>
          </View>
        )}

        {/* Scan Mode Selector: Registered Farm Plot vs Quick / Other Plant Scan */}
        {!result && (
          <View style={styles.modeCard}>
            {/* Mode Switch Tabs */}
            <View style={styles.modeTabsRow}>
              <TouchableOpacity
                style={[styles.modeTab, scanMode === 'plot' && styles.modeTabActive]}
                onPress={() => setScanMode('plot')}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="location"
                  size={14}
                  color={scanMode === 'plot' ? '#FFFFFF' : colors.accent.bright}
                />
                <Text
                  style={[
                    styles.modeTabText,
                    scanMode === 'plot' && styles.modeTabTextActive,
                  ]}
                >
                  My Farm Plots
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modeTab, scanMode === 'other' && styles.modeTabActive]}
                onPress={() => setScanMode('other')}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="globe-outline"
                  size={14}
                  color={scanMode === 'other' ? '#FFFFFF' : colors.accent.bright}
                />
                <Text
                  style={[
                    styles.modeTabText,
                    scanMode === 'other' && styles.modeTabTextActive,
                  ]}
                >
                  Other Plants
                </Text>
              </TouchableOpacity>
            </View>

            {/* Mode Detail Card */}
            {scanMode === 'plot' ? (
              <View style={styles.modeDetailBox}>
                <View style={styles.modeDetailHeader}>
                  <View style={styles.modeDetailIconBox}>
                    <Ionicons name="location" size={16} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modeDetailTag}>FIELD PLOT PRESCRIPTION</Text>
                    <Text style={styles.modeDetailDesc}>
                      Calculates exact spray dosage for your field acreage and logs treatment in your plot lifecycle timeline.
                    </Text>
                  </View>
                </View>

                {/* Plot Dropdown Picker Button */}
                <View style={styles.plotSelectorRow}>
                  <TouchableOpacity
                    style={styles.plotDropdown}
                    onPress={() => setPlotPickerVisible(true)}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="leaf-outline" size={15} color={colors.accent.bright} />
                    <Text style={styles.plotDropdownText} numberOfLines={1}>
                      {selectedPlot
                        ? `${selectedPlot.plot_name} (${selectedPlot.area} ${selectedPlot.area_unit || 'Acres'} - ${selectedPlot.crop || 'Crop'})`
                        : plots.length > 0
                          ? 'Select Farm Plot...'
                          : 'No Plots Found'}
                    </Text>
                    <Ionicons name="chevron-down" size={15} color={colors.text.muted} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.addPlotQuickBtn}
                    onPress={() => navigation.navigate('FarmPlots')}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="add" size={15} color={colors.accent.bright} />
                    <Text style={styles.addPlotQuickText}>Plots</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.modeDetailBox}>
                <View style={styles.modeDetailHeader}>
                  <View style={[styles.modeDetailIconBox, { backgroundColor: '#0284C7' }]}>
                    <Ionicons name="globe-outline" size={16} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.modeDetailTag, { color: '#0284C7' }]}>
                      QUICK LEAF SCAN
                    </Text>
                    <Text style={styles.modeDetailDesc}>
                      Standard per-liter spray advice for garden vegetables, neighbor fields, or wild plants without affecting your farm records.
                    </Text>
                  </View>
                </View>
              </View>
            )}
          </View>
        )}

        {/* Upload Zone & Capture Section */}
        {!result ? (
          <View style={styles.uploadSection}>
            {imageUri ? (
              <View style={styles.previewContainer}>
                <Image source={{ uri: imageUri }} style={styles.previewImage} resizeMode="cover" />
                <View style={styles.previewOverlayActions}>
                  <TouchableOpacity
                    style={styles.previewChangeBtn}
                    onPress={() => pickImage(false)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="refresh" size={15} color="#FFFFFF" />
                    <Text style={styles.previewChangeText}>Change Photo</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.dropZone}>
                <View style={styles.uploadIconCircle}>
                  <Ionicons name="cloud-upload-outline" size={36} color={colors.accent.bright} />
                </View>
                <Text style={styles.dropZoneTitle}>Capture or Upload Leaf</Text>
                <Text style={styles.dropZoneSubtitle}>
                  Take a clear photo of the diseased leaf in natural daylight
                </Text>

                <View style={styles.pickerButtonsRow}>
                  <TouchableOpacity
                    style={styles.btnCamera}
                    onPress={() => pickImage(true)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="camera" size={18} color="#FFFFFF" />
                    <Text style={styles.btnTextWhite}>Take Photo</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.btnGallery}
                    onPress={() => pickImage(false)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="images" size={18} color={colors.text.primary} />
                    <Text style={styles.btnTextDark}>Gallery</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {imageUri && (
              <View style={styles.analyzeActionsRow}>
                <TouchableOpacity
                  style={styles.btnResetSmall}
                  onPress={resetScan}
                  activeOpacity={0.8}
                >
                  <Text style={styles.btnResetSmallText}>Reset</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.btnAnalyze, loading && styles.btnDisabled]}
                  onPress={handleScan}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <>
                      <Ionicons name="sparkles" size={18} color="#FFFFFF" />
                      <Text style={styles.btnAnalyzeText}>Analyze with AI</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : (
          /* ── Results Section (Exact 1:1 match to Web) ─────────────────── */
          <View style={styles.resultsSection}>
            {/* Smart Zoom / Diagnostic Alert Banner */}
            {result.smart_alert && (
              <View style={styles.smartAlertCard}>
                <View style={styles.smartAlertHeader}>
                  <View style={styles.smartAlertIconCircle}>
                    <Text style={{ fontSize: 16 }}>🔍</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.smartAlertMessage}>
                      {result.smart_alert.message?.replace(/^[⚠️\s]+/, '')}
                    </Text>
                  </View>
                </View>
                {result.smart_alert.camera_tip && (
                  <View style={styles.smartAlertTipRow}>
                    <Text style={{ fontSize: 13 }}>📸</Text>
                    <Text style={styles.smartAlertTipText}>
                      {result.smart_alert.camera_tip}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* Crop Mismatch Guard Alert */}
            {result.crop_mismatch && (
              <View style={styles.cropMismatchBanner}>
                <Ionicons name="warning" size={18} color="#D97706" style={{ marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.cropMismatchTitle}>⚠️ Crop Mismatch Guard Active</Text>
                  <Text style={styles.cropMismatchText}>
                    {result.mismatch_message ||
                      'Detected leaf does not match your registered plot crop. Saved under General Scans to keep your plot timeline accurate.'}
                  </Text>
                  <Text style={styles.cropMismatchNote}>
                    Prescription dosage below is calculated as standard reference (1 Acre) to prevent corrupting Plot records.
                  </Text>
                </View>
              </View>
            )}

            {/* Verified Plot Match Pill */}
            {result.plot_id && selectedPlot && !result.crop_mismatch && (
              <View style={styles.verifiedPlotPill}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Ionicons name="checkmark-circle" size={16} color="#15803D" />
                  <Text style={styles.verifiedPlotText} numberOfLines={1}>
                    Verified Plot Match: <Text style={{ fontWeight: '800' }}>{selectedPlot.plot_name} ({selectedPlot.crop})</Text>
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() =>
                    navigation.navigate('PlotTimeline', {
                      plotId: selectedPlot.id,
                      plotName: selectedPlot.plot_name,
                    })
                  }
                  activeOpacity={0.7}
                >
                  <Text style={styles.verifiedPlotLink}>Timeline →</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Primary Result Card */}
            <View style={styles.primaryResultCard}>
              <View style={styles.primaryResultTop}>
                {imageUri && (
                  <Image
                    source={{ uri: imageUri }}
                    style={styles.resultThumbnail}
                    resizeMode="cover"
                  />
                )}
                <View style={styles.resultMeta}>
                  <View style={styles.diseaseTitleRow}>
                    <Ionicons
                      name={isHealthy ? 'checkmark-circle' : 'warning'}
                      size={20}
                      color={isHealthy ? '#10B981' : '#F59E0B'}
                    />
                    <Text style={styles.diseaseTitle} numberOfLines={2}>
                      {diseaseName.replace(/___/g, ' - ').replace(/_/g, ' ') || 'Leaf Analyzed'}
                    </Text>
                  </View>

                  <Text style={styles.confidenceText}>
                    Confidence:{' '}
                    <Text style={styles.confidenceVal}>
                      {result.primary_confidence || result.confidence || 95}%
                    </Text>
                  </Text>

                  <View
                    style={[
                      styles.severityBadge,
                      {
                        backgroundColor: isHealthy ? '#DCFCE7' : '#FEF3C7',
                        borderColor: isHealthy ? '#86EFAC' : '#FDE68A',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.severityBadgeText,
                        { color: isHealthy ? '#15803D' : '#B45309' },
                      ]}
                    >
                      {isHealthy
                        ? '✅ Healthy'
                        : `⚠️ ${(result.severity || 'Moderate').toUpperCase()}`}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Top-3 Predictions with styled percentage progress bars */}
              {result.predictions && result.predictions.length > 0 && (
                <View style={styles.predictionsContainer}>
                  <Text style={styles.predictionsSectionTitle}>TOP-3 PREDICTIONS</Text>
                  {result.predictions.map((pred, i) => {
                    const label = (pred.label || pred.class_name || '')
                      .replace(/___/g, ' - ')
                      .replace(/_/g, ' ');
                    const conf = Math.min(Math.round(pred.confidence || 0), 100);
                    return (
                      <View key={i} style={styles.predictionRow}>
                        <View style={styles.predLabelRow}>
                          <Text style={styles.predLabel} numberOfLines={1}>
                            {label}
                          </Text>
                          <Text style={styles.predPercent}>{conf}%</Text>
                        </View>
                        <View style={styles.predTrack}>
                          <View style={[styles.predBar, { width: `${conf}%` }]} />
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Audio Speech Bar */}
            {result.advisory && !isHealthy && (
              <View style={styles.audioBar}>
                <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
                  <Text style={styles.audioBarTitle}>Listen to Treatment Plan</Text>
                  <Text style={styles.audioBarSub}>
                    Read aloud in {lang.toUpperCase()}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.btnAudioPlay}
                  onPress={() =>
                    handleSpeak(
                      translatedAdvisory ||
                      pres?.in_stock_instructions ||
                      pres?.market_recommendation ||
                      result.advisory
                    )
                  }
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={isSpeaking ? 'stop-circle' : 'volume-high'}
                    size={18}
                    color="#FFFFFF"
                  />
                  <Text style={styles.btnAudioPlayText}>
                    {isSpeaking ? 'Stop' : 'Listen'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Personalized Farm Prescription Card (Exact Match to Web) */}
            {pres && (
              <View
                style={[
                  styles.presCard,
                  pres.has_in_stock_remedy ? styles.presCardMatch : styles.presCardMarket,
                ]}
              >
                <View style={styles.presHead}>
                  <View
                    style={[
                      styles.presIconBox,
                      {
                        backgroundColor: pres.has_in_stock_remedy ? '#15803D' : '#D97706',
                      },
                    ]}
                  >
                    <Ionicons
                      name={pres.has_in_stock_remedy ? 'shield-checkmark' : 'cart'}
                      size={22}
                      color="#FFFFFF"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View
                      style={[
                        styles.presBadge,
                        pres.has_in_stock_remedy
                          ? styles.presBadgeGreen
                          : styles.presBadgeYellow,
                      ]}
                    >
                      <Text
                        style={[
                          styles.presBadgeText,
                          { color: pres.has_in_stock_remedy ? '#15803D' : '#92400E' },
                        ]}
                      >
                        {pres.has_in_stock_remedy
                          ? '🟢 In-Stock Medicine Match • Money Saved'
                          : '🛒 Local Market Purchase Needed'}
                      </Text>
                    </View>
                    <Text style={styles.presTitle}>
                      {pres.has_in_stock_remedy
                        ? 'Personalized Plot Treatment Plan'
                        : 'Recommended Commercial Remedy'}
                    </Text>
                  </View>
                </View>

                {/* Target Plot Tag */}
                {selectedPlot && (
                  <View style={styles.presPlotTag}>
                    <Text style={styles.presPlotTagLabel}>Prescribed For: </Text>
                    <Text style={styles.presPlotTagVal}>
                      {selectedPlot.plot_name} ({selectedPlot.area} {selectedPlot.area_unit || 'Acres'} - {selectedPlot.crop || 'Plot'})
                    </Text>
                  </View>
                )}

                {/* Matched Items Pills */}
                {pres.has_in_stock_remedy &&
                  pres.matched_items &&
                  pres.matched_items.length > 0 && (
                    <View style={styles.matchedWrap}>
                      <Text style={styles.matchedHeader}>Use Stored Resource:</Text>
                      <View style={styles.matchedChips}>
                        {pres.matched_items.map((item, idx) => (
                          <View key={idx} style={styles.matchedChip}>
                            <Ionicons name="checkmark-circle" size={14} color="#15803D" />
                            <Text style={styles.matchedChipText}>{item}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  )}

                {/* Prescribed Instructions Box */}
                <View style={styles.presBox}>
                  <Text style={styles.presBoxText}>
                    {translatedAdvisory ||
                      (pres.has_in_stock_remedy
                        ? pres.in_stock_instructions
                        : pres.market_recommendation)}
                  </Text>
                </View>

                {/* One-Click Shed Auto Deduct Button */}
                {pres.has_in_stock_remedy && (() => {
                  const deductible = getDeductibleInfo(pres);
                  if (!deductible) return null;
                  const isDeducted = deductedStatus?.deducted;

                  return (
                    <View style={styles.deductCard}>
                      <View style={styles.deductTextWrap}>
                        <View style={styles.deductTitleRow}>
                          <Ionicons name="flask" size={15} color="#15803D" />
                          <Text style={styles.deductTitle}>One-Click Shed Auto-Deduct</Text>
                        </View>
                        <Text style={styles.deductDesc}>
                          {isDeducted
                            ? `Deducted ${deductedStatus.amount}${deductedStatus.unit} from shed. Current remaining: ${deductedStatus.remaining}${deductedStatus.unit}.`
                            : `Instantly deduct ${deductible.dosage_amount}${deductible.dosage_unit} ${deductible.item_name} from your shed stock.`}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[
                          styles.deductBtn,
                          isDeducted ? styles.deductBtnDone : styles.deductBtnActive,
                        ]}
                        disabled={isDeducted || isDeducting}
                        onPress={() => handleDeductFromShed(deductible)}
                        activeOpacity={0.8}
                      >
                        {isDeducting ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : isDeducted ? (
                          <>
                            <Ionicons name="checkmark-circle" size={16} color="#15803D" />
                            <Text style={styles.deductBtnTextDone}>
                              ✔️ {deductedStatus.amount}{deductedStatus.unit} Deducted from Shed
                            </Text>
                          </>
                        ) : (
                          <>
                            <Ionicons name="flask-outline" size={15} color="#FFFFFF" />
                            <Text style={styles.deductBtnText}>
                              🧪 Deduct {deductible.dosage_amount}{deductible.dosage_unit} {deductible.item_name} from Shed
                            </Text>
                          </>
                        )}
                      </TouchableOpacity>
                    </View>
                  );
                })()}

                {/* Footer connecting to Shed Inventory */}
                <View style={styles.presFooter}>
                  <View style={styles.presFooterLeft}>
                    <Ionicons name="cube-outline" size={14} color={colors.accent.bright} />
                    <Text style={styles.presFooterText}>Connected with your shed inventory</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => navigation.navigate('Inventory')}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.presFooterLink}>Manage Inventory</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Cause & Symptoms Card */}
            {parsedAdv && (parsedAdv.cause || parsedAdv.symptoms) && (
              <View style={styles.detailCard}>
                <View style={styles.detailCardHead}>
                  <Ionicons name="warning-outline" size={18} color="#F59E0B" />
                  <Text style={styles.detailCardTitle}>Cause & Symptoms</Text>
                </View>
                {parsedAdv.cause ? (
                  <Text style={styles.detailCardCause}>{parsedAdv.cause}</Text>
                ) : null}
                {Array.isArray(parsedAdv.symptoms) ? (
                  <View style={styles.bulletList}>
                    {parsedAdv.symptoms.map((s, i) => (
                      <View key={i} style={styles.bulletRow}>
                        <Text style={styles.bulletPoint}>•</Text>
                        <Text style={styles.bulletText}>{s}</Text>
                      </View>
                    ))}
                  </View>
                ) : typeof parsedAdv.symptoms === 'string' ? (
                  <Text style={styles.detailCardCause}>{parsedAdv.symptoms}</Text>
                ) : null}
              </View>
            )}

            {/* Organic Treatment Card */}
            {parsedAdv && parsedAdv.organic_treatment && (
              <View style={styles.detailCard}>
                <View style={styles.detailCardHead}>
                  <Ionicons name="leaf-outline" size={18} color="#10B981" />
                  <Text style={styles.detailCardTitle}>Organic Treatment</Text>
                </View>
                {Array.isArray(parsedAdv.organic_treatment) ? (
                  <View style={styles.bulletList}>
                    {parsedAdv.organic_treatment.map((t, i) => (
                      <View key={i} style={styles.bulletRow}>
                        <Text style={styles.bulletEmoji}>🌿</Text>
                        <Text style={styles.bulletText}>{t}</Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.detailCardCause}>
                    {parsedAdv.organic_treatment}
                  </Text>
                )}
              </View>
            )}

            {/* Chemical Treatment Card */}
            {parsedAdv && parsedAdv.chemical_treatment && (
              <View style={styles.detailCard}>
                <View style={styles.detailCardHead}>
                  <Ionicons name="flask-outline" size={18} color="#2563EB" />
                  <Text style={styles.detailCardTitle}>Chemical Treatment (Fungicides)</Text>
                </View>

                {/* Safety Advisory Banner */}
                <View style={styles.safetyBanner}>
                  <Ionicons name="warning-outline" size={16} color="#D97706" style={{ marginTop: 2 }} />
                  <Text style={styles.safetyBannerText}>
                    <Text style={{ fontWeight: '800' }}>Safety Advisory:</Text> Choose <Text style={{ fontWeight: 'bold', textDecorationLine: 'underline' }}>ANY ONE</Text> option below. <Text style={{ fontWeight: 'bold' }}>DO NOT mix multiple chemicals together</Text> in one tank (prevents leaf scorch phytotoxicity).
                  </Text>
                </View>

                {renderMobileChemicalOptions(parsedAdv.chemical_treatment, pres?.matched_items)}
              </View>
            )}

            {/* Prevention Card */}
            {parsedAdv && parsedAdv.prevention && (
              <View style={styles.detailCard}>
                <View style={styles.detailCardHead}>
                  <Ionicons name="shield-outline" size={18} color="#34D399" />
                  <Text style={styles.detailCardTitle}>Prevention</Text>
                </View>
                {Array.isArray(parsedAdv.prevention) ? (
                  <View style={styles.bulletList}>
                    {parsedAdv.prevention.map((p, i) => (
                      <View key={i} style={styles.bulletRow}>
                        <Text style={styles.bulletEmoji}>🛡️</Text>
                        <Text style={styles.bulletText}>{p}</Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.detailCardCause}>{parsedAdv.prevention}</Text>
                )}
              </View>
            )}

            {/* Raw Text Advisory Fallback */}
            {!parsedAdv && result.advisory && (
              <View style={styles.detailCard}>
                <View style={styles.detailCardHead}>
                  <Ionicons name="sparkles" size={18} color={colors.accent.bright} />
                  <Text style={styles.detailCardTitle}>AI Advisory</Text>
                </View>
                <Text style={styles.detailCardCause}>
                  {translatedAdvisory || result.advisory}
                </Text>
              </View>
            )}

            {/* Bottom Actions */}
            <View style={styles.bottomActionsRow}>
              <TouchableOpacity
                style={styles.btnScanAnother}
                onPress={resetScan}
                activeOpacity={0.85}
              >
                <Ionicons name="refresh" size={16} color={colors.text.primary} />
                <Text style={styles.btnScanAnotherText}>Scan Another Leaf</Text>
              </TouchableOpacity>

              {scanMode === 'plot' && result?.plot_id && !result?.crop_mismatch && (
                <TouchableOpacity
                  style={styles.btnViewTimeline}
                  onPress={() =>
                    navigation.navigate('PlotTimeline', {
                      plotId: result.plot_id,
                      plotName: selectedPlot?.plot_name || 'Plot',
                    })
                  }
                  activeOpacity={0.85}
                >
                  <Ionicons name="analytics" size={16} color="#FFFFFF" />
                  <Text style={styles.btnViewTimelineText}>View in Plot Timeline</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Target Plot Modal Picker */}
      <Modal
        visible={plotPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPlotPickerVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Target Farm Plot</Text>
              <TouchableOpacity
                onPress={() => setPlotPickerVisible(false)}
                style={styles.modalCloseBtn}
              >
                <Ionicons name="close" size={20} color="#9CA3AF" />
              </TouchableOpacity>
            </View>

            <FlatList
              data={plots}
              keyExtractor={(item) => String(item.id)}
              ListEmptyComponent={
                <View style={{ padding: 20, alignItems: 'center' }}>
                  <Text style={{ color: colors.text.muted, fontSize: 13 }}>No registered farm plots found.</Text>
                </View>
              }
              renderItem={({ item }) => {
                const isSelected = selectedPlotId === item.id;
                return (
                  <TouchableOpacity
                    style={[styles.plotItem, isSelected && styles.plotItemActive]}
                    onPress={() => {
                      setSelectedPlotId(item.id);
                      setPlotPickerVisible(false);
                    }}
                    activeOpacity={0.75}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.plotItemName,
                          isSelected && styles.plotItemNameActive,
                        ]}
                      >
                        {item.plot_name}
                      </Text>
                      <Text style={styles.plotItemSub}>
                        {item.area} {item.area_unit || 'Acres'} • {item.crop || 'Crop'}
                      </Text>
                    </View>
                    {isSelected && (
                      <Ionicons name="checkmark-circle" size={20} color="#10B981" />
                    )}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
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
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.bg.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  headerLeftWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 10,
  },
  hamburgerBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.default,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    flexShrink: 0,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text.primary,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },

  // Re-scan Banner
  rescanBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  rescanIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  rescanBannerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#065F46',
    marginBottom: 2,
  },
  rescanBannerSub: {
    fontSize: 11,
    color: '#047857',
    lineHeight: 16,
  },
  rescanDiseaseText: {
    fontWeight: '800',
    textDecorationLine: 'underline',
  },
  rescanCuredText: {
    fontWeight: '800',
    color: '#15803D',
  },
  cancelRescanBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#D1FAE5',
    alignSelf: 'flex-start',
  },

  // Mode Card
  modeCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 12,
    marginBottom: 14,
  },
  modeTabsRow: {
    flexDirection: 'row',
    backgroundColor: colors.bg.elevated,
    borderRadius: 10,
    padding: 3,
    marginBottom: 10,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
  },
  modeTabActive: {
    backgroundColor: colors.accent.primary,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  modeTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text.muted,
  },
  modeTabTextActive: {
    color: '#FFFFFF',
  },
  modeDetailBox: {
    backgroundColor: colors.bg.elevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 10,
  },
  modeDetailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 8,
  },
  modeDetailIconBox: {
    width: 28,
    height: 28,
    borderRadius: 7,
    backgroundColor: colors.accent.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  modeDetailTag: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.accent.bright,
    letterSpacing: 0.6,
  },
  modeDetailDesc: {
    fontSize: 11,
    color: colors.text.muted,
    lineHeight: 15,
    marginTop: 2,
  },
  plotSelectorRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  plotDropdown: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bg.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  plotDropdownText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: colors.text.primary,
  },
  addPlotQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#DCFCE7',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  addPlotQuickText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803D',
  },

  // Upload Section
  uploadSection: {
    marginBottom: 14,
  },
  dropZone: {
    backgroundColor: colors.bg.card,
    borderRadius: 18,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.border.default,
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
  },
  uploadIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  dropZoneTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text.primary,
    marginBottom: 4,
  },
  dropZoneSubtitle: {
    fontSize: 12,
    color: colors.text.muted,
    textAlign: 'center',
    marginBottom: 18,
    lineHeight: 17,
  },
  pickerButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  btnCamera: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.accent.primary,
    paddingVertical: 12,
    borderRadius: 12,
  },
  btnGallery: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.default,
    paddingVertical: 12,
    borderRadius: 12,
  },
  btnTextWhite: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  btnTextDark: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.primary,
  },

  // Preview State
  previewContainer: {
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border.default,
    position: 'relative',
    height: 220,
    backgroundColor: '#000000',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewOverlayActions: {
    position: 'absolute',
    top: 10,
    right: 10,
  },
  previewChangeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  previewChangeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  analyzeActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  btnResetSmall: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.default,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnResetSmallText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.secondary,
  },
  btnAnalyze: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accent.primary,
    borderRadius: 12,
    paddingVertical: 12,
    shadowColor: colors.accent.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 3,
  },
  btnAnalyzeText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  btnDisabled: {
    opacity: 0.6,
  },

  // Results Section
  resultsSection: {
    gap: 14,
  },

  // Smart Zoom Alert
  smartAlertCard: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  smartAlertHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 6,
  },
  smartAlertIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#F59E0B',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  smartAlertMessage: {
    fontSize: 12,
    color: '#92400E',
    lineHeight: 17,
    fontWeight: '600',
  },
  smartAlertTipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  smartAlertTipText: {
    fontSize: 11,
    color: '#78350F',
    fontWeight: '600',
    flex: 1,
  },

  // Crop Mismatch Alert
  cropMismatchBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 14,
    padding: 12,
  },
  cropMismatchTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#B45309',
    marginBottom: 3,
  },
  cropMismatchText: {
    fontSize: 11,
    color: '#92400E',
    lineHeight: 16,
  },
  cropMismatchNote: {
    fontSize: 10.5,
    color: '#78350F',
    marginTop: 4,
    fontStyle: 'italic',
  },

  // Verified Plot Match Pill
  verifiedPlotPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  verifiedPlotText: {
    fontSize: 11.5,
    color: '#065F46',
    flex: 1,
  },
  verifiedPlotLink: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#15803D',
    textDecorationLine: 'underline',
  },

  // Primary Result Card
  primaryResultCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 14,
  },
  primaryResultTop: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  resultThumbnail: {
    width: 86,
    height: 86,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  resultMeta: {
    flex: 1,
    justifyContent: 'center',
  },
  diseaseTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  diseaseTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text.primary,
    flex: 1,
  },
  confidenceText: {
    fontSize: 12,
    color: colors.text.muted,
    marginBottom: 6,
  },
  confidenceVal: {
    fontWeight: '800',
    color: colors.accent.bright,
  },
  severityBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  severityBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
  },

  // Predictions Bars
  predictionsContainer: {
    borderTopWidth: 1,
    borderTopColor: colors.border.default,
    paddingTop: 10,
  },
  predictionsSectionTitle: {
    fontSize: 9.5,
    fontWeight: '800',
    color: colors.text.muted,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  predictionRow: {
    marginBottom: 8,
  },
  predLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  predLabel: {
    fontSize: 11.5,
    color: colors.text.secondary,
    flex: 1,
  },
  predPercent: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.accent.bright,
    marginLeft: 8,
  },
  predTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.bg.elevated,
    overflow: 'hidden',
  },
  predBar: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: colors.accent.primary,
  },

  // Audio Bar
  audioBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bg.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border.default,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  audioBarTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.text.primary,
  },
  audioBarSub: {
    fontSize: 10.5,
    color: colors.text.muted,
    marginTop: 1,
  },
  btnAudioPlay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.accent.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    flexShrink: 0,
  },
  btnAudioPlayText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },

  // Prescription Card
  presCard: {
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 14,
  },
  presCardMatch: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  presCardMarket: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  presHead: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  presIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  presBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    marginBottom: 4,
  },
  presBadgeGreen: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  presBadgeYellow: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
  },
  presBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  presTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text.primary,
  },
  presPlotTag: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.7)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
    marginBottom: 10,
  },
  presPlotTagLabel: {
    fontSize: 10.5,
    color: colors.text.muted,
  },
  presPlotTagVal: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.accent.bright,
  },
  matchedWrap: {
    marginBottom: 10,
  },
  matchedHeader: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.text.secondary,
    marginBottom: 5,
  },
  matchedChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  matchedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  matchedChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  presBox: {
    backgroundColor: colors.bg.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 12,
    marginBottom: 10,
  },
  presBoxText: {
    fontSize: 12.5,
    color: colors.text.primary,
    lineHeight: 18,
    fontWeight: '500',
  },
  deductCard: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
    gap: 8,
  },
  deductTextWrap: {
    gap: 2,
  },
  deductTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  deductTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#065F46',
  },
  deductDesc: {
    fontSize: 10.5,
    color: '#047857',
    lineHeight: 15,
  },
  deductBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  deductBtnActive: {
    backgroundColor: '#15803D',
  },
  deductBtnDone: {
    backgroundColor: '#D1FAE5',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  deductBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  deductBtnTextDone: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#065F46',
  },
  presFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.06)',
    paddingTop: 8,
  },
  presFooterLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  presFooterText: {
    fontSize: 10.5,
    color: colors.text.muted,
  },
  presFooterLink: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.accent.bright,
    textDecorationLine: 'underline',
  },

  // Detail Cards (Cause, Organic, Chemical, Prevention)
  detailCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 14,
  },
  detailCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 8,
  },
  detailCardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text.primary,
  },
  detailCardCause: {
    fontSize: 12.5,
    color: colors.text.secondary,
    lineHeight: 18,
  },
  bulletList: {
    gap: 5,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  bulletPoint: {
    fontSize: 13,
    color: colors.accent.primary,
    lineHeight: 17,
  },
  bulletEmoji: {
    fontSize: 12,
    lineHeight: 17,
  },
  bulletText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.text.secondary,
    lineHeight: 18,
  },

  // Chemical Options (OR Choice & Safety)
  safetyBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
  },
  safetyBannerText: {
    flex: 1,
    fontSize: 10.5,
    color: '#92400E',
    lineHeight: 15,
  },
  chemOptionCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
  },
  chemOptionCardMatched: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  chemOptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  chemOptionBadge: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  chemOptionBadgeMatched: {
    backgroundColor: '#DCFCE7',
  },
  chemOptionBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#475569',
    textTransform: 'uppercase',
  },
  chemOptionBadgeTextMatched: {
    color: '#15803D',
  },
  chemInShedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  chemInShedBadgeText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#15803D',
  },
  chemBackupText: {
    fontSize: 9.5,
    color: '#94A3B8',
    fontWeight: '500',
  },
  chemOptionBody: {
    fontSize: 11.5,
    color: '#1E293B',
    lineHeight: 16,
    fontWeight: '500',
  },
  orDividerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
  },
  orDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E2E8F0',
  },
  orBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    marginHorizontal: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  orBadgeText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#64748B',
    letterSpacing: 0.8,
  },

  // Bottom Actions
  bottomActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  btnScanAnother: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.bg.card,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderRadius: 12,
    paddingVertical: 12,
  },
  btnScanAnotherText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.primary,
  },
  btnViewTimeline: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.accent.primary,
    borderRadius: 12,
    paddingVertical: 12,
  },
  btnViewTimelineText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxHeight: 400,
    backgroundColor: colors.bg.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
    paddingBottom: 8,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text.primary,
  },
  modalCloseBtn: {
    padding: 4,
  },
  plotItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 6,
    backgroundColor: colors.bg.elevated,
  },
  plotItemActive: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  plotItemName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.primary,
  },
  plotItemNameActive: {
    color: colors.accent.bright,
  },
  plotItemSub: {
    fontSize: 11,
    color: colors.text.muted,
    marginTop: 1,
  },
});
