import { useState, useEffect, useMemo } from "react";
import { useAuth } from "../context/AuthContext";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import {
  Clock,
  Trash2,
  Leaf,
  AlertTriangle,
  CheckCircle,
  CheckCircle2,
  Beaker,
  Loader2,
  MapPin,
  ScanLine,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Package,
  CheckSquare,
  Square,
} from "lucide-react";
import toast from "react-hot-toast";

const API = import.meta.env.VITE_API_URL || "";

function parseScanAdvisory(advisory) {
  if (!advisory) return {};
  if (typeof advisory === "object") return advisory;
  if (typeof advisory === "string") {
    try {
      return JSON.parse(advisory);
    } catch {
      return { text: advisory };
    }
  }
  return {};
}

function normalizeScan(s, userPlots = []) {
  const adv = parseScanAdvisory(s.advisory || s.advisory_data);
  let plotId = s.plot_id || adv?.plot_id || null;
  let plotName = s.plot_name || adv?.plot_name || null;

  const isOther =
    adv?.scan_mode === "other" ||
    s.scan_mode === "other" ||
    plotName === "Other" ||
    plotName === "General" ||
    (!plotId && !plotName);

  if (isOther) {
    return {
      ...s,
      plot_id: null,
      plot_name: "Other",
      scan_mode: "other",
      severity: s.severity || adv?.severity || "moderate",
    };
  }

  // If plotId is present, try to find plot name from userPlots if missing
  if (plotId && !plotName && userPlots?.length > 0) {
    const matchedPlot = userPlots.find((p) => p.id === plotId || String(p.id) === String(plotId));
    if (matchedPlot) {
      plotName = matchedPlot.plot_name;
    }
  }

  return {
    ...s,
    plot_id: plotId,
    plot_name: plotName,
    scan_mode: "plot",
    severity: s.severity || adv?.severity || "moderate",
  };
}

