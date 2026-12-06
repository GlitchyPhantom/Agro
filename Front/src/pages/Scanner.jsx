import { useState, useCallback, useEffect } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { useDropzone } from "react-dropzone";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import LanguageSelector from "../components/LanguageSelector";
import {
  Upload,
  Camera,
  Leaf,
  AlertTriangle,
  CheckCircle,
  Loader2,
  Sparkles,
  Shield,
  Beaker,
  Sprout,
  Volume2,
  BarChart3,
  MapPin,
  Package,
  ShoppingCart,
  ShieldCheck,
  CheckCircle2,
  Globe,
  ArrowLeft,
} from "lucide-react";
import toast from "react-hot-toast";

const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

export default function Scanner() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [lang, setLang] = useState("en");
  const [translatedAdvisory, setTranslatedAdvisory] = useState(null);
  const [isDeducting, setIsDeducting] = useState(false);
  const [deductedStatus, setDeductedStatus] = useState(null);

  // Scan Mode: 'plot' (attached to specific plot) vs 'other' (general / quick leaf scan)
  const initialMode = searchParams.get("mode") || (searchParams.get("plotId") ? "plot" : "plot");
  const [scanMode, setScanMode] = useState(initialMode);

  // Farm Plots state
  const [plots, setPlots] = useState([]);
  const [selectedPlotId, setSelectedPlotId] = useState(searchParams.get("plotId") || "");

  useEffect(() => {
    async function loadPlots() {
      if (!user?.id) return;
      try {
        const { data, error } = await supabase
          .from("farm_plots")
          .select("*")
          .eq("user_id", user.id);
        if (!error && data && data.length > 0) {
          setPlots(data);
          const fromParam = searchParams.get("plotId");
          if (fromParam) {
            setSelectedPlotId(fromParam);
          } else if (!selectedPlotId) {
            setSelectedPlotId(data[0].id);
          }
        } else {
          // Fallback to local storage
          const local = localStorage.getItem(`agrointel_plots_${user.id}`);
          if (local) {
            const parsed = JSON.parse(local);
            setPlots(parsed);
            const fromParam = searchParams.get("plotId");
            if (fromParam) setSelectedPlotId(fromParam);
            else if (!selectedPlotId && parsed.length > 0) setSelectedPlotId(parsed[0].id);
          }
        }
      } catch (err) {
        console.warn("Could not load plots in scanner:", err);
      }
    }
    loadPlots();
  }, [user?.id, searchParams]);


  const onDrop = useCallback((accepted) => {
    if (accepted.length > 0) {
      const f = accepted[0];
      setFile(f);
      setPreview(URL.createObjectURL(f));
      setResult(null);
      setTranslatedAdvisory(null);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "image/*": [".jpg", ".jpeg", ".png", ".webp"] },
    maxFiles: 1,
    maxSize: 10 * 1024 * 1024,
  });

  const handleScan = async () => {
    if (!file) return;

    setLoading(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const headers = {};
      if (user?.id) headers["X-User-Id"] = user.id;
      formData.append("scan_mode", scanMode);
      headers["X-Scan-Mode"] = scanMode;
      if (scanMode === "plot" && selectedPlotId) {
        formData.append("plot_id", selectedPlotId);
        headers["X-Plot-Id"] = selectedPlotId;
        const currentPlot = plots.find((p) => p.id === selectedPlotId);
        if (currentPlot?.plot_name) {
          formData.append("plot_name", currentPlot.plot_name);
          headers["X-Plot-Name"] = encodeURIComponent(currentPlot.plot_name);
        }
        if (currentPlot?.crop) {
          formData.append("plot_crop", currentPlot.crop);
          headers["X-Plot-Crop"] = encodeURIComponent(currentPlot.crop);
        }
      } else {
        formData.append("plot_name", "Other");
        headers["X-Plot-Name"] = encodeURIComponent("Other");
      }

      // Try API URL first, fallback to relative path
      let res;
      try {
        res = await fetch(`${API}/api/predict`, {
          method: "POST",
          headers,
          body: formData,
        });
      } catch (err) {
        console.warn("Direct API fetch failed, trying proxy /api/predict...", err);
        res = await fetch("/api/predict", {
          method: "POST",
          headers,
          body: formData,
        });
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || "Prediction failed");
      }

      const data = await res.json();
      setResult(data);
      toast.success("Scan complete!");

      // Step 3: Zero-Question Re-Scan Cure Logic
      const rescanScanId = searchParams.get("rescanScanId");
      const targetDisease = searchParams.get("targetDisease");
      if (rescanScanId && user?.id) {
        const isHealthy = data.is_healthy || (data.primary_disease || "").toLowerCase().includes("healthy");
        if (isHealthy) {
          const curedAt = new Date().toISOString();

          // Persist in localStorage
          try {
            const localKey = `agrointel_scan_status_${user.id}`;
            const cache = JSON.parse(localStorage.getItem(localKey) || "{}");
            cache[rescanScanId] = {
              ...cache[rescanScanId],
              status: "cured",
              cured_at: curedAt,
              updated_at: curedAt,
            };
            localStorage.setItem(localKey, JSON.stringify(cache));
          } catch {}

          try {
            await fetch(`${API}/api/history/${rescanScanId}/status`, {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                "X-User-Id": user.id,
              },
              body: JSON.stringify({ status: "cured", cured_at: curedAt }),
            });
          } catch {}

          try {
            const { data: row } = await supabase
              .from("detections")
              .select("advisory")
              .eq("id", rescanScanId)
              .single();

            let adv = {};
            if (row?.advisory) {
              adv = typeof row.advisory === "object" ? { ...row.advisory } : JSON.parse(row.advisory || "{}");
            }
            adv.status = "cured";
            adv.cured_at = curedAt;

            await supabase
              .from("detections")
              .update({ advisory: adv })
              .eq("id", rescanScanId);
          } catch {}

          toast.success(
            `🎉 Excellent news! ${targetDisease ? decodeURIComponent(targetDisease) : "Disease"} is confirmed CURED and marked in your plot timeline!`,
            { duration: 6000 }
          );
        } else {
          toast(
            `⚠️ Leaf still shows symptoms (${data.primary_disease}). Kept in observation on plot timeline.`,
            { icon: "🔬", duration: 6000 }
          );
        }
      }
    } catch (e) {
      console.error("Scan error:", e);
      toast.error(e.message || "Failed to analyze image. Please ensure backend is running.");
    } finally {
      setLoading(false);
    }
  };

  const handleTranslate = async (text) => {
    if (lang === "en" || !text) return;
    try {
      const res = await fetch(`${API}/api/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, source_lang: "en", target_lang: lang }),
      });
      if (res.ok) {
        const data = await res.json();
        setTranslatedAdvisory(data.translated_text);
      }
    } catch (e) {
      console.error("Translation error:", e);
    }
  };

  const handleSpeak = async (text) => {
    try {
      const res = await fetch(`${API}/api/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: translatedAdvisory || text, language: lang }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.audio) {
          const audio = new Audio(`data:audio/wav;base64,${data.audio}`);
          audio.play();
        }
      }
    } catch (e) {
      console.error("TTS error:", e);
    }
  };

  const handleLangChange = (newLang) => {
    setLang(newLang);
    if (result?.advisory && newLang !== "en") {
      handleTranslate(result.advisory);
    } else {
      setTranslatedAdvisory(null);
    }
  };

  const parseAdvisory = (text) => {
    if (!text) return null;
    try {
      // Try parsing as JSON first
      const cleaned = text.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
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
    const matched = pres.matched_items?.[0] || "Stored Medicine";
    const instr = pres.in_stock_instructions || "";
    const match = instr.match(/(\d+(?:\.\d+)?)\s*(g|kg|ml|l|liters|gm)\b/i);
    return {
      item_name: matched,
      dosage_amount: match ? parseFloat(match[1]) : 150,
      dosage_unit: match ? match[2].toLowerCase() : "g",
    };
  };

  const handleDeductFromShed = async (deductible) => {
    if (!deductible || !user?.id) {
      if (!user?.id) toast.error("Please log in to manage your shed inventory.");
      return;
    }
    setIsDeducting(true);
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
          unit: deductible.dosage_unit || "g",
          itemName: deductible.item_name,
          remaining: data.remaining_quantity,
        });
        toast.success(`Deducted ${deductible.dosage_amount}${deductible.dosage_unit || "g"} from Shed! Remaining: ${data.remaining_quantity}${data.item?.unit || "g"}`);
      } else {
        const err = await res.json();
        toast.error(err.detail || "Failed to deduct from inventory");
      }
    } catch (e) {
      console.error("Deduction error:", e);
      toast.error("Network error while connecting to inventory.");
    } finally {
      setIsDeducting(false);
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
            className={`p-4 rounded-xl border transition-all ${isMatched
              ? "bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-600 shadow-sm"
              : "bg-slate-50 dark:bg-[#111916] border-slate-200 dark:border-[#22332a]"
              }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span
                className={`text-xs font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${isMatched
                  ? "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                  : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700"
                  }`}
              >
                Option {idx + 1}
              </span>
              {isMatched ? (
                <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-400 flex items-center gap-1 bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  🟢 IN YOUR SHED (Recommended — Saves Money)
                </span>
              ) : (
                <span className="text-[11px] font-medium text-slate-500 dark:text-gray-400">
                  Alternative Choice (Backup)
                </span>
              )}
            </div>
            <p className="text-sm font-medium text-gray-800 dark:text-gray-200 leading-relaxed">
              {cleanText}
            </p>
          </div>
          {idx < list.length - 1 && (
            <div className="flex items-center justify-center my-2">
              <span className="text-[11px] font-extrabold text-slate-600 dark:text-emerald-400/80 uppercase tracking-widest bg-slate-100 dark:bg-[#16221c] px-3 py-1 rounded-full border border-slate-200 dark:border-[#2a3c33] shadow-xs">
                — OR —
              </span>
            </div>
          )}
        </div>
      );
    });
  };

  const resetScan = () => {
    setFile(null);
    setPreview(null);
    setResult(null);
    setTranslatedAdvisory(null);
    setDeductedStatus(null);
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#0a0f0d] px-4 pt-6 pb-8">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="font-[Outfit] text-3xl font-bold text-white mb-1">
              🔬 Disease Scanner
            </h1>
            <p className="text-gray-400 text-sm">Upload a leaf image to detect diseases & get personalized prescriptions</p>
          </div>
          <LanguageSelector
            currentLang={lang}
            onChangeLang={handleLangChange}
            onSpeak={result?.advisory ? () => handleSpeak(result.advisory) : null}
            speakText={result?.advisory}
          />
        </div>

        {/* Re-Scan Banner if following up on a disease */}
        {!result && searchParams.get("rescanScanId") && (
          <div className="mb-6 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700/60 flex items-center justify-between gap-3 animate-fade-in shadow-xs">
            <div className="flex items-center gap-3 text-xs text-emerald-950 dark:text-emerald-200">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/60 flex items-center justify-center text-emerald-800 dark:text-emerald-300 shadow-xs flex-shrink-0 text-lg">
                🔬
              </div>
              <div>
                <p className="font-bold text-sm text-emerald-900 dark:text-emerald-200">
                  Follow-Up Re-Scan: Checking Recovery
                </p>
                <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                  Target Disease: <strong className="underline capitalize">{decodeURIComponent(searchParams.get("targetDisease") || "Disease")}</strong>. If this leaf scan is healthy, it will automatically be marked as <strong className="text-emerald-700 dark:text-emerald-400">CURED</strong> on your plot timeline without asking any questions.
                </p>
              </div>
            </div>
            {selectedPlotId && (
              <Link
                to={`/farm/plots/${selectedPlotId}`}
                className="text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:underline whitespace-nowrap px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors"
              >
                Cancel Re-Scan
              </Link>
            )}
          </div>
        )}

        {/* Scan Mode Selector: Registered Farm Plot vs Quick / Other Plant Scan */}
        {!result && (
          <div className="p-4 sm:p-5 mb-6 rounded-2xl bg-white dark:bg-[#111916] border border-slate-200 dark:border-[#23352c] animate-fade-in shadow-xs dark:shadow-md">
            {/* Mode Switch Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 mb-4 p-1 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 w-fit">
              <button
                type="button"
                onClick={() => setScanMode("plot")}
                className={`flex items-center gap-2 py-2 px-4 rounded-lg text-xs font-bold transition-all cursor-pointer ${scanMode === "plot"
                  ? "bg-[#15803d] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/5"
                  }`}
              >
                <MapPin className={`w-3.5 h-3.5 ${scanMode === "plot" ? "text-white" : "text-emerald-700 dark:text-emerald-400"}`} />
                <span>My Farm Plots</span>
              </button>

              <button
                type="button"
                onClick={() => setScanMode("other")}
                className={`flex items-center gap-2 py-2 px-4 rounded-lg text-xs font-bold transition-all cursor-pointer ${scanMode === "other"
                  ? "bg-[#15803d] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/5"
                  }`}
              >
                <Globe className={`w-3.5 h-3.5 ${scanMode === "other" ? "text-white" : "text-emerald-700 dark:text-emerald-400"}`} />
                <span>Other Plants</span>
              </button>
            </div>

            {scanMode === "plot" ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 sm:p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-[#15803d] flex items-center justify-center text-emerald-800 dark:text-white shadow-2xs flex-shrink-0">
                    <MapPin className="w-4 h-4 text-emerald-700 dark:text-white" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      FIELD PLOT PRESCRIPTION
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-gray-400 mt-0.5">
                      Calculates exact spray dosage for your field acreage and logs treatment in your plot lifecycle timeline.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0 self-start sm:self-center">
                  <select
                    value={selectedPlotId}
                    onChange={(e) => setSelectedPlotId(e.target.value)}
                    className="py-1.5 px-3 text-xs font-semibold bg-white dark:bg-[#0e1612] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 hover:border-emerald-500 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-500 rounded-lg shadow-2xs outline-none transition-all cursor-pointer min-w-[190px]"
                  >
                    {plots.map((p) => (
                      <option key={p.id} value={p.id} className="text-xs font-medium py-1">
                        {p.plot_name} ({p.area} {p.area_unit || "Acres"} - {p.crop})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 sm:p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-[#15803d] flex items-center justify-center text-emerald-800 dark:text-white shadow-2xs flex-shrink-0">
                    <Globe className="w-4 h-4 text-emerald-700 dark:text-white" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      QUICK LEAF SCAN
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-gray-400 mt-0.5">
                      Standard per-liter spray advice for garden vegetables, neighbor fields, or wild plants without affecting your farm records.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}


        {!result ? (
          /* ── Upload Section ────────────────────────────────────────────── */
          <div className="animate-slide-up">
            <div
              {...getRootProps()}
              className={`upload-zone ${isDragActive ? "active" : ""}`}
            >
              <input {...getInputProps()} id="scan-file-input" />

              {preview ? (
                <div className="space-y-4">
                  <img
                    src={preview}
                    alt="Preview"
                    className="max-h-64 mx-auto rounded-2xl shadow-lg shadow-green-500/10 border border-slate-200 dark:border-[#2a3a34]"
                  />
                  <p className="text-sm text-slate-500 dark:text-gray-400">{file.name}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="w-20 h-20 mx-auto rounded-2xl bg-[#15803d] flex items-center justify-center text-white shadow-lg shadow-emerald-900/20">
                    <Upload className="w-10 h-10 text-white" strokeWidth={2.2} />
                  </div>
                  <div>
                    <p className="text-lg text-slate-800 dark:text-white font-medium mb-1">
                      Drop your leaf image here
                    </p>
                    <p className="text-sm text-slate-500 dark:text-gray-400">
                      or click to browse • JPG, PNG, WebP up to 10MB
                    </p>
                  </div>
                </div>
              )}
            </div>

            {preview && (
              <div className="flex gap-3 mt-6 justify-center">
                <button onClick={resetScan} className="btn-secondary py-3 px-6">
                  Change Image
                </button>
                <button
                  onClick={handleScan}
                  disabled={loading}
                  className="btn-primary py-3 px-8 disabled:opacity-50"
                  id="scan-submit"
                >
                  {loading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <>
                      <Sparkles className="w-5 h-5" />
                      Analyze with AI
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        ) : (
          /* ── Results Section ───────────────────────────────────────────── */
          <div className="space-y-6 animate-slide-up">
            {/* Smart Zoom / Diagnostic Alert Banner */}
            {result.smart_alert && (
              <div className="glass-card p-5 border-amber-300 dark:border-amber-500/40 bg-amber-50/50 dark:bg-gradient-to-r dark:from-amber-950/30 dark:via-[#18201a] dark:to-[#121c16] rounded-2xl shadow-sm">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-xl bg-[#d97706] text-white font-bold text-lg shadow-sm flex items-center justify-center flex-shrink-0">
                    🔍
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-gray-900 dark:text-gray-100 leading-relaxed mb-3">
                      {result.smart_alert.message?.replace(/^[⚠️\s]+/, "")}
                    </p>
                    {result.smart_alert.camera_tip && (
                      <div className="p-3 rounded-xl bg-amber-100/70 dark:bg-black/40 border border-amber-300 dark:border-amber-500/20 text-xs text-amber-950 dark:text-amber-200/90 flex items-center gap-2">
                        <span className="text-base">📸</span>
                        <span className="font-semibold">{result.smart_alert.camera_tip}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Primary Result Card */}
            <div className="glass-card p-8">
              <div className="flex flex-col md:flex-row gap-8">
                {preview && (
                  <img
                    src={preview}
                    alt="Scanned leaf"
                    className="w-full md:w-48 h-48 object-cover rounded-2xl border border-gray-200 dark:border-[#2a3a34] shadow-sm"
                  />
                )}
                <div className="flex-1">
                  <div className="flex items-start justify-between mb-4">
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        {result.is_healthy ? (
                          <CheckCircle className="w-6 h-6 text-emerald-600 dark:text-green-400" />
                        ) : (
                          <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-yellow-400" />
                        )}
                        <h2 className="font-[Outfit] text-2xl font-bold text-gray-900 dark:text-white">
                          {result.primary_disease?.replaceAll("_", " ")}
                        </h2>
                      </div>
                      <p className="text-gray-500 dark:text-gray-400 text-sm">
                        Confidence: <span className="text-emerald-700 dark:text-green-400 font-bold">{result.primary_confidence}%</span>
                      </p>
                    </div>
                    <span className={`px-4 py-1.5 rounded-full text-sm font-semibold severity-${result.severity}`}>
                      {result.is_healthy ? "✅ Healthy" : `⚠️ ${result.severity?.charAt(0).toUpperCase() + result.severity?.slice(1)}`}
                    </span>
                  </div>

                  {/* Top-3 Predictions */}
                  <div className="space-y-2">
                    <p className="text-xs uppercase tracking-widest text-gray-500 dark:text-gray-400 font-semibold mb-3">Top-3 Predictions</p>
                    {result.predictions?.map((pred, i) => (
                      <div key={i} className="flex items-center gap-3">
                        <div className="flex-1">
                          <div className="flex justify-between text-sm mb-1">
                            <span className="text-gray-800 dark:text-gray-300 font-medium">{pred.label?.replaceAll("_", " ")}</span>
                            <span className="text-emerald-700 dark:text-green-400 font-bold">{pred.confidence}%</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-gray-200 dark:bg-[#1a2420]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-green-500 transition-all duration-700"
                              style={{ width: `${Math.min(pred.confidence, 100)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Advisory Card */}
            {result.advisory && !result.is_healthy && (() => {
              const advisory = parseAdvisory(result.advisory);
              const displayText = translatedAdvisory || result.advisory;

              if (advisory) {
                const pres = advisory.personalized_prescription;
                const targetPlot = scanMode === "plot" ? (plots.find((p) => p.id === selectedPlotId) || result.plot_info) : null;

                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {/* Crop Mismatch Guard Alert */}
                    {result.crop_mismatch && (
                      <div className="col-span-1 md:col-span-2 p-4 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-start gap-3.5 shadow-sm animate-fade-in">
                        <AlertTriangle className="w-5 h-5 text-amber-500 mt-0.5 flex-shrink-0" />
                        <div className="text-xs">
                          <p className="font-bold text-amber-200 text-sm">
                            ⚠️ Crop Mismatch Guard Active
                          </p>
                          <p className="text-amber-300/90 mt-1 leading-relaxed">
                            {result.mismatch_message || `Detected leaf does not match your registered plot crop. Saved under General Scans to keep your plot timeline accurate.`}
                          </p>
                          <p className="text-amber-400/80 mt-1 font-medium">
                            Prescription dosage below is calculated as standard reference (1 Acre) to prevent corrupting Plot '{result.mismatched_target_plot}' records.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Verified Plot Match Pill */}
                    {result.plot_id && targetPlot && !result.crop_mismatch && (
                      <div className="col-span-1 md:col-span-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-xs shadow-xs">
                        <span className="flex items-center gap-2 text-emerald-300 font-semibold">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          Verified Plot Match: Linked to <strong>{targetPlot.plot_name} ({targetPlot.crop})</strong>
                        </span>
                        <Link to={`/farm/plots/${targetPlot.id}`} className="text-emerald-400 hover:text-emerald-300 font-bold underline flex items-center gap-1">
                          View Plot Timeline →
                        </Link>
                      </div>
                    )}

                    {/* Personalized Farm Prescription Card */}
                    {pres && (
                      <div
                        className={`col-span-1 md:col-span-2 glass-card p-6 border transition-all ${pres.has_in_stock_remedy
                          ? "border-emerald-300 dark:border-emerald-500/50 bg-emerald-50/40 dark:bg-gradient-to-br dark:from-emerald-950/30 dark:via-[#111916] dark:to-[#111916] shadow-sm"
                          : "border-amber-300 dark:border-amber-500/40 bg-amber-50/40 dark:bg-gradient-to-br dark:from-amber-950/25 dark:via-[#111916] dark:to-[#111916] shadow-sm"
                          }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-md ${pres.has_in_stock_remedy
                                ? "bg-[#15803d] dark:bg-emerald-600 text-white shadow-emerald-900/20"
                                : "bg-[#d97706] dark:bg-amber-600 text-white shadow-amber-900/20"
                                }`}
                            >
                              {pres.has_in_stock_remedy ? (
                                <ShieldCheck className="w-6 h-6 text-white" strokeWidth={2.4} />
                              ) : (
                                <ShoppingCart className="w-6 h-6 text-white" strokeWidth={2.4} />
                              )}
                            </div>
                            <div>
                              <span
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wide border shadow-xs ${pres.has_in_stock_remedy
                                  ? "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-950 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700"
                                  : "bg-amber-100 dark:bg-amber-950/80 text-amber-950 dark:text-amber-200 border-amber-300 dark:border-amber-700"
                                  }`}
                              >
                                {pres.has_in_stock_remedy
                                  ? "🟢 In-Stock Medicine Match • Money Saved"
                                  : "🛒 Local Market Purchase Needed"}
                              </span>
                              <h3 className="font-[Outfit] text-xl font-bold text-gray-900 dark:text-white mt-1.5">
                                {pres.has_in_stock_remedy
                                  ? "Personalized Plot Treatment Plan"
                                  : "Recommended Commercial Remedy"}
                              </h3>
                            </div>
                          </div>

                          {targetPlot && (
                            <div className="text-right text-xs bg-slate-100 dark:bg-black/40 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 shadow-xs">
                              <p className="text-gray-500 dark:text-gray-400 font-medium">Prescribed For:</p>
                              <p className="text-emerald-800 dark:text-emerald-300 font-bold text-sm">
                                {targetPlot.plot_name} ({targetPlot.area} {targetPlot.area_unit || "Acres"})
                              </p>
                            </div>
                          )}
                        </div>

                        {/* Matched Items Pills */}
                        {pres.has_in_stock_remedy && pres.matched_items?.length > 0 && (
                          <div className="flex items-center gap-2 flex-wrap mb-3">
                            <span className="text-xs text-gray-600 dark:text-gray-400 font-semibold">Use Stored Resource:</span>
                            {pres.matched_items.map((item, idx) => (
                              <span
                                key={idx}
                                className="text-xs font-bold px-3 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/40 flex items-center gap-1.5 shadow-xs"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                                {item}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Prescribed Instructions */}
                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d0a] border border-slate-200 dark:border-[#1f2d26] text-sm text-[#0f241a] dark:text-gray-200 leading-relaxed whitespace-pre-wrap font-medium">
                          {pres.has_in_stock_remedy
                            ? pres.in_stock_instructions
                            : pres.market_recommendation}
                        </div>

                        {/* One-Click Auto Deduct Button (when remedy is in shed) */}
                        {pres.has_in_stock_remedy && (() => {
                          const deductible = getDeductibleInfo(pres);
                          if (!deductible) return null;
                          const isDeducted = deductedStatus?.deducted;

                          return (
                            <div className="mt-4 pt-4 border-t border-emerald-200 dark:border-emerald-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-emerald-500/10 dark:bg-emerald-950/30 p-3.5 rounded-xl">
                              <div>
                                <p className="text-xs font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                                  <Beaker className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                  One-Click Shed Inventory Auto-Deduct
                                </p>
                                <p className="text-[11px] text-emerald-800/80 dark:text-emerald-400/80 mt-0.5">
                                  {isDeducted
                                    ? `Deducted ${deductedStatus.amount}${deductedStatus.unit} from your shed. Current remaining: ${deductedStatus.remaining}${deductedStatus.unit}.`
                                    : `Instantly deduct ${deductible.dosage_amount}${deductible.dosage_unit} ${deductible.item_name} from your shed stock.`}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={isDeducted || isDeducting}
                                onClick={() => handleDeductFromShed(deductible)}
                                className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md flex-shrink-0 ${isDeducted
                                  ? "bg-emerald-600/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40 cursor-default"
                                  : "bg-[#15803d] hover:bg-[#166534] text-white shadow-emerald-900/20 cursor-pointer active:scale-95"
                                  }`}
                              >
                                {isDeducting ? (
                                  <>
                                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                                    <span>Updating Shed...</span>
                                  </>
                                ) : isDeducted ? (
                                  <>
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                    <span>✔️ {deductedStatus.amount}{deductedStatus.unit} Deducted from Shed</span>
                                  </>
                                ) : (
                                  <>
                                    <Beaker className="w-4 h-4 text-white" />
                                    <span>🧪 Deduct {deductible.dosage_amount}{deductible.dosage_unit} {deductible.item_name} from Shed</span>
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })()}

                        <div className="mt-3 flex items-center justify-between text-xs text-gray-600 dark:text-gray-400">
                          <span className="flex items-center gap-1.5 font-medium">
                            <Package className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                            Connected with your shed inventory
                          </span>
                          <Link to="/inventory" className="text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 font-bold underline">
                            Manage Inventory
                          </Link>
                        </div>
                      </div>
                    )}

                    {/* Cause & Symptoms */}
                    <div className="glass-card p-6">
                      <div className="flex items-center gap-2 mb-4">
                        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-yellow-400" />
                        <h3 className="font-[Outfit] font-semibold text-gray-900 dark:text-white">Cause & Symptoms</h3>
                      </div>
                      <p className="text-sm text-gray-700 dark:text-gray-300 mb-3">{advisory.cause}</p>
                      <ul className="space-y-1">
                        {advisory.symptoms?.map((s, i) => (
                          <li key={i} className="text-sm text-gray-700 dark:text-gray-400 flex items-start gap-2">
                            <span className="text-emerald-700 dark:text-green-400 mt-0.5 font-bold">•</span> {s}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Organic Treatment */}
                    <div className="glass-card p-6">
                      <div className="flex items-center gap-2 mb-4">
                        <Sprout className="w-5 h-5 text-emerald-700 dark:text-green-400" />
                        <h3 className="font-[Outfit] font-semibold text-gray-900 dark:text-white">Organic Treatment</h3>
                      </div>
                      <ul className="space-y-2">
                        {advisory.organic_treatment?.map((t, i) => (
                          <li key={i} className="text-sm text-gray-700 dark:text-gray-300 flex items-start gap-2">
                            <span className="text-emerald-700 dark:text-green-400 mt-0.5">🌿</span> {t}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Chemical Treatment */}
                    <div className="glass-card p-6 col-span-1 md:col-span-2">
                      <div className="flex items-center gap-2 mb-3">
                        <Beaker className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                        <h3 className="font-[Outfit] font-semibold text-gray-900 dark:text-white">Chemical Treatment (Fungicides)</h3>
                      </div>

                      {/* Safety Advisory Banner */}
                      <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                        <p className="text-xs text-amber-900 dark:text-amber-300 font-semibold leading-relaxed">
                          <strong>Safety Advisory:</strong> Choose <span className="underline font-bold">ANY ONE</span> of the following alternative options. <strong>DO NOT mix multiple chemicals together</strong> in one tank, as mixing different fungicides can scorch crop leaves (phytotoxicity).
                        </p>
                      </div>

                      <div className="space-y-3">
                        {renderChemicalOptions(advisory.chemical_treatment, pres?.matched_items)}
                      </div>
                    </div>

                    {/* Prevention */}
                    <div className="glass-card p-6">
                      <div className="flex items-center gap-2 mb-4">
                        <Shield className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                        <h3 className="font-[Outfit] font-semibold text-gray-900 dark:text-white">Prevention</h3>
                      </div>
                      <ul className="space-y-2">
                        {advisory.prevention?.map((p, i) => (
                          <li key={i} className="text-sm text-gray-700 dark:text-gray-300 flex items-start gap-2">
                            <span className="text-emerald-700 dark:text-emerald-400 mt-0.5">🛡️</span> {p}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              } else {
                // If it's a framing issue or non-plant background, don't show redundant raw advisory box
                if (result.is_non_plant || result.primary_disease === "non_plant_background" || result.smart_alert) {
                  return null;
                }
                // Raw text advisory fallback
                return (
                  <div className="glass-card p-6">
                    <div className="flex items-center gap-2 mb-4">
                      <Sparkles className="w-5 h-5 text-emerald-700 dark:text-green-400" />
                      <h3 className="font-[Outfit] font-semibold text-gray-900 dark:text-white">AI Advisory</h3>
                      {translatedAdvisory && (
                        <button onClick={() => handleSpeak(displayText)} className="ml-auto p-1 text-emerald-700 dark:text-green-400 hover:text-emerald-800 dark:hover:text-green-300">
                          <Volume2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed">
                      {displayText}
                    </p>
                  </div>
                );
              }
            })()}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button onClick={resetScan} className="btn-secondary py-3 px-8">
                Scan Another Image
              </button>
              {scanMode === "plot" && result?.plot_id && !result?.crop_mismatch && (
                <Link
                  to={`/farm/plots/${result.plot_id}`}
                  className="btn-primary py-3 px-8 text-xs font-bold inline-flex items-center gap-2 shadow-sm"
                >
                  <span>View in Plot Timeline</span>
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
