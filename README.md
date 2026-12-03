# SoundSense AI

An autonomous, local-first AI-powered audio classification platform that classifies audio recordings into **Speech**, **Music**, and **Alarm** using a 2D Convolutional Neural Network (TensorFlow/Keras) trained on log-mel spectrograms.

## Architecture

- **Frontend (`frontend/`)**: Next.js (App Router), React, TypeScript, Tailwind CSS, Lucide React
  - Dark AI Dashboard (`#071426` main, `#0B1D33` sidebar, `#12345A` cards, `#2563EB` primary, `#00D4FF` cyan accent)
  - 9 Navigation Views: Overview, Data Collection, Model Training, Model Evaluation, Deployment, Live Recognition, Continuous Learning, Model History, Settings
- **Backend (`backend/`)**: Python 3.11, FastAPI, Pydantic, Uvicorn
  - **Audio Processing**: `librosa`, `soundfile`, `audioread`, `imageio-ffmpeg` (bundled FFmpeg for MP3/WebM/Opus/M4A/FLAC/OGG/WAV)
  - **AI/ML**: TensorFlow/Keras 2D CNN (`Conv2D -> BatchNorm -> MaxPool -> GlobalAveragePooling2D -> Dense`), NumPy, SciPy, Scikit-learn, Matplotlib
  - **Storage**: SQLite (`backend/storage/soundsense.db`), local audio & `.keras` model storage (`backend/storage/audio`, `backend/storage/models`), and compatible JSON metadata mirror (`backend/storage/metadata.json`)

## Running Locally (Windows)

### Option 1: One-Command PowerShell Launcher
```powershell
.\start_dev.ps1
```

### Option 2: Manual Terminals

**Terminal 1 — FastAPI Backend (port 8010):**
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8010 --reload
```

**Terminal 2 — Next.js Frontend (port 3000):**
```powershell
cd frontend
npm run dev
```

Open `http://127.0.0.1:3000` in your browser.

## Testing

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```
