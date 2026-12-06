import { useState, useEffect } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import {
  ArrowLeft,
  Calendar,
  Layers,
  MapPin,
  ScanLine,
  Activity,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Beaker,
  Sprout,
  Clock,
  Sparkles,
  ChevronRight,
  X,
  Wheat,
  Volume2,
  ShoppingBag,
  Shield,
  FileText,
  Check,
  RotateCcw,
} from "lucide-react";
import toast from "react-hot-toast";

const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

const COMMON_CROP_ICONS = {
  tomato: "🍅",
  potato: "🥔",
  rice: "🌾",
  paddy: "🌾",
  wheat: "🌾",
  corn: "🌽",
  maize: "🌽",
  cotton: "🌿",
  chili: "🌶️",
  pepper: "🌶️",
  sugarcane: "🎋",
  onion: "🧅",
  apple: "🍎",
  grape: "🍇",
  other: "🌱",
};

function getCropEmoji(cropName) {
  if (!cropName) return "🌱";
  const clean = cropName.toLowerCase().trim();
  for (const [key, emoji] of Object.entries(COMMON_CROP_ICONS)) {
    if (clean.includes(key)) return emoji;
  }
  return "🌱";
}

function calculateDaysSince(dateString) {
  if (!dateString) return null;
  const target = new Date(dateString);
  const now = new Date();
  const diffTime = now - target;
  const days = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return days >= 0 ? days : 0;
}

