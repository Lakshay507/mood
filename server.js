'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const CSV_PATH = path.join(DATA_DIR, 'mood_songs_300.csv');
const CACHE_PATH = path.join(DATA_DIR, 'youtube_cache.json');
const FEEDBACK_PATH = path.join(DATA_DIR, 'feedback.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.csv': 'text/csv; charset=utf-8',
};

const MOOD_META = {
  Happy: {
    label: 'Happy',
    emoji: '😄',
    faceApiKey: 'happy',
    color: '#f59e0b',
    accent: '#fbbf24',
    bgGlow: 'rgba(245, 158, 11, 0.22)',
    description: 'Upbeat, energetic feel-good anthems',
  },
  Sad: {
    label: 'Sad',
    emoji: '😢',
    faceApiKey: 'sad',
    color: '#3b82f6',
    accent: '#60a5fa',
    bgGlow: 'rgba(59, 130, 246, 0.22)',
    description: 'Emotional ballads and comforting melodies',
  },
  Neutral: {
    label: 'Neutral',
    emoji: '😌',
    faceApiKey: 'neutral',
    color: '#10b981',
    accent: '#34d399',
    bgGlow: 'rgba(16, 185, 129, 0.20)',
    description: 'Calm focus, acoustic & chill instrumentals',
  },
  Disguised: {
    label: 'Disguised',
    emoji: '🎭',
    faceApiKey: 'disgusted',
    color: '#a855f7',
    accent: '#c084fc',
    bgGlow: 'rgba(168, 85, 247, 0.22)',
    description: 'Moody, dark-pop, alt & introspective tracks (mapped from disgusted)',
  },
  Angry: {
    label: 'Angry',
    emoji: '😠',
    faceApiKey: 'angry',
    color: '#ef4444',
    accent: '#f87171',
    bgGlow: 'rgba(239, 68, 68, 0.22)',
    description: 'High-intensity rock, metal & power anthems',
  },
  Surprised: {
    label: 'Surprised',
    emoji: '😲',
    faceApiKey: 'surprised',
    color: '#06b6d4',
    accent: '#22d3ee',
    bgGlow: 'rgba(6, 182, 212, 0.22)',
    description: 'Uplifting, dramatic & high-energy discoveries',
  },
};

const VALID_MOODS = Object.keys(MOOD_META);

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function splitSongName(rawName) {
  const idx = rawName.lastIndexOf(' - ');
  if (idx > 0) {
    return {
      title: rawName.slice(0, idx).trim(),
      artist: rawName.slice(idx + 3).trim(),
    };
  }
  return {
    title: rawName.trim(),
    artist: 'Various Artists',
  };
}

function loadSongsFromCsv() {
  if (!fs.existsSync(CSV_PATH)) {
    throw new Error(`Dataset not found at ${CSV_PATH}`);
  }
  const raw = fs.readFileSync(CSV_PATH, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const songs = [];
  const counts = {};

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 3) continue;
    const mood = cols[0].trim();
    const songName = cols[1].trim();
    const youtubeUrl = cols[2].trim();
    if (!mood || !songName) continue;

    const { title, artist } = splitSongName(songName);
    counts[mood] = (counts[mood] || 0) + 1;

    songs.push({
      id: i,
      mood,
      songName,
      title,
      artist,
      youtubeUrl,
    });
  }

  return { songs, counts };
}

function loadJsonFile(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function saveJsonFile(filePath, data) {
  ensureDataDir();
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

const { songs: SONGS, counts: MOOD_COUNTS } = loadSongsFromCsv();
const ytCache = loadJsonFile(CACHE_PATH, {});
let feedbackLog = loadJsonFile(FEEDBACK_PATH, []);
if (!Array.isArray(feedbackLog)) feedbackLog = [];

function extractDirectVideoId(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.hostname === 'youtu.be') {
      const id = u.pathname.slice(1);
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    const v = u.searchParams.get('v');
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const embedMatch = u.pathname.match(/\/embed\/([A-Za-z0-9_-]{11})/);
    if (embedMatch) return embedMatch[1];
  } catch {
    return null;
  }
  return null;
}

function validateYouTubeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase();
    const allowed =
      host === 'www.youtube.com' ||
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtu.be';
    return allowed ? u.toString() : null;
  } catch {
    return null;
  }
}

function extractVideoCandidatesFromHtml(html) {
  const candidates = [];
  const seen = new Set();

  // Prefer videoRenderer objects inside ytInitialData so we skip channel/playlist thumbnails
  const rendererRegex = /"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/g;
  let match;
  while ((match = rendererRegex.exec(html)) !== null) {
    const id = match[1];
    if (!seen.has(id)) {
      seen.add(id);
      candidates.push(id);
      if (candidates.length >= 8) break;
    }
  }

  // Fallback to any videoId match if YouTube changed markup slightly
  if (candidates.length === 0) {
    const genericRegex = /"videoId":"([A-Za-z0-9_-]{11})"/g;
    while ((match = genericRegex.exec(html)) !== null) {
      const id = match[1];
      if (!seen.has(id)) {
        seen.add(id);
        candidates.push(id);
        if (candidates.length >= 8) break;
      }
    }
  }

  return candidates;
}

