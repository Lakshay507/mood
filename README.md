# MoodSense AI — Facial Emotion Music Dashboard

A complete full-stack web app implementing the **8-stage real-time facial emotion detection → adaptive music playback pipeline**, powered by **face-api.js** in the browser and your **`mood_songs_300.csv`** dataset (300 songs across 6 moods).

---

## Pipeline Implemented

1. **Capture** — Live webcam feed via `navigator.mediaDevices.getUserMedia` with permission prompt, mirror toggle, pause/resume, and privacy disclaimer.
2. **Face Detection** — `face-api.js` (`TinyFaceDetector`) locates the face and draws the bounding box + confidence live on canvas.
3. **Landmark Detection** — `FaceLandmark68Net` detects 68 facial keypoints and draws toggleable landmarks + mesh contours.
4. **Feature Extraction** — Computes interpretable geometric signals live from the 68 landmarks:
   - **MAR** (Mouth Aspect Ratio)
   - **Smile Lift** (mouth corner height vs. inner lip center)
   - **EAR** (Eye Aspect Ratio / openness)
   - **Brow Raise** (eyebrow-to-eye vertical distance)
   - **Brow Furrow** (inner eyebrow distance)
5. **Emotion Classification** — `FaceExpressionNet` outputs probabilities mapped directly to your dataset labels:
   - `happy` → **Happy** (50 songs)
   - `sad` → **Sad** (50 songs)
   - `neutral` → **Neutral** (50 songs)
   - `disgusted` → **Disguised** (50 songs)
   - `angry` → **Angry** (50 songs)
   - `surprised` → **Surprised** (50 songs)
   - `fearful` → configurable fallback in Settings (defaults to **Surprised**)
6. **Decision Logic (Smoothing)** — Rolling time-window average (default **5.0s**, adjustable 2s–10s), minimum confidence threshold, visual lock timer, and cooldown hysteresis so a single blink never switches songs.
7. **Music Trigger (CSV + Embedded Player)** — Loads all 300 songs from `data/mood_songs_300.csv`. When a mood locks (or when you click any mood/song), the backend resolves the dataset's `YouTube_URL` search URL to playable YouTube `videoId` candidates (cached in `data/youtube_cache.json`) and plays the song **inside the dashboard** using the YouTube IFrame Player API, with automatic fallback to alternate candidates if a video blocks embedding, plus a direct `Open CSV URL ↗` link on every row.
8. **Feedback Loop** — After every webcam mood lock, confirm (`👍 Yes, accurate`) or correct the mood. Corrections are saved to `data/feedback.json` (exportable as CSV) and compute a lightweight additive calibration bias that gently adjusts probabilities over time.

---

## Quick Start

Requires **Node.js 18+** (uses built-in Node APIs — **zero `npm install` required!**).

```bash
cd mood-music-app
npm start
```

Then open **http://localhost:3000** in Chrome, Edge, or Firefox.

### Optional: Verify Everything
```bash
npm run verify
```

### Optional: Download `face-api.js` Models for Offline CV
By default, models load from local `/models/` first and automatically fall back to jsDelivr/unpkg CDN. To store the ~6 MB weights locally:
```bash
node scripts/download-models.js
```

---

## Project Structure

```
mood-music-app/
├── package.json
├── server.js                    # Zero-dep Node HTTP server, CSV loader, YouTube resolver, feedback API
├── data/
│   ├── mood_songs_300.csv       # Dataset (300 songs, 50 per mood)
│   ├── youtube_cache.json       # Auto-generated resolved videoId cache
│   └── feedback.json            # Auto-generated user feedback & calibration log
├── public/
│   ├── index.html               # Dark glassmorphism studio dashboard
│   ├── styles.css               # Responsive mood-reactive styling
│   └── js/
│       ├── app.js               # Main coordinator & UI state
│       ├── vision.js            # Stages 1–5 (webcam, face-api.js, features, mapping)
│       ├── smoother.js          # Stage 6 (rolling window, hysteresis, cooldown)
│       ├── player.js            # Stage 7 (YouTube IFrame player, queue, fallback)
│       └── feedback.js          # Stage 8 (feedback sync & calibration bias)
└── scripts/
    ├── verify.js                # End-to-end API, dataset & logic tests
    └── download-models.js       # Optional offline model downloader
```

---

## Optional Spotify Integration

Click **Spotify** in the top bar to customize playlist IDs per mood and launch them directly in Spotify. The template endpoint `GET /api/spotify-template` provides starter mappings if you later wire up Spotify OAuth + Web Playback SDK (note: Spotify in-browser playback requires a Spotify Premium account).

---

## Privacy

All webcam video capture, face detection, landmark extraction, and emotion classification run **100% locally in your browser**. No images or video frames are ever transmitted to the server.
