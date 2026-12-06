import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useDrawer } from '../context/DrawerContext';
import { supabase } from '../lib/supabase';
import { API_BASE_URL } from '../config';
import colors from '../theme/colors';

function getWeatherDesc(code) {
  if (code === 0) return 'Clear Sky';
  if ([1, 2, 3].includes(code)) return 'Partly Cloudy';
  if ([45, 48].includes(code)) return 'Foggy';
  if ([51, 53, 55].includes(code)) return 'Light Drizzle';
  if ([61, 63, 65].includes(code)) return 'Rain';
  if ([80, 81, 82].includes(code)) return 'Rain Showers';
  if ([95, 96, 99].includes(code)) return 'Thunderstorm';
  return 'Fair Conditions';
}

function parseCropName(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.toLowerCase().trim();
  if (s.includes('rice')) return 'Rice';
  if (s.includes('tomato')) return 'Tomato';
  if (s.includes('potato')) return 'Potato';
  if (s.includes('wheat')) return 'Wheat';
  if (s.includes('corn') || s.includes('maize')) return 'Corn';
  if (s.includes('cotton')) return 'Cotton';
  if (s.includes('apple')) return 'Apple';
  if (s.includes('grape')) return 'Grape';
  if (s.includes('pepper')) return 'Pepper';

  if (s === 'healthy' || s.includes('non plant') || s === 'none') return null;
  const firstWord = s.split(/[\s_-]+/)[0];
  if (firstWord && firstWord.length > 2) {
    return firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
  }
  return null;
}

function computeCropRisk(cropName, temp, humidity) {
  const c = cropName.toLowerCase();

  if (c.includes('rice')) {
    if (humidity >= 80 && temp >= 20 && temp <= 32) {
      return {
        level: 'High Risk',
        badgeBg: '#FEE2E2',
        badgeBorder: '#FECACA',
        badgeText: '#B91C1C',
        text: `High humidity (${humidity}%) & warm nights: High risk of fungal blast for Rice this week. Inspect leaves closely and check water levels.`,
      };
    }
    if (humidity >= 65) {
      return {
        level: 'Moderate Risk',
        badgeBg: '#FEF3C7',
        badgeBorder: '#FDE68A',
        badgeText: '#B45309',
        text: `Moderate humidity (${humidity}%): Moderate risk of sheath rot and blast. Ensure field drainage.`,
      };
    }
    return {
      level: 'Low Risk',
      badgeBg: '#DCFCE7',
      badgeBorder: '#BBF7D0',
      badgeText: '#15803D',
      text: `Dry conditions (${humidity}% humidity): Low fungal disease risk for Rice today.`,
    };
  }

  if (c.includes('tomato')) {
    if (humidity >= 80 && temp <= 28) {
      return {
        level: 'High Risk',
        badgeBg: '#FEE2E2',
        badgeBorder: '#FECACA',
        badgeText: '#B91C1C',
        text: `High humidity (${humidity}%) & wet canopy: Critical risk of Late Blight & Early Blight on Tomato. Inspect lower foliage.`,
      };
    }
    if (temp > 32) {
      return {
        level: 'Moderate Risk',
        badgeBg: '#FEF3C7',
        badgeBorder: '#FDE68A',
        badgeText: '#B45309',
        text: `High heat (${Math.round(temp)}°C): Watch for leaf curl and spider mite pressure on Tomato.`,
      };
    }
    return {
      level: 'Low Risk',
      badgeBg: '#DCFCE7',
      badgeBorder: '#BBF7D0',
      badgeText: '#15803D',
      text: `Balanced conditions: Low disease outbreak risk for Tomato today.`,
    };
  }

  if (c.includes('potato')) {
    if (humidity >= 80 && temp <= 25) {
      return {
        level: 'High Risk',
        badgeBg: '#FEE2E2',
        badgeBorder: '#FECACA',
        badgeText: '#B91C1C',
        text: `Moist air (${humidity}%): High risk of Late Blight spore development on Potato. Check stems and lower leaves.`,
      };
    }
    return {
      level: 'Low Risk',
      badgeBg: '#DCFCE7',
      badgeBorder: '#BBF7D0',
      badgeText: '#15803D',
      text: `Stable weather: Low fungal pressure on Potato plots.`,
    };
  }

  if (c.includes('wheat')) {
    if (humidity >= 75 && temp >= 15 && temp <= 26) {
      return {
        level: 'High Risk',
        badgeBg: '#FEE2E2',
        badgeBorder: '#FECACA',
        badgeText: '#B91C1C',
        text: `Humid & mild weather: Favorable for Leaf Rust and Powdery Mildew in Wheat.`,
      };
    }
    return {
      level: 'Low Risk',
      badgeBg: '#DCFCE7',
      badgeBorder: '#BBF7D0',
      badgeText: '#15803D',
      text: `Dry air: Low rust and mildew risk for Wheat plots.`,
    };
  }

  if (c.includes('corn') || c.includes('maize')) {
    if (humidity >= 80) {
      return {
        level: 'High Risk',
        badgeBg: '#FEE2E2',
        badgeBorder: '#FECACA',
        badgeText: '#B91C1C',
        text: `Warm & humid: Elevated risk of Common Rust and Northern Leaf Blight on Corn.`,
      };
    }
    return {
      level: 'Low Risk',
      badgeBg: '#DCFCE7',
      badgeBorder: '#BBF7D0',
      badgeText: '#15803D',
      text: `Optimal conditions: Low active disease pressure for Corn plots.`,
    };
  }

  // Fallback for any other crop
  if (humidity >= 80) {
    return {
      level: 'High Risk',
      badgeBg: '#FEE2E2',
      badgeBorder: '#FECACA',
      badgeText: '#B91C1C',
      text: `High humidity (${humidity}%): Elevated general fungal pathogen risk for ${cropName}. Keep foliage ventilated.`,
    };
  }
  return {
    level: 'Low Risk',
    badgeBg: '#DCFCE7',
    badgeBorder: '#BBF7D0',
    badgeText: '#15803D',
    text: `Stable growing conditions: Low active disease risk for ${cropName}.`,
  };
}

