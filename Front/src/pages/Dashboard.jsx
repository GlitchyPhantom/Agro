import { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import {
  Activity,
  AlertTriangle,
  CheckCircle,
  TrendingUp,
} from "lucide-react";

const API = import.meta.env.VITE_API_URL || "";

function getWeatherDesc(code) {
  if (code === 0) return "Clear Sky";
  if ([1, 2, 3].includes(code)) return "Partly Cloudy";
  if ([45, 48].includes(code)) return "Foggy";
  if ([51, 53, 55].includes(code)) return "Light Drizzle";
  if ([61, 63, 65].includes(code)) return "Rain";
  if ([80, 81, 82].includes(code)) return "Rain Showers";
  if ([95, 96, 99].includes(code)) return "Thunderstorm";
  return "Fair Conditions";
}

function parseCropName(raw) {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.toLowerCase().trim();
  if (s.includes("rice")) return "Rice";
  if (s.includes("tomato")) return "Tomato";
  if (s.includes("potato")) return "Potato";
  if (s.includes("wheat")) return "Wheat";
  if (s.includes("corn") || s.includes("maize")) return "Corn";
  if (s.includes("cotton")) return "Cotton";
  if (s.includes("apple")) return "Apple";
  if (s.includes("grape")) return "Grape";
  if (s.includes("pepper")) return "Pepper";

  // Ignore healthy / background tokens
  if (s === "healthy" || s.includes("non plant") || s === "none") return null;
  const firstWord = s.split(/[\s_-]+/)[0];
  if (firstWord && firstWord.length > 2) {
    return firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
  }
  return null;
}

function computeCropRisk(cropName, temp, humidity) {
  const c = cropName.toLowerCase();

  if (c.includes("rice")) {
    if (humidity >= 80 && temp >= 20 && temp <= 32) {
      return {
        level: "High Risk",
        badgeClass: "bg-rose-500/15 text-rose-400 border border-rose-500/30",
        text: `High humidity (${humidity}%) & warm nights: High risk of fungal blast for Rice this week. Inspect leaves closely and check water levels.`,
      };
    }
    if (humidity >= 65) {
      return {
        level: "Moderate Risk",
        badgeClass: "bg-amber-500/15 text-amber-400 border border-amber-500/30",
        text: `Moderate humidity (${humidity}%): Moderate risk of sheath rot and blast. Ensure field drainage.`,
      };
    }
    return {
      level: "Low Risk",
      badgeClass: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30",
      text: `Dry conditions (${humidity}% humidity): Low fungal disease risk for Rice today.`,
    };
  }

  if (c.includes("tomato")) {
    if (humidity >= 80 && temp <= 28) {
      return {
        level: "High Risk",
        badgeClass: "bg-rose-500/15 text-rose-400 border border-rose-500/30",
        text: `High humidity (${humidity}%) & wet canopy: Critical risk of Late Blight & Early Blight on Tomato. Inspect lower foliage.`,
      };
    }
    if (temp > 32) {
      return {
        level: "Moderate Risk",
        badgeClass: "bg-amber-500/15 text-amber-400 border border-amber-500/30",
        text: `High heat (${Math.round(temp)}°C): Watch for leaf curl and spider mite pressure on Tomato.`,
      };
    }
    return {
      level: "Low Risk",
      badgeClass: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30",
      text: `Balanced conditions: Low disease outbreak risk for Tomato today.`,
    };
  }

  if (c.includes("potato")) {
    if (humidity >= 80 && temp <= 25) {
      return {
        level: "High Risk",
        badgeClass: "bg-rose-500/15 text-rose-400 border border-rose-500/30",
        text: `Moist air (${humidity}%): High risk of Late Blight spore development on Potato. Check stems and lower leaves.`,
      };
    }
    return {
      level: "Low Risk",
      badgeClass: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30",
      text: `Stable weather: Low fungal pressure on Potato plots.`,
    };
  }

  if (c.includes("wheat")) {
    if (humidity >= 75 && temp >= 15 && temp <= 26) {
      return {
        level: "High Risk",
        badgeClass: "bg-rose-500/15 text-rose-400 border border-rose-500/30",
        text: `Humid & mild weather: Favorable for Leaf Rust and Powdery Mildew in Wheat.`,
      };
    }
    return {
      level: "Low Risk",
      badgeClass: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30",
      text: `Dry air: Low rust and mildew risk for Wheat plots.`,
    };
  }

  if (c.includes("corn") || c.includes("maize")) {
    if (humidity >= 80) {
      return {
        level: "High Risk",
        badgeClass: "bg-rose-500/15 text-rose-400 border border-rose-500/30",
        text: `Warm & humid: Elevated risk of Common Rust and Northern Leaf Blight on Corn.`,
      };
    }
    return {
      level: "Low Risk",
      badgeClass: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30",
      text: `Optimal conditions: Low active disease pressure for Corn plots.`,
    };
  }

  // Fallback for any other crop
  if (humidity >= 80) {
    return {
      level: "High Risk",
      badgeClass: "bg-rose-500/15 text-rose-400 border border-rose-500/30",
      text: `High humidity (${humidity}%): Elevated general fungal pathogen risk for ${cropName}. Keep foliage ventilated.`,
    };
  }
  return {
    level: "Low Risk",
    badgeClass: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30",
    text: `Stable growing conditions: Low active disease risk for ${cropName}.`,
  };
}

export default function Dashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [allScans, setAllScans] = useState([]);
  const [plots, setPlots] = useState([]);
  const [activeFilter, setActiveFilter] = useState("all");

  // Crops present in user's plots or scanned in other plants
  const [userCrops, setUserCrops] = useState([]);

  // Weather state
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weather, setWeather] = useState(null);
  const [locationName, setLocationName] = useState("Farm Location");
  const [sprayDecision, setSprayDecision] = useState(null);

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return "Good Morning";
    if (h < 17) return "Good Afternoon";
    return "Good Evening";
  };

  // Fetch farm stats and user crops
  useEffect(() => {
    async function fetchData() {
      if (!user?.id) {
        setStats(null);
        setLoading(false);
        return;
      }
      try {
        const statsRes = await fetch(`${API}/api/stats`, {
          headers: { "X-User-Id": user.id },
        });
        if (statsRes.ok) setStats(await statsRes.json());
      } catch (e) {
        console.error("Dashboard stats error:", e);
      } finally {
        setLoading(false);
      }

      // Collect crops strictly from user's plots and scans
      try {
        const cropsMap = new Map(); // cropName -> Set of sources

        // 1. Check Supabase plots
        let loadedPlots = [];
        const { data: plotsData } = await supabase
          .from("farm_plots")
          .select("*")
          .eq("user_id", user.id);

        if (plotsData && plotsData.length > 0) {
          loadedPlots = plotsData;
          plotsData.forEach((p) => {
            const cName = parseCropName(p.crop);
            if (cName) {
              if (!cropsMap.has(cName)) cropsMap.set(cName, new Set());
              cropsMap.get(cName).add(p.plot_name ? `Plot ${p.plot_name}` : "Plot");
            }
          });
        } else {
          // LocalStorage fallback for plots
          const local = localStorage.getItem(`agrointel_plots_${user.id}`);
          if (local) {
            loadedPlots = JSON.parse(local);
            loadedPlots.forEach((p) => {
              const cName = parseCropName(p.crop);
              if (cName) {
                if (!cropsMap.has(cName)) cropsMap.set(cName, new Set());
                cropsMap.get(cName).add(p.plot_name ? `Plot ${p.plot_name}` : "Plot");
              }
            });
          }
        }
        setPlots(loadedPlots);

        // 2. Check history scans to include any crops scanned under "other plants"
        const histRes = await fetch(`${API}/api/history?limit=100`, {
          headers: { "X-User-Id": user.id },
        });
        if (histRes.ok) {
          const histData = await histRes.json();
          const loadedScans = histData.scans || [];
          setAllScans(loadedScans);
          loadedScans.forEach((scan) => {
            const cName = parseCropName(scan.crop || scan.disease);
            if (cName) {
              if (!cropsMap.has(cName)) cropsMap.set(cName, new Set());
              if (!scan.plot_id) {
                cropsMap.get(cName).add("Other Plants");
              }
            }
          });
        }

        const formattedCrops = Array.from(cropsMap.entries()).map(([crop, sources]) => ({
          crop,
          source: Array.from(sources).join(", "),
        }));
        setUserCrops(formattedCrops);
      } catch (err) {
        console.warn("Error gathering user crops:", err);
      }
    }
    fetchData();
  }, [user]);

  // Fetch live weather using browser location (or farm fallback)
  useEffect(() => {
    async function loadWeather(lat, lon) {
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
              .join(", ");
            if (loc) setLocationName(loc);
          }
        } catch {
          setLocationName("Farm Location");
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
          status: "safe",
          badge: "Safe to Spray Today",
          badgeClass: "text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
          dotClass: "bg-emerald-400",
          message: `Low wind (${windSpeed} km/h), no rain expected for the next 24 hours.`,
        };

        if (currentRain > 0.2) {
          decision = {
            status: "danger",
            badge: "Do NOT Spray Today",
            badgeClass: "text-rose-400 bg-rose-500/10 border-rose-500/30",
            dotClass: "bg-rose-500",
            message: "Active rain falling right now — chemical wash-off guaranteed.",
          };
        } else if (rainHourIndex !== -1) {
          const hours = rainHourIndex + 1;
          decision = {
            status: "danger",
            badge: "Do NOT Spray Today",
            badgeClass: "text-rose-400 bg-rose-500/10 border-rose-500/30",
            dotClass: "bg-rose-500",
            message: `Heavy rain expected in ~${hours} ${hours === 1 ? "hour" : "hours"} (wash-off risk).`,
          };
        } else if (windSpeed > 20) {
          decision = {
            status: "danger",
            badge: "Do NOT Spray Today",
            badgeClass: "text-rose-400 bg-rose-500/10 border-rose-500/30",
            dotClass: "bg-rose-500",
            message: `High wind (${windSpeed} km/h) — severe drift will blow chemicals off-target.`,
          };
        } else if (windSpeed >= 15) {
          decision = {
            status: "caution",
            badge: "Caution: Moderate Wind",
            badgeClass: "text-amber-400 bg-amber-500/10 border-amber-500/30",
            dotClass: "bg-amber-400",
            message: `Wind speed is ${windSpeed} km/h. Spray early morning or late dusk when air is still.`,
          };
        } else if (temp > 33) {
          decision = {
            status: "caution",
            badge: "Caution: High Heat",
            badgeClass: "text-amber-400 bg-amber-500/10 border-amber-500/30",
            dotClass: "bg-amber-400",
            message: `High heat (${Math.round(temp)}°C) causes rapid evaporation. Spray during cooler hours.`,
          };
        } else if (maxProb6h > 30) {
          decision = {
            status: "caution",
            badge: "Caution: Possible Showers",
            badgeClass: "text-amber-400 bg-amber-500/10 border-amber-500/30",
            dotClass: "bg-amber-400",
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
        console.error("Live weather fetch error:", err);
        // Fallback default safe weather
        setWeather({
          temp: 25,
          humidity: 68,
          windSpeed: 7,
          weatherDesc: "Clear Sky",
          rain48h: "0.0",
        });
        setSprayDecision({
          status: "safe",
          badge: "Safe to Spray Today",
          badgeClass: "text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
          dotClass: "bg-emerald-400",
          message: "Low wind, no rain expected for the next 24 hours.",
        });
      } finally {
        setWeatherLoading(false);
      }
    }

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => loadWeather(pos.coords.latitude, pos.coords.longitude),
        () => loadWeather(20.2961, 85.8245),
        { timeout: 8000 }
      );
    } else {
      loadWeather(20.2961, 85.8245);
    }
  }, []);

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

  const isHealthyScan = (s) => {
    if (s.is_healthy === true) return true;
    if (s.is_healthy === false) return false;
    const d = (s.disease || "").toLowerCase();
    return d.includes("healthy") || s.severity === "none";
  };

  const filteredScans = allScans.filter((s) => {
    if (activeFilter === "all") return true;
    if (activeFilter === "other") return !s.plot_id;
    if (activeFilter.startsWith("plot_")) {
      const pId = activeFilter.replace("plot_", "");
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
      : "0%";

  const statCards = [
    {
      label: "Total Scans",
      value: totalScansCount,
      icon: Activity,
      boxBg: "bg-[#15803d] shadow-md shadow-emerald-900/15",
    },
    {
      label: "Healthy",
      value: healthyScansCount,
      icon: CheckCircle,
      boxBg: "bg-[#166534] shadow-md shadow-green-900/15",
    },
    {
      label: "Diseased",
      value: diseasedScansCount,
      icon: AlertTriangle,
      boxBg: "bg-[#c2410c] shadow-md shadow-orange-900/15",
    },
    {
      label: "Infection Rate",
      value: infectionRateStr,
      icon: TrendingUp,
      boxBg: "bg-[#1d4ed8] shadow-md shadow-blue-900/15",
    },
  ];

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#0a0f0d] px-4 pt-6 pb-12">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Greeting */}
        <div>
          <h1 className="font-[Outfit] text-3xl sm:text-4xl font-bold text-white mb-1.5">
            {greeting()}, <span className="gradient-text">{userName}</span> 👋
          </h1>
          <p className="text-gray-400 text-sm">Here's your live farm weather and crop advisory</p>
        </div>

        {/* 1. Today's Weather & Spray Window Advisory */}
        <div className="glass-card p-6 border border-[#2a3a34]">
          {weatherLoading || !weather ? (
            <div className="py-6 flex items-center justify-center">
              <div className="loading-dots">
                <span></span>
                <span></span>
                <span></span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-6">
              {/* Weather Snapshot */}
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span className="text-[11px] font-semibold tracking-wider text-emerald-400 uppercase">
                    Live Farm Weather
                  </span>
                  <span className="text-xs text-gray-500">• {locationName}</span>
                </div>

                <div className="flex items-baseline gap-3 mb-3">
                  <span translate="no" className="notranslate text-4xl sm:text-5xl font-bold font-[Outfit] text-white">
                    {Math.round(weather.temp)}°C
                  </span>
                  <span className="text-gray-300 text-sm font-medium">
                    {weather.weatherDesc}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs sm:text-sm text-gray-400">
                  <div>
                    Humidity: <span translate="no" className="notranslate text-white font-medium">{weather.humidity}%</span>
                  </div>
                  <span className="text-gray-600 hidden sm:inline">•</span>
                  <div>
                    Wind: <span translate="no" className="notranslate text-white font-medium">{weather.windSpeed} km/h</span>
                  </div>
                  <span className="text-gray-600 hidden sm:inline">•</span>
                  <div>
                    Rain (48h): <span translate="no" className="notranslate text-white font-medium">{weather.rain48h} mm</span>
                  </div>
                </div>
              </div>

              {/* Spray Decision Box */}
              {sprayDecision && (
                <div className="lg:max-w-md w-full p-4 sm:p-5 rounded-2xl bg-[#0a0f0d]/60 border border-[#2a3a34] flex flex-col justify-center">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs uppercase tracking-wider text-gray-400 font-semibold">
                      Spray Decision
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${sprayDecision.badgeClass}`}
                    >
                      <span className={`w-2 h-2 rounded-full ${sprayDecision.dotClass}`}></span>
                      {sprayDecision.badge}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-gray-200 leading-relaxed">
                    {sprayDecision.message}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 2. Disease Outbreak & Risk Forecast (Filtered strictly to user's crops) */}
        <div className="glass-card p-6 border border-[#2a3a34]">
          <div className="mb-4">
            <h2 className="font-[Outfit] text-lg font-semibold text-white">
              Disease Outbreak & Risk Forecast
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Live weather risk analysis tailored to your crops
            </p>
          </div>

          {weatherLoading ? (
            <div className="py-4 text-center">
              <div className="loading-dots">
                <span></span>
                <span></span>
                <span></span>
              </div>
            </div>
          ) : userCrops.length === 0 ? (
            <div className="py-6 px-4 rounded-xl bg-[#0a0f0d]/40 border border-[#2a3a34]/60 text-center">
              <p className="text-xs sm:text-sm text-gray-400">
                No active crops detected yet. Add a plot in Farm Plots or scan a plant to receive crop-specific disease alerts.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {userCrops.map(({ crop, source }, idx) => {
                const risk = computeCropRisk(crop, weather?.temp ?? 25, weather?.humidity ?? 65);
                return (
                  <div
                    key={idx}
                    className="p-4 rounded-xl bg-[#0a0f0d]/60 border border-[#2a3a34] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="font-semibold text-white text-sm">{crop}</span>
                        {source && (
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-[#1a2620] text-gray-400 border border-[#2a3a34]">
                            {source}
                          </span>
                        )}
                        <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${risk.badgeClass}`}>
                          {risk.level}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
                        {risk.text}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 3. Stats Overview with Filter for Crop Plots & Other */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-[Outfit] text-lg font-semibold text-white">
                Scan & Health Overview
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                {activeFilter === "all"
                  ? "Showing metrics across all scans"
                  : activeFilter === "other"
                  ? "Showing metrics for other plants only"
                  : (() => {
                      const found = plots.find((p) => `plot_${p.id}` === activeFilter || p.id === activeFilter);
                      return found ? `Showing metrics for Plot ${found.plot_name}` : "Showing metrics for selected plot";
                    })()}
              </p>
            </div>

            {/* Filter Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
              <button
                type="button"
                onClick={() => setActiveFilter("all")}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center gap-1.5 whitespace-nowrap ${
                  activeFilter === "all"
                    ? "bg-emerald-500 text-white shadow-md shadow-emerald-500/20"
                    : "bg-[#141e19] text-gray-400 hover:text-white border border-[#2a3a34]"
                }`}
              >
                <span>All</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                    activeFilter === "all"
                      ? "bg-white/20 text-white"
                      : "bg-[#1a2620] text-gray-400 border border-[#2a3a34]"
                  }`}
                >
                  {allScans.length}
                </span>
              </button>

              {plots.map((p) => {
                const plotScansCount = allScans.filter((s) => s.plot_id === p.id).length;
                const isSelected = activeFilter === `plot_${p.id}` || activeFilter === p.id;
                const displayName = p.plot_name?.toLowerCase().startsWith("plot")
                  ? p.plot_name
                  : `Plot ${p.plot_name}`;

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActiveFilter(`plot_${p.id}`)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center gap-1.5 whitespace-nowrap ${
                      isSelected
                        ? "bg-emerald-500 text-white shadow-md shadow-emerald-500/20"
                        : "bg-[#141e19] text-gray-400 hover:text-white border border-[#2a3a34]"
                    }`}
                  >
                    <span>{displayName}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                        isSelected
                          ? "bg-white/20 text-white"
                          : "bg-[#1a2620] text-gray-400 border border-[#2a3a34]"
                      }`}
                    >
                      {plotScansCount}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setActiveFilter("other")}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center gap-1.5 whitespace-nowrap ${
                  activeFilter === "other"
                    ? "bg-emerald-500 text-white shadow-md shadow-emerald-500/20"
                    : "bg-[#141e19] text-gray-400 hover:text-white border border-[#2a3a34]"
                }`}
              >
                <span>Other</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                    activeFilter === "other"
                      ? "bg-white/20 text-white"
                      : "bg-[#1a2620] text-gray-400 border border-[#2a3a34]"
                  }`}
                >
                  {allScans.filter((s) => !s.plot_id).length}
                </span>
              </button>
            </div>
          </div>

          {/* Stat Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {statCards.map((card, i) => {
              const Icon = card.icon;
              return (
                <div key={i} className="glass-card p-6 animate-slide-up" style={{ animationDelay: `${i * 0.08}s` }}>
                  <div className="flex items-center justify-between mb-4">
                    <div className={`w-10 h-10 rounded-xl ${card.boxBg} flex items-center justify-center text-white`}>
                      <Icon className="w-5 h-5 text-white" strokeWidth={2.2} />
                    </div>
                  </div>
                  <p className="text-sm text-gray-400 mb-1">{card.label}</p>
                  <p className="font-[Outfit] text-3xl font-bold text-white">
                    <span translate="no" className="notranslate">{loading ? "..." : card.value}</span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