async function resolveYouTubeSearchUrl(sourceUrl, queryText) {
  const safeUrl = validateYouTubeUrl(
    sourceUrl || `https://www.youtube.com/results?search_query=${encodeURIComponent(queryText || '')}`
  );

  if (!safeUrl) {
    return {
      videoId: null,
      candidates: [],
      sourceUrl: null,
      error: 'Invalid or non-YouTube URL',
      cached: false,
    };
  }

  // Direct watch/youtu.be link
  const directId = extractDirectVideoId(safeUrl);
  if (directId) {
    return {
      videoId: directId,
      candidates: [directId],
      sourceUrl: safeUrl,
      cached: true,
      direct: true,
    };
  }

  // Persistent cache hit (30-day TTL)
  const cached = ytCache[safeUrl];
  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
  if (
    cached &&
    Array.isArray(cached.candidates) &&
    cached.candidates.length > 0 &&
    Date.now() - (cached.resolvedAt || 0) < THIRTY_DAYS_MS
  ) {
    return {
      videoId: cached.candidates[0],
      candidates: cached.candidates,
      sourceUrl: safeUrl,
      resolvedAt: cached.resolvedAt,
      cached: true,
    };
  }

  // Fetch search results page server-side (no API key required)
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(safeUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (!response.ok) {
      throw new Error(`YouTube responded with status ${response.status}`);
    }

    const html = await response.text();
    const candidates = extractVideoCandidatesFromHtml(html);

    if (candidates.length === 0) {
      return {
        videoId: null,
        candidates: [],
        sourceUrl: safeUrl,
        error: 'No playable video ID found in search results',
        cached: false,
      };
    }

    const entry = {
      videoId: candidates[0],
      candidates,
      query: queryText || '',
      resolvedAt: Date.now(),
    };
    ytCache[safeUrl] = entry;
    saveJsonFile(CACHE_PATH, ytCache);

    return {
      videoId: entry.videoId,
      candidates: entry.candidates,
      sourceUrl: safeUrl,
      resolvedAt: entry.resolvedAt,
      cached: false,
    };
  } catch (err) {
    return {
      videoId: null,
      candidates: [],
      sourceUrl: safeUrl,
      error: err.name === 'AbortError' ? 'YouTube lookup timed out' : err.message,
      offline: true,
      cached: false,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function computeFeedbackStats(events) {
  const total = events.length;
  const confirmed = events.filter((e) => e.confirmed).length;
  const corrected = total - confirmed;
  const accuracy = total > 0 ? Number(((confirmed / total) * 100).toFixed(1)) : null;

  // Lightweight additive probability bias derived from user corrections.
  // Each time a user corrects predicted -> actual, gently nudge actual up and predicted down.
  const bias = {};
  for (const mood of VALID_MOODS) {
    bias[mood] = 0;
  }

  const confusion = {};
  for (const ev of events) {
    const pred = ev.predictedMood;
    const actual = ev.correctedMood || ev.predictedMood;
    if (!VALID_MOODS.includes(pred) || !VALID_MOODS.includes(actual)) continue;

    const key = `${pred}->${actual}`;
    confusion[key] = (confusion[key] || 0) + 1;

    if (!ev.confirmed && pred !== actual) {
      bias[actual] = Number(Math.min(0.28, bias[actual] + 0.04).toFixed(3));
      bias[pred] = Number(Math.max(-0.22, bias[pred] - 0.03).toFixed(3));
    }
  }

  return {
    total,
    confirmed,
    corrected,
    accuracy,
    bias,
    confusion,
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(reqPath, res) {
  const normalized = reqPath === '/' ? '/index.html' : reqPath;
  let decoded;
  try {
    decoded = decodeURIComponent(normalized);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const safePath = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(fullPath).pipe(res);
  });
}

function csvEscape(val) {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        status: 'ok',
        dataset: 'mood_songs_300.csv',
        totalSongs: SONGS.length,
        moodCounts: MOOD_COUNTS,
        cachedYouTubeResolutions: Object.keys(ytCache).length,
        feedbackCount: feedbackLog.length,
      });
    }

    if (pathname === '/api/moods' && req.method === 'GET') {
      const moods = VALID_MOODS.map((m) => ({
        ...MOOD_META[m],
        count: MOOD_COUNTS[m] || 0,
      }));
      return sendJson(res, 200, { moods, totalSongs: SONGS.length });
    }

    if (pathname === '/api/songs' && req.method === 'GET') {
      const moodParam = (reqUrl.searchParams.get('mood') || '').trim();
      const qParam = (reqUrl.searchParams.get('q') || '').trim().toLowerCase();

      let filtered = SONGS;
      if (moodParam && moodParam.toLowerCase() !== 'all') {
        filtered = filtered.filter((s) => s.mood.toLowerCase() === moodParam.toLowerCase());
      }
      if (qParam) {
        filtered = filtered.filter(
          (s) =>
            s.songName.toLowerCase().includes(qParam) ||
            s.title.toLowerCase().includes(qParam) ||
            s.artist.toLowerCase().includes(qParam) ||
            s.mood.toLowerCase().includes(qParam)
        );
      }

      return sendJson(res, 200, {
        total: filtered.length,
        datasetTotal: SONGS.length,
        moods: VALID_MOODS,
        songs: filtered,
      });
    }

    if (pathname === '/api/resolve' && req.method === 'GET') {
      const targetUrl = reqUrl.searchParams.get('url') || '';
      const q = reqUrl.searchParams.get('q') || '';
      if (!targetUrl && !q) {
        return sendJson(res, 400, { error: 'Missing url or q query parameter' });
      }
      const result = await resolveYouTubeSearchUrl(targetUrl, q);
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/feedback' && req.method === 'GET') {
      const stats = computeFeedbackStats(feedbackLog);
      return sendJson(res, 200, {
        stats,
        recent: feedbackLog.slice(-25).reverse(),
      });
    }

    if (pathname === '/api/feedback' && req.method === 'POST') {
      const body = await readRequestBody(req);
      const predictedMood = String(body.predictedMood || '').trim();
      const correctedMood = String(body.correctedMood || predictedMood).trim();
      const confirmed = Boolean(body.confirmed);

      if (!VALID_MOODS.includes(predictedMood) || !VALID_MOODS.includes(correctedMood)) {
        return sendJson(res, 400, { error: 'Invalid mood label' });
      }

      const event = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        predictedMood,
        correctedMood,
        confirmed,
        songName: body.songName ? String(body.songName).slice(0, 180) : null,
        rawProbabilities: body.rawProbabilities || null,
        features: body.features || null,
      };

      feedbackLog.push(event);
      if (feedbackLog.length > 500) {
        feedbackLog = feedbackLog.slice(-500);
      }
      saveJsonFile(FEEDBACK_PATH, feedbackLog);

      const stats = computeFeedbackStats(feedbackLog);
      return sendJson(res, 201, { saved: true, event, stats });
    }

    if (pathname === '/api/feedback' && req.method === 'DELETE') {
      feedbackLog = [];
      saveJsonFile(FEEDBACK_PATH, feedbackLog);
      return sendJson(res, 200, { cleared: true, stats: computeFeedbackStats(feedbackLog) });
    }

    if (pathname === '/api/export/feedback' && req.method === 'GET') {
      const header = 'id,timestamp,predictedMood,correctedMood,confirmed,songName,mar,ear,browRaise,browFurrow,smileLift\n';
      const rows = feedbackLog
        .map((e) => {
          const f = e.features || {};
          return [
            e.id,
            e.timestamp,
            e.predictedMood,
            e.correctedMood,
            e.confirmed,
            e.songName || '',
            f.mar ?? '',
            f.ear ?? '',
            f.browRaise ?? '',
            f.browFurrow ?? '',
            f.smileLift ?? '',
          ]
            .map(csvEscape)
            .join(',');
        })
        .join('\n');

      const csv = header + rows;
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="moodsense_feedback_log.csv"',
        'Content-Length': Buffer.byteLength(csv),
      });
      res.end(csv);
      return;
    }

    if (pathname === '/api/spotify-template' && req.method === 'GET') {
      return sendJson(res, 200, {
        note: 'Optional Spotify Web API / Web Playback SDK integration template. Requires a Spotify Developer App and Premium account for in-browser playback.',
        playlists: {
          Happy: '37i9dQZF1DXdPec7aLTmlC',
          Sad: '37i9dQZF1DX7qK8ma5wgG1',
          Neutral: '37i9dQZF1DX4sWSpwq3LiO',
          Disguised: '37i9dQZF1DX6GJXiuZRisr',
          Angry: '37i9dQZF1DX1tyCD9QhIWF',
          Surprised: '37i9dQZF1DX0BcQWzuB7ZO',
        },
      });
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'API endpoint not found' });
    }

    return serveStaticFile(pathname, res);
  } catch (err) {
    console.error('[server error]', err);
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════════════════════╗');
  console.log('  ║  MoodSense AI — Emotion-Aware Music Dashboard            ║');
  console.log(`  ║  Local URL : http://localhost:${PORT}                       ║`);
  console.log(`  ║  Dataset   : ${SONGS.length} songs loaded from mood_songs_300.csv     ║`);
  console.log(`  ║  Moods     : ${VALID_MOODS.join(', ')} ║`);
  console.log('  ╚══════════════════════════════════════════════════════════╝');
  console.log('');
});
