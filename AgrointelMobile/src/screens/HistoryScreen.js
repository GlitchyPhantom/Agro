import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  RefreshControl,
  Image,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useDrawer } from '../context/DrawerContext';
import { supabase } from '../lib/supabase';
import { API_BASE_URL } from '../config';
import colors from '../theme/colors';

// Helper: Format confidence cleanly (e.g. 91.4% or 95%)
const formatConfidence = (val) => {
  if (val == null || val === undefined) return '0%';
  const num = Number(val);
  if (isNaN(num)) return '0%';
  const pct = num <= 1 ? num * 100 : num;
  return `${parseFloat(pct.toFixed(1))}%`;
};

// Helper: Parse advisory JSON safely
const parseScanAdvisory = (advisory) => {
  if (!advisory) return null;
  if (typeof advisory === 'object') return advisory;
  if (typeof advisory === 'string') {
    try {
      const cleaned = advisory
        .replace(/```json\n?/g, '')
        .replace(/```\n?/g, '')
        .trim();
      return JSON.parse(cleaned);
    } catch {
      return { text: advisory };
    }
  }
  return null;
};

// Helper: Normalize scan records to reliably align plot data
function normalizeScan(s, userPlots = []) {
  const adv = parseScanAdvisory(s.advisory || s.advisory_data);
  let plotId = s.plot_id || adv?.plot_id || null;
  let plotName = s.plot_name || adv?.plot_name || null;

  const isOther =
    adv?.scan_mode === 'other' ||
    s.scan_mode === 'other' ||
    plotName === 'Other' ||
    plotName === 'General' ||
    (!plotId && !plotName);

  if (isOther) {
    return {
      ...s,
      plot_id: null,
      plot_name: 'Other',
      scan_mode: 'other',
      severity: s.severity || adv?.severity || 'moderate',
    };
  }

  // If plotId is present, try to find plot name from userPlots if missing
  if (plotId && !plotName && userPlots?.length > 0) {
    const matchedPlot = userPlots.find(
      (p) => p.id === plotId || String(p.id) === String(plotId)
    );
    if (matchedPlot) {
      plotName = matchedPlot.plot_name;
    }
  }

  return {
    ...s,
    plot_id: plotId,
    plot_name: plotName,
    scan_mode: 'plot',
    severity: s.severity || adv?.severity || 'moderate',
  };
}

// Helper: Match scan to plot
const scanMatchesPlot = (scan, plot) => {
  if (!scan || !plot) return false;
  if (scan.plot_name === 'Other' || scan.plot_name === 'General' || scan.scan_mode === 'other') return false;
  if (scan.plot_id && (scan.plot_id === plot.id || String(scan.plot_id) === String(plot.id))) return true;
  if (scan.plot_name && plot.name && scan.plot_name.trim().toLowerCase() === plot.name.trim().toLowerCase()) return true;
  if (scan.plot_id && scan.plot_id === plot.name) return true;
  return false;
};

// Helper: Severity badge styles
const getSeverityBadge = (item, parsed) => {
  const isHealthy =
    (item.disease_name || '').toLowerCase().includes('healthy') ||
    (item.severity || '').toLowerCase() === 'healthy';

  if (isHealthy) {
    return {
      label: 'healthy',
      bg: '#DCFCE7',
      border: '#BBF7D0',
      text: '#15803D',
    };
  }

  const sev = (
    item.severity ||
    parsed?.severity ||
    'moderate'
  ).toLowerCase();

  if (sev === 'severe' || sev === 'high') {
    return {
      label: 'severe',
      bg: '#FEE2E2',
      border: '#FECACA',
      text: '#B91C1C',
    };
  }
  if (sev === 'mild' || sev === 'low') {
    return {
      label: 'mild',
      bg: '#DCFCE7',
      border: '#BBF7D0',
      text: '#15803D',
    };
  }
  return {
    label: 'moderate',
    bg: '#FEF3C7',
    border: '#FDE68A',
    text: '#B45309',
  };
};

