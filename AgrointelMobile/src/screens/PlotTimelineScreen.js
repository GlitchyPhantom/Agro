import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
  TextInput,
  ActivityIndicator,
  Alert,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { API_BASE_URL } from '../config';
import colors from '../theme/colors';

const COMMON_CROP_ICONS = {
  tomato: '🍅',
  potato: '🥔',
  rice: '🌾',
  paddy: '🌾',
  wheat: '🌾',
  corn: '🌽',
  maize: '🌽',
  cotton: '🌿',
  chili: '🌶️',
  pepper: '🌶️',
  sugarcane: '🎋',
  onion: '🧅',
  apple: '🍎',
  grape: '🍇',
  other: '🌱',
};

function getCropEmoji(cropName) {
  if (!cropName) return '🌱';
  const clean = cropName.toLowerCase().trim();
  for (const [key, emoji] of Object.entries(COMMON_CROP_ICONS)) {
    if (clean.includes(key)) return emoji;
  }
  return '🌱';
}

function calculateDaysSince(dateString) {
  if (!dateString) return null;
  const target = new Date(dateString);
  const now = new Date();
  const diffTime = now - target;
  const days = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return days >= 0 ? days : 0;
}

function parseScanAdvisory(adv) {
  if (!adv) return {};
  if (typeof adv === 'object') return adv;
  try {
    const cleaned = adv.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    return JSON.parse(cleaned);
  } catch {
    return { text: adv };
  }
}

