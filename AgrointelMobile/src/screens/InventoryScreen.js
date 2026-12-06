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

const CATEGORIES = [
  'Fungicide',
  'Pesticide',
  'Fertilizer',
  'Insecticide',
  'Herbicide',
  'Bio-Control / Organic',
  'Seeds',
  'Other',
];

const COMMON_AGRI_CHEMICALS = [
  { name: 'Mancozeb 75% WP', category: 'Fungicide', unit: 'g', defaultQty: 500, active: 'Mancozeb 75%' },
  { name: 'Copper Oxychloride 50% WP', category: 'Fungicide', unit: 'g', defaultQty: 500, active: 'Copper Oxychloride' },
  { name: 'Neem Oil 10000 PPM', category: 'Bio-Control / Organic', unit: 'ml', defaultQty: 1000, active: 'Azadirachtin 1%' },
  { name: 'Trichoderma Viride', category: 'Bio-Control / Organic', unit: 'kg', defaultQty: 2, active: 'Trichoderma 1% WP' },
  { name: 'Chlorpyrifos 20% EC', category: 'Insecticide', unit: 'ml', defaultQty: 500, active: 'Chlorpyrifos 20%' },
  { name: 'Imidacloprid 17.8% SL', category: 'Insecticide', unit: 'ml', defaultQty: 250, active: 'Imidacloprid' },
  { name: 'Urea 46% N', category: 'Fertilizer', unit: 'kg', defaultQty: 50, active: 'Nitrogen 46%' },
  { name: 'DAP (18-46-0)', category: 'Fertilizer', unit: 'kg', defaultQty: 50, active: 'NPK 18:46:0' },
  { name: 'NPK 19-19-19', category: 'Fertilizer', unit: 'kg', defaultQty: 5, active: 'Balanced NPK' },
  { name: 'Carbendazim 50% WP', category: 'Fungicide', unit: 'g', defaultQty: 250, active: 'Carbendazim' },
];

const UNITS = ['g', 'kg', 'ml', 'L', 'packets', 'bottles', 'bags'];