export default function HistoryScreen() {
  const { user } = useAuth();
  const navigation = useNavigation();
  const { openDrawer } = useDrawer();

  const [scans, setScans] = useState([]);
  const [plots, setPlots] = useState([]);
  const [selectedPlotFilter, setSelectedPlotFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isBatchDeleting, setIsBatchDeleting] = useState(false);
  const [deductingScanId, setDeductingScanId] = useState(null);
  const [deductedScans, setDeductedScans] = useState({});

  // 1. Fetch user's registered plots
  const fetchPlots = useCallback(async () => {
    if (!user?.id) return;
    try {
      const { data, error } = await supabase
        .from('farm_plots')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true });

      if (!error && data && data.length > 0) {
        setPlots(data);
      }
    } catch (err) {
      console.warn('Could not load plots in History:', err);
    }
  }, [user]);

  // 2. Fetch scans history
  const fetchHistory = useCallback(async () => {
    if (!user?.id) {
      setScans([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      // First try FastAPI backend
      let fetched = false;
      try {
        const res = await fetch(`${API_BASE_URL}/api/history`, {
          headers: { 'X-User-Id': user.id },
        });
        if (res.ok) {
          const data = await res.json();
          setScans(data.scans || []);
          fetched = true;
        }
      } catch (backendErr) {
        console.warn('Backend history fetch failed, using Supabase fallback:', backendErr);
      }

      // Fallback: Direct Supabase query if backend fails
      if (!fetched) {
        const { data: dbScans, error } = await supabase
          .from('detections')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false });

        if (!error && dbScans) {
          const formatted = dbScans.map((s) => {
            const adv = parseScanAdvisory(s.advisory);
            return {
              id: s.id,
              image_url: s.image_url,
              disease: s.disease_name,
              disease_name: s.disease_name,
              confidence: s.confidence,
              severity: adv?.severity || (typeof s.advisory === 'object' ? s.advisory?.severity : 'moderate') || 'moderate',
              is_healthy: (s.disease_name || '').toLowerCase().includes('healthy'),
              advisory: adv?.text || (typeof s.advisory === 'string' ? s.advisory : JSON.stringify(s.advisory)),
              predictions: s.top_predictions,
              location: s.location,
              plot_id: s.plot_id || adv?.plot_id || null,
              plot_name: s.plot_name || adv?.plot_name || null,
              treatment_applied: s.treatment_applied || adv?.treatment_applied || null,
              deducted_at: s.deducted_at || adv?.deducted_at || null,
              created_at: s.created_at,
            };
          });
          setScans(formatted);
        } else {
          setScans([]);
        }
      }
    } catch (e) {
      console.warn('fetchHistory error:', e);
      setScans([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    fetchHistory();
    fetchPlots();
  }, [fetchHistory, fetchPlots]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchHistory();
    fetchPlots();
  };

  // Compute normalized scans and plot lists
  const normalizedScans = useMemo(() => {
    return (scans || []).map((s) => normalizeScan(s, plots));
  }, [scans, plots]);

  const allUniquePlots = useMemo(() => {
    const map = new Map();
    (plots || []).forEach((p) => {
      if (p.id) map.set(p.id, { id: p.id, name: p.plot_name || `Plot ${String(p.id).slice(0, 4)}`, crop: p.crop || '' });
    });
    (normalizedScans || []).forEach((s) => {
      if (s.plot_id && !map.has(s.plot_id)) {
        map.set(s.plot_id, { id: s.plot_id, name: s.plot_name || 'Plot', crop: '' });
      } else if (!s.plot_id && s.plot_name && s.plot_name.toLowerCase() !== 'other' && s.plot_name.toLowerCase() !== 'general' && !map.has(s.plot_name)) {
        map.set(s.plot_name, { id: s.plot_name, name: s.plot_name, crop: '' });
      }
    });
    return Array.from(map.values());
  }, [plots, normalizedScans]);

  const filteredScans = useMemo(() => {
    return normalizedScans.filter((s) => {
      if (selectedPlotFilter === 'all') return true;
      if (selectedPlotFilter === 'other') {
        const isPlotAssigned = s.plot_id || (s.plot_name && s.plot_name.toLowerCase() !== 'other' && s.plot_name.toLowerCase() !== 'general');
        return !isPlotAssigned;
      }
      const targetPlot = allUniquePlots.find(
        (p) => p.id === selectedPlotFilter || p.name.toLowerCase() === String(selectedPlotFilter).toLowerCase()
      );
      if (targetPlot) {
        return scanMatchesPlot(s, targetPlot);
      }
      return (
        s.plot_id === selectedPlotFilter ||
        String(s.plot_id) === String(selectedPlotFilter) ||
        (s.plot_name && s.plot_name.toLowerCase() === String(selectedPlotFilter).toLowerCase())
      );
    });
  }, [normalizedScans, selectedPlotFilter, allUniquePlots]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const isAllFilteredSelected = filteredScans.length > 0 && filteredScans.every((s) => selectedIds.has(s.id));
    if (isAllFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredScans.forEach((s) => next.delete(s.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredScans.forEach((s) => next.add(s.id));
        return next;
      });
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

  const handleDeductFromShed = async (scan, pres) => {
    const deductible = getDeductibleInfo(pres);
    if (!deductible || !user?.id) return;
    setDeductingScanId(scan.id);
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
          plot_id: scan.plot_id,
          scan_id: scan.id,
          disease_name: scan.disease_name || scan.disease,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setDeductedScans((prev) => ({
          ...prev,
          [scan.id]: {
            amount: deductible.dosage_amount,
            unit: deductible.dosage_unit || 'g',
            itemName: deductible.item_name,
            remaining: data.remaining_quantity,
          },
        }));
        setScans((prev) =>
          prev.map((s) =>
            s.id === scan.id
              ? { ...s, treatment_applied: data.treatment_applied, deducted_at: new Date().toISOString() }
              : s
          )
        );
        Alert.alert(
          '✔️ Inventory Deducted',
          `Successfully deducted ${deductible.dosage_amount}${deductible.dosage_unit || 'g'} of ${deductible.item_name} from your shed.\n\nRemaining in shed: ${data.remaining_quantity} ${data.item?.unit || 'g'}.`
        );
      } else {
        const err = await res.json();
        Alert.alert('Deduction Error', err.detail || 'Failed to deduct from inventory.');
      }
    } catch (e) {
      console.error('Deduction error:', e);
      Alert.alert('Connection Error', 'Network error connecting to shed inventory.');
    } finally {
      setDeductingScanId(null);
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
                  <Ionicons name="checkmark-circle" size={12} color="#15803D" />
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

  const handleBatchDelete = () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    Alert.alert(
      'Delete Selected Scans',
      `Are you sure you want to permanently delete ${count} selected scan record${count > 1 ? 's' : ''} from database and storage?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: `Delete (${count})`,
          style: 'destructive',
          onPress: async () => {
            setIsBatchDeleting(true);
            try {
              const idsArray = Array.from(selectedIds);
              const targets = scans.filter((s) => selectedIds.has(s.id));
              const imageUrls = targets.map((s) => s.image_url).filter(Boolean);

              // 1. Direct Supabase DB deletion
              try {
                await supabase.from('detections').delete().in('id', idsArray);
              } catch (e) {}

              // 2. Direct Supabase Storage deletion
              for (const url of imageUrls) {
                try {
                  for (const b of ['plant-images', 'plant-image']) {
                    const marker = `/${b}/`;
                    if (url.includes(marker)) {
                      const storagePath = url.split(marker)[1].split('?')[0];
                      await supabase.storage.from(b).remove([storagePath]);
                      break;
                    }
                  }
                } catch (stErr) {}
              }

              // 3. Backend API batch delete call
              try {
                await fetch(`${API_BASE_URL}/api/history/batch-delete`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-User-Id': user?.id || '',
                  },
                  body: JSON.stringify({
                    scan_ids: idsArray,
                    image_urls: imageUrls,
                  }),
                });
              } catch (backendErr) {}

              // 4. Update UI state
              setScans((prev) => prev.filter((s) => !selectedIds.has(s.id)));
              setSelectedIds(new Set());
            } catch (err) {
              Alert.alert('Error', 'Failed to delete selected scans');
            } finally {
              setIsBatchDeleting(false);
            }
          },
        },
      ]
    );
  };

  const handleDelete = (scanId) => {
    Alert.alert(
      'Delete Scan',
      'Are you sure you want to permanently delete this scan record from database and storage?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const targetScan = scans.find((s) => s.id === scanId);
              const imageUrl = targetScan?.image_url;

              // 1. Supabase DB delete
              try {
                await supabase.from('detections').delete().eq('id', scanId);
              } catch (e) {}

              // 2. Storage delete
              if (imageUrl) {
                try {
                  for (const b of ['plant-images', 'plant-image']) {
                    const marker = `/${b}/`;
                    if (imageUrl.includes(marker)) {
                      const storagePath = imageUrl.split(marker)[1].split('?')[0];
                      await supabase.storage.from(b).remove([storagePath]);
                      break;
                    }
                  }
                } catch (e) {}
              }

              // 3. Backend API delete
              try {
                const deleteUrl = `${API_BASE_URL}/api/history/${scanId}${
                  imageUrl ? `?image_url=${encodeURIComponent(imageUrl)}` : ''
                }`;
                await fetch(deleteUrl, {
                  method: 'DELETE',
                  headers: { 'X-User-Id': user?.id || '' },
                });
              } catch (e) {}

              // 4. Update UI state
              setScans((prev) => prev.filter((s) => s.id !== scanId));
              setSelectedIds((prev) => {
                const next = new Set(prev);
                next.delete(scanId);
                return next;
              });
            } catch (err) {
              Alert.alert('Error', 'Failed to delete record');
            }
          },
        },
      ]
    );
  };

  const formatDate = (iso) => {
    if (!iso) return 'Recent';
    const d = new Date(iso);
    return d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg.primary} />

      {/* Header */}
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
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>Scan History</Text>
            <Text style={styles.headerSub}>
              {`${filteredScans.length} ${
                selectedPlotFilter !== 'all' ? `of ${scans.length} ` : ''
              }scan${scans.length !== 1 ? 's' : ''} recorded`}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.newScanBtn}
          onPress={() => navigation.navigate('Scanner')}
          activeOpacity={0.8}
        >
          <Ionicons name="scan" size={16} color="#FFFFFF" />
          <Text style={styles.newScanText}>New Scan</Text>
        </TouchableOpacity>
      </View>

      {/* Plot Filter Pills Row (Horizontal Scroll) */}
      {scans.length > 0 && (
        <View style={styles.filterPillsContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterPillsScroll}
          >
            {/* All Filter Pill */}
            <TouchableOpacity
              style={[
                styles.filterPill,
                selectedPlotFilter === 'all' && styles.filterPillActive,
              ]}
              onPress={() => setSelectedPlotFilter('all')}
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.filterPillText,
                  selectedPlotFilter === 'all' && styles.filterPillTextActive,
                ]}
              >
                All
              </Text>
              <View
                style={[
                  styles.filterPillBadge,
                  selectedPlotFilter === 'all' && styles.filterPillBadgeActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterPillBadgeText,
                    selectedPlotFilter === 'all' && styles.filterPillBadgeTextActive,
                  ]}
                >
                  {scans.length}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Individual Registered Plots Pills */}
            {allUniquePlots.map((plot) => {
              const count = normalizedScans.filter((s) => scanMatchesPlot(s, plot)).length;
              const isSelected =
                selectedPlotFilter === plot.id ||
                String(selectedPlotFilter) === String(plot.id) ||
                (typeof selectedPlotFilter === 'string' &&
                  selectedPlotFilter.toLowerCase() === plot.name.toLowerCase());

              return (
                <TouchableOpacity
                  key={plot.id}
                  style={[
                    styles.filterPill,
                    isSelected && styles.filterPillActive,
                  ]}
                  onPress={() => setSelectedPlotFilter(plot.id)}
                  activeOpacity={0.75}
                >
                  <Ionicons
                    name="location-sharp"
                    size={12}
                    color={isSelected ? '#FFFFFF' : colors.accent.bright}
                  />
                  <Text
                    style={[
                      styles.filterPillText,
                      isSelected && styles.filterPillTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {plot.name}
                  </Text>
                  <View
                    style={[
                      styles.filterPillBadge,
                      isSelected && styles.filterPillBadgeActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterPillBadgeText,
                        isSelected && styles.filterPillBadgeTextActive,
                      ]}
                    >
                      {count}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            {/* Other / Unassigned Scans Pill */}
            {(() => {
              const otherCount = normalizedScans.filter(
                (s) =>
                  !s.plot_id &&
                  (!s.plot_name ||
                    s.plot_name.toLowerCase() === 'other' ||
                    s.plot_name.toLowerCase() === 'general')
              ).length;
              const isSelected = selectedPlotFilter === 'other';

              return (
                <TouchableOpacity
                  style={[
                    styles.filterPill,
                    isSelected && styles.filterPillActive,
                  ]}
                  onPress={() => setSelectedPlotFilter('other')}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      isSelected && styles.filterPillTextActive,
                    ]}
                  >
                    Other
                  </Text>
                  <View
                    style={[
                      styles.filterPillBadge,
                      isSelected && styles.filterPillBadgeActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterPillBadgeText,
                        isSelected && styles.filterPillBadgeTextActive,
                      ]}
                    >
                      {otherCount}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })()}
          </ScrollView>
        </View>
      )}

      {/* Batch Selection & Action Toolbar */}
      {filteredScans.length > 0 && !loading && (
        <View style={styles.batchToolbar}>
          <TouchableOpacity
            style={styles.selectAllBtn}
            onPress={toggleSelectAll}
            activeOpacity={0.7}
          >
            <Ionicons
              name={
                filteredScans.length > 0 &&
                filteredScans.every((s) => selectedIds.has(s.id))
                  ? 'checkbox'
                  : 'square-outline'
              }
              size={20}
              color={
                filteredScans.length > 0 &&
                filteredScans.every((s) => selectedIds.has(s.id))
                  ? colors.accent.bright
                  : colors.text.muted
              }
            />
            <Text style={styles.selectAllText}>
              {filteredScans.length > 0 &&
              filteredScans.every((s) => selectedIds.has(s.id))
                ? 'Deselect All'
                : 'Select All'}
            </Text>
          </TouchableOpacity>

          <Text style={styles.selectedCountText}>
            ({selectedIds.size} of {filteredScans.length} selected)
          </Text>

          {selectedIds.size > 0 && (
            <TouchableOpacity
              style={styles.batchDeleteBtn}
              onPress={handleBatchDelete}
              disabled={isBatchDeleting}
              activeOpacity={0.8}
            >
              <Ionicons name="trash" size={13} color="#EF4444" />
              <Text style={styles.batchDeleteBtnText}>
                {isBatchDeleting ? 'Deleting...' : `Delete (${selectedIds.size})`}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Content Area */}
      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={colors.accent.primary} size="large" />
          <Text style={styles.loadingText}>Loading scan records...</Text>
        </View>
      ) : scans.length === 0 ? (
        <View style={styles.emptyWrap}>
          <View style={styles.emptyIconBox}>
            <Ionicons name="leaf-outline" size={38} color={colors.accent.bright} />
          </View>
          <Text style={styles.emptyTitle}>No Scan Records Yet</Text>
          <Text style={styles.emptySub}>
            Diagnose plant diseases from leaf photos and your complete medical treatment journey will be saved here.
          </Text>
          <TouchableOpacity
            style={styles.emptyScanBtn}
            onPress={() => navigation.navigate('Scanner')}
            activeOpacity={0.85}
          >
            <Ionicons name="scan" size={16} color="#FFFFFF" />
            <Text style={styles.emptyScanBtnText}>Scan Your First Plant</Text>
          </TouchableOpacity>
        </View>
      ) : filteredScans.length === 0 ? (
        <View style={styles.emptyWrap}>
          <View style={[styles.emptyIconBox, { backgroundColor: '#F1F5F9' }]}>
            <Ionicons name="filter-outline" size={36} color={colors.text.muted} />
          </View>
          <Text style={styles.emptyTitle}>No Scans Under This Filter</Text>
          <Text style={styles.emptySub}>
            Try switching back to "All" to view your entire farm diagnosis history.
          </Text>
          <TouchableOpacity
            style={styles.resetFilterBtn}
            onPress={() => setSelectedPlotFilter('all')}
            activeOpacity={0.8}
          >
            <Text style={styles.resetFilterBtnText}>Show All Scans</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={filteredScans}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.accent.primary}
            />
          }
          renderItem={({ item }) => {
            const isExpanded = expandedId === item.id;
            const isHealthy =
              (item.disease_name || '').toLowerCase().includes('healthy') ||
              (item.severity || '').toLowerCase() === 'healthy';

            const parsedAdvisory = parseScanAdvisory(item.advisory);
            const severityBadge = getSeverityBadge(item, parsedAdvisory);
            const pres = parsedAdvisory?.personalized_prescription;
            const predictions =
              Array.isArray(item.predictions) && item.predictions.length > 0
                ? item.predictions
                : Array.isArray(item.top_predictions) && item.top_predictions.length > 0
                ? item.top_predictions
                : parsedAdvisory && Array.isArray(parsedAdvisory.predictions)
                ? parsedAdvisory.predictions
                : [];

            return (
              <View
                style={[
                  styles.card,
                  selectedIds.has(item.id) && styles.cardSelected,
                ]}
              >
                <TouchableOpacity
                  style={styles.cardHeader}
                  onPress={() => setExpandedId(isExpanded ? null : item.id)}
                  activeOpacity={0.7}
                >
                  {/* Selection Checkbox */}
                  <TouchableOpacity
                    style={styles.checkboxTouch}
                    onPress={() => toggleSelect(item.id)}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  >
                    <Ionicons
                      name={selectedIds.has(item.id) ? 'checkbox' : 'square-outline'}
                      size={20}
                      color={selectedIds.has(item.id) ? colors.accent.bright : '#94A3B8'}
                    />
                  </TouchableOpacity>

                  {/* Thumbnail */}
                  {item.image_url ? (
                    <Image source={{ uri: item.image_url }} style={styles.thumb} />
                  ) : (
                    <View style={styles.thumbPlaceholder}>
                      <Ionicons
                        name="leaf"
                        size={20}
                        color={isHealthy ? '#15803D' : '#D97706'}
                      />
                    </View>
                  )}

                  {/* Card Info */}
                  <View style={styles.cardInfo}>
                    <View style={styles.titleRow}>
                      <Ionicons
                        name={isHealthy ? 'checkmark-circle' : 'warning-outline'}
                        size={15}
                        color={isHealthy ? '#15803D' : '#D97706'}
                      />
                      <Text style={styles.diseaseName} numberOfLines={1}>
                        {(item.disease_name || item.disease || 'Leaf Scan')
                          .replace(/___/g, ' - ')
                          .replace(/_/g, ' ')}
                      </Text>
                    </View>

                    <View style={styles.metaRow}>
                      <Ionicons name="time-outline" size={11} color={colors.text.muted} />
                      <Text style={styles.dateText}>
                        {formatDate(item.created_at || item.scanned_at)}
                      </Text>

                      {/* Plot Tag */}
                      {item.plot_id ||
                      (item.plot_name &&
                        item.plot_name !== 'Other' &&
                        item.plot_name !== 'General') ? (
                        <View style={styles.plotTagPill}>
                          <Ionicons name="location-sharp" size={10} color="#15803D" />
                          <Text style={styles.plotTagPillText} numberOfLines={1}>
                            {item.plot_name || 'Plot'}
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.otherTagPill}>
                          <Text style={styles.otherTagPillText}>Other</Text>
                        </View>
                      )}
                    </View>
                  </View>

                  {/* Right Meta (Confidence & Severity Badge) */}
                  <View style={styles.headerRight}>
                    <Text style={styles.confidenceText}>
                      {formatConfidence(item.confidence)}
                    </Text>
                    <View
                      style={[
                        styles.severityBadge,
                        {
                          backgroundColor: severityBadge.bg,
                          borderColor: severityBadge.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.severityBadgeText,
                          { color: severityBadge.text },
                        ]}
                      >
                        {severityBadge.label}
                      </Text>
                    </View>
                    <Ionicons
                      name={isExpanded ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={colors.text.muted}
                    />
                  </View>
                </TouchableOpacity>

                {/* Expanded Details */}
                {isExpanded && (() => {
                  const deductible = getDeductibleInfo(pres);
                  const isDeducted = Boolean(item.treatment_applied || deductedScans[item.id]);
                  const isDeductingThis = deductingScanId === item.id;

                  return (
                    <View style={styles.expandedContent}>
                      {/* Treatment Applied Banner (if recorded) */}
                      {item.treatment_applied && (
                        <View style={styles.treatmentBanner}>
                          <Ionicons name="checkmark-circle" size={15} color="#15803D" />
                          <Text style={styles.treatmentBannerText}>
                            {item.treatment_applied}
                          </Text>
                        </View>
                      )}

                      {/* 1. Personalized Prescription (Exact Match to Web) */}
                      {pres && (
                        <View
                          style={[
                            styles.prescriptionCard,
                            pres.has_in_stock_remedy
                              ? styles.prescriptionInStock
                              : styles.prescriptionMarket,
                          ]}
                        >
                          <View style={styles.prescriptionHeader}>
                            <Text
                              style={[
                                styles.prescriptionBadgeText,
                                pres.has_in_stock_remedy
                                  ? styles.prescriptionInStockText
                                  : styles.prescriptionMarketText,
                              ]}
                            >
                              {pres.has_in_stock_remedy
                                ? '🟢 FARM SHED IN-STOCK PRESCRIPTION'
                                : '🛒 MARKET PURCHASE RECOMMENDATION'}
                            </Text>
                            {pres.matched_items?.length > 0 && (
                              <View style={styles.matchedPill}>
                                <Text style={styles.matchedPillText}>
                                  {pres.matched_items.join(', ')}
                                </Text>
                              </View>
                            )}
                          </View>
                          <Text
                            style={[
                              styles.prescriptionBody,
                              pres.has_in_stock_remedy
                                ? styles.prescriptionBodyInStock
                                : styles.prescriptionBodyMarket,
                            ]}
                          >
                            {pres.has_in_stock_remedy
                              ? pres.in_stock_instructions
                              : pres.market_recommendation}
                          </Text>

                          {/* One-Click Deduct Button */}
                          {pres.has_in_stock_remedy && deductible && (
                            <View style={styles.historyDeductRow}>
                              <Text style={styles.historyDeductDesc}>
                                {isDeducted
                                  ? 'Dose already recorded and deducted from shed.'
                                  : `Deduct ${deductible.dosage_amount}${deductible.dosage_unit} from your shed stock.`}
                              </Text>
                              <TouchableOpacity
                                style={[
                                  styles.historyDeductBtn,
                                  isDeducted
                                    ? styles.historyDeductBtnDone
                                    : styles.historyDeductBtnActive,
                                ]}
                                disabled={isDeducted || isDeductingThis}
                                onPress={() => handleDeductFromShed(item, pres)}
                                activeOpacity={0.8}
                              >
                                {isDeductingThis ? (
                                  <ActivityIndicator size="small" color="#FFFFFF" />
                                ) : isDeducted ? (
                                  <>
                                    <Ionicons name="checkmark-circle" size={13} color="#15803D" />
                                    <Text style={styles.historyDeductBtnTextDone}>
                                      {deductible.dosage_amount}{deductible.dosage_unit} Deducted
                                    </Text>
                                  </>
                                ) : (
                                  <>
                                    <Ionicons name="flask-outline" size={13} color="#FFFFFF" />
                                    <Text style={styles.historyDeductBtnText}>
                                      Deduct {deductible.dosage_amount}{deductible.dosage_unit} from Shed
                                    </Text>
                                  </>
                                )}
                              </TouchableOpacity>
                            </View>
                          )}
                        </View>
                      )}

                      {/* 2. Structured Advisory Details */}
                      <View style={styles.advisoryDetailsCard}>
                        <Text style={styles.advisoryDetailsTitle}>Advisory Details</Text>

                        {parsedAdvisory ? (
                          <View style={styles.advisoryBodyWrap}>
                            {parsedAdvisory.cause ? (
                              <View style={styles.advisorySection}>
                                <Text style={styles.advisoryLabel}>Cause:</Text>
                                <Text style={styles.advisoryText}>{parsedAdvisory.cause}</Text>
                              </View>
                            ) : null}

                            {parsedAdvisory.chemical_treatment ? (
                              <View style={styles.advisorySection}>
                                <Text style={styles.advisoryLabel}>Chemical Treatment:</Text>
                                <View style={styles.safetyBanner}>
                                  <Ionicons name="warning-outline" size={14} color="#D97706" style={{ marginTop: 2 }} />
                                  <Text style={styles.safetyBannerText}>
                                    <Text style={{ fontWeight: '800' }}>Safety Advisory:</Text> Choose <Text style={{ fontWeight: 'bold' }}>ANY ONE</Text> option below. <Text style={{ fontWeight: 'bold' }}>Do NOT mix chemicals</Text> together in one tank.
                                  </Text>
                                </View>
                                {renderMobileChemicalOptions(parsedAdvisory.chemical_treatment, pres?.matched_items)}
                              </View>
                            ) : null}

                            {parsedAdvisory.organic_treatment ? (
                              <View style={styles.advisorySection}>
                                <Text style={styles.advisoryLabel}>Organic Treatment:</Text>
                                <Text style={styles.advisoryText}>
                                  {Array.isArray(parsedAdvisory.organic_treatment)
                                    ? parsedAdvisory.organic_treatment.join('\n• ')
                                    : String(parsedAdvisory.organic_treatment)}
                                </Text>
                              </View>
                            ) : null}

                            {parsedAdvisory.prevention ? (
                              <View style={styles.advisorySection}>
                                <Text style={styles.advisoryLabel}>Prevention:</Text>
                                <Text style={styles.advisoryText}>
                                  {Array.isArray(parsedAdvisory.prevention)
                                    ? parsedAdvisory.prevention.join('\n• ')
                                    : String(parsedAdvisory.prevention)}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        ) : item.advisory ? (
                          <Text style={styles.advisoryText}>{item.advisory}</Text>
                        ) : (
                          <Text style={styles.advisoryMuted}>No detailed advisory available for this scan.</Text>
                        )}
                      </View>

                      {/* 3. All Predictions */}
                      {predictions.length > 0 && (
                        <View style={styles.predictionsCard}>
                          <Text style={styles.predictionsTitle}>All Predictions</Text>
                          <View style={styles.predictionsList}>
                            {predictions.map((p, idx) => {
                              const label = (p.label || p.disease_name || p.name || 'Prediction')
                                .replace(/___/g, ' - ')
                                .replace(/_/g, ' ');
                              const confVal = p.confidence != null ? p.confidence : p.score;
                              return (
                                <View key={idx} style={styles.predictionRow}>
                                  <Text style={styles.predictionLabel} numberOfLines={1}>
                                    {label}
                                  </Text>
                                  <Text style={styles.predictionPct}>
                                    {formatConfidence(confVal)}
                                  </Text>
                                </View>
                              );
                            })}
                          </View>
                        </View>
                      )}

                      {/* 4. Delete Action */}
                      <View style={styles.cardActions}>
                        <TouchableOpacity
                          style={styles.deleteBtn}
                          onPress={() => handleDelete(item.id)}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="trash-outline" size={14} color="#EF4444" />
                          <Text style={styles.deleteBtnText}>Delete</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })()}
              </View>
            );
          }}
        />
      )}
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
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    flexShrink: 0,
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text.primary,
  },
  headerSub: {
    fontSize: 11,
    color: colors.text.muted,
    marginTop: 1,
  },
  newScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accent.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    flexShrink: 0,
  },
  newScanText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },

  // Plot Filter Pills
  filterPillsContainer: {
    backgroundColor: colors.bg.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
    paddingVertical: 8,
  },
  filterPillsScroll: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  filterPillActive: {
    backgroundColor: colors.accent.primary,
    borderColor: colors.accent.primary,
  },
  filterPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.text.secondary,
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },
  filterPillBadge: {
    backgroundColor: 'rgba(0,0,0,0.06)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 8,
  },
  filterPillBadgeActive: {
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  filterPillBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: colors.text.muted,
  },
  filterPillBadgeTextActive: {
    color: '#FFFFFF',
  },

  // Batch Toolbar
  batchToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bg.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  selectAllText: {
    color: colors.text.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  selectedCountText: {
    color: colors.text.muted,
    fontSize: 11,
    fontWeight: '500',
  },
  batchDeleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  batchDeleteBtnText: {
    color: '#EF4444',
    fontSize: 11,
    fontWeight: '700',
  },

  // Content List
  listContent: {
    padding: 14,
    gap: 10,
    paddingBottom: 40,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: colors.text.muted,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
    marginTop: 40,
  },
  emptyIconBox: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text.primary,
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 12.5,
    color: colors.text.muted,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 18,
  },
  emptyScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  emptyScanBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  resetFilterBtn: {
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.default,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  resetFilterBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text.primary,
  },

  // Card
  card: {
    backgroundColor: colors.bg.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border.default,
    overflow: 'hidden',
  },
  cardSelected: {
    borderColor: colors.accent.bright,
    backgroundColor: '#F0FDF4',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
  },
  checkboxTouch: {
    marginRight: 8,
    padding: 2,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: colors.bg.elevated,
  },
  thumbPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardInfo: {
    flex: 1,
    marginLeft: 10,
    marginRight: 6,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  diseaseName: {
    flex: 1,
    color: colors.text.primary,
    fontSize: 13.5,
    fontWeight: '800',
    textTransform: 'capitalize',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  dateText: {
    color: colors.text.muted,
    fontSize: 10.5,
  },
  plotTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 0.5,
    borderColor: '#86EFAC',
  },
  plotTagPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
  },
  otherTagPill: {
    backgroundColor: colors.bg.elevated,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  otherTagPillText: {
    fontSize: 9.5,
    color: colors.text.muted,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  confidenceText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#15803D',
  },
  severityBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
  },
  severityBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    textTransform: 'capitalize',
  },

  // Expanded Content
  expandedContent: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border.default,
    backgroundColor: colors.bg.card,
    gap: 10,
  },
  treatmentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  treatmentBannerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  prescriptionCard: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
  },
  prescriptionInStock: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  prescriptionMarket: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  prescriptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    flexWrap: 'wrap',
    gap: 4,
  },
  prescriptionBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  prescriptionInStockText: {
    color: '#15803D',
  },
  prescriptionMarketText: {
    color: '#B45309',
  },
  matchedPill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  matchedPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#15803D',
  },
  prescriptionBody: {
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '500',
  },
  prescriptionBodyInStock: {
    color: '#14532D',
  },
  prescriptionBodyMarket: {
    color: '#78350F',
  },
  historyDeductRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.06)',
  },
  historyDeductDesc: {
    fontSize: 10,
    color: '#047857',
    flex: 1,
  },
  historyDeductBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  historyDeductBtnActive: {
    backgroundColor: '#15803D',
  },
  historyDeductBtnDone: {
    backgroundColor: '#D1FAE5',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  historyDeductBtnText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  historyDeductBtnTextDone: {
    color: '#065F46',
    fontSize: 10.5,
    fontWeight: '700',
  },

  // Advisory Details
  advisoryDetailsCard: {
    backgroundColor: colors.bg.elevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 10,
  },
  advisoryDetailsTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#15803D',
    marginBottom: 6,
  },
  advisoryBodyWrap: {
    gap: 6,
  },
  advisorySection: {
    gap: 2,
  },
  advisoryLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.text.primary,
  },
  advisoryText: {
    fontSize: 11,
    color: colors.text.secondary,
    lineHeight: 15,
  },
  advisoryMuted: {
    fontSize: 11,
    color: colors.text.muted,
    fontStyle: 'italic',
  },
  safetyBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 6,
    padding: 6,
    marginVertical: 4,
  },
  safetyBannerText: {
    flex: 1,
    fontSize: 10,
    color: '#92400E',
    lineHeight: 14,
  },
  chemOptionCard: {
    backgroundColor: colors.bg.card,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderRadius: 8,
    padding: 8,
  },
  chemOptionCardMatched: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  chemOptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  chemOptionBadge: {
    backgroundColor: colors.bg.elevated,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  chemOptionBadgeMatched: {
    backgroundColor: '#DCFCE7',
  },
  chemOptionBadgeText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: colors.text.muted,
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
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  chemInShedBadgeText: {
    fontSize: 8,
    fontWeight: '800',
    color: '#15803D',
  },
  chemBackupText: {
    fontSize: 9,
    color: colors.text.muted,
  },
  chemOptionBody: {
    fontSize: 10.5,
    color: colors.text.primary,
    lineHeight: 14,
  },
  orDividerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 3,
  },
  orDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border.default,
  },
  orBadge: {
    backgroundColor: colors.bg.elevated,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    marginHorizontal: 4,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  orBadgeText: {
    fontSize: 8,
    fontWeight: '800',
    color: colors.text.muted,
  },

  // Predictions List
  predictionsCard: {
    backgroundColor: colors.bg.elevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 10,
  },
  predictionsTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.text.muted,
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  predictionsList: {
    gap: 4,
  },
  predictionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  predictionLabel: {
    fontSize: 11,
    color: colors.text.primary,
    flex: 1,
  },
  predictionPct: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.accent.bright,
    marginLeft: 8,
  },

  // Actions
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: colors.border.default,
    paddingTop: 8,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  deleteBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EF4444',
  },
});