function extractChemicalName(text) {
  if (!text) return '';
  let clean = text.replace(/^Option\s*\d+\s*:\s*/i, '').trim();
  clean = clean.replace(/^(spray|apply|use|mix)\s+/i, '').trim();
  const match = clean.match(/^([a-zA-Z0-9\s%]+?)(?:\s+(?:at|with|@|per|in|for|:|\()|$)/i);
  return match && match[1] ? match[1].trim() : clean.split(/\s+/).slice(0, 3).join(' ');
}

export default function PlotTimelineScreen({ route, navigation }) {
  const { plotId, plot: initialPlot } = route.params || {};
  const { user } = useAuth();

  const [plot, setPlot] = useState(initialPlot || null);
  const [scans, setScans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [inventory, setInventory] = useState([]);

  // Filter Pills State
  const [selectedFilter, setSelectedFilter] = useState('all');

  // Report Modal State
  const [selectedReportScan, setSelectedReportScan] = useState(null);

  // Manual Treatment Log Modal State
  const [treatmentModalScan, setTreatmentModalScan] = useState(null);
  const [isLoggingTreatment, setIsLoggingTreatment] = useState(false);
  const [manualOptionIndex, setManualOptionIndex] = useState(null);
  const [manualDoseInput, setManualDoseInput] = useState('');

  const loadPlotAndHistory = useCallback(async () => {
    if (!user?.id || !plotId) return;
    setLoading(true);

    let foundPlot = initialPlot || null;

    // 1. Fetch plot details if not passed or to refresh
    try {
      const { data, error } = await supabase
        .from('farm_plots')
        .select('*')
        .eq('id', plotId)
        .eq('user_id', user.id)
        .single();
      if (!error && data) {
        foundPlot = data;
      }
    } catch {}

    if (!foundPlot) {
      try {
        const res = await fetch(`${API_BASE_URL}/api/plots`, {
          headers: { 'X-User-Id': user.id },
        });
        if (res.ok) {
          const data = await res.json();
          foundPlot = (data.plots || []).find((p) => p.id === plotId);
        }
      } catch {}
    }

    setPlot(foundPlot);

    // 2. Fetch scans matching this plot
    try {
      let allScans = [];
      const res = await fetch(`${API_BASE_URL}/api/history`, {
        headers: { 'X-User-Id': user.id },
      }).catch(() => null);

      if (res && res.ok) {
        const data = await res.json();
        allScans = data.scans || [];
      } else {
        const { data } = await supabase
          .from('detections')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: true });
        if (data) allScans = data;
      }

      let plotScans = allScans.filter((s) => {
        const adv = typeof s.advisory === 'object' ? s.advisory : parseScanAdvisory(s.advisory);
        const sPlotId = s.plot_id || adv?.plot_id;
        const sPlotName = s.plot_name || adv?.plot_name;
        const isOther =
          adv?.scan_mode === 'other' ||
          s.scan_mode === 'other' ||
          sPlotName === 'Other' ||
          sPlotName === 'General' ||
          (!sPlotId && !sPlotName);

        if (isOther) return false;
        if (sPlotId && (sPlotId === plotId || String(sPlotId) === String(plotId))) return true;
        if (
          sPlotName &&
          foundPlot?.plot_name &&
          sPlotName.trim().toLowerCase() === foundPlot.plot_name.trim().toLowerCase()
        )
          return true;
        return false;
      });

      // Normalize status and treatments
      plotScans = plotScans.map((s) => {
        const adv = typeof s.advisory === 'object' ? s.advisory : parseScanAdvisory(s.advisory);
        return {
          ...s,
          status: s.status || adv?.status || null,
          cured_at: s.cured_at || adv?.cured_at || null,
          treatment_applied: s.treatment_applied || adv?.treatment_applied || adv?.treatment || null,
          deducted_item: s.deducted_item || adv?.deducted_item || null,
          deducted_amount: s.deducted_amount || adv?.deducted_amount || null,
        };
      });

      // Chronological sort
      plotScans.sort((a, b) => {
        const tA = new Date(a.scanned_at || a.created_at || 0).getTime();
        const tB = new Date(b.scanned_at || b.created_at || 0).getTime();
        return tA - tB;
      });

      setScans(plotScans);

      // 3. Load user's shed inventory
      try {
        const { data: invData } = await supabase
          .from('farm_inventory')
          .select('*')
          .eq('user_id', user.id);
        if (invData && invData.length > 0) {
          setInventory(invData);
        } else {
          const invRes = await fetch(`${API_BASE_URL}/api/inventory`, {
            headers: { 'X-User-Id': user.id },
          }).catch(() => null);
          if (invRes && invRes.ok) {
            const d = await invRes.json();
            setInventory(d.items || []);
          }
        }
      } catch {}
    } catch (err) {
      console.warn('Failed to load history for plot:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id, plotId, initialPlot]);

  useEffect(() => {
    loadPlotAndHistory();
  }, [loadPlotAndHistory]);

  const findInventoryItem = (query) => {
    if (!query || !inventory || inventory.length === 0) return null;
    const q = query.toLowerCase().trim();

    return (
      inventory.find((item) => {
        const name = (item.item_name || '').toLowerCase();
        const active = (item.active_ingredient || '').toLowerCase();
        return (
          name === q ||
          active === q ||
          (name.length > 2 && (name.includes(q) || q.includes(name))) ||
          (active && active.length > 2 && (active.includes(q) || q.includes(active)))
        );
      }) || null
    );
  };

  const handleSaveTreatment = async (scanId, medicationName, customDose = null) => {
    const trimmed = (medicationName || '').trim();
    if (!trimmed) {
      Alert.alert('Error', 'Please enter the medication name applied.');
      return;
    }

    const matchedItem = findInventoryItem(trimmed);
    if (!matchedItem) {
      Alert.alert(
        'Not in Shed Stock',
        `"${trimmed}" is not currently in your Shed Inventory. Please add it to your inventory first.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Go to Inventory',
            onPress: () => {
              setTreatmentModalScan(null);
              navigation.navigate('Inventory');
            },
          },
        ]
      );
      return;
    }

    const currentQty = parseFloat(matchedItem.quantity || 0);
    if (currentQty <= 0) {
      Alert.alert(
        'Out of Stock',
        `Your stock of "${matchedItem.item_name}" is empty (0 ${matchedItem.unit || 'g'}). Please restock it in your inventory.`
      );
      return;
    }

    setIsLoggingTreatment(true);
    const dateStr = new Date().toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
    const fullTreatment = `Applied ${matchedItem.item_name} (${dateStr})`;

    const plotAcreage = parseFloat(plot?.area) || 1.0;
    const defaultDose =
      customDose !== null && customDose !== undefined && !isNaN(parseFloat(customDose))
        ? Math.max(0.1, Math.min(currentQty, parseFloat(customDose)))
        : Math.min(currentQty, Math.round(plotAcreage * 150));
    const newQty = Math.max(0, Math.round((currentQty - defaultDose) * 100) / 100);
    const nowIso = new Date().toISOString();

    // 1. Optimistic update
    setScans((prev) =>
      prev.map((s) =>
        s.id === scanId
          ? {
              ...s,
              status: 'in_observation',
              treatment_applied: fullTreatment,
              deducted_at: nowIso,
              deducted_item: matchedItem.item_name,
              deducted_amount: `${defaultDose}${matchedItem.unit || 'g'}`,
            }
          : s
      )
    );

    setInventory((prev) =>
      prev.map((it) => (it.id === matchedItem.id ? { ...it, quantity: newQty } : it))
    );

    try {
      // 2. Update Supabase farm_inventory
      await supabase
        .from('farm_inventory')
        .update({ quantity: newQty, updated_at: nowIso })
        .eq('id', matchedItem.id)
        .eq('user_id', user.id);

      // Backend deduction endpoint
      await fetch(`${API_BASE_URL}/api/inventory/deduct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-Id': user.id },
        body: JSON.stringify({
          item_id: matchedItem.id,
          item_name: matchedItem.item_name,
          amount: defaultDose,
          unit: matchedItem.unit || 'g',
          plot_id: plot?.id,
          scan_id: scanId,
        }),
      }).catch(() => null);

      // 3. Update scan advisory in Supabase
      const { data: row } = await supabase
        .from('detections')
        .select('advisory')
        .eq('id', scanId)
        .single();

      let adv = {};
      if (row?.advisory) {
        adv = typeof row.advisory === 'object' ? { ...row.advisory } : parseScanAdvisory(row.advisory);
      }
      adv.status = 'in_observation';
      adv.treatment_applied = fullTreatment;
      adv.deducted_at = nowIso;
      adv.deducted_item = matchedItem.item_name;
      adv.deducted_amount = `${defaultDose}${matchedItem.unit || 'g'}`;

      await supabase.from('detections').update({ advisory: adv }).eq('id', scanId);

      Alert.alert(
        'Treatment Recorded! 💊',
        `Deducted ${defaultDose}${matchedItem.unit || 'g'} of ${matchedItem.item_name} from your shed inventory.`
      );
    } catch (e) {
      console.warn('Treatment save error:', e);
    } finally {
      setTreatmentModalScan(null);
      setManualOptionIndex(null);
      setManualDoseInput('');
      setIsLoggingTreatment(false);
    }
  };

  const handleMarkCured = async (scanId, diseaseTitle) => {
    const curedAt = new Date().toISOString();

    setScans((prev) =>
      prev.map((s) => (s.id === scanId ? { ...s, status: 'cured', cured_at: curedAt } : s))
    );

    try {
      await fetch(`${API_BASE_URL}/api/history/${scanId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-User-Id': user.id },
        body: JSON.stringify({ status: 'cured', cured_at: curedAt }),
      }).catch(() => null);

      const { data: row } = await supabase
        .from('detections')
        .select('advisory')
        .eq('id', scanId)
        .single();

      let adv = {};
      if (row?.advisory) {
        adv = typeof row.advisory === 'object' ? { ...row.advisory } : parseScanAdvisory(row.advisory);
      }
      adv.status = 'cured';
      adv.cured_at = curedAt;

      await supabase.from('detections').update({ advisory: adv }).eq('id', scanId);

      Alert.alert('Cured 🎉', `"${diseaseTitle}" has been marked as CURED!`);
    } catch (e) {
      console.warn('Mark cured error:', e);
    }
  };

  const handleSpeak = (text) => {
    if (!text) return;
    Speech.stop();
    Speech.speak(text, { language: 'en-US', rate: 0.95 });
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.centerContainer}>
        <ActivityIndicator size="large" color={colors.accent.primary} />
        <Text style={styles.loadingText}>Loading Plot Lifecycle Timeline...</Text>
      </SafeAreaView>
    );
  }

  if (!plot) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.notFoundBox}>
          <Ionicons name="alert-circle-outline" size={48} color={colors.text.muted} />
          <Text style={styles.notFoundTitle}>Plot Not Found</Text>
          <Text style={styles.notFoundSub}>The requested farm plot does not exist or was deleted.</Text>
          <TouchableOpacity style={styles.backBtnLarge} onPress={() => navigation.goBack()}>
            <Text style={styles.backBtnLargeText}>Back to Farm Plots</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const daysOld = calculateDaysSince(plot.sowing_date);
  const isHarvested = plot.status === 'harvested' || Boolean(plot.harvest_date);
  const emoji = getCropEmoji(plot.crop);

  // Filter map
  const filterPillMap = {};
  scans.forEach((s) => {
    const dName = (s.disease_name || s.disease || 'Crop Diagnosis').replace(/_/g, ' ');
    if (!filterPillMap[dName]) {
      filterPillMap[dName] = { name: dName, count: 0 };
    }
    filterPillMap[dName].count += 1;
  });
  const filterPills = Object.values(filterPillMap);

  const visibleScans = scans.filter((s) => {
    if (selectedFilter === 'all') return true;
    const dName = (s.disease_name || s.disease || 'Crop Diagnosis').replace(/_/g, ' ');
    return dName.toLowerCase() === selectedFilter.toLowerCase();
  });

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg.primary} />

      {/* Header Bar */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="arrow-back" size={22} color={colors.text.primary} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {plot.plot_name} Timeline
          </Text>
          <Text style={styles.headerSub}>
            {plot.crop} • {plot.area} {plot.area_unit || 'Acres'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.headerScanBtn}
          onPress={() =>
            navigation.navigate('MainTabs', {
              screen: 'Scanner',
              params: { plotId: plot.id, plotName: plot.plot_name },
            })
          }
        >
          <Ionicons name="scan" size={16} color="#FFFFFF" />
          <Text style={styles.headerScanBtnText}>Diagnose</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.scrollContent}>
        {/* Plot Info Banner */}
        <View style={styles.plotBanner}>
          <View style={styles.plotBannerLeft}>
            <View style={styles.plotAvatar}>
              <Text style={{ fontSize: 28 }}>{emoji}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.plotBannerTitle}>{plot.plot_name}</Text>
              <Text style={styles.plotBannerMeta}>
                {plot.crop} • {plot.soil_type || 'Loamy Soil'}
              </Text>
            </View>
          </View>
          <View style={styles.plotBannerRight}>
            <View style={styles.daysOldBadge}>
              <Text style={styles.daysOldBadgeText}>
                {daysOld !== null ? `Day ${daysOld}` : 'Active'}
              </Text>
            </View>
            <Text style={styles.areaBadgeText}>
              {plot.area} {plot.area_unit || 'Acres'}
            </Text>
          </View>
        </View>

        {/* Filter Pills Bar */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterBar}
        >
          <TouchableOpacity
            style={[styles.filterPill, selectedFilter === 'all' && styles.filterPillActive]}
            onPress={() => setSelectedFilter('all')}
          >
            <Text
              style={[styles.filterPillText, selectedFilter === 'all' && styles.filterPillTextActive]}
            >
              All Events
            </Text>
            <View
              style={[
                styles.filterCountBadge,
                selectedFilter === 'all' && styles.filterCountBadgeActive,
              ]}
            >
              <Text
                style={[
                  styles.filterCountText,
                  selectedFilter === 'all' && styles.filterCountTextActive,
                ]}
              >
                {scans.length}
              </Text>
            </View>
          </TouchableOpacity>

          {filterPills.map((pill) => {
            const isSelected = selectedFilter.toLowerCase() === pill.name.toLowerCase();
            return (
              <TouchableOpacity
                key={pill.name}
                style={[styles.filterPill, isSelected && styles.filterPillActive]}
                onPress={() => setSelectedFilter(pill.name)}
              >
                <Text
                  style={[styles.filterPillText, isSelected && styles.filterPillTextActive]}
                  numberOfLines={1}
                >
                  {pill.name}
                </Text>
                <View
                  style={[styles.filterCountBadge, isSelected && styles.filterCountBadgeActive]}
                >
                  <Text
                    style={[styles.filterCountText, isSelected && styles.filterCountTextActive]}
                  >
                    {pill.count}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Timeline Events */}
        <View style={styles.timelineWrapper}>
          {/* Milestone 1: Sowing Event */}
          <View style={styles.timelineItem}>
            <View style={[styles.timelineNode, { backgroundColor: '#15803D' }]}>
              <Ionicons name="leaf" size={14} color="#FFFFFF" />
            </View>
            <View style={styles.timelineCard}>
              <View style={styles.timelineCardTop}>
                <Text style={styles.sowingTitle}>🌱 SOWING / PLANTING MILESTONE</Text>
                <Text style={styles.sowingDate}>
                  {plot.sowing_date
                    ? new Date(plot.sowing_date).toLocaleDateString('en-IN', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : 'Day 1'}
                </Text>
              </View>
              <Text style={styles.timelineCardMain}>
                Planted {plot.crop} on {plot.soil_type || 'Loamy Soil'} ({plot.area}{' '}
                {plot.area_unit || 'Acres'})
              </Text>
              {plot.notes ? <Text style={styles.timelineCardNotes}>"{plot.notes}"</Text> : null}
            </View>
          </View>

          {/* Scans & Disease Events */}
          {visibleScans.map((scan, idx) => {
            const isHealthyScan = (scan.disease_name || scan.disease || '')
              .toLowerCase()
              .includes('healthy');
            const diseaseTitle = (scan.disease_name || scan.disease || 'Crop Diagnosis').replace(
              /_/g,
              ' '
            );
            const scanDate = scan.scanned_at || scan.created_at;
            const dateStr = scanDate
              ? new Date(scanDate).toLocaleDateString('en-IN', {
                  month: 'short',
                  day: 'numeric',
                })
              : 'Field Scan';

            const isCured = !isHealthyScan && (scan.status === 'cured' || Boolean(scan.cured_at));
            const isInObservation =
              !isHealthyScan &&
              !isCured &&
              (scan.status === 'in_observation' ||
                Boolean(scan.treatment_applied) ||
                Boolean(scan.deducted_at));
            const isUntreated = !isHealthyScan && !isCured && !isInObservation;

            const nodeBg = isHealthyScan || isCured ? '#15803D' : isInObservation ? '#D97706' : '#DC2626';

            return (
              <View key={idx} style={styles.timelineItem}>
                <View style={[styles.timelineNode, { backgroundColor: nodeBg }]}>
                  <Ionicons
                    name={isHealthyScan || isCured ? 'checkmark' : isInObservation ? 'time' : 'alert'}
                    size={13}
                    color="#FFFFFF"
                  />
                </View>

                <View
                  style={[
                    styles.timelineCard,
                    {
                      borderLeftWidth: 4,
                      borderLeftColor: nodeBg,
                    },
                  ]}
                >
                  <View style={styles.scanCardTopRow}>
                    {/* Thumbnail */}
                    {scan.image_url ? (
                      <TouchableOpacity
                        onPress={() => setSelectedReportScan(scan)}
                        activeOpacity={0.8}
                      >
                        <Image source={{ uri: scan.image_url }} style={styles.scanThumb} />
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.scanThumbPlaceholder}>
                        <Ionicons name="leaf-outline" size={20} color={colors.accent.primary} />
                      </View>
                    )}

                    {/* Disease Info */}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.scanDiseaseTitle} numberOfLines={1}>
                        {diseaseTitle}
                      </Text>
                      <View style={styles.scanMetaRow}>
                        <Text style={styles.scanDateText}>{dateStr}</Text>
                        {scan.confidence ? (
                          <Text style={styles.scanConfidenceText}>
                            • {Math.round(scan.confidence)}% Conf.
                          </Text>
                        ) : null}
                      </View>
                    </View>

                    {/* Status Badge */}
                    <View
                      style={[
                        styles.stagePill,
                        {
                          backgroundColor:
                            isHealthyScan || isCured
                              ? '#DCFCE7'
                              : isInObservation
                              ? '#FEF3C7'
                              : '#FEE2E2',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.stagePillText,
                          {
                            color:
                              isHealthyScan || isCured
                                ? '#15803D'
                                : isInObservation
                                ? '#B45309'
                                : '#B91C1C',
                          },
                        ]}
                      >
                        {isHealthyScan
                          ? 'Healthy'
                          : isCured
                          ? 'CURED'
                          : isInObservation
                          ? 'In Observation'
                          : 'Untreated'}
                      </Text>
                    </View>
                  </View>

                  {/* Actions Bar */}
                  <View style={styles.scanActionsRow}>
                    <TouchableOpacity
                      style={styles.viewReportBtn}
                      onPress={() => setSelectedReportScan(scan)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="document-text-outline" size={13} color={colors.accent.bright} />
                      <Text style={styles.viewReportBtnText}>View AI Report</Text>
                    </TouchableOpacity>

                    {isUntreated ? (
                      <TouchableOpacity
                        style={styles.applyRemedyBtn}
                        onPress={() => setTreatmentModalScan(scan)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="medkit-outline" size={13} color="#FFFFFF" />
                        <Text style={styles.applyRemedyBtnText}>Apply Remedy</Text>
                      </TouchableOpacity>
                    ) : isInObservation ? (
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          style={styles.reScanBtn}
                          onPress={() =>
                            navigation.navigate('MainTabs', {
                              screen: 'Scanner',
                              params: {
                                plotId: plot.id,
                                plotName: plot.plot_name,
                                mode: 'plot',
                                rescanScanId: scan.id,
                                targetDisease: diseaseTitle,
                              },
                            })
                          }
                          activeOpacity={0.8}
                        >
                          <Ionicons name="scan-outline" size={13} color="#FFFFFF" />
                          <Text style={styles.reScanBtnText}>Re-Scan</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.markCuredBtn}
                          onPress={() => handleMarkCured(scan.id, diseaseTitle)}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.markCuredBtnText}>Mark Cured</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>

                  {/* Medication Logged note */}
                  {scan.treatment_applied ? (
                    <View style={styles.treatmentNotice}>
                      <Ionicons name="checkmark-circle" size={13} color="#15803D" />
                      <Text style={styles.treatmentNoticeText} numberOfLines={1}>
                        {scan.treatment_applied}
                        {scan.deducted_amount ? ` (-${scan.deducted_amount})` : ''}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })}

          {/* Harvest Milestone */}
          {isHarvested ? (
            <View style={styles.timelineItem}>
              <View style={[styles.timelineNode, { backgroundColor: '#D97706' }]}>
                <Ionicons name="checkmark-done" size={14} color="#FFFFFF" />
              </View>
              <View style={[styles.timelineCard, { borderLeftWidth: 4, borderLeftColor: '#D97706' }]}>
                <Text style={styles.harvestTitle}>🌾 CROP HARVEST RECORDED</Text>
                <Text style={styles.timelineCardMain}>
                  Harvest recorded {plot.harvest_yield ? `(${plot.harvest_yield})` : ''}
                </Text>
                {plot.harvest_notes ? (
                  <Text style={styles.timelineCardNotes}>"{plot.harvest_notes}"</Text>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* AI Diagnostic Report Modal                                    */}
      {/* ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(selectedReportScan)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setSelectedReportScan(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.reportModalCard}>
            <View style={styles.reportModalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.reportModalTitle}>Diagnostic Report & Prescription</Text>
                <Text style={styles.reportModalSub}>
                  {plot.plot_name} ({plot.crop}, {plot.area} {plot.area_unit || 'Acres'})
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setSelectedReportScan(null)}
                style={styles.modalCloseBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={22} color={colors.text.muted} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.reportBody} showsVerticalScrollIndicator={false}>
              {selectedReportScan && (() => {
                const adv = parseScanAdvisory(selectedReportScan.advisory);
                const diseaseName = (
                  selectedReportScan.disease_name ||
                  selectedReportScan.disease ||
                  'Crop Diagnosis'
                ).replace(/_/g, ' ');
                const isHealthy =
                  diseaseName.toLowerCase().includes('healthy') ||
                  Boolean(selectedReportScan.is_healthy);

                const remedies = Array.isArray(adv.chemical_treatment)
                  ? adv.chemical_treatment
                  : adv.commercial_remedy
                  ? [adv.commercial_remedy]
                  : [
                      'Mancozeb 75% WP: 1.5g per liter of water (150g per 100L tank)',
                      'Chlorothalonil 75% WP: 1g per liter of water (100g per 100L tank)',
                    ];

                return (
                  <>
                    {/* Top Leaf Image + Disease Header */}
                    <View style={styles.reportTopCard}>
                      {selectedReportScan.image_url ? (
                        <Image
                          source={{ uri: selectedReportScan.image_url }}
                          style={styles.reportLeafImg}
                        />
                      ) : null}
                      <View style={{ flex: 1 }}>
                        <Text style={styles.reportDiseaseName}>{diseaseName}</Text>
                        <View style={styles.reportBadgeRow}>
                          <View
                            style={[
                              styles.stagePill,
                              { backgroundColor: isHealthy ? '#DCFCE7' : '#FEE2E2' },
                            ]}
                          >
                            <Text
                              style={[
                                styles.stagePillText,
                                { color: isHealthy ? '#15803D' : '#B91C1C' },
                              ]}
                            >
                              {isHealthy ? 'Healthy Leaf' : selectedReportScan.severity || 'Severe'}
                            </Text>
                          </View>

                          <TouchableOpacity
                            style={styles.listenBtn}
                            onPress={() =>
                              handleSpeak(
                                adv.text ||
                                  adv.commercial_remedy ||
                                  `Diagnosis for ${diseaseName}. Follow recommended field treatment.`
                              )
                            }
                          >
                            <Ionicons name="volume-medium" size={14} color="#15803D" />
                            <Text style={styles.listenBtnText}>Listen</Text>
                          </TouchableOpacity>
                        </View>
                        {selectedReportScan.confidence ? (
                          <Text style={styles.reportConfidenceText}>
                            Confidence: {Math.round(selectedReportScan.confidence)}%
                          </Text>
                        ) : null}
                      </View>
                    </View>

                    {/* Prescribed Dosage Box */}
                    {!isHealthy ? (
                      <View style={styles.prescribedDoseBox}>
                        <Ionicons name="shield-checkmark" size={16} color={colors.accent.primary} />
                        <Text style={styles.prescribedDoseText}>
                          Tailored for {plot.plot_name} ({plot.area} {plot.area_unit || 'Acres'})
                        </Text>
                      </View>
                    ) : null}

                    {/* Remedies List */}
                    {!isHealthy ? (
                      <View style={styles.remedyBox}>
                        <Text style={styles.remedyBoxTitle}>Recommended Chemical Remedies</Text>
                        {remedies.map((rem, i) => {
                          const chem = extractChemicalName(rem);
                          const matched = findInventoryItem(chem);
                          return (
                            <View key={i} style={styles.remedyItem}>
                              <View style={styles.remedyItemHeader}>
                                <Text style={styles.remedyOptionLabel}>Option {i + 1}</Text>
                                {matched ? (
                                  <View style={styles.inStockBadge}>
                                    <Ionicons name="checkmark-circle" size={11} color="#15803D" />
                                    <Text style={styles.inStockBadgeText}>In Shed Stock</Text>
                                  </View>
                                ) : (
                                  <Text style={styles.outStockBadgeText}>Market Input</Text>
                                )}
                              </View>
                              <Text style={styles.remedyText}>{rem}</Text>
                            </View>
                          );
                        })}
                      </View>
                    ) : null}

                    {/* Organic Alternative */}
                    {!isHealthy && adv.organic_treatment ? (
                      <View style={styles.organicBox}>
                        <Text style={styles.organicBoxTitle}>Organic & Biological Alternative</Text>
                        <Text style={styles.organicText}>
                          {typeof adv.organic_treatment === 'string'
                            ? adv.organic_treatment
                            : Array.isArray(adv.organic_treatment)
                            ? adv.organic_treatment.join('. ')
                            : 'Apply Neem oil (5ml/L) with soap emulsifier every 7 days.'}
                        </Text>
                      </View>
                    ) : null}

                    {/* Cause & Symptoms */}
                    {adv.cause ? (
                      <View style={styles.causeBox}>
                        <Text style={styles.causeBoxTitle}>Cause & Field Symptoms</Text>
                        <Text style={styles.causeText}>{adv.cause}</Text>
                      </View>
                    ) : null}
                  </>
                );
              })()}
            </ScrollView>

            <View style={styles.reportFooter}>
              <TouchableOpacity
                style={styles.closeReportBtn}
                onPress={() => setSelectedReportScan(null)}
              >
                <Text style={styles.closeReportBtnText}>Close</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.reScanReportBtn}
                onPress={() => {
                  const disease = (
                    selectedReportScan.disease_name ||
                    selectedReportScan.disease ||
                    'Disease'
                  )
                    .replace(/___/g, ' - ')
                    .replace(/_/g, ' ');
                  const scanId = selectedReportScan.id;
                  setSelectedReportScan(null);
                  navigation.navigate('MainTabs', {
                    screen: 'Scanner',
                    params: {
                      plotId: plot.id,
                      plotName: plot.plot_name,
                      mode: 'plot',
                      rescanScanId: scanId,
                      targetDisease: disease,
                    },
                  });
                }}
              >
                <Ionicons name="scan-outline" size={15} color="#FFFFFF" />
                <Text style={styles.reScanReportBtnText}>Re-Scan Leaf</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* Log Treatment Modal                                          */}
      {/* ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(treatmentModalScan)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setTreatmentModalScan(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View style={styles.treatmentModalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Log Applied Treatment</Text>
                <Text style={styles.modalSub}>
                  Select prescribed remedy or enter custom dosage
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setTreatmentModalScan(null)}
                style={styles.modalCloseBtn}
              >
                <Ionicons name="close" size={22} color={colors.text.muted} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.treatmentBody} showsVerticalScrollIndicator={false}>
              {treatmentModalScan && (() => {
                const adv = parseScanAdvisory(treatmentModalScan.advisory);
                const options = Array.isArray(adv.chemical_treatment)
                  ? adv.chemical_treatment
                  : adv.commercial_remedy
                  ? [adv.commercial_remedy]
                  : [
                      'Option 1: Mancozeb 75% WP: 1.5g per liter (150g for your plot)',
                      'Option 2: Chlorothalonil 75% WP: 1g per liter (100g for your plot)',
                    ];

                return options.map((opt, idx) => {
                  const cleanText = opt.replace(/^Option\s*\d+\s*:\s*/i, '').trim();
                  const chem = extractChemicalName(opt);
                  const matched = findInventoryItem(chem) || findInventoryItem(cleanText);
                  const currentQty = parseFloat(matched?.quantity || 0);
                  const plotAcreage = parseFloat(plot?.area) || 1.0;
                  const defaultDose = Math.min(currentQty, Math.round(plotAcreage * 150));
                  const isManualOpen = manualOptionIndex === idx;

                  return (
                    <View key={idx} style={styles.treatmentOptionCard}>
                      <View style={styles.treatmentOptionHeader}>
                        <Text style={styles.remedyOptionLabel}>Option {idx + 1}</Text>
                        {matched ? (
                          <View style={styles.inStockBadge}>
                            <Ionicons name="checkmark-circle" size={11} color="#15803D" />
                            <Text style={styles.inStockBadgeText}>
                              In Stock ({matched.quantity} {matched.unit || 'g'})
                            </Text>
                          </View>
                        ) : (
                          <Text style={styles.outStockBadgeText}>Not in Stock</Text>
                        )}
                      </View>

                      <Text style={styles.treatmentOptionText}>{cleanText}</Text>

                      {matched ? (
                        <Text style={styles.deductNotice}>
                          Will deduct {defaultDose} {matched.unit || 'g'} from shed stock.
                        </Text>
                      ) : null}

                      <View style={styles.treatmentBtnRow}>
                        {matched ? (
                          <>
                            <TouchableOpacity
                              style={styles.applyOptionBtn}
                              disabled={isLoggingTreatment}
                              onPress={() =>
                                handleSaveTreatment(
                                  treatmentModalScan.id,
                                  matched.item_name,
                                  defaultDose
                                )
                              }
                            >
                              <Text style={styles.applyOptionBtnText}>Apply</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.manualOptionBtn}
                              onPress={() => {
                                if (isManualOpen) {
                                  setManualOptionIndex(null);
                                } else {
                                  setManualOptionIndex(idx);
                                  setManualDoseInput(defaultDose > 0 ? String(defaultDose) : '50');
                                }
                              }}
                            >
                              <Text style={styles.manualOptionBtnText}>Manual Dose</Text>
                            </TouchableOpacity>
                          </>
                        ) : (
                          <TouchableOpacity
                            style={styles.addStockBtn}
                            onPress={() => {
                              setTreatmentModalScan(null);
                              navigation.navigate('Inventory');
                            }}
                          >
                            <Text style={styles.addStockBtnText}>Add to Inventory</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {/* Manual Dosage Input */}
                      {isManualOpen ? (
                        <View style={styles.manualInputWrap}>
                          <Text style={styles.manualInputLabel}>Enter Custom Dosage:</Text>
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TextInput
                              style={styles.manualInputField}
                              keyboardType="numeric"
                              placeholder={`Dosage in ${matched?.unit || 'g'}`}
                              placeholderTextColor={colors.text.muted}
                              value={manualDoseInput}
                              onChangeText={setManualDoseInput}
                            />
                            <TouchableOpacity
                              style={styles.manualApplyBtn}
                              onPress={() => {
                                const dose = parseFloat(manualDoseInput);
                                if (!dose || dose <= 0) {
                                  Alert.alert('Error', 'Please enter a valid dosage number');
                                  return;
                                }
                                handleSaveTreatment(
                                  treatmentModalScan.id,
                                  matched.item_name,
                                  dose
                                );
                              }}
                            >
                              <Text style={styles.manualApplyBtnText}>Confirm</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      ) : null}
                    </View>
                  );
                });
              })()}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg.primary,
  },
  centerContainer: {
    flex: 1,
    backgroundColor: colors.bg.primary,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 13,
    color: colors.text.muted,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.bg.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  backBtn: {
    padding: 6,
    marginRight: 8,
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text.primary,
  },
  headerSub: {
    fontSize: 11,
    color: colors.text.muted,
  },
  headerScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accent.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    gap: 4,
  },
  headerScanBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  plotBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bg.card,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border.default,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  plotBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  plotAvatar: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  plotBannerTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text.primary,
  },
  plotBannerMeta: {
    fontSize: 12,
    color: colors.text.muted,
    marginTop: 2,
  },
  plotBannerRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  daysOldBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  daysOldBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
  },
  areaBadgeText: {
    fontSize: 11,
    color: colors.text.muted,
    fontWeight: '600',
  },
  filterBar: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 14,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: colors.bg.card,
    borderWidth: 1,
    borderColor: colors.border.default,
    gap: 6,
  },
  filterPillActive: {
    backgroundColor: colors.accent.primary,
    borderColor: colors.accent.primary,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.secondary,
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },
  filterCountBadge: {
    backgroundColor: colors.bg.elevated,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  filterCountBadgeActive: {
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  filterCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.text.muted,
  },
  filterCountTextActive: {
    color: '#FFFFFF',
  },
  timelineWrapper: {
    paddingLeft: 12,
    borderLeftWidth: 2,
    borderLeftColor: '#BBF7D0',
    marginLeft: 14,
    gap: 16,
  },
  timelineItem: {
    position: 'relative',
  },
  timelineNode: {
    position: 'absolute',
    left: -20,
    top: 12,
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 2,
  },
  timelineCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border.default,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  timelineCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  sowingTitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: '#15803D',
  },
  sowingDate: {
    fontSize: 11,
    color: colors.text.muted,
    fontWeight: '500',
  },
  timelineCardMain: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.primary,
  },
  timelineCardNotes: {
    fontSize: 11,
    color: colors.text.muted,
    fontStyle: 'italic',
    marginTop: 4,
  },
  scanCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  scanThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: colors.bg.elevated,
  },
  scanThumbPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  scanDiseaseTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text.primary,
    textTransform: 'capitalize',
  },
  scanMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  scanDateText: {
    fontSize: 11,
    color: colors.text.muted,
  },
  scanConfidenceText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.accent.bright,
    marginLeft: 4,
  },
  stagePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  stagePillText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  scanActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border.subtle,
  },
  viewReportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  viewReportBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accent.bright,
  },
  applyRemedyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F59E0B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  applyRemedyBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  reScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accent.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  reScanBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  markCuredBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  markCuredBtnText: {
    color: colors.text.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  treatmentNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    borderRadius: 8,
    padding: 8,
    marginTop: 8,
    gap: 6,
  },
  treatmentNoticeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#15803D',
    flex: 1,
  },
  harvestTitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: '#D97706',
    marginBottom: 4,
  },
  notFoundBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  notFoundTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text.primary,
    marginTop: 8,
  },
  notFoundSub: {
    fontSize: 12,
    color: colors.text.muted,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  backBtnLarge: {
    backgroundColor: colors.accent.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  backBtnLargeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: 16,
  },
  reportModalCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 20,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  reportModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  reportModalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text.primary,
  },
  reportModalSub: {
    fontSize: 11,
    color: colors.text.muted,
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 4,
  },
  reportBody: {
    padding: 16,
  },
  reportTopCard: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  reportLeafImg: {
    width: 80,
    height: 80,
    borderRadius: 12,
    backgroundColor: colors.bg.elevated,
  },
  reportDiseaseName: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text.primary,
    textTransform: 'capitalize',
    marginBottom: 6,
  },
  reportBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  listenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    gap: 4,
  },
  listenBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  reportConfidenceText: {
    fontSize: 11,
    color: colors.text.muted,
  },
  prescribedDoseBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    borderRadius: 10,
    padding: 10,
    gap: 8,
    marginBottom: 14,
  },
  prescribedDoseText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803D',
  },
  remedyBox: {
    backgroundColor: colors.bg.primary,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
    marginBottom: 12,
  },
  remedyBoxTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.text.primary,
    marginBottom: 10,
  },
  remedyItem: {
    backgroundColor: colors.bg.card,
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border.subtle,
  },
  remedyItemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  remedyOptionLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.text.muted,
    textTransform: 'uppercase',
  },
  inStockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    gap: 3,
  },
  inStockBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
  },
  outStockBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#D97706',
  },
  remedyText: {
    fontSize: 12,
    color: colors.text.secondary,
    lineHeight: 17,
  },
  organicBox: {
    backgroundColor: '#DCFCE7',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  organicBoxTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#15803D',
    marginBottom: 4,
  },
  organicText: {
    fontSize: 12,
    color: '#166534',
    lineHeight: 17,
  },
  causeBox: {
    backgroundColor: colors.bg.primary,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    marginBottom: 12,
  },
  causeBoxTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.text.secondary,
    marginBottom: 4,
  },
  causeText: {
    fontSize: 12,
    color: colors.text.muted,
    lineHeight: 17,
  },
  reportFooter: {
    flexDirection: 'row',
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border.default,
    gap: 10,
  },
  closeReportBtn: {
    flex: 1,
    backgroundColor: colors.bg.elevated,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  closeReportBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text.secondary,
  },
  reScanReportBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent.primary,
    borderRadius: 10,
    paddingVertical: 10,
    gap: 6,
  },
  reScanReportBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  treatmentModalCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 20,
    maxHeight: '80%',
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text.primary,
  },
  modalSub: {
    fontSize: 11,
    color: colors.text.muted,
    marginTop: 2,
  },
  treatmentBody: {
    paddingVertical: 12,
  },
  treatmentOptionCard: {
    backgroundColor: colors.bg.primary,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  treatmentOptionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  treatmentOptionText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.primary,
    lineHeight: 17,
  },
  deductNotice: {
    fontSize: 11,
    color: colors.accent.bright,
    fontWeight: '600',
    marginTop: 4,
  },
  treatmentBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  applyOptionBtn: {
    flex: 1,
    backgroundColor: colors.accent.primary,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  applyOptionBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  manualOptionBtn: {
    flex: 1,
    backgroundColor: colors.bg.card,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  manualOptionBtnText: {
    color: colors.text.secondary,
    fontSize: 12,
    fontWeight: '600',
  },
  addStockBtn: {
    flex: 1,
    backgroundColor: '#F59E0B',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  addStockBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  manualInputWrap: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border.subtle,
  },
  manualInputLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.text.muted,
    marginBottom: 6,
  },
  manualInputField: {
    flex: 1,
    backgroundColor: colors.bg.card,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    color: colors.text.primary,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  manualApplyBtn: {
    backgroundColor: colors.accent.primary,
    paddingHorizontal: 14,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  manualApplyBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