function getCropSeasonStage(sowingDate, scanDate) {
  if (!sowingDate || !scanDate) return "In-Season";
  const sDate = new Date(sowingDate);
  const scDate = new Date(scanDate);
  const diffDays = Math.floor((scDate - sDate) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return "Pre-Season / Sowing";
  if (diffDays <= 30) return `Early Season • Day ${diffDays}`;
  if (diffDays <= 75) return `Mid Season • Day ${diffDays}`;
  return `Late Season • Day ${diffDays}`;
}

function parseScanAdvisory(adv) {
  if (!adv) return {};
  if (typeof adv === "object") return adv;
  try {
    const cleaned = adv.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    return JSON.parse(cleaned);
  } catch {
    return { text: adv };
  }
}

export default function PlotTimeline() {
  const { plotId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [plot, setPlot] = useState(null);
  const [scans, setScans] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filter Pills State (Step 4)
  const [selectedFilter, setSelectedFilter] = useState("all");

  // Report Modal State (Step 1 - Theme 2)
  const [selectedReportScan, setSelectedReportScan] = useState(null);

  // Manual Treatment Log Modal State
  const [treatmentModalScan, setTreatmentModalScan] = useState(null);
  const [treatmentMedicineInput, setTreatmentMedicineInput] = useState("");
  const [isLoggingTreatment, setIsLoggingTreatment] = useState(false);
  const [inventory, setInventory] = useState([]);
  const [manualOptionIndex, setManualOptionIndex] = useState(null);
  const [manualDoseInput, setManualDoseInput] = useState("");

  // Harvest Modal State
  const [isHarvestModalOpen, setIsHarvestModalOpen] = useState(false);
  const [harvesting, setHarvesting] = useState(false);
  const [harvestForm, setHarvestForm] = useState({
    harvest_date: new Date().toISOString().split("T")[0],
    harvest_yield: "",
    harvest_notes: "",
  });

  useEffect(() => {
    async function loadPlotAndHistory() {
      if (!user?.id || !plotId) return;
      setLoading(true);

      let foundPlot = null;

      // 1. Fetch plot info
      try {
        const { data, error } = await supabase
          .from("farm_plots")
          .select("*")
          .eq("id", plotId)
          .eq("user_id", user.id)
          .single();
        if (!error && data) {
          foundPlot = data;
        }
      } catch { }

      if (!foundPlot) {
        try {
          const res = await fetch(`${API}/api/plots`, {
            headers: { "X-User-Id": user.id },
          });
          if (res.ok) {
            const data = await res.json();
            foundPlot = (data.plots || []).find((p) => p.id === plotId);
          }
        } catch { }
      }

      // Check local storage fallback
      if (!foundPlot) {
        const local = localStorage.getItem(`agrointel_plots_${user.id}`);
        if (local) {
          const parsed = JSON.parse(local);
          foundPlot = parsed.find((p) => p.id === plotId);
        }
      }

      setPlot(foundPlot);

      // 2. Fetch scans matching this plot (including legacy/unlinked scans for this crop)
      try {
        let allScans = [];
        try {
          const res = await fetch(`${API}/api/history`, {
            headers: { "X-User-Id": user.id },
          });
          if (res.ok) {
            const data = await res.json();
            allScans = data.scans || [];
          }
        } catch { }

        if (allScans.length === 0) {
          try {
            const { data } = await supabase
              .from("detections")
              .select("*")
              .eq("user_id", user.id)
              .order("created_at", { ascending: true });
            if (data) allScans = data;
          } catch { }
        }

        const statusCache = JSON.parse(
          localStorage.getItem(`agrointel_scan_status_${user.id}`) || "{}"
        );

        let plotScans = allScans.filter((s) => {
          const adv = typeof s.advisory === "object" ? s.advisory : parseScanAdvisory(s.advisory);
          const sPlotId = s.plot_id || adv?.plot_id;
          const sPlotName = s.plot_name || adv?.plot_name;
          const isOther =
            adv?.scan_mode === "other" ||
            s.scan_mode === "other" ||
            sPlotName === "Other" ||
            sPlotName === "General" ||
            (!sPlotId && !sPlotName);

          if (isOther) return false;

          // Match by explicit plot ID
          if (sPlotId && (sPlotId === plotId || String(sPlotId) === String(plotId))) return true;

          // Match by explicit plot name
          if (sPlotName && foundPlot?.plot_name && sPlotName.trim().toLowerCase() === foundPlot.plot_name.trim().toLowerCase()) return true;

          return false;
        });

        // Reconcile status, cured_at, and treatment_applied from root, cache, or advisory JSON
        plotScans = plotScans.map((s) => {
          const cached = statusCache[s.id] || {};
          const adv = typeof s.advisory === "object" ? s.advisory : parseScanAdvisory(s.advisory);
          const status = s.status || cached.status || adv?.status || null;
          const cured_at = s.cured_at || cached.cured_at || adv?.cured_at || null;
          const treatment_applied = s.treatment_applied || cached.treatment_applied || adv?.treatment_applied || adv?.treatment || null;

          return {
            ...s,
            status,
            cured_at,
            treatment_applied,
          };
        });

        // Sort chronologically (earliest to latest) to form the medical field journey
        plotScans.sort((a, b) => {
          const tA = new Date(a.scanned_at || a.created_at || 0).getTime();
          const tB = new Date(b.scanned_at || b.created_at || 0).getTime();
          return tA - tB;
        });

        setScans(plotScans);

        // 3. Load user's shed inventory for spray deduction check
        try {
          let userInv = [];
          try {
            const { data: invData } = await supabase
              .from("farm_inventory")
              .select("*")
              .eq("user_id", user.id);
            if (invData && invData.length > 0) userInv = invData;
          } catch { }

          if (userInv.length === 0) {
            try {
              const res = await fetch(`${API}/api/inventory`, {
                headers: { "X-User-Id": user.id },
              });
              if (res.ok) {
                const d = await res.json();
                userInv = d.items || [];
              }
            } catch { }
          }

          if (userInv.length === 0) {
            try {
              const localInv = localStorage.getItem(`agrointel_inventory_${user.id}`);
              if (localInv) userInv = JSON.parse(localInv);
            } catch { }
          }
          setInventory(userInv);
        } catch (e) {
          console.warn("Failed to load inventory for plot timeline:", e);
        }
      } catch (err) {
        console.warn("Failed to load history for plot:", err);
      } finally {
        setLoading(false);
      }
    }

    loadPlotAndHistory();
  }, [user?.id, plotId]);

  const handleRecordHarvest = async (e) => {
    e.preventDefault();
    if (!plot) return;
    setHarvesting(true);

    const updatePayload = {
      ...plot,
      status: "harvested",
      harvest_date: harvestForm.harvest_date,
      harvest_yield: harvestForm.harvest_yield || "Completed Harvest",
      harvest_notes: harvestForm.harvest_notes,
    };

    try {
      // 1. Update Backend
      try {
        await fetch(`${API}/api/plots/${plot.id}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "X-User-Id": user.id,
          },
          body: JSON.stringify(updatePayload),
        });
      } catch { }

      // 2. Update Supabase directly
      try {
        await supabase
          .from("farm_plots")
          .update({
            status: "harvested",
            notes: `${plot.notes || ""}\n[Harvested: ${harvestForm.harvest_yield}]`.trim(),
          })
          .eq("id", plot.id)
          .eq("user_id", user.id);
      } catch { }

      // 3. Update local storage
      const local = localStorage.getItem(`agrointel_plots_${user.id}`);
      if (local) {
        const parsed = JSON.parse(local);
        const updated = parsed.map((p) => (p.id === plot.id ? updatePayload : p));
        localStorage.setItem(`agrointel_plots_${user.id}`, JSON.stringify(updated));
      }

      setPlot(updatePayload);
      setIsHarvestModalOpen(false);
      toast.success("🌾 Harvest milestone recorded successfully!");
    } catch (err) {
      console.error("Harvest record error:", err);
      toast.error("Failed to record harvest event.");
    } finally {
      setHarvesting(false);
    }
  };

  const extractChemicalName = (text) => {
    if (!text) return "";
    let clean = text.replace(/^Option\s*\d+\s*:\s*/i, "").trim();
    clean = clean.replace(/^(spray|apply|use|mix)\s+/i, "").trim();
    const match = clean.match(/^([a-zA-Z0-9\s%]+?)(?:\s+(?:at|with|@|per|in|for|:|\()|$)/i);
    return match && match[1] ? match[1].trim() : clean.split(/\s+/).slice(0, 3).join(" ");
  };

  const findInventoryItem = (query) => {
    if (!query || !inventory || inventory.length === 0) return null;
    const q = query.toLowerCase().trim();

    // 1. Direct or substring match on item_name or active_ingredient
    let match = inventory.find((item) => {
      const name = (item.item_name || "").toLowerCase();
      const active = (item.active_ingredient || "").toLowerCase();
      if (!name && !active) return false;
      return (
        name === q ||
        active === q ||
        (name.length > 2 && (name.includes(q) || q.includes(name))) ||
        (active && active.length > 2 && (active.includes(q) || q.includes(active)))
      );
    });
    if (match) return match;

    // 2. Token match on main chemical words (excluding common filler words)
    const STOP_WORDS = new Set([
      "spray", "apply", "water", "liter", "liters", "tank", "plot", "dose",
      "dosage", "grams", "gram", "with", "from", "your", "field", "option",
      "take", "mixed", "mixing", "rate", "solution", "recommended"
    ]);

    const words = q
      .replace(/[^a-zA-Z0-9\s]/g, " ")
      .split(/\s+/)
      .map((w) => w.toLowerCase())
      .filter((w) => w.length > 3 && !STOP_WORDS.has(w));

    if (words.length > 0) {
      match = inventory.find((item) => {
        const name = (item.item_name || "").toLowerCase();
        const active = (item.active_ingredient || "").toLowerCase();
        return words.some(
          (w) =>
            (name.length > 2 && name.includes(w)) ||
            (active.length > 2 && active.includes(w))
        );
      });
    }
    return match || null;
  };

  const handleSaveTreatment = async (scanId, medicationName, customDose = null) => {
    const trimmed = (medicationName || "").trim();
    if (!trimmed) {
      toast.error("Please enter the medication name applied.");
      return;
    }

    // Check if the medication is present in the inventory
    const matchedItem = findInventoryItem(trimmed);
    if (!matchedItem) {
      toast.error(
        `"${trimmed}" is not present in your Shed Inventory! Please add it to your inventory first.`,
        { duration: 6000, icon: "⚠️" }
      );
      return;
    }

    // Check if sufficient quantity is present
    const currentQty = parseFloat(matchedItem.quantity || 0);
    if (currentQty <= 0) {
      toast.error(
        `Your stock of "${matchedItem.item_name}" is empty (0 ${matchedItem.unit || "g"}). Please restock it in your inventory!`,
        { duration: 6000, icon: "⚠️" }
      );
      return;
    }

    setIsLoggingTreatment(true);
    const dateStr = new Date().toLocaleDateString("en-IN", { month: "short", day: "numeric" });
    const fullTreatment = `Applied ${matchedItem.item_name} (${dateStr})`;

    // Compute dosage: if customDose is passed use it, otherwise default based on plot acreage
    const plotAcreage = parseFloat(plot?.area) || 1.0;
    const defaultDose = customDose !== null && customDose !== undefined && !isNaN(parseFloat(customDose))
      ? Math.max(0.1, Math.min(currentQty, parseFloat(customDose)))
      : Math.min(currentQty, Math.round(plotAcreage * 150));
    const newQty = Math.max(0, Math.round((currentQty - defaultDose) * 100) / 100);
    const nowIso = new Date().toISOString();

    // 1. Optimistically update scans in state (including deducted badge)
    setScans((prev) =>
      prev.map((s) =>
        s.id === scanId
          ? {
            ...s,
            status: "in_observation",
            treatment_applied: fullTreatment,
            deducted_at: nowIso,
            deducted_item: matchedItem.item_name,
            deducted_amount: `${defaultDose}${matchedItem.unit || "g"}`,
          }
          : s
      )
    );

    // 2. Deduct from Inventory in state, local cache, and Supabase
    setInventory((prev) =>
      prev.map((it) => (it.id === matchedItem.id ? { ...it, quantity: newQty } : it))
    );

    try {
      // Local cache update
      const invLocalKey = `agrointel_inventory_${user.id}`;
      const localInv = JSON.parse(localStorage.getItem(invLocalKey) || "[]");
      const updatedLocalInv = localInv.map((it) => (it.id === matchedItem.id ? { ...it, quantity: newQty } : it));
      localStorage.setItem(invLocalKey, JSON.stringify(updatedLocalInv));

      // Direct Supabase farm_inventory update
      await supabase
        .from("farm_inventory")
        .update({ quantity: newQty, updated_at: nowIso })
        .eq("id", matchedItem.id)
        .eq("user_id", user.id);

      // Backend API deduction
      await fetch(`${API}/api/inventory/deduct`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-User-Id": user.id,
        },
        body: JSON.stringify({
          item_id: matchedItem.id,
          item_name: matchedItem.item_name,
          amount: defaultDose,
          unit: matchedItem.unit || "g",
          plot_id: plot.id,
          scan_id: scanId,
        }),
      });
    } catch (e) {
      console.warn("Inventory deduction sync warning:", e);
    }

    // 3. Persist in localStorage immediately (guarantees persistence across refresh)
    try {
      const localKey = `agrointel_scan_status_${user.id}`;
      const cache = JSON.parse(localStorage.getItem(localKey) || "{}");
      cache[scanId] = {
        ...cache[scanId],
        status: "in_observation",
        treatment_applied: fullTreatment,
        deducted_at: nowIso,
        deducted_item: matchedItem.item_name,
        deducted_amount: `${defaultDose}${matchedItem.unit || "g"}`,
        updated_at: nowIso,
      };
      localStorage.setItem(localKey, JSON.stringify(cache));
    } catch { }

    // 4. Call backend API for scan status
    try {
      await fetch(`${API}/api/history/${scanId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-User-Id": user.id,
        },
        body: JSON.stringify({
          status: "in_observation",
          treatment_applied: fullTreatment,
        }),
      });
    } catch { }

    // 5. Update Supabase advisory JSON column directly
    try {
      const { data: row } = await supabase
        .from("detections")
        .select("advisory")
        .eq("id", scanId)
        .single();

      let adv = {};
      if (row?.advisory) {
        adv = typeof row.advisory === "object" ? { ...row.advisory } : parseScanAdvisory(row.advisory);
      }
      adv.status = "in_observation";
      adv.treatment_applied = fullTreatment;
      adv.deducted_at = nowIso;
      adv.deducted_item = matchedItem.item_name;
      adv.deducted_amount = `${defaultDose}${matchedItem.unit || "g"}`;

      await supabase
        .from("detections")
        .update({ advisory: adv })
        .eq("id", scanId);
    } catch { }

    toast.success(
      `💊 Sprayed & deducted ${defaultDose}${matchedItem.unit || "g"} of ${matchedItem.item_name} from your shed!`
    );
    setTreatmentModalScan(null);
    setTreatmentMedicineInput("");
    setManualOptionIndex(null);
    setManualDoseInput("");
    setIsLoggingTreatment(false);
  };

  const handleMarkCured = async (scanId, diseaseTitle) => {
    const curedAt = new Date().toISOString();

    // 1. Optimistic UI update
    setScans((prev) =>
      prev.map((s) =>
        s.id === scanId
          ? {
            ...s,
            status: "cured",
            cured_at: curedAt,
          }
          : s
      )
    );

    // 2. Persist in localStorage immediately (guarantees persistence across refresh)
    try {
      const localKey = `agrointel_scan_status_${user.id}`;
      const cache = JSON.parse(localStorage.getItem(localKey) || "{}");
      cache[scanId] = {
        ...cache[scanId],
        status: "cured",
        cured_at: curedAt,
        updated_at: curedAt,
      };
      localStorage.setItem(localKey, JSON.stringify(cache));
    } catch { }

    // 3. Call backend API
    try {
      await fetch(`${API}/api/history/${scanId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-User-Id": user.id,
        },
        body: JSON.stringify({
          status: "cured",
          cured_at: curedAt,
        }),
      });
    } catch { }

    // 4. Update Supabase advisory JSON column directly
    try {
      const { data: row } = await supabase
        .from("detections")
        .select("advisory")
        .eq("id", scanId)
        .single();

      let adv = {};
      if (row?.advisory) {
        adv = typeof row.advisory === "object" ? { ...row.advisory } : parseScanAdvisory(row.advisory);
      }
      adv.status = "cured";
      adv.cured_at = curedAt;

      await supabase
        .from("detections")
        .update({ advisory: adv })
        .eq("id", scanId);
    } catch { }

    toast.success(`🎉 ${diseaseTitle} marked as CURED!`);
  };

  const handleSpeak = async (text) => {
    if (!text) return;
    try {
      const res = await fetch(`${API}/api/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language: "en" }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.audio) {
          const audio = new Audio(`data:audio/wav;base64,${data.audio}`);
          audio.play();
        }
      }
    } catch (e) {
      console.warn("TTS error:", e);
    }
  };

  const renderChemicalOptions = (treatments, matchedItems = []) => {
    if (!treatments) return null;
    const list = Array.isArray(treatments) ? treatments : [treatments];
    const matchedList = (matchedItems || []).map((m) => m.toLowerCase());

    return list.map((item, idx) => {
      const cleanText = item.replace(/^Option\s*\d+\s*:\s*/i, "").trim();
      const isMatched = matchedList.some((m) =>
        cleanText.toLowerCase().includes(m) || m.includes(cleanText.toLowerCase().split(" ")[0])
      );

      return (
        <div key={idx}>
          <div
            className={`p-3.5 rounded-xl border transition-all ${isMatched
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-600 shadow-2xs"
              : "bg-slate-50 dark:bg-[#111916] border-slate-200 dark:border-[#22332a]"
              }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${isMatched
                  ? "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                  : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700"
                  }`}
              >
                Option {idx + 1}
              </span>
              {isMatched && (
                <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1 bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-800">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  🟢 In Shed Stock (Recommended)
                </span>
              )}
            </div>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-relaxed">
              {cleanText}
            </p>
          </div>
          {idx < list.length - 1 && (
            <div className="flex items-center justify-center my-1.5">
              <span className="text-[10px] font-extrabold text-slate-600 dark:text-emerald-400 uppercase tracking-widest bg-slate-100 dark:bg-[#16221c] px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-[#2a3c33]">
                — OR —
              </span>
            </div>
          )}
        </div>
      );
    });
  };

  if (loading) {
    return (
      <div className="min-h-[calc(100vh-4rem)] bg-[#f8fafc] dark:bg-[#0a0f0d] flex items-center justify-center p-6 transition-colors">
        <div className="text-center">
          <div className="w-12 h-12 border-3 border-emerald-600 dark:border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-slate-600 dark:text-gray-400 text-sm font-medium">Loading Plot Lifecycle Timeline...</p>
        </div>
      </div>
    );
  }

  if (!plot) {
    return (
      <div className="min-h-[calc(100vh-4rem)] bg-[#f8fafc] dark:bg-[#0a0f0d] p-6 max-w-4xl mx-auto transition-colors">
        <button
          onClick={() => navigate("/farm")}
          className="flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-emerald-700 dark:text-gray-400 dark:hover:text-white mb-6 py-2 px-3 rounded-lg hover:bg-slate-200/60 dark:hover:bg-white/5 transition-all cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Farm Plots
        </button>
        <div className="p-12 text-center rounded-2xl bg-white dark:bg-[#111916] border border-slate-200 dark:border-white/10 shadow-xs">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Plot Not Found</h2>
          <p className="text-slate-500 dark:text-gray-400 text-sm mb-6">
            The requested farm plot does not exist or may have been deleted.
          </p>
          <Link to="/farm" className="btn-primary py-2.5 px-6">
            View All Farm Plots
          </Link>
        </div>
      </div>
    );
  }

  const daysOld = calculateDaysSince(plot.sowing_date);
  const isHarvested = plot.status === "harvested" || Boolean(plot.harvest_date);
  const emoji = getCropEmoji(plot.crop);

  // Compute unique disease filter pills for Step 4
  const filterPillMap = {};
  scans.forEach((s) => {
    const dName = (s.disease_name || s.disease || "Crop Diagnosis").replaceAll("_", " ");
    const isHealthy = dName.toLowerCase().includes("healthy");
    const isCured = s.status === "cured" || Boolean(s.cured_at) || isHealthy;
    const emoji = isCured ? "🟢" : s.severity === "severe" ? "🔴" : "🟡";

    if (!filterPillMap[dName]) {
      filterPillMap[dName] = {
        name: dName,
        emoji,
        count: 0,
      };
    }
    filterPillMap[dName].count += 1;
  });

  const filterPills = Object.values(filterPillMap);

  const visibleScans = scans.filter((s) => {
    if (selectedFilter === "all") return true;
    if (selectedFilter === "harvest") return false;
    const dName = (s.disease_name || s.disease || "Crop Diagnosis").replaceAll("_", " ");
    return dName.toLowerCase() === selectedFilter.toLowerCase();
  });

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#f8fafc] dark:bg-[#0a0f0d] text-slate-800 dark:text-slate-100 px-4 pt-6 pb-12 transition-colors">
      <div className="max-w-4xl mx-auto">
        {/* Navigation Bar */}
        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <button
            onClick={() => navigate("/farm")}
            className="flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-emerald-700 dark:text-gray-400 dark:hover:text-white py-2 px-3 rounded-lg hover:bg-slate-200/60 dark:hover:bg-white/5 transition-all cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to My Farm Plots
          </button>

          <div className="flex items-center gap-2">
            {isHarvested && (
              <button
                type="button"
                onClick={handleRestartSeason}
                className="flex items-center gap-1.5 py-2 px-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/20 hover:bg-emerald-100 dark:hover:bg-emerald-500/30 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/40 text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                <span>Start New Season</span>
              </button>
            )}
            <button
              onClick={() => navigate(`/scan?plotId=${plot.id}&mode=plot`)}
              className="btn-primary py-2 px-4 text-xs flex items-center gap-2 shadow-sm"
            >
              <ScanLine className="w-4 h-4" />
              <span>Diagnose Leaf on {plot.plot_name}</span>
            </button>
          </div>
        </div>

        {/* Timeline Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="font-[Outfit] text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span className="text-2xl">{emoji}</span>
              <span>{plot.plot_name} ({plot.crop}, {plot.area} {plot.area_unit || "Acres"})</span>
            </h2>

          </div>
        </div>

        {/* Step 4: Top Filter Pills Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-6 scrollbar-none">
          <span className="text-xs font-bold text-slate-500 dark:text-gray-400 uppercase tracking-wider flex-shrink-0 mr-1">
            Filter:
          </span>
          <button
            type="button"
            onClick={() => setSelectedFilter("all")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${selectedFilter === "all"
              ? "bg-[#15803d] text-white shadow-xs"
              : "bg-white dark:bg-white/5 text-slate-700 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10"
              }`}
          >
            <span>All Events</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-black/20 text-white font-bold">
              {scans.length}
            </span>
          </button>
          {filterPills.map((pill) => (
            <button
              key={pill.name}
              type="button"
              onClick={() => setSelectedFilter(pill.name)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${selectedFilter.toLowerCase() === pill.name.toLowerCase()
                ? "bg-[#15803d] text-white shadow-xs"
                : "bg-white dark:bg-white/5 text-slate-700 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10"
                }`}
            >
              <span className="capitalize">{pill.name}</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200 font-bold">
                {pill.count}
              </span>
            </button>
          ))}
          {isHarvested && (
            <button
              type="button"
              onClick={() => setSelectedFilter("harvest")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${selectedFilter === "harvest"
                ? "bg-amber-600 text-white shadow-xs"
                : "bg-white dark:bg-white/5 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-white/10 border border-amber-200 dark:border-white/10"
                }`}
            >
              <span>Harvest Milestone</span>
            </button>
          )}
        </div>

        {/* ── Chronological Vertical Timeline ──────────────────────────────── */}
        <div className="relative pl-6 sm:pl-8 space-y-6 before:content-[''] before:absolute before:left-2.5 sm:before:left-3.5 before:top-4 before:bottom-4 before:w-0.5 before:bg-emerald-500/30 dark:before:bg-emerald-500/20">

          {/* Milestone 1: Sowing Event */}
          {(selectedFilter === "all" || selectedFilter === "harvest") && (
            <div className="relative group animate-fade-in">
              <div className="absolute -left-6 sm:-left-8 top-3 w-7 h-7 rounded-full bg-emerald-600 text-white ring-4 ring-emerald-100 dark:ring-emerald-950/70 flex items-center justify-center text-xs shadow-xs">
                <Sprout className="w-3.5 h-3.5" />
              </div>

              <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111916] border border-slate-200/90 dark:border-white/10 border-l-[5px] border-l-emerald-600 shadow-xs">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Sprout className="w-3.5 h-3.5" /> Sowing / Planting Milestone
                  </span>
                  <span className="text-xs text-slate-500 dark:text-gray-400 font-medium">
                    {plot.sowing_date
                      ? new Date(plot.sowing_date).toLocaleDateString("en-IN", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })
                      : "Day 1"}
                  </span>
                </div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Planted {plot.crop} on {plot.soil_type || "Loamy Soil"} ({plot.area} {plot.area_unit || "Acres"})
                </p>

                {plot.notes && (
                  <div className="mt-2.5 p-2.5 rounded-lg bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/5 text-xs text-slate-700 dark:text-gray-300 italic">
                    "{plot.notes}"
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Step 2: Scans & Disease Events with 3-Stage Lifecycle Pipeline */}
          {visibleScans.map((scan, idx) => {
            const isHealthyScan = (scan.disease_name || scan.disease || "").toLowerCase().includes("healthy");
            const diseaseTitle = (scan.disease_name || scan.disease || "Crop Diagnosis").replaceAll("_", " ");
            const scanDate = scan.scanned_at || scan.created_at;
            const dateStr = scanDate
              ? new Date(scanDate).toLocaleDateString("en-IN", {
                month: "short",
                day: "numeric",
              })
              : "Field Scan";

            // Stage Determination (from User's Sketch)
            const isCured = !isHealthyScan && (scan.status === "cured" || Boolean(scan.cured_at));
            const isInObservation = !isHealthyScan && !isCured && (scan.status === "in_observation" || Boolean(scan.treatment_applied) || Boolean(scan.deducted_at));
            const isUntreated = !isHealthyScan && !isCured && !isInObservation;

            const curedDateStr = scan.cured_at
              ? new Date(scan.cured_at).toLocaleDateString("en-IN", { month: "short", day: "numeric" })
              : dateStr;

            const treatmentName = scan.treatment_applied || scan.deducted_item || "Chemical Treatment";

            return (
              <div key={idx} className="relative group animate-fade-in">
                {/* Timeline Node Dot */}
                <div
                  className={`absolute -left-6 sm:-left-8 top-3.5 w-7 h-7 rounded-full flex items-center justify-center text-xs shadow-xs transition-transform group-hover:scale-110 ${
                    isHealthyScan || isCured
                      ? "bg-emerald-600 text-white ring-4 ring-emerald-100 dark:ring-emerald-950/70"
                      : isInObservation
                        ? "bg-amber-500 text-white ring-4 ring-amber-100 dark:ring-amber-950/70"
                        : "bg-rose-500 text-white ring-4 ring-rose-100 dark:ring-rose-950/70"
                    }`}
                >
                  {isHealthyScan || isCured ? (
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  ) : isInObservation ? (
                    <Clock className="w-3.5 h-3.5 stroke-[2.5]" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                </div>

                <div
                  className={`p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111916] border border-slate-200/90 dark:border-white/10 border-l-[5px] ${
                    isHealthyScan || isCured
                      ? "border-l-emerald-500"
                      : isInObservation
                        ? "border-l-amber-500"
                        : "border-l-rose-500"
                    } shadow-xs hover:shadow-md transition-all duration-200`}
                >
                  {/* Top: Card Header & Actions */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                    {/* Left: Thumbnail + Title + Metadata */}
                    <div className="flex items-center gap-3.5 min-w-0">
                      {/* Leaf Thumbnail */}
                      {scan.image_url ? (
                        <div
                          onClick={() => setSelectedReportScan(scan)}
                          className="relative flex-shrink-0 cursor-pointer group/thumb"
                          title="Click to view full diagnosis report"
                        >
                          <img
                            src={scan.image_url}
                            alt="Uploaded Leaf"
                            className="w-13 h-13 sm:w-15 sm:h-15 rounded-xl object-cover border border-slate-200 dark:border-white/10 shadow-xs group-hover/thumb:scale-105 group-hover/thumb:ring-2 group-hover/thumb:ring-emerald-500 transition-all"
                          />
                          <div className="absolute inset-0 bg-black/25 rounded-xl opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-opacity text-white">
                            <FileText className="w-4 h-4" />
                          </div>
                        </div>
                      ) : (
                        <div className="w-13 h-13 sm:w-15 sm:h-15 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 flex items-center justify-center text-slate-400 flex-shrink-0">
                          <Sprout className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        </div>
                      )}

                      {/* Disease Info & Badges */}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-[Outfit] text-base sm:text-lg font-bold text-slate-900 dark:text-white capitalize">
                            {diseaseTitle}
                          </h3>

                          {/* Stage Pill */}
                          {isHealthyScan ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
                              <Check className="w-3 h-3 stroke-[2.5]" />
                              <span>Healthy</span>
                            </span>
                          ) : isCured ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
                              <Check className="w-3 h-3 stroke-[2.5]" />
                              <span>CURED</span>
                            </span>
                          ) : isInObservation ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800">
                              <Clock className="w-3 h-3 stroke-[2.5]" />
                              <span>In Observation</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-900 border border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
                              <AlertCircle className="w-3 h-3 stroke-[2.5]" />
                              <span>Untreated</span>
                            </span>
                          )}
                        </div>

                        {/* Subtitle Details: Confidence */}
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-gray-400 mt-1 flex-wrap">
                          {scan.confidence && (
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md border border-emerald-200/60 dark:border-emerald-800/40">
                              {scan.confidence}% Confidence
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Primary Action Buttons or Diagnosed/View Report for Healthy Leaf */}
                    <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap flex-shrink-0 self-start sm:self-center">
                      {isHealthyScan ? (
                        <div className="inline-flex flex-col items-start sm:items-end justify-center px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-slate-300 font-medium text-xs leading-tight">
                          <span>Diagnosed ({dateStr})</span>
                          <button
                            type="button"
                            onClick={() => setSelectedReportScan(scan)}
                            className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline flex items-center gap-1 mt-1 cursor-pointer"
                            title="View AI diagnosis report"
                          >
                            <FileText className="w-3 h-3" />
                            <span>View Report</span>
                          </button>
                        </div>
                      ) : (
                        <>
                          {/* Untreated Action: Apply Remedy (Prominent Action) */}
                          {isUntreated && (
                            <button
                              type="button"
                              onClick={() => {
                                setTreatmentModalScan(scan);
                                setTreatmentMedicineInput("");
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-xs hover:shadow transition-all cursor-pointer"
                            >
                              <span>Apply Remedy</span>
                            </button>
                          )}

                          {/* In Observation Action: Re-Scan (Prominent Action) + Mark Cured */}
                          {isInObservation && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/scan?plotId=${plot.id}&mode=plot&rescanScanId=${scan.id}&targetDisease=${encodeURIComponent(
                                      diseaseTitle
                                    )}`
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs hover:shadow transition-all cursor-pointer"
                                title="Upload fresh leaf to verify cure"
                              >
                                <ScanLine className="w-3.5 h-3.5" />
                                <span>Re-Scan</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMarkCured(scan.id, diseaseTitle)}
                                className="text-xs font-medium text-slate-500 hover:text-emerald-700 dark:text-gray-400 dark:hover:text-emerald-300 hover:underline px-1 py-1"
                                title="Manually verify field cure"
                              >
                                Mark Cured
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Bottom: Treatment Lifecycle Pipeline Stepper (ONLY for diseased plants) */}
                  {!isHealthyScan && (
                    <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-white/5 flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-gray-500 flex-shrink-0">
                        Journey:
                      </span>

                      {/* Step 1: Diagnosed */}
                      <div className="inline-flex flex-col justify-center px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 font-medium leading-tight">
                        <span>Diagnosed ({dateStr})</span>
                        <button
                          type="button"
                          onClick={() => setSelectedReportScan(scan)}
                          className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline flex items-center gap-1 mt-0.5 cursor-pointer text-left"
                          title="View AI diagnosis & prescription report"
                        >
                          <FileText className="w-3 h-3" />
                          <span>View Report</span>
                        </button>
                      </div>

                      {/* Step 2: Medication Applied */}
                      {(isInObservation || isCured) && (
                        <>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-gray-600 flex-shrink-0" />
                          <div className="inline-flex flex-col justify-center px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 font-medium leading-tight">
                            <span>
                              Sprayed:{" "}
                              <strong>
                                {treatmentName.replace(/^(sprayed|applied)\s+/i, "")}
                              </strong>
                            </span>
                            {(scan.deducted_amount || scan.deducted_item) && (
                              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                                -{scan.deducted_amount || "stock deducted"}
                              </span>
                            )}
                          </div>
                        </>
                      )}

                      {/* Step 3: Verified Cured or Pending Action */}
                      {isCured ? (
                        <>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-gray-600 flex-shrink-0" />
                          <div className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 font-medium">
                            <span>Cured on {curedDateStr}</span>
                          </div>
                        </>
                      ) : isInObservation ? (
                        <>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-gray-600 flex-shrink-0" />
                          <span className="inline-flex items-center text-[11px] text-slate-700 dark:text-slate-300 font-medium bg-slate-100 dark:bg-white/5 px-2.5 py-1 rounded-md">
                            Awaiting Follow-Up Re-Scan
                          </span>
                        </>
                      ) : (
                        <>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-gray-600 flex-shrink-0" />
                          <div className="inline-flex flex-col justify-center text-rose-900 dark:text-rose-200 bg-rose-100 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 px-2.5 py-1 rounded-md leading-tight">
                            <span className="text-xs font-bold text-rose-900 dark:text-rose-200">Action needed</span>
                            <span className="text-[10px] font-medium text-rose-900 dark:text-rose-200">Apply recommended remedy</span>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Milestone Final: Harvest Event */}
          {isHarvested && (selectedFilter === "all" || selectedFilter === "harvest") && (
            <div className="relative group animate-fade-in">
              <div className="absolute -left-6 sm:-left-8 top-3 w-7 h-7 rounded-full bg-amber-600 text-white ring-4 ring-amber-100 dark:ring-amber-950/70 flex items-center justify-center text-xs shadow-xs">
                <Wheat className="w-3.5 h-3.5" />
              </div>

              <div className="p-4 sm:p-5 rounded-2xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-300/80 dark:border-amber-500/30 border-l-[5px] border-l-amber-600 shadow-xs">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-400 flex items-center gap-1.5">
                    <Wheat className="w-3.5 h-3.5" /> Crop Harvest Recorded
                  </span>
                  <span className="text-xs text-amber-800 dark:text-amber-300 font-semibold">
                    {plot.harvest_date
                      ? new Date(plot.harvest_date).toLocaleDateString("en-IN", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })
                      : "Harvest Complete"}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-amber-950 dark:text-white mb-1">
                  Crop Harvest Recorded {plot.harvest_yield ? `(Yield: ${plot.harvest_yield})` : ""}
                </h4>
                {plot.harvest_notes && (
                  <p className="text-xs text-slate-700 dark:text-gray-300 mt-2 italic bg-white/70 dark:bg-black/30 p-2.5 rounded-lg border border-amber-200 dark:border-white/5">
                    "{plot.harvest_notes}"
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Prompt if no scans match filter */}
          {visibleScans.length === 0 && (
            <div className="p-8 rounded-2xl bg-white dark:bg-white/5 border border-dashed border-slate-300 dark:border-white/10 text-center shadow-xs">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
              <h4 className="text-sm font-bold text-slate-800 dark:text-white">No Scans Match Filter</h4>
              <p className="text-xs text-slate-500 dark:text-gray-400 max-w-sm mx-auto mt-1 mb-4">
                No disease records found under "{selectedFilter}". Reset filter to see all events.
              </p>
              <button
                onClick={() => setSelectedFilter("all")}
                className="btn-secondary py-2 px-4 text-xs inline-flex items-center gap-1.5"
              >
                <span>Reset to All Events</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ────────────────────────────────────────────────────────────────── */}
      {/* Step 1: Rich Diagnostic Report Modal (Theme 2)                    */}
      {/* ────────────────────────────────────────────────────────────────── */}
      {selectedReportScan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="max-w-2xl w-full my-8 bg-white dark:bg-[#111916] rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50 dark:bg-[#0e1612]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center text-emerald-800 dark:text-emerald-300 shadow-xs flex-shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-[Outfit] text-lg font-bold text-slate-900 dark:text-white">
                    Diagnostic Report & Field Prescription
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-gray-400">
                    Plot: <strong className="text-emerald-700 dark:text-emerald-400">{plot.plot_name}</strong> ({plot.crop}, {plot.area} {plot.area_unit || "Acres"})
                  </p>
                </div>
              </div>

              <button
                onClick={() => setSelectedReportScan(null)}
                className="p-1.5 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white transition-colors"
                title="Close Report"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body (Scrollable) */}
            <div className="p-5 sm:p-6 overflow-y-auto space-y-5 text-slate-800 dark:text-slate-100">
              {(() => {
                const advObj = parseScanAdvisory(selectedReportScan.advisory);
                const diseaseName = (selectedReportScan.disease_name || selectedReportScan.disease || "Crop Diagnosis").replaceAll("_", " ");
                const isHealthy = diseaseName.toLowerCase().includes("healthy") || Boolean(selectedReportScan.is_healthy);

                // Prepare predictions array for progress bars
                const predictionsList = Array.isArray(selectedReportScan.predictions) && selectedReportScan.predictions.length > 0
                  ? selectedReportScan.predictions
                  : [
                    {
                      disease: diseaseName,
                      confidence: selectedReportScan.confidence || 91.36,
                    },
                  ];

                return (
                  <>
                    {/* Top Diagnostic Card (Photo + Predictions Bars) */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start gap-5">
                      {selectedReportScan.image_url && (
                        <img
                          src={selectedReportScan.image_url}
                          alt="Scanned Leaf"
                          className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shadow-sm flex-shrink-0 mx-auto sm:mx-0"
                        />
                      )}

                      <div className="flex-1 w-full space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-base font-extrabold text-slate-900 dark:text-white capitalize">
                              {isHealthy ? "🟢" : "⚠️"} {diseaseName}
                            </span>
                            <span
                              className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${isHealthy
                                ? "bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                                : selectedReportScan.severity === "severe"
                                  ? "bg-red-100 text-red-900 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800"
                                  : "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                                }`}
                            >
                              {isHealthy ? "Healthy" : (selectedReportScan.severity || "Severe")}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              handleSpeak(
                                advObj.text ||
                                advObj.commercial_remedy ||
                                advObj.chemical_treatment ||
                                `Diagnosis for ${diseaseName}. Confidence ${selectedReportScan.confidence} percent.`
                              )
                            }
                            className="p-1.5 px-2.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 text-xs font-bold flex items-center gap-1.5 hover:bg-emerald-200 transition-colors"
                            title="Listen to audio prescription"
                          >
                            <Volume2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                            <span>🔊 Listen</span>
                          </button>
                        </div>

                        {/* Top-3 Visual Progress Bars */}
                        <div className="space-y-2 pt-1">
                          <p className="text-[10px] font-bold text-slate-400 dark:text-gray-500 uppercase tracking-wider">
                            Confidence / Top Predictions
                          </p>
                          {predictionsList.slice(0, 3).map((pred, pIdx) => {
                            const conf = typeof pred.confidence === "number" ? pred.confidence : parseFloat(pred.confidence) || 0;
                            const pName = (pred.disease || pred.label || diseaseName).replaceAll("_", " ");
                            return (
                              <div key={pIdx}>
                                <div className="flex justify-between text-xs mb-1 font-semibold text-slate-700 dark:text-slate-300">
                                  <span className="capitalize">{pName}</span>
                                  <span className="font-bold text-emerald-700 dark:text-emerald-400">{conf}%</span>
                                </div>
                                <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                                  <div
                                    className="bg-emerald-600 h-full rounded-full transition-all"
                                    style={{ width: `${Math.min(100, conf)}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Show Treatment & Prescriptions ONLY for Diseased Scans */}
                    {!isHealthy && (
                      <>
                        {/* Prescribed For Badge */}
                        <div className="flex items-center justify-between p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                            <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <span>Prescribed Tailored Dosage:</span>
                          </div>
                          <span className="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                            {plot.plot_name} ({plot.area} {plot.area_unit || "Acres"})
                          </span>
                        </div>

                        {/* Recommended Commercial Chemical Remedy */}
                        <div className="p-4 sm:p-5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300/80 dark:border-amber-700/50 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <ShoppingBag className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                              <h4 className="font-[Outfit] text-sm font-bold text-amber-950 dark:text-amber-200">
                                Recommended Commercial Remedy
                              </h4>
                            </div>
                            {selectedReportScan.deducted_at ? (
                              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
                                ✓ Deducted from Shed
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-200/80 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                                🛒 Market / Shed Input
                              </span>
                            )}
                          </div>

                          {/* Chemical Options with — OR — formatting */}
                          <div className="space-y-2">
                            {renderChemicalOptions(
                              advObj.chemical_treatment || [
                                "Mancozeb 75% WP: 1.5g per liter of water (150g per 100L tank for your plot)",
                                "Chlorothalonil 75% WP: 1g per liter of water (100g per 100L tank)",
                                "Azoxystrobin 23% SC: 1ml per liter of water (100ml per 100L tank)",
                              ],
                              advObj.matched_items || (selectedReportScan.deducted_item ? [selectedReportScan.deducted_item] : [])
                            )}
                          </div>

                          {advObj.commercial_remedy && (
                            <p className="text-xs text-amber-900 dark:text-amber-200 font-medium leading-relaxed bg-white/70 dark:bg-black/30 p-3 rounded-xl border border-amber-200 dark:border-white/5">
                              {advObj.commercial_remedy}
                            </p>
                          )}
                        </div>

                        {/* Organic & Biological Treatment */}
                        <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-300/80 dark:border-emerald-700/50 space-y-2">
                          <div className="flex items-center gap-2">
                            <Sprout className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                            <h4 className="font-[Outfit] text-sm font-bold text-emerald-950 dark:text-emerald-200">
                              Organic & Biological Alternative
                            </h4>
                          </div>
                          <p className="text-xs text-emerald-900 dark:text-emerald-300 font-medium leading-relaxed">
                            {typeof advObj.organic_treatment === "string"
                              ? advObj.organic_treatment
                              : Array.isArray(advObj.organic_treatment)
                                ? advObj.organic_treatment.join(". ")
                                : "Apply cold-pressed Neem oil (5ml/L) with soap emulsifier every 7 days, or spray Trichoderma viride bio-fungicide to suppress pathogen growth organically."}
                          </p>
                        </div>

                        {/* Cause & Symptoms */}
                        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 text-slate-700 dark:text-slate-400" />
                            <h4 className="font-[Outfit] text-sm font-bold text-slate-900 dark:text-white">
                              Cause & Symptoms
                            </h4>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-gray-300 leading-relaxed">
                            {advObj.cause ||
                              "Thrives in warm, humid weather with stagnant foliage moisture. Spores spread rapidly through water splash, wind, and contaminated farm tools."}
                          </p>
                        </div>
                      </>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Modal Footer (Hidden for Healthy Scans) */}
            {(() => {
              const isHealthyFooter =
                (selectedReportScan.disease_name || selectedReportScan.disease || "").toLowerCase().includes("healthy") ||
                Boolean(selectedReportScan.is_healthy);

              if (isHealthyFooter) return null;

              return (
                <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0e1612] flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedReportScan(null)}
                    className="btn-secondary py-2.5 px-5 text-xs font-semibold"
                  >
                    Close Report
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const diseaseName = (selectedReportScan.disease_name || selectedReportScan.disease || "Disease").replaceAll("_", " ");
                      navigate(
                        `/scan?plotId=${plot.id}&mode=plot&rescanScanId=${selectedReportScan.id}&targetDisease=${encodeURIComponent(
                          diseaseName
                        )}`
                      );
                    }}
                    className="btn-primary py-2.5 px-5 text-xs font-bold flex items-center gap-2 shadow-xs"
                  >
                    <ScanLine className="w-4 h-4" />
                    <span>🔬 Re-Scan Leaf to Verify Cure</span>
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ────────────────────────────────────────────────────────────────── */}
      {/* Log Treatment Modal (Prescribed Chemical Options from AI Report)   */}
      {/* ────────────────────────────────────────────────────────────────── */}
      {treatmentModalScan && (() => {
        const modalAdv = parseScanAdvisory(treatmentModalScan.advisory);
        const options = (Array.isArray(modalAdv?.chemical_treatment) && modalAdv.chemical_treatment.length > 0)
          ? modalAdv.chemical_treatment
          : (modalAdv?.commercial_remedy ? [modalAdv.commercial_remedy] : [
            "Option 1: Mancozeb 75% WP: 1.5g per liter of water (150g per 100L tank)",
            "Option 2: Chlorothalonil 75% WP: 1g per liter of water (100g per 100L tank)",
            "Option 3: Copper Oxychloride 50% WP: 2g per liter of water (200g per 100L tank)",
          ]);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in overflow-y-auto">
            <div className="max-w-2xl sm:max-w-3xl w-full bg-white dark:bg-[#111916] rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-7 shadow-2xl my-6">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center text-amber-800 dark:text-amber-300">
                    <Beaker className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-[Outfit] text-lg font-bold text-slate-900 dark:text-white">
                      Log Applied Treatment
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-gray-400 capitalize">
                      {(treatmentModalScan.disease_name || treatmentModalScan.disease || "Disease").replaceAll("_", " ")}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setTreatmentModalScan(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Prescribed Options from AI Report */}
              <div className="space-y-3 mb-4 max-h-[56vh] overflow-y-auto pr-1">
                {options.map((opt, idx) => {
                  const cleanText = opt.replace(/^Option\s*\d+\s*:\s*/i, "").trim();
                  const chemName = extractChemicalName(opt);
                  const matched = findInventoryItem(chemName) || findInventoryItem(cleanText);
                  const currentQty = parseFloat(matched?.quantity || 0);
                  const plotAcreage = parseFloat(plot?.area) || 1.0;
                  const defaultDose = Math.min(currentQty, Math.round(plotAcreage * 150));
                  const isManualOpen = manualOptionIndex === idx;

                  return (
                    <div key={idx}>
                      <div
                        className={`p-4 sm:p-5 rounded-2xl border transition-all ${matched
                          ? "bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-600/50 shadow-xs"
                          : "bg-slate-50 dark:bg-[#121c17] border-slate-200 dark:border-slate-800/80"
                          }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          {/* Left section: Badges + Remedy Text + Simple text how much it will deduct */}
                          <div className="flex-1 min-w-0">
                            {/* Option badge + Stock status badge */}
                            <div className="flex items-center gap-2 mb-2">
                              <span
                                className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${matched
                                  ? "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                                  : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700"
                                  }`}
                              >
                                Option {idx + 1}
                              </span>

                              {matched ? (
                                <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1 bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-800">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                  In Stock ({matched.quantity} {matched.unit || "g"})
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1 bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 rounded-md border border-amber-300 dark:border-amber-800">
                                  <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                  Not in Stock
                                </span>
                              )}
                            </div>

                            {/* 1. First keep this line */}
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                              {cleanText}
                            </p>

                            {/* 2. Second write in simple text how much it will deduct */}
                            {matched ? (
                              <p className="text-xs text-slate-600 dark:text-gray-300 mt-1.5 flex items-center gap-1.5 font-medium">
                                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
                                <span>
                                  Will deduct: <strong className="text-emerald-700 dark:text-emerald-400 font-bold">{defaultDose} {matched.unit || "g"}</strong> from your shed inventory ({plotAcreage} Acre plot default).
                                </span>
                              </p>
                            ) : (
                              <p className="text-xs text-slate-400 dark:text-gray-500 mt-1.5">
                                Will deduct 0: Not available in shed inventory. Add to stock before applying remedy.
                              </p>
                            )}
                          </div>

                          {/* Right section: Shift the apply button to side (compact), and below it show Manual button */}
                          <div className="flex sm:flex-col items-center sm:items-stretch gap-2 flex-shrink-0 self-start sm:self-center">
                            {matched ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isLoggingTreatment}
                                  onClick={() => handleSaveTreatment(treatmentModalScan.id, matched.item_name, defaultDose)}
                                  className="px-6 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-all cursor-pointer text-center min-w-[90px]"
                                >
                                  Apply
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isManualOpen) {
                                      setManualOptionIndex(null);
                                    } else {
                                      setManualOptionIndex(idx);
                                      setManualDoseInput(defaultDose > 0 ? defaultDose.toString() : "50");
                                    }
                                  }}
                                  className={`px-6 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer text-center min-w-[90px] ${isManualOpen
                                    ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-400 font-bold"
                                    : "bg-white dark:bg-[#16201a] text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 border-slate-300 dark:border-slate-700 hover:border-emerald-500"
                                    }`}
                                >
                                  Manual
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setTreatmentModalScan(null);
                                  navigate("/inventory");
                                }}
                                className="px-6 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition-all cursor-pointer text-center min-w-[90px]"
                              >
                                Add
                              </button>
                            )}
                          </div>
                        </div>

                        {/* When farmer clicks Manual: show 2 placeholders and apply button:
                            1st placeholder immutable: shows medication name in option
                            2nd placeholder: where farmer adds dosage manually */}
                        {isManualOpen && (
                          <div className="mt-4 pt-3.5 border-t border-slate-200 dark:border-slate-800 animate-slide-up">
                            <p className="text-[11px] font-semibold text-slate-500 dark:text-gray-400 mb-2">
                              Custom Manual Dosage (for spot treatment or tailored spray):
                            </p>
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                              {/* 1st placeholder: IMMUTABLE medication name in option */}
                              <div className="flex-1">
                                <input
                                  type="text"
                                  readOnly
                                  disabled
                                  value={chemName || matched?.item_name || cleanText}
                                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl bg-slate-100 dark:bg-black/40 text-slate-700 dark:text-gray-200 border border-slate-200 dark:border-slate-800 cursor-not-allowed select-none"
                                  title="Prescribed Medication (Immutable)"
                                />
                              </div>

                              {/* 2nd placeholder: Farmer adds dosage manually */}
                              <div className="w-full sm:w-44 flex items-center">
                                <input
                                  type="number"
                                  min="0.1"
                                  max={currentQty > 0 ? currentQty : 9999}
                                  step="any"
                                  placeholder={`Enter dosage (${matched?.unit || "g"})`}
                                  value={manualDoseInput}
                                  onChange={(e) => setManualDoseInput(e.target.value)}
                                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#0e1612] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 focus:border-emerald-500 focus:outline-none"
                                />
                              </div>

                              {/* Apply button for manual dosage */}
                              <button
                                type="button"
                                disabled={isLoggingTreatment || !manualDoseInput || parseFloat(manualDoseInput) <= 0}
                                onClick={() => {
                                  const dose = parseFloat(manualDoseInput);
                                  if (!dose || dose <= 0) {
                                    toast.error("Please enter a valid dosage number");
                                    return;
                                  }
                                  if (matched && dose > currentQty) {
                                    toast.error(`Dosage exceeds your available shed stock (${currentQty} ${matched.unit || "g"})`);
                                    return;
                                  }
                                  handleSaveTreatment(treatmentModalScan.id, matched.item_name, dose);
                                }}
                                className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer text-center"
                              >
                                Apply
                              </button>
                            </div>
                            {matched && (
                              <p className="text-[10px] text-slate-400 dark:text-gray-500 mt-1">
                                Available in stock: {matched.quantity} {matched.unit || "g"}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* — OR — Divider */}
                      {idx < options.length - 1 && (
                        <div className="flex items-center justify-center my-2">
                          <span className="text-[10px] font-extrabold text-slate-500 dark:text-gray-400 uppercase tracking-widest bg-slate-100 dark:bg-[#16221c] px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-[#2a3c33]">
                            — OR —
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>



              {/* Close Button */}
              <div className="flex items-center justify-end pt-3">
                <button
                  type="button"
                  onClick={() => setTreatmentModalScan(null)}
                  className="btn-secondary py-2 px-4 text-xs font-semibold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Harvest Modal */}
      {isHarvestModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="max-w-md w-full p-6 sm:p-8 relative bg-white dark:bg-[#0e1612] border border-slate-200 dark:border-[#2a3a34] shadow-2xl rounded-3xl">
            <button
              onClick={() => setIsHarvestModalOpen(false)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 dark:text-gray-400 dark:hover:text-white p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-500/30 flex items-center justify-center text-amber-700 dark:text-amber-400">
                <Wheat className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-[Outfit] text-xl font-bold text-slate-900 dark:text-white">
                  Record Crop Harvest
                </h3>
                <p className="text-xs text-slate-500 dark:text-gray-400">
                  Conclude {plot.plot_name}'s {plot.crop} season
                </p>
              </div>
            </div>

            <form onSubmit={handleRecordHarvest} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                  Harvest Date *
                </label>
                <input
                  type="date"
                  required
                  value={harvestForm.harvest_date}
                  onChange={(e) => setHarvestForm({ ...harvestForm, harvest_date: e.target.value })}
                  className="input-field text-sm bg-white dark:bg-[#111916] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                  Harvested Yield (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 45 Bags, 12 Quintals, 3.2 Tons"
                  value={harvestForm.harvest_yield}
                  onChange={(e) => setHarvestForm({ ...harvestForm, harvest_yield: e.target.value })}
                  className="input-field text-sm bg-white dark:bg-[#111916] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                  Harvest Notes (Optional)
                </label>
                <textarea
                  rows={3}
                  placeholder="e.g. Excellent crop quality, minimal blight loss after Mancozeb treatment."
                  value={harvestForm.harvest_notes}
                  onChange={(e) => setHarvestForm({ ...harvestForm, harvest_notes: e.target.value })}
                  className="input-field text-sm resize-none bg-white dark:bg-[#111916] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsHarvestModalOpen(false)}
                  className="btn-secondary py-2.5 px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={harvesting}
                  className="btn-primary py-2.5 px-5 text-xs font-bold flex items-center gap-2 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-white"
                >
                  {harvesting ? "Recording..." : "🌾 Complete & Record Harvest"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