export default function History() {
  const { user } = useAuth();
  const [scans, setScans] = useState([]);
  const [plots, setPlots] = useState([]);
  const [selectedPlotFilter, setSelectedPlotFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isDeleting, setIsDeleting] = useState(false);
  const [deductingScanId, setDeductingScanId] = useState(null);
  const [deductedScans, setDeductedScans] = useState({});

  useEffect(() => {
    fetchHistory();
    fetchPlots();
  }, [user]);

  const fetchPlots = async () => {
    if (!user?.id) return;
    try {
      // 1. Check local storage
      const local = localStorage.getItem(`agrointel_plots_${user.id}`);
      if (local) {
        try {
          setPlots(JSON.parse(local));
        } catch { }
      }

      // 2. Fetch from Supabase
      const { data, error } = await supabase
        .from("farm_plots")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: true });

      if (!error && data && data.length > 0) {
        setPlots(data);
        localStorage.setItem(`agrointel_plots_${user.id}`, JSON.stringify(data));
      } else {
        // 3. Fallback to API
        try {
          const res = await fetch(`${API}/api/plots`, {
            headers: { "X-User-Id": user.id },
          });
          if (res.ok) {
            const d = await res.json();
            if (d.plots && d.plots.length > 0) {
              setPlots(d.plots);
              localStorage.setItem(`agrointel_plots_${user.id}`, JSON.stringify(d.plots));
            }
          }
        } catch { }
      }
    } catch (e) {
      console.warn("Could not load plots in History:", e);
    }
  };

  const getDeductibleInfo = (pres) => {
    if (!pres || !pres.has_in_stock_remedy) return null;
    if (pres.deductible_item && pres.deductible_item.item_name) {
      return pres.deductible_item;
    }
    const matched = pres.matched_items?.[0] || "Stored Medicine";
    const instr = pres.in_stock_instructions || "";
    const match = instr.match(/(\d+(?:\.\d+)?)\s*(g|kg|ml|l|liters|gm)\b/i);
    return {
      item_name: matched,
      dosage_amount: match ? parseFloat(match[1]) : 150,
      dosage_unit: match ? match[2].toLowerCase() : "g",
    };
  };

  const handleDeductFromShed = async (scan, pres) => {
    const deductible = getDeductibleInfo(pres);
    if (!deductible || !user?.id) return;
    setDeductingScanId(scan.id);
    try {
      const res = await fetch(`${API}/api/inventory/deduct`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-User-Id": user.id,
        },
        body: JSON.stringify({
          item_name: deductible.item_name,
          amount: deductible.dosage_amount,
          unit: deductible.dosage_unit || "g",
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
            unit: deductible.dosage_unit || "g",
            itemName: deductible.item_name,
            treatment: data.treatment_applied,
          },
        }));
        // Update local scan state
        setScans((prev) =>
          prev.map((s) =>
            s.id === scan.id
              ? { ...s, treatment_applied: data.treatment_applied, deducted_at: new Date().toISOString() }
              : s
          )
        );
        toast.success(`Deducted ${deductible.dosage_amount}${deductible.dosage_unit || "g"} from Shed! Remaining: ${data.remaining_quantity}${data.item?.unit || "g"}`);
      } else {
        const err = await res.json();
        toast.error(err.detail || "Failed to deduct from inventory");
      }
    } catch (e) {
      console.error("Deduction error:", e);
      toast.error("Network error while connecting to inventory.");
    } finally {
      setDeductingScanId(null);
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
            className={`p-3.5 rounded-xl border transition-all ${
              isMatched
                ? "bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-600 shadow-sm"
                : "bg-slate-50 dark:bg-[#111916] border-slate-200 dark:border-[#22332a]"
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span
                className={`text-xs font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                  isMatched
                    ? "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                    : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700"
                }`}
              >
                Option {idx + 1}
              </span>
              {isMatched ? (
                <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-400 flex items-center gap-1 bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  🟢 IN YOUR SHED (Recommended)
                </span>
              ) : (
                <span className="text-[11px] font-medium text-slate-500 dark:text-gray-400">
                  Alternative Choice (Backup)
                </span>
              )}
            </div>
            <p className="text-xs font-medium text-gray-800 dark:text-gray-200 leading-relaxed">
              {cleanText}
            </p>
          </div>
          {idx < list.length - 1 && (
            <div className="flex items-center justify-center my-1.5">
              <span className="text-[10px] font-extrabold text-slate-500 dark:text-emerald-400/80 uppercase tracking-widest bg-slate-100 dark:bg-[#16221c] px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-[#2a3c33]">
                — OR —
              </span>
            </div>
          )}
        </div>
      );
    });
  };

  const fetchHistory = async () => {
    if (!user?.id) {
      setScans([]);
      setLoading(false);
      return;
    }

    try {
      // 1. Try FastAPI backend strictly with user's ID and Bearer token
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const headers = { "X-User-Id": user.id };
        if (sessionData?.session?.access_token) {
          headers["Authorization"] = `Bearer ${sessionData.session.access_token}`;
        }

        const res = await fetch(`${API}/api/history`, { headers });
        if (res.ok) {
          const data = await res.json();
          // Strictly isolate to this user's scans (even if empty [] for new accounts)
          setScans(data.scans || []);
          setLoading(false);
          return;
        }
      } catch (backendErr) {
        console.warn("Backend /api/history fetch failed, falling back to direct Supabase:", backendErr);
      }

      // 2. Direct Supabase query ONLY if backend is unavailable, STRICTLY isolated to this user
      const { data: dbScans, error } = await supabase
        .from("detections")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

      if (!error && dbScans) {
        const formatted = dbScans.map((s) => {
          const adv = parseScanAdvisory(s.advisory);
          return {
            id: s.id,
            image_url: s.image_url,
            disease: s.disease_name,
            disease_name: s.disease_name,
            confidence: s.confidence,
            severity: adv?.severity || (typeof s.advisory === "object" ? s.advisory?.severity : "moderate") || "moderate",
            is_healthy: (s.disease_name || "").toLowerCase().includes("healthy"),
            advisory: adv?.text || (typeof s.advisory === "string" ? s.advisory : JSON.stringify(s.advisory)),
            predictions: s.top_predictions,
            location: s.location,
            plot_id: s.plot_id || adv?.plot_id || null,
            plot_name: s.plot_name || adv?.plot_name || null,
            treatment_applied: s.treatment_applied || adv?.treatment_applied || null,
            deducted_at: s.deducted_at || adv?.deducted_at || null,
            scanned_at: s.created_at,
            created_at: s.created_at,
          };
        });
        setScans(formatted);
      } else {
        setScans([]);
      }
    } catch (e) {
      console.error("fetchHistory error:", e);
      setScans([]);
    } finally {
      setLoading(false);
    }
  };


  const handleDelete = async (scanId) => {
    if (!confirm("Are you sure you want to permanently delete this scan record from the database and storage?")) return;
    try {
      let deletedFromDb = false;

      // Locate scan object in current state to obtain image_url
      const targetScan = scans.find((s) => s.id === scanId);
      const imageUrl = targetScan?.image_url;

      // 1. Direct Supabase deletion (uses the browser's active Supabase session with RLS auth.uid())
      try {
        const { data: sbData, error: sbError } = await supabase
          .from("detections")
          .delete()
          .eq("id", scanId)
          .select();

        if (!sbError && sbData && sbData.length > 0) {
          deletedFromDb = true;
          console.log("[Supabase] Deleted detection successfully:", sbData);
        } else if (sbError) {
          console.warn("[Supabase Direct Delete Error]:", sbError);
        }
      } catch (sbEx) {
        console.warn("[Supabase Delete Exception]:", sbEx);
      }

      // 2. Direct Supabase Storage deletion
      if (imageUrl) {
        try {
          for (const b of ["plant-images", "plant-image"]) {
            const marker = `/${b}/`;
            if (imageUrl.includes(marker)) {
              const storagePath = imageUrl.split(marker)[1].split("?")[0];
              const { data: remData, error: remError } = await supabase.storage.from(b).remove([storagePath]);
              if (!remError) {
                console.log(`[Supabase Storage] Deleted image ${storagePath} from ${b}:`, remData);
              } else {
                console.warn("[Supabase Storage Delete Error]:", remError);
              }
              break;
            }
          }
        } catch (stErr) {
          console.warn("[Storage direct delete warning]:", stErr);
        }
      }

      // 3. Also invoke backend API with Bearer token, User ID & image_url for synced backend cleanup
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const headers = { "X-User-Id": user?.id || "" };
        if (sessionData?.session?.access_token) {
          headers["Authorization"] = `Bearer ${sessionData.session.access_token}`;
        }

        const deleteUrl = `${API}/api/history/${scanId}${imageUrl ? `?image_url=${encodeURIComponent(imageUrl)}` : ""}`;
        const res = await fetch(deleteUrl, {
          method: "DELETE",
          headers,
        });
        if (res.ok) {
          const resJson = await res.json().catch(() => ({}));
          if (resJson.deleted) {
            deletedFromDb = true;
          }
        }
      } catch (backendEx) {
        console.warn("[Backend Delete Sync Exception]:", backendEx);
      }

      // 4. Update UI state
      setScans((prev) => prev.filter((s) => s.id !== scanId));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(scanId);
        return next;
      });
      toast.success("Scan permanently deleted from database and storage");
    } catch (e) {
      console.error("Delete failed:", e);
      toast.error("Failed to delete scan from database");
    }
  };

  const toggleSelect = (id, e) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const normalizedScans = useMemo(() => {
    return (scans || []).map((s) => normalizeScan(s, plots));
  }, [scans, plots]);

  const scanMatchesPlot = (scan, plot) => {
    if (!scan || !plot) return false;
    if (scan.plot_name === "Other" || scan.plot_name === "General" || scan.scan_mode === "other") return false;
    if (scan.plot_id && (scan.plot_id === plot.id || String(scan.plot_id) === String(plot.id))) return true;
    if (scan.plot_name && plot.name && scan.plot_name.trim().toLowerCase() === plot.name.trim().toLowerCase()) return true;
    if (scan.plot_id && scan.plot_id === plot.name) return true;
    return false;
  };

  const allUniquePlots = useMemo(() => {
    const map = new Map();
    (plots || []).forEach((p) => {
      if (p.id) map.set(p.id, { id: p.id, name: p.plot_name || `Plot ${p.id.slice(0, 4)}`, crop: p.crop });
    });
    (normalizedScans || []).forEach((s) => {
      if (s.plot_id && !map.has(s.plot_id)) {
        map.set(s.plot_id, { id: s.plot_id, name: s.plot_name || "Plot", crop: "" });
      } else if (!s.plot_id && s.plot_name && s.plot_name.toLowerCase() !== "other" && s.plot_name.toLowerCase() !== "general" && !map.has(s.plot_name)) {
        map.set(s.plot_name, { id: s.plot_name, name: s.plot_name, crop: "" });
      }
    });
    return Array.from(map.values());
  }, [plots, normalizedScans]);

  const filteredScans = useMemo(() => {
    return normalizedScans.filter((s) => {
      if (selectedPlotFilter === "all") return true;
      if (selectedPlotFilter === "other") {
        const isPlotAssigned = s.plot_id || (s.plot_name && s.plot_name.toLowerCase() !== "other" && s.plot_name.toLowerCase() !== "general");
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

  const handleBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    if (!confirm(`Are you sure you want to permanently delete ${count} selected scan record${count > 1 ? "s" : ""} from database and storage?`)) return;

    setIsDeleting(true);
    try {
      const idsArray = Array.from(selectedIds);
      const targets = scans.filter((s) => selectedIds.has(s.id));
      const imageUrls = targets.map((s) => s.image_url).filter(Boolean);

      // 1. Direct Supabase DB deletion
      try {
        await supabase.from("detections").delete().in("id", idsArray);
      } catch (sbErr) {
        console.warn("[Supabase Direct Batch Delete Warning]:", sbErr);
      }

      // 2. Direct Supabase Storage deletion
      for (const url of imageUrls) {
        try {
          for (const b of ["plant-images", "plant-image"]) {
            const marker = `/${b}/`;
            if (url.includes(marker)) {
              const storagePath = url.split(marker)[1].split("?")[0];
              await supabase.storage.from(b).remove([storagePath]);
              break;
            }
          }
        } catch (stErr) {
          console.warn("[Storage direct batch delete warning]:", stErr);
        }
      }

      // 3. Backend API batch delete call for synchronized cleanup
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const headers = {
          "Content-Type": "application/json",
          "X-User-Id": user?.id || "",
        };
        if (sessionData?.session?.access_token) {
          headers["Authorization"] = `Bearer ${sessionData.session.access_token}`;
        }

        await fetch(`${API}/api/history/batch-delete`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            scan_ids: idsArray,
            image_urls: imageUrls,
          }),
        });
      } catch (backendErr) {
        console.warn("[Backend Batch Delete Sync Warning]:", backendErr);
      }

      // 4. Update UI state
      setScans((prev) => prev.filter((s) => !selectedIds.has(s.id)));
      setSelectedIds(new Set());
      toast.success(`Successfully deleted ${count} scan${count > 1 ? "s" : ""} from database and storage!`);
    } catch (e) {
      console.error("Batch delete failed:", e);
      toast.error("Failed to delete selected scans");
    } finally {
      setIsDeleting(false);
    }
  };

  const formatDate = (iso) => {
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#f4f7f5] dark:bg-[#0a0f0d] px-4 pt-6 pb-8">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="font-[Outfit] text-3xl font-bold text-gray-900 dark:text-white mb-1">
              📋 Scan History
            </h1>
            <p className="text-gray-500 dark:text-gray-400 text-sm">
              {`${filteredScans.length} ${selectedPlotFilter !== "all" ? `of ${scans.length} ` : ""}scan${scans.length !== 1 ? "s" : ""} recorded`}
            </p>
          </div>
          <Link to="/scan" className="btn-primary py-2 px-5 text-sm">
            <ScanLine className="w-4 h-4" /> New Scan
          </Link>
        </div>

        {/* Plot Filter Pills Row */}
        {scans.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-4 scrollbar-none">
            {/* All Filter */}
            <button
              type="button"
              onClick={() => setSelectedPlotFilter("all")}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex-shrink-0 cursor-pointer ${
                selectedPlotFilter === "all"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-white dark:bg-[#111916] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-emerald-400"
              }`}
            >
              <span>All</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                  selectedPlotFilter === "all"
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-gray-400"
                }`}
              >
                {scans.length}
              </span>
            </button>

            {/* Individual Plots */}
            {allUniquePlots.map((plot) => {
              const count = normalizedScans.filter((s) => scanMatchesPlot(s, plot)).length;
              const isSelected =
                selectedPlotFilter === plot.id ||
                String(selectedPlotFilter) === String(plot.id) ||
                (typeof selectedPlotFilter === "string" && selectedPlotFilter.toLowerCase() === plot.name.toLowerCase());

              return (
                <button
                  key={plot.id}
                  type="button"
                  onClick={() => setSelectedPlotFilter(plot.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex-shrink-0 cursor-pointer ${
                    isSelected
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "bg-white dark:bg-[#111916] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-emerald-400"
                  }`}
                >
                  <MapPin className={`w-3.5 h-3.5 ${isSelected ? "text-white" : "text-emerald-600 dark:text-emerald-400"}`} />
                  <span>{plot.name}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                      isSelected
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-gray-400"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}

            {/* Other / Unassigned Filter */}
            {(() => {
              const otherCount = normalizedScans.filter(
                (s) => !s.plot_id && (!s.plot_name || s.plot_name.toLowerCase() === "other" || s.plot_name.toLowerCase() === "general")
              ).length;
              const isSelected = selectedPlotFilter === "other";

              return (
                <button
                  type="button"
                  onClick={() => setSelectedPlotFilter("other")}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex-shrink-0 cursor-pointer ${
                    isSelected
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "bg-white dark:bg-[#111916] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-emerald-400"
                  }`}
                >
                  <span>Other</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                      isSelected
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-gray-400"
                    }`}
                  >
                    {otherCount}
                  </span>
                </button>
              );
            })()}
          </div>
        )}

        {/* Selection & Batch Action Toolbar */}
        {filteredScans.length > 0 && !loading && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 glass-card rounded-2xl border border-gray-200 dark:border-[#2a3a34] mb-4 transition-all">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white font-semibold transition-all"
              >
                {filteredScans.length > 0 && filteredScans.every((s) => selectedIds.has(s.id)) ? (
                  <CheckSquare className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Square className="w-5 h-5 text-gray-400" />
                )}
                <span>{filteredScans.length > 0 && filteredScans.every((s) => selectedIds.has(s.id)) ? "Deselect All" : "Select All"}</span>
              </button>
              <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                {`(${selectedIds.size} of ${filteredScans.length} selected)`}
              </span>
            </div>

            {selectedIds.size > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleBatchDelete}
                  disabled={isDeleting}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-100 text-xs font-bold transition-all disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeleting ? "Deleting..." : `Delete Selected (${selectedIds.size})`}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="text-center py-20">
            <div className="loading-dots"><span></span><span></span><span></span></div>
          </div>
        ) : scans.length === 0 ? (
          <div className="text-center py-20 glass-card">
            <Leaf className="w-16 h-16 text-gray-600 mx-auto mb-4" />
            <h3 className="font-[Outfit] text-xl font-semibold text-white mb-2">No Scans Yet</h3>
            <p className="text-gray-400 mb-6">Start scanning plants to build your farm health history</p>
            <Link to="/scan" className="btn-primary py-2.5 px-6">
              Scan Your First Plant <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : filteredScans.length === 0 ? (
          <div className="text-center py-16 glass-card rounded-2xl border border-gray-200 dark:border-[#2a3a34]">
            <Leaf className="w-12 h-12 text-gray-400 mx-auto mb-3 opacity-60" />
            <h3 className="font-[Outfit] text-lg font-semibold text-gray-900 dark:text-white mb-1">
              No scans found for this filter
            </h3>
            <p className="text-gray-500 dark:text-gray-400 text-xs mb-4">
              Try switching back to "All" to view your complete farm health records.
            </p>
            <button
              type="button"
              onClick={() => setSelectedPlotFilter("all")}
              className="btn-secondary py-1.5 px-4 text-xs font-bold"
            >
              Show All Scans
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredScans.map((scan, i) => (
              <div
                key={scan.id || i}
                className={`glass-card overflow-hidden animate-slide-up transition-all ${
                  selectedIds.has(scan.id)
                    ? "border-emerald-500/60 bg-emerald-950/20 shadow-lg shadow-emerald-500/10"
                    : "border-gray-200 dark:border-[#2a3a34]"
                }`}
                style={{ animationDelay: `${i * 0.05}s` }}
              >
                <div
                  className="flex items-center gap-3 md:gap-4 p-4 md:p-5 cursor-pointer"
                  onClick={() => setExpandedId(expandedId === scan.id ? null : scan.id)}
                >
                  {/* Select Checkbox */}
                  <button
                    type="button"
                    onClick={(e) => toggleSelect(scan.id, e)}
                    className="p-1 text-gray-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors flex-shrink-0"
                    title={selectedIds.has(scan.id) ? "Deselect" : "Select"}
                  >
                    {selectedIds.has(scan.id) ? (
                      <CheckSquare className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Square className="w-5 h-5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300" />
                    )}
                  </button>

                  {scan.image_url ? (
                    <img src={scan.image_url} alt="" className="w-14 h-14 rounded-xl object-cover border border-gray-200 dark:border-[#2a3a34]" />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-gray-100 dark:bg-[#1a2420] flex items-center justify-center">
                      <Leaf className="w-7 h-7 text-emerald-600/30 dark:text-green-500/30" />
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      {scan.is_healthy ? (
                        <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-green-400 flex-shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-yellow-400 flex-shrink-0" />
                      )}
                      <h3 className="font-semibold text-gray-900 dark:text-white truncate">
                        {scan.disease?.replaceAll("_", " ")}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs text-gray-500 flex-wrap">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" /> {formatDate(scan.scanned_at)}
                      </span>
                      {(scan.plot_id || (scan.plot_name && scan.plot_name !== "Other" && scan.plot_name !== "General")) ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.2 rounded-md border border-emerald-200/50 dark:border-emerald-800/40">
                          <MapPin className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          {scan.plot_name || "Plot"}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400 dark:text-gray-500">
                          Other / General
                        </span>
                      )}
                      {scan.location && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> {scan.location}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="text-sm text-emerald-700 dark:text-green-400 font-bold">{scan.confidence}%</span>
                    <span className={`px-3 py-1 rounded-full text-xs font-semibold severity-${scan.severity || "none"}`}>
                      {scan.is_healthy ? "Healthy" : scan.severity}
                    </span>
                    {expandedId === scan.id ? (
                      <ChevronUp className="w-4 h-4 text-gray-500" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-gray-500" />
                    )}
                  </div>
                </div>

                {/* Expanded Detail */}
                {expandedId === scan.id && (
                  <div className="px-5 pb-5 pt-0 border-t border-gray-200 dark:border-[#2a3a34] animate-fade-in">
                    {scan.advisory && (() => {
                      let parsed = null;
                      if (typeof scan.advisory === "object") parsed = scan.advisory;
                      else if (typeof scan.advisory === "string") {
                        try {
                          const cleaned = scan.advisory.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
                          parsed = JSON.parse(cleaned);
                        } catch {}
                      }

                      const pres = parsed?.personalized_prescription;
                      const deductible = getDeductibleInfo(pres);
                      const isDeducted = Boolean(scan.treatment_applied || deductedScans[scan.id]);
                      const isDeductingThis = deductingScanId === scan.id;

                      return (
                        <div className="mt-4 space-y-3">
                          {/* Treatment Applied Banner (if already recorded) */}
                          {scan.treatment_applied && (
                            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-between text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                              <span className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                <span>{scan.treatment_applied}</span>
                              </span>
                              {scan.deducted_at && (
                                <span className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80 font-normal">
                                  {new Date(scan.deducted_at).toLocaleDateString("en-IN", { month: "short", day: "numeric" })}
                                </span>
                              )}
                            </div>
                          )}

                          {pres && (
                            <div className={`p-4 rounded-xl border ${
                              pres.has_in_stock_remedy
                                ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-500/30"
                                : "bg-amber-50 dark:bg-amber-500/10 border-amber-300 dark:border-amber-500/30"
                            }`}>
                              <div className="flex items-center justify-between mb-2 font-extrabold text-xs uppercase tracking-wider">
                                <span className={
                                  pres.has_in_stock_remedy
                                    ? "text-emerald-950 dark:text-emerald-300 flex items-center gap-1.5"
                                    : "text-amber-950 dark:text-amber-300 flex items-center gap-1.5"
                                }>
                                  {pres.has_in_stock_remedy ? "🟢 Farm Shed In-Stock Prescription • Money Saved" : "🛒 Market Purchase Recommendation"}
                                </span>
                                {pres.matched_items?.length > 0 && (
                                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30">
                                    {pres.matched_items.join(", ")}
                                  </span>
                                )}
                              </div>
                              <p className="text-sm leading-relaxed text-[#0f241a] dark:text-gray-200 whitespace-pre-wrap font-medium">
                                {pres.has_in_stock_remedy ? pres.in_stock_instructions : pres.market_recommendation}
                              </p>

                              {/* One-Click Deduct Button */}
                              {pres.has_in_stock_remedy && deductible && (
                                <div className="mt-3 pt-3 border-t border-emerald-200 dark:border-emerald-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                  <p className="text-[11px] text-emerald-800/80 dark:text-emerald-400/80">
                                    {isDeducted
                                      ? "Dose already recorded and deducted from your shed inventory."
                                      : `Auto-subtract ${deductible.dosage_amount}${deductible.dosage_unit} from your stored ${deductible.item_name}.`}
                                  </p>
                                  <button
                                    type="button"
                                    disabled={isDeducted || isDeductingThis}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeductFromShed(scan, pres);
                                    }}
                                    className={`px-3.5 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-xs flex-shrink-0 ${
                                      isDeducted
                                        ? "bg-emerald-600/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40 cursor-default"
                                        : "bg-[#15803d] hover:bg-[#166534] text-white shadow-emerald-900/20 cursor-pointer active:scale-95"
                                    }`}
                                  >
                                    {isDeductingThis ? (
                                      <>
                                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                                        <span>Updating Shed...</span>
                                      </>
                                    ) : isDeducted ? (
                                      <>
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                        <span>✔️ {deductible.dosage_amount}{deductible.dosage_unit} Deducted</span>
                                      </>
                                    ) : (
                                      <>
                                        <Beaker className="w-3.5 h-3.5 text-white" />
                                        <span>🧪 Deduct {deductible.dosage_amount}{deductible.dosage_unit} {deductible.item_name} from Shed</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0a0f0d]/60 border border-slate-200 dark:border-[#2a3a34]/60">
                            <h4 className="text-sm font-bold text-emerald-800 dark:text-green-400 mb-2">Advisory Details</h4>
                            {parsed && parsed.cause ? (
                              <div className="space-y-3 text-sm text-gray-700 dark:text-gray-300">
                                <p><strong className="text-gray-900 dark:text-gray-200 font-semibold">Cause:</strong> {parsed.cause}</p>
                                {parsed.chemical_treatment && (
                                  <div>
                                    <strong className="text-gray-900 dark:text-gray-200 font-semibold block mb-2">Chemical Treatment:</strong>
                                    
                                    {/* Safety Advisory Banner */}
                                    <div className="mb-3 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-start gap-2">
                                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                                      <p className="text-xs text-amber-900 dark:text-amber-300 font-medium">
                                        <strong>Safety Advisory:</strong> Choose <u>ANY ONE</u> of the following options. <strong>Do NOT mix multiple chemicals together</strong> in one tank.
                                      </p>
                                    </div>

                                    <div className="space-y-2">
                                      {renderChemicalOptions(parsed.chemical_treatment, pres?.matched_items)}
                                    </div>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                                {typeof scan.advisory === "string" ? scan.advisory : JSON.stringify(scan.advisory, null, 2)}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })()}


                    {scan.predictions && (
                      <div className="mt-4">
                        <h4 className="text-sm font-bold text-gray-700 dark:text-gray-400 mb-2">All Predictions</h4>
                        <div className="space-y-2">
                          {scan.predictions.map((p, j) => (
                            <div key={j} className="flex justify-between text-sm">
                              <span className="text-gray-800 dark:text-gray-300 font-medium">{p.label?.replaceAll("_", " ")}</span>
                              <span className="text-emerald-700 dark:text-green-400 font-bold">{p.confidence}%</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="mt-4 flex justify-end">
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDelete(scan.id); }}
                        className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 px-3 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 font-semibold transition-all border border-red-200 dark:border-transparent"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
