const fs = require('fs');
const path = require('path');

const STATE_FILE = path.join(__dirname, 'app-state.json');
const MAX_HISTORY_ENTRIES = 200;

const DEFAULT_STATE = {
  history: [],
  settings: {},
};

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      return {
        history: Array.isArray(parsed?.history) ? parsed.history : [],
        settings: parsed?.settings && typeof parsed.settings === 'object' ? parsed.settings : {},
      };
    }
  } catch (err) {
    console.warn('[StateStore] Failed to read app-state.json:', err.message);
  }
  return { ...DEFAULT_STATE, history: [], settings: {} };
}

let state = loadState();

function persist() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('[StateStore] Failed to save app-state.json:', err.message);
  }
}

function getAppState() {
  return {
    history: state.history,
    settings: state.settings,
  };
}

function addHistoryEntry(track) {
  if (!track?.artist || !track?.title) return null;

  const keyArtist = track.originalArtist || track.artist;
  const keyTitle = track.originalTitle || track.title;
  const confirmedMs = Number(track.confirmedAt) || Date.now();
  const entry = {
    id: `${keyArtist}-${keyTitle}-${confirmedMs}`,
    artist: track.artist,
    originalArtist: track.originalArtist || track.artist,
    title: track.title,
    originalTitle: track.originalTitle || track.title,
    album: track.album || null,
    artworkUrl: track.artworkUrl || null,
    releaseDate: track.releaseDate || null,
    duration: track.duration || null,
    confirmedAtMs: confirmedMs,
  };

  // Avoid duplicate consecutive entries for the same confirmation timestamp
  const top = state.history[0];
  if (top && top.confirmedAtMs === entry.confirmedAtMs && top.originalTitle === entry.originalTitle) {
    return top;
  }

  state.history = [entry, ...state.history].slice(0, MAX_HISTORY_ENTRIES);
  persist();
  return entry;
}

function updateLatestHistoryTrack(track) {
  if (!track || state.history.length === 0) return;

  const baseArtist = (track.originalArtist || track.artist || '').toLowerCase();
  const baseTitle = (track.originalTitle || track.title || '').toLowerCase();

  const top = state.history[0];
  const topArtist = (top.originalArtist || top.artist || '').toLowerCase();
  const topTitle = (top.originalTitle || top.title || '').toLowerCase();

  if (topArtist === baseArtist && topTitle === baseTitle) {
    state.history[0] = {
      ...top,
      artist: track.artist,
      originalArtist: track.originalArtist || top.originalArtist,
      title: track.title,
      originalTitle: track.originalTitle || top.originalTitle,
      album: track.album || null,
      artworkUrl: track.artworkUrl ?? top.artworkUrl,
      releaseDate: track.releaseDate ?? top.releaseDate,
      duration: track.duration ?? top.duration,
    };
    persist();
  }
}

function clearHistory() {
  state.history = [];
  persist();
}

function updateSettings(patch) {
  if (!patch || typeof patch !== 'object') return state.settings;

  const next = { ...state.settings };
  for (const key of ['isDarkMode', 'widgets', 'appearance', 'visualizer', 'lyricsMode', 'collapseSuites']) {
    if (patch[key] === undefined) continue;
    if (patch[key] && typeof patch[key] === 'object' && !Array.isArray(patch[key])) {
      next[key] = { ...(next[key] || {}), ...patch[key] };
    } else {
      next[key] = patch[key];
    }
  }

  state.settings = next;
  persist();
  return state.settings;
}

module.exports = {
  getAppState,
  addHistoryEntry,
  updateLatestHistoryTrack,
  clearHistory,
  updateSettings,
};