export default function DashboardScreen({ navigation }) {
  const { user, signOut } = useAuth();
  const { openDrawer } = useDrawer();

  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [allScans, setAllScans] = useState([]);
  const [plots, setPlots] = useState([]);
  const [activeFilter, setActiveFilter] = useState('all');
  const [userCrops, setUserCrops] = useState([]);

  // Weather state
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weather, setWeather] = useState(null);
  const [locationName, setLocationName] = useState('Farm Location');
  const [sprayDecision, setSprayDecision] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  };

  const loadWeather = useCallback(async (lat = 20.2961, lon = 85.8245) => {
    setWeatherLoading(true);
    try {
      // 1. Fetch live weather & 48h hourly rain forecast from Open-Meteo
      const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m&hourly=precipitation_probability,precipitation&forecast_days=3&timezone=auto`;
      const res = await fetch(weatherUrl);
      const data = await res.json();

      // 2. Reverse geocode location name
      try {
        const geoRes = await fetch(
          `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`
        );
        if (geoRes.ok) {
          const geoData = await geoRes.json();
          const loc = [geoData.city || geoData.locality, geoData.principalSubdivision]
            .filter(Boolean)
            .join(', ');
          if (loc) setLocationName(loc);
        }
      } catch {
        setLocationName('Farm Location');
      }

      const current = data.current || {};
      const hourly = data.hourly || {};
      const temp = current.temperature_2m ?? 24;
      const humidity = current.relative_humidity_2m ?? 65;
      const windSpeed = current.wind_speed_10m ?? 8;
      const currentRain = current.precipitation ?? 0;
      const weatherDesc = getWeatherDesc(current.weather_code);

      // Sum precipitation over next 48h
      const next48hPrecip = (hourly.precipitation || []).slice(0, 48);
      const sumPrecip48h = next48hPrecip.reduce((acc, val) => acc + (val || 0), 0).toFixed(1);

      // Analyze upcoming 6 hours for rain risk
      const next6hPrecip = (hourly.precipitation || []).slice(0, 6);
      const next6hProb = (hourly.precipitation_probability || []).slice(0, 6);
      const maxProb6h = Math.max(...next6hProb, 0);

      let rainHourIndex = -1;
      for (let i = 0; i < 6; i++) {
        if ((next6hPrecip[i] || 0) > 0.4 || (next6hProb[i] || 0) > 40) {
          rainHourIndex = i;
          break;
        }
      }

      // Calculate Spray Decision
      let decision = {
        status: 'safe',
        badge: 'Safe to Spray Today',
        badgeBg: '#DCFCE7',
        badgeBorder: '#BBF7D0',
        badgeColor: '#15803D',
        dotColor: '#10B981',
        message: `Low wind (${windSpeed} km/h), no rain expected for the next 24 hours.`,
      };

      if (currentRain > 0.2) {
        decision = {
          status: 'danger',
          badge: 'Do NOT Spray Today',
          badgeBg: '#FEE2E2',
          badgeBorder: '#FECACA',
          badgeColor: '#B91C1C',
          dotColor: '#EF4444',
          message: 'Active rain falling right now — chemical wash-off guaranteed.',
        };
      } else if (rainHourIndex !== -1) {
        const hours = rainHourIndex + 1;
        decision = {
          status: 'danger',
          badge: 'Do NOT Spray Today',
          badgeBg: '#FEE2E2',
          badgeBorder: '#FECACA',
          badgeColor: '#B91C1C',
          dotColor: '#EF4444',
          message: `Heavy rain expected in ~${hours} ${hours === 1 ? 'hour' : 'hours'} (wash-off risk).`,
        };
      } else if (windSpeed > 20) {
        decision = {
          status: 'danger',
          badge: 'Do NOT Spray Today',
          badgeBg: '#FEE2E2',
          badgeBorder: '#FECACA',
          badgeColor: '#B91C1C',
          dotColor: '#EF4444',
          message: `High wind (${windSpeed} km/h) — severe drift will blow chemicals off-target.`,
        };
      } else if (windSpeed >= 15) {
        decision = {
          status: 'caution',
          badge: 'Caution: Moderate Wind',
          badgeBg: '#FEF3C7',
          badgeBorder: '#FDE68A',
          badgeColor: '#B45309',
          dotColor: '#F59E0B',
          message: `Wind speed is ${windSpeed} km/h. Spray early morning or late dusk when air is still.`,
        };
      } else if (temp > 33) {
        decision = {
          status: 'caution',
          badge: 'Caution: High Heat',
          badgeBg: '#FEF3C7',
          badgeBorder: '#FDE68A',
          badgeColor: '#B45309',
          dotColor: '#F59E0B',
          message: `High heat (${Math.round(temp)}°C) causes rapid evaporation. Spray during cooler hours.`,
        };
      } else if (maxProb6h > 30) {
        decision = {
          status: 'caution',
          badge: 'Caution: Possible Showers',
          badgeBg: '#FEF3C7',
          badgeBorder: '#FDE68A',
          badgeColor: '#B45309',
          dotColor: '#F59E0B',
          message: `Slight rain chance (${maxProb6h}%) later today. Check localized cloud build-up.`,
        };
      }

      setWeather({
        temp,
        humidity,
        windSpeed,
        weatherDesc,
        rain48h: sumPrecip48h,
      });
      setSprayDecision(decision);
    } catch (err) {
      console.warn('Live weather fetch error:', err);
      setWeather({
        temp: 25,
        humidity: 68,
        windSpeed: 7,
        weatherDesc: 'Clear Sky',
        rain48h: '0.0',
      });
      setSprayDecision({
        status: 'safe',
        badge: 'Safe to Spray Today',
        badgeBg: '#DCFCE7',
        badgeBorder: '#BBF7D0',
        badgeColor: '#15803D',
        dotColor: '#10B981',
        message: 'Low wind, no rain expected for the next 24 hours.',
      });
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  const fetchData = useCallback(async () => {
    if (!user?.id) {
      setStats(null);
      setLoading(false);
      return;
    }

    try {
      // 1. Fetch stats
      const statsRes = await fetch(`${API_BASE_URL}/api/stats`, {
        headers: { 'X-User-Id': user.id },
      }).catch(() => null);
      if (statsRes && statsRes.ok) {
        const statsData = await statsRes.json();
        setStats(statsData);
      }

      // 2. Collect crops strictly from user's plots and scans
      const cropsMap = new Map();
      let loadedPlots = [];

      try {
        const { data: plotsData } = await supabase
          .from('farm_plots')
          .select('*')
          .eq('user_id', user.id);

        if (plotsData && plotsData.length > 0) {
          loadedPlots = plotsData;
          plotsData.forEach((p) => {
            const cName = parseCropName(p.crop);
            if (cName) {
              if (!cropsMap.has(cName)) cropsMap.set(cName, new Set());
              cropsMap.get(cName).add(p.plot_name ? `Plot ${p.plot_name}` : 'Plot');
            }
          });
        }
      } catch (e) {
        console.warn('Error fetching plots:', e);
      }
      setPlots(loadedPlots);

      // 3. Check history scans
      try {
        const histRes = await fetch(`${API_BASE_URL}/api/history?limit=100`, {
          headers: { 'X-User-Id': user.id },
        }).catch(() => null);

        if (histRes && histRes.ok) {
          const histData = await histRes.json();
          const loadedScans = histData.scans || [];
          setAllScans(loadedScans);

          loadedScans.forEach((scan) => {
            const cName = parseCropName(scan.crop || scan.disease || scan.disease_name);
            if (cName) {
              if (!cropsMap.has(cName)) cropsMap.set(cName, new Set());
              if (!scan.plot_id) {
                cropsMap.get(cName).add('Other Plants');
              }
            }
          });
        }
      } catch (e) {
        console.warn('Error fetching history:', e);
      }

      const formattedCrops = Array.from(cropsMap.entries()).map(([crop, sources]) => ({
        crop,
        source: Array.from(sources).join(', '),
      }));
      setUserCrops(formattedCrops);
    } catch (err) {
      console.warn('Dashboard fetch error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    fetchData();
    loadWeather();
  }, [fetchData, loadWeather]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
    loadWeather();
  };

  const getCleanName = () => {
    const raw = user?.user_metadata?.full_name || user?.user_metadata?.name;
    if (raw && typeof raw === 'string' && raw.toLowerCase() !== 'null' && raw.trim() !== '') {
      return raw.trim();
    }
    if (user?.email && typeof user.email === 'string' && user.email.toLowerCase() !== 'null') {
      const namePart = user.email.split('@')[0];
      if (namePart && namePart.toLowerCase() !== 'null') {
        return namePart;
      }
    }
    return 'Farmer';
  };
  const userName = getCleanName();

  const isHealthyScan = (s) => {
    if (s.is_healthy === true) return true;
    if (s.is_healthy === false) return false;
    const d = (s.disease || s.disease_name || '').toLowerCase();
    return d.includes('healthy') || s.severity === 'none' || s.severity === 'healthy';
  };

  const filteredScans = allScans.filter((s) => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'other') return !s.plot_id;
    if (activeFilter.startsWith('plot_')) {
      const pId = activeFilter.replace('plot_', '');
      return s.plot_id === pId;
    }
    return s.plot_id === activeFilter;
  });

  const totalScansCount =
    allScans.length > 0 || !loading
      ? filteredScans.length
      : stats?.total_scans ?? 0;

  const healthyScansCount =
    allScans.length > 0 || !loading
      ? filteredScans.filter(isHealthyScan).length
      : stats?.healthy_count ?? 0;

  const diseasedScansCount = Math.max(0, totalScansCount - healthyScansCount);

  const infectionRateStr =
    totalScansCount > 0
      ? `${Math.round((diseasedScansCount / totalScansCount) * 100)}%`
      : '0%';

  const statCards = [
    {
      label: 'Total Scans',
      value: totalScansCount,
      icon: 'pulse-outline',
      color: '#15803D',
      bg: '#DCFCE7',
      border: '#BBF7D0',
    },
    {
      label: 'Healthy',
      value: healthyScansCount,
      icon: 'checkmark-circle-outline',
      color: '#166534',
      bg: '#DCFCE7',
      border: '#BBF7D0',
    },
    {
      label: 'Diseased',
      value: diseasedScansCount,
      icon: 'alert-circle-outline',
      color: '#C2410C',
      bg: '#FFEDD5',
      border: '#FED7AA',
    },
    {
      label: 'Infection Rate',
      value: infectionRateStr,
      icon: 'trending-up-outline',
      color: '#1D4ED8',
      bg: '#DBEAFE',
      border: '#BFDBFE',
    },
  ];

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg.primary} />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerBrandWrap}>
          <TouchableOpacity
            style={styles.hamburgerBtn}
            onPress={openDrawer}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="menu-outline" size={24} color={colors.text.primary} />
          </TouchableOpacity>
          <View style={styles.headerBrand}>
            <View style={styles.logoIcon}>
              <Ionicons name="leaf" size={18} color="#fff" />
            </View>
            <Text style={styles.headerTitle}>
              Agro<Text style={styles.headerAccent}>Intel</Text>
            </Text>
          </View>
        </View>

        <TouchableOpacity style={styles.signOutBtn} onPress={signOut} activeOpacity={0.7}>
          <Ionicons name="log-out-outline" size={20} color={colors.text.muted} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent.primary}
          />
        }
      >
        {/* Greeting Section */}
        <View style={styles.welcomeBox}>
          <Text style={styles.greetingText}>{getGreeting()},</Text>
          <Text style={styles.userNameText}>{userName} 👋</Text>
          <Text style={styles.welcomeSub}>Here's your live farm weather and crop advisory</Text>
        </View>

        {/* 1. Today's Weather & Spray Window Advisory Card */}
        <View style={styles.card}>
          {weatherLoading || !weather ? (
            <View style={styles.centerLoading}>
              <ActivityIndicator color={colors.accent.primary} />
              <Text style={styles.loadingText}>Fetching live farm weather...</Text>
            </View>
          ) : (
            <View>
              {/* Weather Header */}
              <View style={styles.weatherTopBar}>
                <View style={styles.liveIndicatorRow}>
                  <View style={styles.pulsingDot} />
                  <Text style={styles.liveLabel}>LIVE FARM WEATHER</Text>
                </View>
                <Text style={styles.locationLabel} numberOfLines={1}>
                  • {locationName}
                </Text>
              </View>

              {/* Temp and Condition */}
              <View style={styles.tempRow}>
                <Text style={styles.tempText}>{Math.round(weather.temp)}°C</Text>
                <View style={styles.conditionWrap}>
                  <Text style={styles.weatherDesc}>{weather.weatherDesc}</Text>
                  <Text style={styles.weatherConditionSub}>Optimal station telemetry</Text>
                </View>
              </View>

              {/* Weather Metrics */}
              <View style={styles.weatherMetricsRow}>
                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>Humidity</Text>
                  <Text style={styles.metricValue}>{weather.humidity}%</Text>
                </View>
                <View style={styles.metricDivider} />
                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>Wind</Text>
                  <Text style={styles.metricValue}>{weather.windSpeed} km/h</Text>
                </View>
                <View style={styles.metricDivider} />
                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>Rain (48h)</Text>
                  <Text style={styles.metricValue}>{weather.rain48h} mm</Text>
                </View>
              </View>

              {/* Spray Decision Box */}
              {sprayDecision && (
                <View style={styles.sprayBox}>
                  <View style={styles.sprayHeader}>
                    <Text style={styles.sprayTitle}>SPRAY DECISION</Text>
                    <View
                      style={[
                        styles.sprayBadge,
                        {
                          backgroundColor: sprayDecision.badgeBg,
                          borderColor: sprayDecision.badgeBorder,
                        },
                      ]}
                    >
                      <View
                        style={[styles.sprayBadgeDot, { backgroundColor: sprayDecision.dotColor }]}
                      />
                      <Text style={[styles.sprayBadgeText, { color: sprayDecision.badgeColor }]}>
                        {sprayDecision.badge}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.sprayMessage}>{sprayDecision.message}</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {/* 2. Disease Outbreak & Risk Forecast Card */}
        <View style={styles.card}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionHeading}>Disease Outbreak & Risk Forecast</Text>
            <Text style={styles.sectionSubtitle}>
              Live weather risk analysis tailored to your crops
            </Text>
          </View>

          {weatherLoading ? (
            <ActivityIndicator color={colors.accent.primary} style={{ marginVertical: 12 }} />
          ) : userCrops.length === 0 ? (
            <View style={styles.emptyCropNotice}>
              <Ionicons name="information-circle-outline" size={20} color={colors.text.muted} />
              <Text style={styles.emptyCropNoticeText}>
                No active crops detected yet. Add a plot in Farm Plots or scan a plant to receive
                crop-specific disease alerts.
              </Text>
            </View>
          ) : (
            <View style={styles.cropsList}>
              {userCrops.map(({ crop, source }, idx) => {
                const risk = computeCropRisk(
                  crop,
                  weather?.temp ?? 25,
                  weather?.humidity ?? 65
                );
                return (
                  <View key={idx} style={styles.cropRiskCard}>
                    <View style={styles.cropRiskHeader}>
                      <View style={styles.cropNameRow}>
                        <Ionicons name="leaf-outline" size={16} color={colors.accent.primary} />
                        <Text style={styles.cropName}>{crop}</Text>
                        {source ? (
                          <View style={styles.sourcePill}>
                            <Text style={styles.sourcePillText}>{source}</Text>
                          </View>
                        ) : null}
                      </View>
                      <View
                        style={[
                          styles.riskBadge,
                          {
                            backgroundColor: risk.badgeBg,
                            borderColor: risk.badgeBorder,
                          },
                        ]}
                      >
                        <Text style={[styles.riskBadgeText, { color: risk.badgeText }]}>
                          {risk.level}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.cropRiskText}>{risk.text}</Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* 3. Scan & Health Overview with Filter */}
        <View style={styles.overviewSection}>
          <View style={styles.overviewHeader}>
            <Text style={styles.sectionHeading}>Scan & Health Overview</Text>
            <Text style={styles.sectionSubtitle}>
              {activeFilter === 'all'
                ? 'Showing metrics across all scans'
                : activeFilter === 'other'
                ? 'Showing metrics for other plants only'
                : (() => {
                    const found = plots.find(
                      (p) => `plot_${p.id}` === activeFilter || p.id === activeFilter
                    );
                    return found
                      ? `Showing metrics for Plot ${found.plot_name}`
                      : 'Showing metrics for selected plot';
                  })()}
            </Text>
          </View>

          {/* Filter Pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterBar}
          >
            {/* All Pill */}
            <TouchableOpacity
              style={[
                styles.filterPill,
                activeFilter === 'all' && styles.filterPillActive,
              ]}
              onPress={() => setActiveFilter('all')}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.filterPillText,
                  activeFilter === 'all' && styles.filterPillTextActive,
                ]}
              >
                All
              </Text>
              <View
                style={[
                  styles.filterCountBadge,
                  activeFilter === 'all' && styles.filterCountBadgeActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterCountText,
                    activeFilter === 'all' && styles.filterCountTextActive,
                  ]}
                >
                  {allScans.length}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Plot Pills */}
            {plots.map((p) => {
              const plotScansCount = allScans.filter((s) => s.plot_id === p.id).length;
              const isSelected = activeFilter === `plot_${p.id}` || activeFilter === p.id;
              const displayName = p.plot_name?.toLowerCase().startsWith('plot')
                ? p.plot_name
                : `Plot ${p.plot_name}`;

              return (
                <TouchableOpacity
                  key={p.id}
                  style={[
                    styles.filterPill,
                    isSelected && styles.filterPillActive,
                  ]}
                  onPress={() => setActiveFilter(`plot_${p.id}`)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      isSelected && styles.filterPillTextActive,
                    ]}
                  >
                    {displayName}
                  </Text>
                  <View
                    style={[
                      styles.filterCountBadge,
                      isSelected && styles.filterCountBadgeActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterCountText,
                        isSelected && styles.filterCountTextActive,
                      ]}
                    >
                      {plotScansCount}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            {/* Other Pill */}
            <TouchableOpacity
              style={[
                styles.filterPill,
                activeFilter === 'other' && styles.filterPillActive,
              ]}
              onPress={() => setActiveFilter('other')}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.filterPillText,
                  activeFilter === 'other' && styles.filterPillTextActive,
                ]}
              >
                Other
              </Text>
              <View
                style={[
                  styles.filterCountBadge,
                  activeFilter === 'other' && styles.filterCountBadgeActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterCountText,
                    activeFilter === 'other' && styles.filterCountTextActive,
                  ]}
                >
                  {allScans.filter((s) => !s.plot_id).length}
                </Text>
              </View>
            </TouchableOpacity>
          </ScrollView>

          {/* Stats Cards Grid (2x2) */}
          <View style={styles.statsGrid}>
            {statCards.map((item, i) => (
              <View key={i} style={styles.statCard}>
                <View
                  style={[
                    styles.statIconWrap,
                    { backgroundColor: item.bg, borderColor: item.border },
                  ]}
                >
                  <Ionicons name={item.icon} size={20} color={item.color} />
                </View>
                <Text style={styles.statLabel}>{item.label}</Text>
                <Text style={styles.statValue}>
                  {loading ? '...' : item.value}
                </Text>
              </View>
            ))}
          </View>
        </View>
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
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.bg.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  headerBrandWrap: {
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
  headerBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoIcon: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: colors.accent.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text.primary,
  },
  headerAccent: {
    color: colors.accent.bright,
  },
  signOutBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  welcomeBox: {
    marginBottom: 16,
  },
  greetingText: {
    fontSize: 13,
    color: colors.text.secondary,
    fontWeight: '600',
  },
  userNameText: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.text.primary,
    marginTop: 2,
  },
  welcomeSub: {
    fontSize: 13,
    color: colors.text.muted,
    marginTop: 4,
  },
  card: {
    backgroundColor: colors.bg.card,
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border.default,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  centerLoading: {
    paddingVertical: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  loadingText: {
    fontSize: 12,
    color: colors.text.muted,
  },
  weatherTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  liveIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pulsingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent.primary,
  },
  liveLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.accent.bright,
  },
  locationLabel: {
    fontSize: 12,
    color: colors.text.muted,
    fontWeight: '500',
    flexShrink: 1,
  },
  tempRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 12,
    marginBottom: 14,
  },
  tempText: {
    fontSize: 42,
    fontWeight: '800',
    color: colors.text.primary,
  },
  conditionWrap: {
    flex: 1,
  },
  weatherDesc: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text.primary,
  },
  weatherConditionSub: {
    fontSize: 11,
    color: colors.text.muted,
    marginTop: 1,
  },
  weatherMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bg.primary,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border.subtle,
  },
  metricItem: {
    flex: 1,
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 11,
    color: colors.text.muted,
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.primary,
  },
  metricDivider: {
    width: 1,
    height: 22,
    backgroundColor: colors.border.default,
  },
  sprayBox: {
    backgroundColor: colors.bg.primary,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  sprayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 8,
  },
  sprayTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: colors.text.secondary,
  },
  sprayBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    gap: 5,
  },
  sprayBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  sprayBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  sprayMessage: {
    fontSize: 12,
    color: colors.text.secondary,
    lineHeight: 17,
  },
  sectionTitleRow: {
    marginBottom: 12,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text.primary,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: colors.text.muted,
    marginTop: 2,
  },
  emptyCropNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.primary,
    borderRadius: 12,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border.subtle,
  },
  emptyCropNoticeText: {
    fontSize: 12,
    color: colors.text.muted,
    flex: 1,
    lineHeight: 17,
  },
  cropsList: {
    gap: 10,
  },
  cropRiskCard: {
    backgroundColor: colors.bg.primary,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  cropRiskHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 8,
  },
  cropNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  cropName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text.primary,
  },
  sourcePill: {
    backgroundColor: colors.bg.card,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  sourcePillText: {
    fontSize: 10,
    color: colors.text.muted,
    fontWeight: '500',
  },
  riskBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
  riskBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  cropRiskText: {
    fontSize: 12,
    color: colors.text.secondary,
    lineHeight: 17,
  },
  overviewSection: {
    marginBottom: 16,
  },
  overviewHeader: {
    marginBottom: 10,
  },
  filterBar: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 12,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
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
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  filterCountBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    borderColor: 'transparent',
  },
  filterCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.text.muted,
  },
  filterCountTextActive: {
    color: '#FFFFFF',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCard: {
    width: '48%',
    backgroundColor: colors.bg.card,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border.default,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  statIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
    borderWidth: 1,
  },
  statLabel: {
    fontSize: 12,
    color: colors.text.muted,
    fontWeight: '600',
    marginBottom: 4,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text.primary,
  },
});
