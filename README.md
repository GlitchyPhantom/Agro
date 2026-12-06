# 🌾 AgroIntel — AI-Powered Plant Disease Detection & Precision Farm Advisory System

**AgroIntel** is a full-stack, dual-client (**Web + Mobile**) agricultural intelligence platform that combines **Deep Learning Computer Vision**, a **4-Stage Clinical Decision Support System (CDSS)**, **Live Microclimate Weather Risk Forecasting**, **Personalized LLM Agronomy**, and **Multilingual Regional Voice Assistance** to help smallholder farmers diagnose crop diseases early, protect yields, and reduce chemical expenses.

---

## ✨ Key Features

### 1. 🔬 AI Leaf Disease Scanner & 4-Stage CDSS Triage
* **Hybrid Lab + Field Deep Learning Model:** Powered by a fine-tuned **MobileNetV2** CNN trained on **18,159 images** across **15 classes** covering **Rice (Paddy), Corn (Maize), Potato, and Tomato**, plus a dedicated `non_plant_background` class (hands, soil, clothing, everyday objects) to prevent softmax hallucinations.
* **Dual Deployment Architecture:**
  * **Server Model (`robust_crop_model.keras`):** **97.54%** test classification accuracy via FastAPI.
  * **Edge Mobile Model (`robust_crop_model_pure.tflite`):** Compact **2.43 MB** quantized model retaining **96.99%** accuracy at **21.61 ms** inference latency.
* **4-Stage Severity Staging Matrix (CDSS):**
  * **Stage 0 (Healthy):** Verified leaf tissue ($\ge 75\%$ healthy confidence floor); no chemicals needed.
  * **Stage 1 (Incipient / Early Onset):** Detects localized early spots ($\ge 15\%$ disease rank even when healthy tissue dominates) and triggers a macro close-up camera alert.
  * **Stage 2 (Active Spread / Borderline):** Flags active spread or ambiguous overlapping symptoms and recommends curative control.
  * **Stage 3 (Advanced / Critical):** High-saturation necrosis ($\ge 85\%$ disease dominance); prioritizes urgent systemic intervention.
* **Out-of-Distribution (OOD) & Framing Guardrails:** Multi-rank background trapdoors and cross-crop divergence tests reject non-leaf images, fingers, or invalid objects instead of guessing.
* **Crop Mismatch Guard:** Cross-checks the scanned leaf against the target farm plot's registered crop using multilingual crop synonyms (`rice`/`paddy`/`dhan`, `tomato`/`tamatar`, `corn`/`maize`/`makka`, `potato`/`aloo`) so stray scans never corrupt a plot's medical record.

---

### 2. 🧪 Precision, Inventory-Aware & Safe AI Prescriptions
* **Acreage-Calibrated Dosage Calculation:** Uses **Groq LLM** inference to generate exact chemical quantities and spray water volumes scaled to the farmer's plot area (**Acres, Hectares, Bigha, or Guntha**).
* **Anti-Phytotoxicity Safety Guard:** Explicitly presents chemical fungicides as distinct **alternative options (Option 1, Option 2, Option 3)** and warns farmers **never to mix multiple chemicals** in one sprayer tank, preventing toxic leaf scorch.
* **Automated Chemical Shed Matching & Deduction:** Cross-references recommended treatments against the farmer's stored inventory (`farm_inventory`). If an effective remedy is already in stock, AgroIntel prescribes the owned chemical first ("Money Saved") and supports one-tap **Deduct from Shed**.

---

### 3. 🌦️ Live Agro-Meteorological Weather & Disease Risk Matrix
* Integrates real-time weather data (**Temperature, Relative Humidity, Wind Speed, Conditions**) via the **Open-Meteo API**.
* Automatically evaluates microclimate thresholds against the farmer's registered crops (e.g., high-humidity fungal Rice Blast risk, cool/moist Potato & Tomato Late Blight risk, heat-stress warnings).

---

### 4. 📅 Farm Plot Profiling & Medical Lifecycle Timeline
* **Digital Farm Plots:** Manage fields with custom names, crop types, land area units, soil types (Loamy, Alluvial, Black Cotton, Red & Yellow, Sandy, Clayey, Laterite), and sowing dates.
* **Chronological Plot Medical Timeline:** Tracks every plot from **Sowing → Active Disease → Treated / In Observation → Cured → Harvest Milestone (yield logging)**, calculating crop season progress and applied chemical summaries.

---

