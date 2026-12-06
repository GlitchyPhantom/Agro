# 🛠️ AgroIntel — Local Setup & Deployment Guide

Follow this step-by-step guide to set up and run the complete **AgroIntel** ecosystem (**FastAPI Backend**, **React Web Dashboard**, and **React Native Expo Mobile App**) on your laptop.

---

## 1. Prerequisites

Ensure the following tools are installed on your machine:

| Tool | Recommended Version | Purpose |
| :--- | :--- | :--- |
| **Python** | `3.11` (64-bit) | Backend FastAPI server & TensorFlow 2.19 inference |
| **Node.js & npm** | `v18+` or `v20+` | React 19 Web app & React Native Expo CLI |
| **Git** | Latest | Cloning repository and managing models |
| **Expo Go App** | Latest (Android / iOS) | Running the mobile app on a physical phone |

---

## 2. Required API Keys & Services

Before starting the servers, create free accounts and gather these API credentials:

| Service | Where to Get It | Required Keys | Used For |
| :--- | :--- | :--- | :--- |
| **Supabase** | [supabase.com](https://supabase.com) | `Project URL`, `anon public key`, `service_role key` | Auth, PostgreSQL DB, and `plant-images` storage bucket |
| **Groq Cloud** | [console.groq.com](https://console.groq.com) | `GROQ_API_KEY` | Disease advisory LLMs, AI Farm Chatbot, and Whisper Speech-to-Text |
| **Sarvam AI** | [sarvam.ai](https://www.sarvam.ai) | `SARVAM_API_KEY` | Regional Indian language translation & Text-to-Speech (TTS) audio |
| **Open-Meteo** | [open-meteo.com](https://open-meteo.com) | *None (No API key needed)* | Real-time weather & crop disease risk forecasting |

---

## 3. Supabase Database & Storage Setup

1. Create a new project in the [Supabase Dashboard](https://supabase.com/dashboard).
2. Open the **SQL Editor** and run the migration scripts in order:
   1. [`Front/drizzle/0000_initial_schema.sql`](Front/drizzle/0000_initial_schema.sql) — Creates `profiles`, `detections`, `chat_messages`, and auth triggers.
   2. [`Front/drizzle/0001_farm_and_inventory.sql`](Front/drizzle/0001_farm_and_inventory.sql) — Creates `farm_plots` and `farm_inventory` with Row Level Security (RLS).
   3. [`Front/drizzle/0002_fix_detections_rls.sql`](Front/drizzle/0002_fix_detections_rls.sql) — Enforces strict per-user RLS policies on `detections`.
3. Create the **Storage Bucket**:
   * Go to **Storage** → **New bucket**.
   * Name it exactly **`plant-images`**.
   * Toggle **Public bucket** to **ON** so scanned leaf thumbnails render in Scan History and Plot Timelines.
4. From **Project Settings → API**, copy:
   * **Project URL** (`SUPABASE_URL`)
   * **`anon` `public` key** (`SUPABASE_KEY`)
   * **`service_role` `secret` key** (`SUPABASE_SERVICE_ROLE_KEY`, used by the backend only)

---

## 4. Clone the Repository

```bash
git clone <your-repository-url>
cd Agrointel
```

Verify that `Back/model2/robust_crop_model.keras` and `Back/model2/class_names.json` are present (the backend loads these automatically from `Back/config.py`).

---

## 5. Backend Setup (`Back/` — FastAPI)

Open a terminal in `Agrointel/Back`:

```powershell
cd Back
python -m venv venv

# Activate virtual environment:
# Windows PowerShell:
.\venv\Scripts\Activate.ps1
# macOS / Linux:
# source venv/bin/activate

pip install --upgrade pip
pip install -r requirements.txt
```

### Configure Backend Environment (`Back/.env`)

Copy `Back/.env.example` to `Back/.env` and fill in your credentials:

```env
# Supabase Configuration
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key

# Groq API Key (from console.groq.com)
GROQ_API_KEY=your-groq-api-key

# Sarvam API Key (from sarvam.ai)
SARVAM_API_KEY=your-sarvam-api-key
```

> **Note:** Keep `SUPABASE_SERVICE_ROLE_KEY` strictly inside `Back/.env` (never expose it in frontend or mobile `.env` files).

### Start the Backend Server

Run with `--host 0.0.0.0` so both your browser (`localhost`) and your physical mobile phone on Wi-Fi can reach the API:

```powershell
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

* API Root: `http://localhost:8000`
* Interactive Swagger Docs: `http://localhost:8000/docs`

---

## 6. Web Frontend Setup (`Front/` — React 19 + Vite)

Open a **second terminal** in `Agrointel/Front`:

```powershell
cd Front
npm install
```

### Configure Frontend Environment (`Front/.env`)

Copy `Front/.env.example` to `Front/.env`:

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
VITE_API_URL=http://localhost:8000
```

### Start the Web App

```powershell
npm run dev
```

* Web App URL: `http://localhost:5173`

---

## 7. Mobile App Setup (`AgrointelMobile/` — React Native + Expo SDK 58)

Open a **third terminal** in `Agrointel/AgrointelMobile`:

```powershell
cd AgrointelMobile
npm install
```

### Find Your Laptop's Local Wi-Fi IP Address

Your physical phone cannot reach `localhost`—it needs your laptop's local IPv4 address on the **same Wi-Fi network**:

* **Windows:** Run `ipconfig` and look for `IPv4 Address` under your active Wi-Fi adapter (e.g., `192.168.1.105` or `10.x.x.x`).
* **macOS / Linux:** Run `ifconfig` or `ip addr` to find your `inet` IPv4 address.

### Configure Mobile Environment (`AgrointelMobile/.env`)

Copy `AgrointelMobile/.env.example` to `AgrointelMobile/.env`:

```env
EXPO_PUBLIC_API_URL=http://YOUR_LAPTOP_IPV4:8000
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

### Start Expo

```powershell
npx expo start
```

* Scan the QR code with **Expo Go** on Android or iOS (make sure your phone and laptop are on the same Wi-Fi/hotspot).
* Or press `a` for an Android Emulator / `i` for iOS Simulator.

---

## 8. Troubleshooting Common Issues

| Issue | Fix |
| :--- | :--- |
| **Mobile app shows network error / cannot reach backend** | 1. Ensure Backend was started with `--host 0.0.0.0 --port 8000`.<br>2. Verify `EXPO_PUBLIC_API_URL` in `AgrointelMobile/.env` matches your current `ipconfig` IPv4.<br>3. Allow port `8000` through Windows Firewall if prompted.<br>4. Restart Expo (`npx expo start -c`) after editing `.env`. |
| **`Groq API Key is missing` (401 error)** | Add a valid `GROQ_API_KEY` in `Back/.env` and restart `uvicorn`. |
| **Images not saving to History / Timeline** | Ensure the `plant-images` storage bucket exists in Supabase and is marked **Public**. |
| **Slow first prediction after startup** | Normal behavior: TensorFlow loads `robust_crop_model.keras` on the first scan request; subsequent scans run quickly. |