export default function InventoryScreen({ navigation }) {
  const { user } = useAuth();
  const { openDrawer } = useDrawer();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [saving, setSaving] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    item_name: '',
    category: 'Fungicide',
    quantity: '500',
    unit: 'g',
    active_ingredient: '',
    expiry_date: '',
    notes: '',
  });

  const fetchInventory = useCallback(async () => {
    if (!user?.id) return;
    try {
      // 1. Try Supabase direct query
      const { data, error } = await supabase
        .from('farm_inventory')
        .select('*')
        .eq('user_id', user.id)
        .order('category');

      if (!error && data) {
        setItems(data);
        return;
      }

      // 2. Fallback to backend API
      const res = await fetch(`${API_BASE_URL}/api/inventory`, {
        headers: { 'X-User-Id': user.id },
      });
      if (res.ok) {
        const resData = await res.json();
        setItems(resData.inventory || []);
      }
    } catch (err) {
      console.warn('Error fetching inventory:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    fetchInventory();
  }, [fetchInventory]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchInventory();
  };

  const openAddModal = () => {
    setEditingItem(null);
    setFormData({
      item_name: '',
      category: 'Fungicide',
      quantity: '500',
      unit: 'g',
      active_ingredient: '',
      expiry_date: '',
      notes: '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setFormData({
      item_name: item.item_name,
      category: item.category || 'Fungicide',
      quantity: String(item.quantity),
      unit: item.unit || 'g',
      active_ingredient: item.active_ingredient || '',
      expiry_date: item.expiry_date || '',
      notes: item.notes || '',
    });
    setIsModalOpen(true);
  };

  const handleSelectPreset = (preset) => {
    setFormData((prev) => ({
      ...prev,
      item_name: preset.name,
      category: preset.category,
      unit: preset.unit,
      quantity: preset.defaultQty.toString(),
      active_ingredient: preset.active,
    }));
  };

  const handleSaveItem = async () => {
    if (!formData.item_name.trim() || !formData.category) {
      Alert.alert('Validation Error', 'Please specify product name and category.');
      return;
    }
    if (!formData.quantity || isNaN(formData.quantity) || Number(formData.quantity) < 0) {
      Alert.alert('Validation Error', 'Please enter a valid stock quantity.');
      return;
    }

    setSaving(true);
    const itemPayload = {
      user_id: user.id,
      item_name: formData.item_name.trim(),
      category: formData.category,
      quantity: parseFloat(formData.quantity) || 0,
      unit: formData.unit,
      active_ingredient: formData.active_ingredient?.trim() || null,
      expiry_date: formData.expiry_date?.trim() || null,
      notes: formData.notes?.trim() || null,
    };

    try {
      if (editingItem) {
        // UPDATE
        let updated = { ...editingItem, ...itemPayload, updated_at: new Date().toISOString() };
        const { data, error } = await supabase
          .from('farm_inventory')
          .update(itemPayload)
          .eq('id', editingItem.id)
          .select();

        if (error) {
          await fetch(`${API_BASE_URL}/api/inventory/${editingItem.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'X-User-Id': user.id },
            body: JSON.stringify(itemPayload),
          });
        } else if (data && data[0]) {
          updated = data[0];
        }

        setItems((prev) => prev.map((i) => (i.id === editingItem.id ? updated : i)));
      } else {
        // CREATE
        let newRecord = {
          id: `inv-${Date.now()}`,
          ...itemPayload,
          created_at: new Date().toISOString(),
        };

        const { data, error } = await supabase
          .from('farm_inventory')
          .insert([itemPayload])
          .select();

        if (error) {
          try {
            const res = await fetch(`${API_BASE_URL}/api/inventory`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-User-Id': user.id },
              body: JSON.stringify(itemPayload),
            });
            if (res.ok) {
              const resData = await res.json();
              if (resData.item) newRecord = resData.item;
            }
          } catch (err) {
            console.warn('Backend add inventory failed:', err);
          }
        } else if (data && data[0]) {
          newRecord = data[0];
        }

        setItems((prev) => [newRecord, ...prev]);
      }

      setIsModalOpen(false);
    } catch (err) {
      console.error('Save inventory error:', err);
      Alert.alert('Error', 'Failed to save inventory item.');
    } finally {
      setSaving(false);
    }
  };

  // Quick Stock Adjuster (+ / - stepper for in-field updates)
  const adjustStock = async (item, delta) => {
    const currentQty = parseFloat(item.quantity) || 0;
    const step = item.unit === 'kg' || item.unit === 'L' ? 0.5 : 50;
    const newQty = Math.max(0, Math.round((currentQty + delta * step) * 10) / 10);

    const updated = { ...item, quantity: newQty, updated_at: new Date().toISOString() };
    setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));

    try {
      await supabase.from('farm_inventory').update({ quantity: newQty }).eq('id', item.id);
      await fetch(`${API_BASE_URL}/api/inventory/${item.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-User-Id': user.id },
        body: JSON.stringify({ quantity: newQty }),
      }).catch(() => null);
    } catch (e) {
      console.warn('Could not sync stock change:', e);
    }
  };

  const handleDeleteItem = (item) => {
    Alert.alert(
      'Delete Item',
      `Remove "${item.item_name}" from your farm shed inventory?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await supabase.from('farm_inventory').delete().eq('id', item.id);
              await fetch(`${API_BASE_URL}/api/inventory/${item.id}`, {
                method: 'DELETE',
                headers: { 'X-User-Id': user.id },
              }).catch(() => null);

              setItems((prev) => prev.filter((i) => i.id !== item.id));
            } catch (err) {
              Alert.alert('Error', 'Could not delete item.');
            }
          },
        },
      ]
    );
  };

  const getCategoryTheme = (cat) => {
    switch (cat) {
      case 'Fungicide':
        return { bg: '#DCFCE7', text: '#15803D', border: '#BBF7D0', icon: 'shield-checkmark-outline' };
      case 'Pesticide':
      case 'Insecticide':
        return { bg: '#FEF3C7', text: '#B45309', border: '#FDE68A', icon: 'bug-outline' };
      case 'Fertilizer':
        return { bg: '#DBEAFE', text: '#1D4ED8', border: '#BFDBFE', icon: 'leaf-outline' };
      case 'Bio-Control / Organic':
        return { bg: '#CCFBF1', text: '#0F766E', border: '#99F6E4', icon: 'water-outline' };
      default:
        return { bg: '#F3E8FF', text: '#7E22CE', border: '#E9D5FF', icon: 'flask-outline' };
    }
  };

  // Stats calculation
  const totalItems = items.length;
  const plantMedicines = items.filter((i) =>
    ['Fungicide', 'Pesticide', 'Insecticide', 'Herbicide'].includes(i.category)
  ).length;
  const fertilizers = items.filter((i) => i.category === 'Fertilizer').length;
  const lowStockItems = items.filter((i) => parseFloat(i.quantity) <= 0.5).length;

  const filteredItems = items.filter((item) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      (item.item_name || '').toLowerCase().includes(q) ||
      (item.active_ingredient || '').toLowerCase().includes(q) ||
      (item.category || '').toLowerCase().includes(q) ||
      (item.notes || '').toLowerCase().includes(q);

    const matchesCategory =
      selectedCategory === 'All' || (item.category || '').toLowerCase() === selectedCategory.toLowerCase();

    return matchesSearch && matchesCategory;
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
          <View style={styles.headerTitleWrap}>
            <View style={styles.categoryRow}>
              <Ionicons name="cube" size={11} color={colors.accent.bright} />
              <Text style={styles.categoryText} numberOfLines={1}>SHED RESOURCES & MEDICINE</Text>
            </View>
            <Text style={styles.headerTitle} numberOfLines={1}>Farm Inventory</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.addBtn} onPress={openAddModal} activeOpacity={0.8}>
          <Ionicons name="add" size={18} color="#FFFFFF" />
          <Text style={styles.addBtnText}>Add Resource</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={filteredItems}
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
              Log pesticides, fungicides, and fertilizers in stock so AI can formulate personalized, money-saving treatments.
            </Text>

            {/* 4 Stats Cards in 2x2 Grid (No overlapping, ample room) */}
            <View style={styles.statsGrid}>
              {/* In Shed */}
              <View style={styles.statCard}>
                <View style={styles.statTop}>
                  <Text style={styles.statLabel} numberOfLines={1}>IN SHED</Text>
                  <View style={[styles.statIconBox, { backgroundColor: '#DCFCE7' }]}>
                    <Ionicons name="cube-outline" size={16} color="#15803D" />
                  </View>
                </View>
                <Text style={styles.statNumber}>{loading ? '...' : totalItems}</Text>
                <Text style={styles.statCaption} numberOfLines={1}>Stored products</Text>
              </View>

              {/* Plant Medicines */}
              <View style={styles.statCard}>
                <View style={styles.statTop}>
                  <Text style={styles.statLabel} numberOfLines={1}>PLANT MEDICINES</Text>
                  <View style={[styles.statIconBox, { backgroundColor: '#CCFBF1' }]}>
                    <Ionicons name="flask-outline" size={16} color="#0F766E" />
                  </View>
                </View>
                <Text style={styles.statNumber}>{loading ? '...' : plantMedicines}</Text>
                <Text style={styles.statCaption} numberOfLines={1}>Fungicides & sprays</Text>
              </View>

              {/* Fertilizers */}
              <View style={styles.statCard}>
                <View style={styles.statTop}>
                  <Text style={styles.statLabel} numberOfLines={1}>FERTILIZERS</Text>
                  <View style={[styles.statIconBox, { backgroundColor: '#DBEAFE' }]}>
                    <Ionicons name="leaf-outline" size={16} color="#1D4ED8" />
                  </View>
                </View>
                <Text style={styles.statNumber}>{loading ? '...' : fertilizers}</Text>
                <Text style={styles.statCaption} numberOfLines={1}>Nutrients & inputs</Text>
              </View>

              {/* Low / Empty Stock */}
              <View style={styles.statCard}>
                <View style={styles.statTop}>
                  <Text style={styles.statLabel} numberOfLines={1}>LOW STOCK</Text>
                  <View
                    style={[
                      styles.statIconBox,
                      { backgroundColor: lowStockItems > 0 ? '#FEE2E2' : '#F1F5F9' },
                    ]}
                  >
                    <Ionicons
                      name="alert-circle-outline"
                      size={16}
                      color={lowStockItems > 0 ? '#DC2626' : colors.text.muted}
                    />
                  </View>
                </View>
                <Text
                  style={[
                    styles.statNumber,
                    lowStockItems > 0 && { color: '#DC2626' },
                  ]}
                >
                  {loading ? '...' : lowStockItems}
                </Text>
                <Text style={styles.statCaption} numberOfLines={1}>Refill alerts</Text>
              </View>
            </View>

            {/* Search Bar */}
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={18} color={colors.text.muted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search chemical name, active formula..."
                placeholderTextColor={colors.text.muted}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery ? (
                <TouchableOpacity
                  onPress={() => setSearchQuery('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close-circle" size={18} color={colors.text.muted} />
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Category Filter Pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterPillsScroll}
            >
              {['All', 'Fungicide', 'Pesticide', 'Fertilizer', 'Bio-Control / Organic'].map((cat) => (
                <TouchableOpacity
                  key={cat}
                  style={[
                    styles.filterPill,
                    selectedCategory === cat && styles.filterPillActive,
                  ]}
                  onPress={() => setSelectedCategory(cat)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      selectedCategory === cat && styles.filterPillTextActive,
                    ]}
                  >
                    {cat}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.centerLoading}>
              <ActivityIndicator color={colors.accent.primary} size="large" />
              <Text style={styles.loadingText}>Syncing shed inventory...</Text>
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="cube-outline" size={36} color={colors.accent.primary} />
              </View>
              <Text style={styles.emptyTitle}>No Items in Inventory</Text>
              <Text style={styles.emptyText}>
                {searchQuery
                  ? 'No chemical or fertilizer matches your current query.'
                  : 'Add chemicals and fertilizers you have in your shed. When you scan a diseased plant, the AI will prioritize using these existing products to save you money!'}
              </Text>
              {!searchQuery && (
                <TouchableOpacity style={styles.emptyBtn} onPress={openAddModal} activeOpacity={0.8}>
                  <Ionicons name="add" size={18} color="#FFFFFF" />
                  <Text style={styles.emptyBtnText}>Add First Resource</Text>
                </TouchableOpacity>
              )}
            </View>
          )
        }
        renderItem={({ item }) => {
          const theme = getCategoryTheme(item.category);
          const isLowStock = parseFloat(item.quantity) <= 0.5;

          return (
            <View style={styles.itemCard}>
              {/* Header: Flask Icon, Name, Category Badge, Actions */}
              <View style={styles.cardHeader}>
                <View style={styles.cardHeaderLeft}>
                  <View style={[styles.itemAvatar, { backgroundColor: theme.bg }]}>
                    <Ionicons name={theme.icon} size={22} color={theme.text} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemNameText} numberOfLines={1}>
                      {item.item_name}
                    </Text>
                    <View
                      style={[
                        styles.categoryBadge,
                        { backgroundColor: theme.bg, borderColor: theme.border },
                      ]}
                    >
                      <Text style={[styles.categoryBadgeText, { color: theme.text }]}>
                        {item.category}
                      </Text>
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
                    <Ionicons name="create-outline" size={17} color={colors.text.secondary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.deleteActionBtn]}
                    onPress={() => handleDeleteItem(item)}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="trash-outline" size={17} color="#DC2626" />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Formula / Active Ingredient */}
              {item.active_ingredient ? (
                <View style={styles.formulaBox}>
                  <Text style={styles.formulaLabel}>FORMULA:</Text>
                  <Text style={styles.formulaText} numberOfLines={1}>
                    {item.active_ingredient}
                  </Text>
                </View>
              ) : null}

              {/* Stock Quantity Card with Stepper */}
              <View style={styles.stockBox}>
                <View>
                  <Text style={styles.stockLabel}>AVAILABLE STOCK</Text>
                  <View style={styles.stockValueRow}>
                    <Text style={[styles.stockValue, isLowStock && { color: '#D97706' }]}>
                      {item.quantity}
                    </Text>
                    <Text style={styles.stockUnit}>{item.unit}</Text>
                    {isLowStock ? (
                      <View style={styles.lowStockBadge}>
                        <Text style={styles.lowStockBadgeText}>Low</Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                {/* Quick Adjuster Stepper Buttons */}
                <View style={styles.stepperWrap}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => adjustStock(item, -1)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="remove" size={16} color={colors.text.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.stepperBtn, styles.stepperAddBtn]}
                    onPress={() => adjustStock(item, 1)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="add" size={16} color="#15803D" />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Expiry Date */}
              {item.expiry_date ? (
                <View style={styles.expiryRow}>
                  <Ionicons name="calendar-outline" size={13} color={colors.text.muted} />
                  <Text style={styles.expiryText}>
                    Valid until:{' '}
                    {new Date(item.expiry_date).toLocaleDateString('en-IN', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </Text>
                </View>
              ) : null}

              {/* Notes */}
              {item.notes ? (
                <View style={styles.notesBox}>
                  <Text style={styles.notesText} numberOfLines={2}>
                    "{item.notes}"
                  </Text>
                </View>
              ) : null}

              {/* Bottom Card Footer: AI Ready & Use in Scan */}
              <View style={styles.cardFooter}>
                <View style={styles.readyIndicator}>
                  <Ionicons name="shield-checkmark" size={14} color="#15803D" />
                  <Text style={styles.readyText}>Ready for AI Matching</Text>
                </View>

                <TouchableOpacity
                  style={styles.useScanBtn}
                  onPress={() => navigation.navigate('MainTabs', { screen: 'Scanner' })}
                  activeOpacity={0.8}
                >
                  <Text style={styles.useScanBtnText}>Use in Scan</Text>
                  <Ionicons name="chevron-forward" size={13} color={colors.accent.bright} />
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />

      {/* Add / Edit Inventory Modal */}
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
                  <Ionicons name="flask" size={18} color={colors.accent.primary} />
                </View>
                <View>
                  <Text style={styles.modalTitle}>
                    {editingItem ? 'Edit Farm Resource' : 'Add Resource to Shed'}
                  </Text>
                  <Text style={styles.modalSub}>
                    Log chemicals and fertilizers you currently have in stock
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
              {/* Quick Pick Presets */}
              {!editingItem ? (
                <View style={styles.presetsSection}>
                  <Text style={styles.presetsLabel}>⚡ QUICK PICK COMMON AGRI-INPUTS</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.presetsScroll}
                  >
                    {COMMON_AGRI_CHEMICALS.map((preset) => (
                      <TouchableOpacity
                        key={preset.name}
                        style={styles.presetChip}
                        onPress={() => handleSelectPreset(preset)}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.presetChipText}>{preset.name}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              {/* Product / Chemical Name */}
              <Text style={styles.inputLabel}>PRODUCT / CHEMICAL NAME *</Text>
              <TextInput
                style={styles.inputField}
                placeholder="e.g. Mancozeb 75% WP, Neem Oil, Urea"
                placeholderTextColor={colors.text.muted}
                value={formData.item_name}
                onChangeText={(val) => setFormData((p) => ({ ...p, item_name: val }))}
              />

              {/* Category */}
              <Text style={styles.inputLabel}>CATEGORY *</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipsScroll}
              >
                {CATEGORIES.map((c) => {
                  const isSelected = formData.category === c;
                  return (
                    <TouchableOpacity
                      key={c}
                      style={[styles.chip, isSelected && styles.chipActive]}
                      onPress={() => setFormData((p) => ({ ...p, category: c }))}
                    >
                      <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>
                        {c}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Quantity & Unit */}
              <View style={styles.inputRow}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={styles.inputLabel}>QUANTITY IN STOCK *</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="e.g. 500"
                    placeholderTextColor={colors.text.muted}
                    keyboardType="numeric"
                    value={formData.quantity}
                    onChangeText={(val) => setFormData((p) => ({ ...p, quantity: val }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>UNIT</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6 }}
                  >
                    {UNITS.map((u) => (
                      <TouchableOpacity
                        key={u}
                        style={[
                          styles.unitChip,
                          formData.unit === u && styles.unitChipActive,
                        ]}
                        onPress={() => setFormData((p) => ({ ...p, unit: u }))}
                      >
                        <Text
                          style={[
                            styles.unitChipText,
                            formData.unit === u && styles.unitChipTextActive,
                          ]}
                        >
                          {u}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              </View>

              {/* Active Ingredient */}
              <Text style={styles.inputLabel}>ACTIVE INGREDIENT / FORMULATION (OPTIONAL)</Text>
              <TextInput
                style={styles.inputField}
                placeholder="e.g. Mancozeb 75%, Azadirachtin, Copper Oxychloride"
                placeholderTextColor={colors.text.muted}
                value={formData.active_ingredient}
                onChangeText={(val) => setFormData((p) => ({ ...p, active_ingredient: val }))}
              />

              {/* Expiry Date */}
              <Text style={styles.inputLabel}>EXPIRY DATE (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.inputField}
                placeholder="2027-08-30"
                placeholderTextColor={colors.text.muted}
                value={formData.expiry_date}
                onChangeText={(val) => setFormData((p) => ({ ...p, expiry_date: val }))}
              />

              {/* Notes */}
              <Text style={styles.inputLabel}>FIELD NOTES (OPTIONAL)</Text>
              <TextInput
                style={[styles.inputField, styles.textArea]}
                placeholder="Storage location in shed, batch, or specific use..."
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
                  onPress={handleSaveItem}
                  disabled={saving}
                  activeOpacity={0.8}
                >
                  {saving ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.saveBtnText}>
                      {editingItem ? 'Update Resource' : 'Add to Shed'}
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
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  hamburgerBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: colors.bg.elevated,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
    flexShrink: 0,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 1,
  },
  categoryText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: colors.accent.bright,
    flexShrink: 1,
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
    flexShrink: 0,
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
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  statCard: {
    width: '48.5%',
    backgroundColor: colors.bg.card,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
    overflow: 'hidden',
  },
  statTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.text.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    flex: 1,
  },
  statIconBox: {
    width: 28,
    height: 28,
    borderRadius: 7,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  statNumber: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text.primary,
    marginBottom: 2,
  },
  statCaption: {
    fontSize: 11,
    color: colors.accent.bright,
    fontWeight: '600',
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
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.text.primary,
    padding: 0,
  },
  filterPillsScroll: {
    gap: 8,
    paddingBottom: 4,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: colors.bg.card,
    borderWidth: 1,
    borderColor: colors.border.default,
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
    fontWeight: '700',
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
  itemCard: {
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
    marginBottom: 10,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  itemAvatar: {
    width: 42,
    height: 42,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemNameText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text.primary,
  },
  categoryBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 3,
  },
  categoryBadgeText: {
    fontSize: 10,
    fontWeight: '700',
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
  formulaBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.primary,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    gap: 6,
  },
  formulaLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.text.muted,
  },
  formulaText: {
    fontSize: 11,
    color: colors.text.secondary,
    fontWeight: '600',
    flex: 1,
  },
  stockBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bg.primary,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border.subtle,
  },
  stockLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.text.muted,
    letterSpacing: 0.5,
  },
  stockValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
    marginTop: 2,
  },
  stockValue: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text.primary,
  },
  stockUnit: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.accent.bright,
  },
  lowStockBadge: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 6,
  },
  lowStockBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#DC2626',
  },
  stepperWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: 3,
    gap: 4,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: 7,
    backgroundColor: colors.bg.elevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperAddBtn: {
    backgroundColor: '#DCFCE7',
  },
  expiryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  expiryText: {
    fontSize: 11,
    color: colors.text.muted,
    fontWeight: '500',
  },
  notesBox: {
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
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border.subtle,
  },
  readyIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  readyText: {
    fontSize: 11,
    color: colors.text.muted,
    fontWeight: '600',
  },
  useScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  useScanBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accent.bright,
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
    marginBottom: 12,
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
  presetsSection: {
    marginBottom: 12,
  },
  presetsLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.text.muted,
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  presetsScroll: {
    gap: 6,
  },
  presetChip: {
    backgroundColor: colors.bg.primary,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  presetChipText: {
    fontSize: 11,
    color: colors.text.secondary,
    fontWeight: '600',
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
  chipsScroll: {
    gap: 6,
    paddingVertical: 4,
  },
  chip: {
    backgroundColor: colors.bg.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  chipActive: {
    backgroundColor: '#DCFCE7',
    borderColor: colors.accent.primary,
  },
  chipText: {
    fontSize: 12,
    color: colors.text.secondary,
    fontWeight: '500',
  },
  chipTextActive: {
    color: '#15803D',
    fontWeight: '700',
  },
  inputRow: {
    flexDirection: 'row',
  },
  unitChip: {
    backgroundColor: colors.bg.primary,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  unitChipActive: {
    backgroundColor: colors.accent.primary,
    borderColor: colors.accent.primary,
  },
  unitChipText: {
    fontSize: 12,
    color: colors.text.secondary,
    fontWeight: '600',
  },
  unitChipTextActive: {
    color: '#FFFFFF',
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