### 5. 🧰 Chemical Shed Inventory Manager
* Categorizes farm inputs (**Fungicide, Insecticide, Fertilizer, Herbicide, Bio-Control/Organic, Seeds, Equipment**) with active ingredient details and expiry dates.
* Includes quick `+50` / `-50` quantity steppers, Indian agri-chemical presets (*Mancozeb, Copper Oxychloride, Neem Oil, Urea, DAP, NPK*), and **Low-Stock Warning Alerts**.

---

### 6. 🗣️ Multilingual AI Farm Chatbot & Voice Assistance (11+ Indian Languages)
* **24/7 AI Agronomist Chatbot:** Powered by **Groq LPU** (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`) with structured Markdown advice, `<think>` tag sanitization, and persistent conversation drawers.
* **Voice Input (STT):** High-accuracy speech-to-text powered by **Groq Whisper (`whisper-large-v3` / `whisper-large-v3-turbo`)**, including specialized phonetic-to-native **Odia script (ଓଡ଼ିଆ ଲିପି)** conversion.
* **Voice Output (TTS) & Translation:** Regional translation and audio playback via **Sarvam AI** (`mayura:v1`, `bulbul:v3`) and native **Web Speech / Expo Speech** across **English, Hindi, Odia, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, and Punjabi**.

---

### 7. 📱 Dual-Client Ecosystem (Web + Mobile Parity)
* **Web Portal (`Front/`):** Built with **React 19, Vite 8, Tailwind CSS v4**, dark/light themes, drag-and-drop scanner, and rich plot analytics.
* **Mobile Field App (`AgrointelMobile/`):** Built with **React Native 0.88 & Expo SDK 58** featuring 5-tab navigation, hardware-encrypted auth (`expo-secure-store`), direct camera scanning, and XHR/fetch upload fallbacks for rural low-connectivity areas.

---

## 🎯 Supported Crops & Diagnostic Classes (15 Classes)

| Crop / Category | Identifiable Classes |
| :--- | :--- |
| **Rice (Paddy)** | Bacterial Blight, Brown Spot, Leaf Blast, Tungro, Healthy |
| **Corn (Maize)** | Blight, Common Rust, Healthy |
| **Potato** | Early Blight, Late Blight, Healthy |
| **Tomato** | Early Blight, Late Blight, Healthy |
| **OOD Filter** | `non_plant_background` (hands, soil, clothing, non-plant objects) |

---

## 🏗️ Tech Stack Summary

* **Web Frontend:** React 19, Vite 8, Tailwind CSS v4, React Router v7, Lucide Icons, React Dropzone
* **Mobile App:** React Native 0.88, Expo SDK 58, React Navigation v7, Expo Image Picker, Expo Audio, Expo Speech, Expo SecureStore
* **Backend API:** FastAPI, Python 3.11, Uvicorn, Pydantic, HTTPX
* **AI / ML & Voice:** TensorFlow 2.19, Keras 3, TFLite, MobileNetV2, Groq Cloud (LLMs + Whisper v3), Sarvam AI (Translation + TTS)
* **Database, Auth & Storage:** Supabase PostgreSQL (with RLS), Supabase Auth (JWT), Supabase Storage (`plant-images`)
* **Weather:** Open-Meteo Forecast API

---

## 📂 Project Structure

```text
Agrointel/
├── Back/                        # FastAPI async backend & inference server
│   ├── main.py                  # FastAPI app & router registration
│   ├── config.py                # Env config & model paths
│   ├── model/                   # Legacy baseline model (.keras)
│   ├── model2/                  # Production v2 models (.keras + .tflite + class_names.json)
│   ├── routers/                 # REST endpoints (predict, chat, history, resources, sarvam)
│   └── services/                # CNN/CDSS engine, Groq LLM/Whisper, Sarvam, Supabase services
├── Front/                       # React 19 + Vite web application
│   ├── drizzle/                 # PostgreSQL schema & RLS migration scripts
│   └── src/                     # Pages, context providers, and components
├── AgrointelMobile/             # React Native + Expo SDK 58 mobile field app
│   └── src/                     # Screens, navigators, services, and theme
├── SETUP.md                     # Complete local installation & API setup guide
└── KAGGLE_TRAINING_README.md    # End-to-end Kaggle GPU model training & TFLite export guide
```

---

## 🚀 Getting Started

* 👉 **Run locally on your laptop:** See **[SETUP.md](SETUP.md)** for full step-by-step installation, Supabase SQL setup, API keys, and mobile Wi-Fi configuration.
* 👉 **Retrain or inspect the AI model:** See **[KAGGLE_TRAINING_README.md](KAGGLE_TRAINING_README.md)** for dataset preparation, two-phase MobileNetV2 training, and TFLite quantization.
