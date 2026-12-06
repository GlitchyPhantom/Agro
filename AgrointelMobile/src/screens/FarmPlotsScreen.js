import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useDrawer } from '../context/DrawerContext';
import { supabase } from '../lib/supabase';
import { API_BASE_URL } from '../config';
import colors from '../theme/colors';

const COMMON_CROPS = [
  { name: 'Tomato', icon: '🍅' },
  { name: 'Potato', icon: '🥔' },
  { name: 'Rice', icon: '🌾' },
  { name: 'Wheat', icon: '🌾' },
  { name: 'Corn', icon: '🌽' },
  { name: 'Cotton', icon: '🌿' },
  { name: 'Chili', icon: '🌶️' },
  { name: 'Sugarcane', icon: '🎋' },
  { name: 'Onion', icon: '🧅' },
  { name: 'Apple', icon: '🍎' },
  { name: 'Grape', icon: '🍇' },
];

const SOIL_TYPES = [
  'Loamy Soil',
  'Alluvial Soil',
  'Black Cotton Soil',
  'Red & Yellow Soil',
  'Sandy Soil',
  'Clayey Soil',
  'Laterite Soil',
];

const AREA_UNITS = ['Acres', 'Hectares', 'Bigha', 'Guntha'];

export default function FarmPlotsScreen({ navigation }) {
  const { user } = useAuth();
  const { openDrawer } = useDrawer();

  const [plots, setPlots] = useState([]);
  const [allScans, setAllScans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPlot, setEditingPlot] = useState(null);
  const [saving, setSaving] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    plot_name: '',
    area: '2.0',
    area_unit: 'Acres',
    crop: 'Tomato',
    sowing_date: new Date().toISOString().split('T')[0],
    soil_type: 'Loamy Soil',
    notes: '',
  });

  const fetchPlots = useCallback(async () => {
    if (!user?.id) return;
    try {
      // 1. Supabase direct
      const { data, error } = await supabase
        .from('farm_plots')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (!error && data) {
        setPlots(data);
        return;
      }

      // 2. Backend API fallback
      const res = await fetch(`${API_BASE_URL}/api/plots`, {
        headers: { 'X-User-Id': user.id },
      });
      if (res.ok) {
        const resData = await res.json();
        setPlots(resData.plots || []);
      }
    } catch (err) {
      console.warn('Error fetching farm plots:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  const fetchScans = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/history`, {
        headers: { 'X-User-Id': user.id },
      });
      if (res.ok) {
        const data = await res.json();
        setAllScans(data.scans || []);
        return;
      }
    } catch {}

    try {
      const { data } = await supabase
        .from('detections')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      if (data) setAllScans(data);
    } catch {}
  }, [user]);

  useEffect(() => {
    setLoading(true);
    Promise.allSettled([fetchPlots(), fetchScans()]).finally(() => {
      setLoading(false);
    });
  }, [fetchPlots, fetchScans]);

  const onRefresh = () => {
    setRefreshing(true);
    Promise.allSettled([fetchPlots(), fetchScans()]).finally(() => {
      setRefreshing(false);
    });
  };

  const getScansForPlot = (plot) => {
    return allScans.filter((s) => {
      let advisoryObj = s.advisory;
      if (typeof advisoryObj === 'string') {
        try {
          advisoryObj = JSON.parse(advisoryObj);
        } catch {}
      }

      const sPlotId = s.plot_id || (typeof advisoryObj === 'object' ? advisoryObj?.plot_id : null);
      const sPlotName = s.plot_name || (typeof advisoryObj === 'object' ? advisoryObj?.plot_name : null);
      const scanMode = s.scan_mode || (typeof advisoryObj === 'object' ? advisoryObj?.scan_mode : null);

      if (scanMode === 'other' || sPlotName === 'Other' || sPlotName === 'General' || (!sPlotId && !sPlotName)) {
        return false;
      }

      if (sPlotId && (sPlotId === plot.id || String(sPlotId) === String(plot.id))) {
        return true;
      }

      if (sPlotName && plot.plot_name && sPlotName.trim().toLowerCase() === plot.plot_name.trim().toLowerCase()) {
        return true;
      }

      return false;
    });
  };

  const calculateDaysSinceSowing = (sowingDate) => {
    if (!sowingDate) return null;
    const diffTime = Math.abs(new Date() - new Date(sowingDate));
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  };

  const getCropEmoji = (cropName) => {
    const matched = COMMON_CROPS.find((c) =>
      cropName?.toLowerCase().includes(c.name.toLowerCase().split(' ')[0])
    );
    return matched ? matched.icon : '🌱';
  };

  const openAddModal = () => {
    setEditingPlot(null);
    setFormData({
      plot_name: '',
      area: '2.0',
      area_unit: 'Acres',
      crop: 'Tomato',
      sowing_date: new Date().toISOString().split('T')[0],
      soil_type: 'Loamy Soil',
      notes: '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (plot) => {
    setEditingPlot(plot);
    setFormData({
      plot_name: plot.plot_name,
      area: String(plot.area),
      area_unit: plot.area_unit || 'Acres',
      crop: plot.crop,
      sowing_date: plot.sowing_date || new Date().toISOString().split('T')[0],
      soil_type: plot.soil_type || 'Loamy Soil',
      notes: plot.notes || '',
    });
    setIsModalOpen(true);
  };

  const handleSavePlot = async () => {
    if (!formData.plot_name.trim() || !formData.area || !formData.crop.trim()) {
      Alert.alert('Validation Error', 'Please fill in plot name, area, and crop.');
      return;
    }

    setSaving(true);
    const plotPayload = {
      user_id: user.id,
      plot_name: formData.plot_name.trim(),
      area: parseFloat(formData.area),
      area_unit: formData.area_unit,
      crop: formData.crop.trim(),
      sowing_date: formData.sowing_date || null,
      soil_type: formData.soil_type || null,
      notes: formData.notes?.trim() || null,
    };

    try {
      if (editingPlot) {
        // UPDATE
        let updatedItem = { ...editingPlot, ...plotPayload, updated_at: new Date().toISOString() };
        const { data, error } = await supabase
          .from('farm_plots')
          .update(plotPayload)
          .eq('id', editingPlot.id)
          .select();

        if (error) {
          await fetch(`${API_BASE_URL}/api/plots/${editingPlot.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'X-User-Id': user.id },
            body: JSON.stringify(plotPayload),
          });
        } else if (data && data[0]) {
          updatedItem = data[0];
        }

        setPlots((prev) => prev.map((p) => (p.id === editingPlot.id ? updatedItem : p)));
      } else {
        // CREATE
        let newRecord = {
          id: `plot-${Date.now()}`,
          ...plotPayload,
          created_at: new Date().toISOString(),
        };

        const { data, error } = await supabase
          .from('farm_plots')
          .insert([plotPayload])
          .select();

        if (error) {
          try {
            const res = await fetch(`${API_BASE_URL}/api/plots`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-User-Id': user.id },
              body: JSON.stringify(plotPayload),
            });
            if (res.ok) {
              const resData = await res.json();
              if (resData.plot) newRecord = resData.plot;
            }
          } catch (e) {
            console.warn('Backend add plot error:', e);
          }
        } else if (data && data[0]) {
          newRecord = data[0];
        }

        setPlots((prev) => [newRecord, ...prev]);
      }

      setIsModalOpen(false);
    } catch (err) {
      console.error('Save plot error:', err);
      Alert.alert('Error', 'Failed to save plot. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlot = (plot) => {
    Alert.alert(
      'Delete Plot',
      `Are you sure you want to delete "${plot.plot_name}" from your farm profile?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await supabase.from('farm_plots').delete().eq('id', plot.id);
              await fetch(`${API_BASE_URL}/api/plots/${plot.id}`, {
                method: 'DELETE',
                headers: { 'X-User-Id': user.id },
              }).catch(() => null);

              setPlots((prev) => prev.filter((p) => p.id !== plot.id));
            } catch (err) {
              Alert.alert('Error', 'Could not delete plot.');
            }
          },
        },
      ]
    );
  };

  // Stats
  const totalPlots = plots.length;
  const totalArea = plots.reduce((acc, p) => acc + (parseFloat(p.area) || 0), 0);
  const uniqueCrops = new Set(plots.map((p) => p.crop?.trim()).filter(Boolean)).size;

  const filteredPlots = plots.filter((plot) => {
    const q = searchQuery.toLowerCase();
    return (
      (plot.plot_name || '').toLowerCase().includes(q) ||
      (plot.crop || '').toLowerCase().includes(q) ||
      (plot.soil_type || '').toLowerCase().includes(q) ||
      (plot.notes || '').toLowerCase().includes(q)
    );
  });

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg.primary} />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.hamburgerBtn}
            onPress={openDrawer}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="menu-outline" size={24} color={colors.text.primary} />
          </TouchableOpacity>
          <View>
            <View style={styles.categoryRow}>
              <Ionicons name="location" size={12} color={colors.accent.bright} />
              <Text style={styles.categoryText}>FARM RESOURCE PROFILE</Text>
            </View>
            <Text style={styles.headerTitle}>My Farm Plots</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.addBtn} onPress={openAddModal} activeOpacity={0.8}>
          <Ionicons name="add" size={18} color="#FFFFFF" />
          <Text style={styles.addBtnText}>Add Plot</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={filteredPlots}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent.primary}
          />
        }
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <Text style={styles.pageSub}>
              Manage your agricultural land, crop cycles, and connect them with AI disease diagnostics.
            </Text>

            {/* 3 Stats Overview Cards */}
            <View style={styles.statsGrid}>
              {/* Total Plots */}
              <View style={styles.statCard}>
                <View style={styles.statTop}>
                  <Text style={styles.statLabel} numberOfLines={2}>
                    Total Plots
                  </Text>
                  <View style={[styles.statIconBox, { backgroundColor: '#DCFCE7' }]}>
                    <Ionicons name="layers-outline" size={14} color="#15803D" />
                  </View>
                </View>
                <Text style={styles.statNumber}>{loading ? '...' : totalPlots}</Text>
                <View style={styles.statCaptionRow}>
                  <Ionicons name="checkmark-circle" size={11} color="#15803D" />
                  <Text style={styles.statCaptionText} numberOfLines={1}>
                    Registered fields
                  </Text>
                </View>
              </View>

              {/* Cultivated Area */}
              <View style={styles.statCard}>
                <View style={styles.statTop}>
                  <Text style={styles.statLabel} numberOfLines={2}>
                    Cultivated Area
                  </Text>
                  <View style={[styles.statIconBox, { backgroundColor: '#CCFBF1' }]}>
                    <Ionicons name="map-outline" size={14} color="#0F766E" />
                  </View>
                </View>
                <Text style={styles.statNumber}>
                  {loading ? '...' : totalArea.toFixed(1)}{' '}
                  <Text style={styles.statUnit}>Acres</Text>
                </Text>
                <View style={styles.statCaptionRow}>
                  <Ionicons name="trending-up" size={11} color="#0F766E" />
                  <Text style={styles.statCaptionText} numberOfLines={1}>
                    Active coverage
                  </Text>
                </View>
              </View>

              {/* Active Crops */}
              <View style={styles.statCard}>
                <View style={styles.statTop}>
                  <Text style={styles.statLabel} numberOfLines={2}>
                    Active Crops
                  </Text>
                  <View style={[styles.statIconBox, { backgroundColor: '#DCFCE7' }]}>
                    <Ionicons name="leaf-outline" size={14} color="#166534" />
                  </View>
                </View>
                <Text style={styles.statNumber}>{loading ? '...' : uniqueCrops}</Text>
                <View style={styles.statCaptionRow}>
                  <Ionicons name="shield-checkmark" size={11} color="#166534" />
                  <Text style={styles.statCaptionText} numberOfLines={1}>
                    Crop varieties
                  </Text>
                </View>
              </View>
            </View>

            {/* Search Bar */}
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={18} color={colors.text.muted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search plot name, crop, soil..."
                placeholderTextColor={colors.text.muted}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="close-circle" size={18} color={colors.text.muted} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.centerLoading}>
              <ActivityIndicator color={colors.accent.primary} size="large" />
              <Text style={styles.loadingText}>Syncing farm plots...</Text>
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="location-outline" size={36} color={colors.accent.primary} />
              </View>
              <Text style={styles.emptyTitle}>No Plots Found</Text>
              <Text style={styles.emptyText}>
                {searchQuery
                  ? 'No farm plots match your current search.'
                  : 'Add your agricultural land plots to enable smart, land-area-tailored disease treatment recommendations.'}
              </Text>
              {!searchQuery && (
                <TouchableOpacity style={styles.emptyBtn} onPress={openAddModal} activeOpacity={0.8}>
                  <Ionicons name="add" size={18} color="#FFFFFF" />
                  <Text style={styles.emptyBtnText}>Add Your First Plot</Text>
                </TouchableOpacity>
              )}
            </View>
          )
        }
        renderItem={({ item }) => {
          const daysOld = calculateDaysSinceSowing(item.sowing_date);
          const plotHistory = getScansForPlot(item);
          const isHarvested = item.status === 'harvested' || Boolean(item.harvest_date);

          return (
            <View style={styles.plotCard}>
              {/* Card Top: Avatar, Name, Badge, Actions */}
              <View style={styles.cardHeader}>
                <View style={styles.cardHeaderLeft}>
                  <View style={styles.cropAvatarBox}>
                    <Text style={{ fontSize: 24 }}>{getCropEmoji(item.crop)}</Text>
                  </View>
                  <View style={styles.plotNameWrap}>
                    <Text style={styles.plotNameText} numberOfLines={1}>
                      {item.plot_name}
                    </Text>
                    <View style={styles.cropBadge}>
                      <Text style={styles.cropBadgeText}>{item.crop}</Text>
                    </View>
                  </View>
                </View>

                {/* Edit & Delete Actions */}
                <View style={styles.cardActionsRow}>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => openEditModal(item)}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="create-outline" size={18} color={colors.text.secondary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.deleteActionBtn]}
                    onPress={() => handleDeletePlot(item)}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="trash-outline" size={18} color="#DC2626" />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Size & Soil Type Grid Box */}
              <View style={styles.detailsBox}>
                <View style={styles.detailCol}>
                  <Text style={styles.detailLabel}>PLOT SIZE</Text>
                  <Text style={styles.detailValue}>
                    {item.area}{' '}
                    <Text style={styles.detailValueAccent}>{item.area_unit || 'Acres'}</Text>
                  </Text>
                </View>
                <View style={styles.detailDivider} />
                <View style={styles.detailCol}>
                  <Text style={styles.detailLabel}>SOIL TYPE</Text>
                  <Text style={styles.detailValue} numberOfLines={1}>
                    {item.soil_type || 'Loamy Soil'}
                  </Text>
                </View>
              </View>

              {/* Sowing Date & Days Old */}
              {item.sowing_date ? (
                <View style={styles.sowingRow}>
                  <View style={styles.sowingDateWrap}>
                    <Ionicons name="calendar-outline" size={14} color={colors.accent.bright} />
                    <Text style={styles.sowingDateText}>
                      Sown:{' '}
                      {new Date(item.sowing_date).toLocaleDateString('en-IN', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </Text>
                  </View>
                  {daysOld !== null ? (
                    <View style={styles.daysOldPill}>
                      <Text style={styles.daysOldText}>Day {daysOld}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Field Notes */}
              {item.notes ? (
                <View style={styles.notesWrap}>
                  <Text style={styles.notesText} numberOfLines={2}>
                    "{item.notes}"
                  </Text>
                </View>
              ) : null}

              {/* Season Status Overview */}
              <View style={styles.statusRow}>
                <Text style={styles.statusLabel}>Season Status:</Text>
                {isHarvested ? (
                  <View style={styles.harvestBadge}>
                    <Text style={{ fontSize: 11 }}>🌾</Text>
                    <Text style={styles.harvestBadgeText}>Harvest Completed</Text>
                  </View>
                ) : plotHistory.length > 0 ? (
                  <View style={styles.scansRecordBadge}>
                    <Ionicons name="pulse" size={13} color="#15803D" />
                    <Text style={styles.scansRecordBadgeText}>
                      {plotHistory.length} Scan{plotHistory.length > 1 ? 's' : ''} on Record
                    </Text>
                  </View>
                ) : (
                  <View style={styles.healthyBadge}>
                    <Ionicons name="checkmark-circle" size={13} color="#15803D" />
                    <Text style={styles.healthyBadgeText}>Optimal Leaf Health</Text>
                  </View>
                )}
              </View>

              {/* Card Actions: View Timeline & Diagnose Leaf */}
              <View style={styles.cardActionsFooter}>
                <TouchableOpacity
                  style={styles.timelineBtn}
                  onPress={() =>
                    navigation.navigate('PlotTimeline', {
                      plotId: item.id,
                      plot: item,
                    })
                  }
                  activeOpacity={0.8}
                >
                  <Ionicons name="time-outline" size={15} color={colors.text.primary} />
                  <Text style={styles.timelineBtnText}>View Timeline</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.diagnoseBtn}
                  onPress={() =>
                    navigation.navigate('MainTabs', {
                      screen: 'Scanner',
                      params: { plotId: item.id, plotName: item.plot_name },
                    })
                  }
                  activeOpacity={0.8}
                >
                  <Ionicons name="scan-outline" size={15} color="#FFFFFF" />
                  <Text style={styles.diagnoseBtnText}>Diagnose Leaf</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />

      {/* Add / Edit Plot Modal */}
      <Modal
        visible={isModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderLeft}>
                <View style={styles.modalIconWrap}>
                  <Ionicons name="location" size={18} color={colors.accent.primary} />
                </View>
                <View>
                  <Text style={styles.modalTitle}>
                    {editingPlot ? 'Edit Farm Plot' : 'Add New Farm Plot'}
                  </Text>
                  <Text style={styles.modalSub}>
                    Configure land details for personalized recommendations
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setIsModalOpen(false)}
                style={styles.modalCloseBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={22} color={colors.text.muted} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Plot Name */}
              <Text style={styles.inputLabel}>PLOT / FIELD NAME *</Text>
              <TextInput
                style={styles.inputField}
                placeholder="e.g. North Acre, Green Valley Block B"
                placeholderTextColor={colors.text.muted}
                value={formData.plot_name}
                onChangeText={(val) => setFormData((p) => ({ ...p, plot_name: val }))}
              />

              {/* Land Area & Unit */}
              <View style={styles.inputRow}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={styles.inputLabel}>LAND AREA *</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="e.g. 2.5"
                    placeholderTextColor={colors.text.muted}
                    keyboardType="numeric"
                    value={formData.area}
                    onChangeText={(val) => setFormData((p) => ({ ...p, area: val }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>UNIT</Text>
                  <View style={styles.unitSelector}>
                    {AREA_UNITS.slice(0, 2).map((u) => (
                      <TouchableOpacity
                        key={u}
                        style={[
                          styles.unitBtn,
                          formData.area_unit === u && styles.unitBtnActive,
                        ]}
                        onPress={() => setFormData((p) => ({ ...p, area_unit: u }))}
                      >
                        <Text
                          style={[
                            styles.unitBtnText,
                            formData.area_unit === u && styles.unitBtnTextActive,
                          ]}
                        >
                          {u}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>

              {/* Growing Crop */}
              <Text style={styles.inputLabel}>GROWING CROP *</Text>
              <TextInput
                style={styles.inputField}
                placeholder="e.g. Tomato, Rice, Wheat..."
                placeholderTextColor={colors.text.muted}
                value={formData.crop}
                onChangeText={(val) => setFormData((p) => ({ ...p, crop: val }))}
              />

              {/* Quick Crop Chips */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.cropChipsScroll}
              >
                {COMMON_CROPS.map((c) => {
                  const isSelected =
                    formData.crop.toLowerCase() === c.name.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={c.name}
                      style={[
                        styles.cropChip,
                        isSelected && styles.cropChipActive,
                      ]}
                      onPress={() => setFormData((p) => ({ ...p, crop: c.name }))}
                    >
                      <Text style={{ fontSize: 14 }}>{c.icon}</Text>
                      <Text
                        style={[
                          styles.cropChipText,
                          isSelected && styles.cropChipTextActive,
                        ]}
                      >
                        {c.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Sowing Date */}
              <Text style={styles.inputLabel}>SOWING DATE (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.inputField}
                placeholder="2026-05-15"
                placeholderTextColor={colors.text.muted}
                value={formData.sowing_date}
                onChangeText={(val) => setFormData((p) => ({ ...p, sowing_date: val }))}
              />

              {/* Soil Type Selection */}
              <Text style={styles.inputLabel}>SOIL TYPE</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.soilChipsScroll}
              >
                {SOIL_TYPES.map((s) => {
                  const isSelected = formData.soil_type === s;
                  return (
                    <TouchableOpacity
                      key={s}
                      style={[styles.soilChip, isSelected && styles.soilChipActive]}
                      onPress={() => setFormData((p) => ({ ...p, soil_type: s }))}
                    >
                      <Text
                        style={[
                          styles.soilChipText,
                          isSelected && styles.soilChipTextActive,
                        ]}
                      >
                        {s}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Field Notes */}
              <Text style={styles.inputLabel}>FIELD NOTES (OPTIONAL)</Text>
              <TextInput
                style={[styles.inputField, styles.textArea]}
                placeholder="Irrigation schedule, previous crops, or special conditions..."
                placeholderTextColor={colors.text.muted}
                multiline
                numberOfLines={3}
                value={formData.notes}
                onChangeText={(val) => setFormData((p) => ({ ...p, notes: val }))}
              />

              {/* Action Buttons */}
              <View style={styles.modalActionRow}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setIsModalOpen(false)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.saveBtn}
                  onPress={handleSavePlot}
                  disabled={saving}
                  activeOpacity={0.8}
                >
                  {saving ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.saveBtnText}>
                      {editingPlot ? 'Update Plot' : 'Create Plot'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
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
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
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
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 1,
  },
  categoryText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: colors.accent.bright,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text.primary,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accent.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 4,
  },
  addBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  listContent: {
    padding: 16,
    paddingBottom: 40,
  },
  listHeader: {
    marginBottom: 14,
  },
  pageSub: {
    fontSize: 13,
    color: colors.text.muted,
    lineHeight: 18,
    marginBottom: 14,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.bg.card,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  statTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 4,
    marginBottom: 6,
    minHeight: 28,
  },
  statLabel: {
    flex: 1,
    flexShrink: 1,
    fontSize: 9.5,
    fontWeight: '800',
    color: colors.text.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.2,
    lineHeight: 13,
  },
  statIconBox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  statNumber: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text.primary,
    marginBottom: 3,
  },
  statUnit: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.text.muted,
  },
  statCaptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  statCaptionText: {
    flex: 1,
    fontSize: 9,
    fontWeight: '600',
    color: colors.accent.bright,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.card,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.text.primary,
    padding: 0,
  },
  centerLoading: {
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: colors.text.muted,
  },
  emptyContainer: {
    backgroundColor: colors.bg.card,
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border.default,
    borderStyle: 'dashed',
    marginTop: 10,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text.primary,
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 12,
    color: colors.text.muted,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 16,
  },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accent.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  emptyBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  plotCard: {
    backgroundColor: colors.bg.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border.default,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  cropAvatarBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  plotNameWrap: {
    flex: 1,
  },
  plotNameText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text.primary,
  },
  cropBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    marginTop: 3,
  },
  cropBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
  },
  cardActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.bg.elevated,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  deleteActionBtn: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FECACA',
  },
  detailsBox: {
    flexDirection: 'row',
    backgroundColor: colors.bg.primary,
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border.subtle,
  },
  detailCol: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.text.muted,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.primary,
  },
  detailValueAccent: {
    fontSize: 11,
    color: colors.accent.bright,
    fontWeight: '600',
  },
  detailDivider: {
    width: 1,
    height: '100%',
    backgroundColor: colors.border.default,
    marginHorizontal: 10,
  },
  sowingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sowingDateWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  sowingDateText: {
    fontSize: 11,
    color: colors.text.secondary,
    fontWeight: '500',
  },
  daysOldPill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  daysOldText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
  },
  notesWrap: {
    backgroundColor: colors.bg.elevated,
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
  },
  notesText: {
    fontSize: 11,
    color: colors.text.secondary,
    fontStyle: 'italic',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border.subtle,
    marginBottom: 12,
  },
  statusLabel: {
    fontSize: 11,
    color: colors.text.muted,
    fontWeight: '600',
  },
  harvestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    gap: 4,
  },
  harvestBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  scansRecordBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    borderColor: '#BBF7D0',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    gap: 4,
  },
  scansRecordBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  healthyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    borderColor: '#BBF7D0',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    gap: 4,
  },
  healthyBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  cardActionsFooter: {
    flexDirection: 'row',
    gap: 8,
  },
  timelineBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg.elevated,
    borderRadius: 10,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.border.default,
    gap: 5,
  },
  timelineBtnText: {
    color: colors.text.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  diagnoseBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#15803D',
    borderRadius: 10,
    paddingVertical: 9,
    gap: 5,
  },
  diagnoseBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.bg.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
    padding: 20,
    paddingBottom: 34,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
    marginBottom: 14,
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  modalIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text.primary,
  },
  modalSub: {
    fontSize: 11,
    color: colors.text.muted,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalBody: {
    flexGrow: 1,
  },
  inputLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.text.secondary,
    letterSpacing: 0.5,
    marginBottom: 6,
    marginTop: 10,
  },
  inputField: {
    backgroundColor: colors.bg.primary,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    fontSize: 13,
    color: colors.text.primary,
  },
  inputRow: {
    flexDirection: 'row',
  },
  unitSelector: {
    flexDirection: 'row',
    backgroundColor: colors.bg.primary,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    overflow: 'hidden',
    height: 42,
  },
  unitBtn: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  unitBtnActive: {
    backgroundColor: colors.accent.primary,
  },
  unitBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.secondary,
  },
  unitBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  cropChipsScroll: {
    gap: 6,
    paddingVertical: 8,
  },
  cropChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
    gap: 5,
  },
  cropChipActive: {
    backgroundColor: '#DCFCE7',
    borderColor: colors.accent.primary,
  },
  cropChipText: {
    fontSize: 12,
    color: colors.text.secondary,
    fontWeight: '500',
  },
  cropChipTextActive: {
    color: '#15803D',
    fontWeight: '700',
  },
  soilChipsScroll: {
    gap: 6,
    paddingVertical: 8,
  },
  soilChip: {
    backgroundColor: colors.bg.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  soilChipActive: {
    backgroundColor: '#DCFCE7',
    borderColor: colors.accent.primary,
  },
  soilChipText: {
    fontSize: 12,
    color: colors.text.secondary,
    fontWeight: '500',
  },
  soilChipTextActive: {
    color: '#15803D',
    fontWeight: '700',
  },
  textArea: {
    height: 70,
    textAlignVertical: 'top',
  },
  modalActionRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
    marginBottom: 10,
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: colors.bg.elevated,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.secondary,
  },
  saveBtn: {
    flex: 1,
    backgroundColor: colors.accent.primary,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
