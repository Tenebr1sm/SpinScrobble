import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  ImageBackground,
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  MD3DarkTheme,
  MD3LightTheme,
  Provider as PaperProvider,
  Snackbar,
  Surface,
  Text,
} from 'react-native-paper';

import { API_URL } from './config';
import EventsBox from './components/EventsBox';
import HeaderControls from './components/HeaderControls';
import HistoryCard from './components/HistoryCard';
import AudioVisualizer from './components/AudioVisualizer';
import LastFmAuthBar from './components/LastFmAuthBar';
import LyricsCard from './components/LyricsCard';
import NowPlayingCard from './components/NowPlayingCard';
import RecommendationsBar from './components/RecommendationsBar';
import SettingsCard from './components/SettingsCard';
import WaitingCard from './components/WaitingCard';
import { useLastFmAuth } from './hooks/useLastFmAuth';
import { useTrackPoller } from './hooks/useTrackPoller';

const DEFAULT_WIDGETS = {
  showLyrics: true,
  showVisualizer: true,
  showRecommendations: true,
  showEvents: false,
};

const ACCENT_OPTIONS = [
  { key: 'auto', label: 'Album Auto', dark: '#d0bcff', light: '#6750a4', darkContainer: '#4f378b', lightContainer: '#eaddff' },
  { key: 'lavender', label: 'Lavender', dark: '#d0bcff', light: '#6750a4', darkContainer: '#4f378b', lightContainer: '#eaddff' },
  { key: 'indigo', label: 'Indigo', dark: '#818cf8', light: '#4338ca', darkContainer: '#312e81', lightContainer: '#e0e7ff' },
  { key: 'ocean', label: 'Ocean', dark: '#60a5fa', light: '#1d4ed8', darkContainer: '#1e3a8a', lightContainer: '#dbeafe' },
  { key: 'cyan', label: 'Cyan', dark: '#22d3ee', light: '#0e7490', darkContainer: '#164e63', lightContainer: '#cffafe' },
  { key: 'teal', label: 'Teal', dark: '#2dd4bf', light: '#0f766e', darkContainer: '#134e4a', lightContainer: '#ccfbf1' },
  { key: 'emerald', label: 'Emerald', dark: '#34d399', light: '#047857', darkContainer: '#065f46', lightContainer: '#d1fae5' },
  { key: 'lime', label: 'Lime', dark: '#a3e635', light: '#4d7c0f', darkContainer: '#365314', lightContainer: '#ecfccb' },
  { key: 'gold', label: 'Gold', dark: '#fbbf24', light: '#b45309', darkContainer: '#78350f', lightContainer: '#fef3c7' },
  { key: 'coral', label: 'Coral', dark: '#fb923c', light: '#c2410c', darkContainer: '#7c2d12', lightContainer: '#ffedd5' },
  { key: 'crimson', label: 'Crimson', dark: '#f87171', light: '#b91c1c', darkContainer: '#7f1d1d', lightContainer: '#fee2e2' },
  { key: 'rose', label: 'Rose', dark: '#fb7185', light: '#be123c', darkContainer: '#881337', lightContainer: '#ffe4e6' },
  { key: 'magenta', label: 'Magenta', dark: '#e879f9', light: '#a21caf', darkContainer: '#701a75', lightContainer: '#fae8ff' },
  { key: 'mono', label: 'Monochrome', dark: '#ffffff', light: '#111111', darkContainer: '#2a2a2e', lightContainer: '#e4e4e7' },
];

function buildAccentFromHex(hex) {
  return {
    dark: mixHex(hex, '#ffffff', 0.25),
    light: mixHex(hex, '#000000', 0.22),
    darkContainer: mixHex(hex, '#000000', 0.55),
    lightContainer: mixHex(hex, '#ffffff', 0.78),
  };
}

function hexToRgb(hex) {
  const clean = (hex || '').replace('#', '');
  if (clean.length !== 6) return { r: 208, g: 188, b: 255 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function mixHex(baseHex, tintHex, amount) {
  const a = hexToRgb(baseHex);
  const b = hexToRgb(tintHex);
  const r = Math.round(a.r + (b.r - a.r) * amount);
  const g = Math.round(a.g + (b.g - a.g) * amount);
  const bl = Math.round(a.b + (b.b - a.b) * amount);
  return `#${[r, g, bl].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

function hexToRgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getContrastText(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? '#000000' : '#ffffff';
}

function buildMaterialYouTheme(baseTheme, accent, isDark, surfaceStyle = 'solid') {
  const primary = isDark ? accent.dark : accent.light;
  const onPrimary = getContrastText(primary);
  const secondaryContainer = isDark ? accent.darkContainer : accent.lightContainer;
  const onSecondaryContainer = isDark ? '#f4f4f5' : '#18181b';

  if (surfaceStyle === 'highContrast') {
    if (isDark) {
      return {
        ...baseTheme,
        colors: {
          ...baseTheme.colors,
          primary,
          onPrimary,
          secondaryContainer: mixHex('#000000', primary, 0.24),
          onSecondaryContainer,
          background: '#000000',
          surface: '#050505',
          surfaceVariant: '#121212',
          onSurface: '#ffffff',
          onBackground: '#ffffff',
          outline: '#ffffff',
          outlineVariant: 'rgba(255,255,255,0.45)',
          elevation: {
            level0: 'transparent',
            level1: '#0a0a0a',
            level2: '#0f0f0f',
            level3: '#141414',
            level4: '#181818',
            level5: '#1c1c1c',
          },
        },
      };
    }

    return {
      ...baseTheme,
      colors: {
        ...baseTheme.colors,
        primary,
        onPrimary,
        secondaryContainer: mixHex('#ffffff', primary, 0.2),
        onSecondaryContainer,
        background: '#ffffff',
        surface: '#ffffff',
        surfaceVariant: '#f0f0f0',
        onSurface: '#000000',
        onBackground: '#000000',
        outline: '#000000',
        outlineVariant: 'rgba(0,0,0,0.45)',
        elevation: {
          level0: 'transparent',
          level1: '#ffffff',
          level2: '#f7f7f7',
          level3: '#f0f0f0',
          level4: '#eaeaea',
          level5: '#e3e3e3',
        },
      },
    };
  }

  if (surfaceStyle === 'glass') {
    if (isDark) {
      const tint = mixHex('#121218', primary, 0.14);
      return {
        ...baseTheme,
        colors: {
          ...baseTheme.colors,
          primary,
          onPrimary,
          secondaryContainer: hexToRgba(primary, 0.24),
          onSecondaryContainer,
          background: mixHex('#0b0b10', primary, 0.08),
          surface: hexToRgba(tint, 0.52),
          surfaceVariant: hexToRgba(tint, 0.62),
          outline: 'rgba(255,255,255,0.28)',
          outlineVariant: 'rgba(255,255,255,0.16)',
          elevation: {
            level0: 'transparent',
            level1: hexToRgba(tint, 0.48),
            level2: hexToRgba(tint, 0.56),
            level3: hexToRgba(tint, 0.66),
            level4: hexToRgba(tint, 0.74),
            level5: hexToRgba(tint, 0.8),
          },
        },
      };
    }

    const tint = mixHex('#ffffff', primary, 0.08);
    return {
      ...baseTheme,
      colors: {
        ...baseTheme.colors,
        primary,
        onPrimary,
        secondaryContainer: hexToRgba(primary, 0.18),
        onSecondaryContainer,
        background: mixHex('#f5f5f8', primary, 0.05),
        surface: hexToRgba(tint, 0.62),
        surfaceVariant: hexToRgba(tint, 0.72),
        outline: 'rgba(0,0,0,0.22)',
        outlineVariant: 'rgba(0,0,0,0.12)',
        elevation: {
          level0: 'transparent',
          level1: hexToRgba(tint, 0.56),
          level2: hexToRgba(tint, 0.64),
          level3: hexToRgba(tint, 0.72),
          level4: hexToRgba(tint, 0.78),
          level5: hexToRgba(tint, 0.84),
        },
      },
    };
  }

  if (isDark) {
    const bgBase = '#0e0e11';
    const surfBase = '#141418';
    return {
      ...baseTheme,
      colors: {
        ...baseTheme.colors,
        primary,
        onPrimary,
        secondaryContainer,
        onSecondaryContainer,
        background: mixHex(bgBase, primary, 0.06),
        surface: mixHex(surfBase, primary, 0.09),
        surfaceVariant: mixHex('#1d1d22', primary, 0.16),
        outline: mixHex('#52525b', primary, 0.25),
        outlineVariant: mixHex('#303038', primary, 0.22),
        elevation: {
          level0: 'transparent',
          level1: mixHex(surfBase, primary, 0.11),
          level2: mixHex('#18181d', primary, 0.14),
          level3: mixHex('#1c1c22', primary, 0.17),
          level4: mixHex('#1f1f26', primary, 0.19),
          level5: mixHex('#23232b', primary, 0.22),
        },
      },
    };
  }

  const bgBase = '#fafafa';
  const surfBase = '#ffffff';
  return {
    ...baseTheme,
    colors: {
      ...baseTheme.colors,
      primary,
      onPrimary,
      secondaryContainer,
      onSecondaryContainer,
      background: mixHex(bgBase, primary, 0.05),
      surface: mixHex(surfBase, primary, 0.03),
      surfaceVariant: mixHex('#f2f2f5', primary, 0.12),
      outline: mixHex('#71717a', primary, 0.2),
      outlineVariant: mixHex('#e4e4e7', primary, 0.25),
      elevation: {
        level0: 'transparent',
        level1: mixHex(surfBase, primary, 0.05),
        level2: mixHex(surfBase, primary, 0.08),
        level3: mixHex(surfBase, primary, 0.11),
        level4: mixHex(surfBase, primary, 0.13),
        level5: mixHex(surfBase, primary, 0.15),
      },
    },
  };
}

function extractDominantAccent(imageUrl) {
  return new Promise((resolve) => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !imageUrl) {
      resolve(null);
      return;
    }

    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 32;
        const canvas = window.document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Pick the most vibrant color bucket (avoid near-black/white/grey)
        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (r + g + b) / 3;
          if (lum < 25 || lum > 235) continue;

          const key = `${r >> 5},${g >> 5},${b >> 5}`;
          const prev = buckets.get(key) || { weight: 0, r: 0, g: 0, b: 0 };
          const weight = 0.25 + sat * sat * 3;
          prev.weight += weight;
          prev.r += r * weight;
          prev.g += g * weight;
          prev.b += b * weight;
          buckets.set(key, prev);
        }

        let best = null;
        for (const bucket of buckets.values()) {
          if (!best || bucket.weight > best.weight) best = bucket;
        }
        if (!best || best.weight === 0) return resolve(null);

        const r = Math.round(best.r / best.weight);
        const g = Math.round(best.g / best.weight);
        const b = Math.round(best.b / best.weight);

        const mix = (c, target, amt) => Math.round(c + (target - c) * amt);
        const toHex = (rr, gg, bb) =>
          `#${[rr, gg, bb].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;

        // Ensure readable contrast in both dark and light modes
        const dark = toHex(mix(r, 255, 0.3), mix(g, 255, 0.3), mix(b, 255, 0.3));
        const light = toHex(mix(r, 0, 0.25), mix(g, 0, 0.25), mix(b, 0, 0.25));
        const darkContainer = toHex(mix(r, 0, 0.55), mix(g, 0, 0.55), mix(b, 0, 0.55));
        const lightContainer = toHex(mix(r, 255, 0.78), mix(g, 255, 0.78), mix(b, 255, 0.78));

        resolve({ dark, light, darkContainer, lightContainer });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

const DEFAULT_APPEARANCE = {
  accent: 'lavender',
  surfaceStyle: 'solid',
  bgOpacity: 'medium',
  bgBlur: 'medium',
  lyricsSize: 'normal',
  lyricsWidth: 340,
  lyricsAnimations: true,
};

const DEFAULT_VISUALIZER = {
  style: 'bars',
  sensitivity: 'normal',
  color: null,
  barCount: 32,
  bottomHeight: 62,
  delaySeconds: 0,
  showDb: true,
  placement: 'bottom',
};

const BG_OPACITY_MAP = {
  off: { dark: 0, light: 0 },
  low: { dark: 0.12, light: 0.08 },
  medium: { dark: 0.22, light: 0.14 },
  high: { dark: 0.38, light: 0.24 },
};

const BG_BLUR_MAP = {
  sharp: 24,
  medium: 65,
  soft: 100,
};

export default function App() {
  const {
    track,
    history,
    clearHistory,
    connectionError,
    loading,
    statusPhase,
    isPolling,
    togglePolling,
    refreshTrack,
    selectAlbumPreference,
    resetAlbumPreference,
    selectArtistPreference,
    resetArtistPreference,
    selectTitlePreference,
    resetTitlePreference,
    selectArtworkPreference,
    resetArtworkPreference,
    selectDiscogsPressing,
    snackbarMessage,
    setSnackbarMessage,
  } = useTrackPoller();

  const [discogsStatus, setDiscogsStatus] = useState({
    username: '',
    hasToken: false,
    count: 0,
    syncedAt: null,
  });

  useEffect(() => {
    fetch(`${API_URL}/api/discogs/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setDiscogsStatus(data);
      })
      .catch(() => {});
  }, []);

  const syncDiscogsCollection = async ({ username, token }) => {
    try {
      const response = await fetch(`${API_URL}/api/discogs/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, token }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return { error: data?.error || 'Could not sync Discogs collection' };
      }
      setDiscogsStatus({
        username: data.username || username,
        hasToken: Boolean(data.hasToken),
        count: Number(data.count) || 0,
        syncedAt: data.syncedAt || Date.now(),
      });
      setSnackbarMessage(`Synced ${data.count || 0} Discogs releases!`);
      return data;
    } catch {
      return { error: 'Could not reach backend to sync Discogs.' };
    }
  };

  const {
    loggedIn,
    username,
    configured,
    authLoading,
    waitingForApproval,
    login,
    logout,
  } = useLastFmAuth(setSnackbarMessage);

  const { width } = useWindowDimensions();
  const isDesktop = width >= 960;
  const topControlSize = width >= 1400 ? 44 : isDesktop ? 40 : 36;
  const topIconSize = width >= 1400 ? 22 : isDesktop ? 20 : 18;
  const topFontSize = width >= 1400 ? 14 : 13;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [lyricsCollapsed, setLyricsCollapsed] = useState(false);
  const [sheepMode, setSheepMode] = useState(false);
  const [lyricsMode, setLyricsMode] = useState('synced');
  const [collapseSuites, setCollapseSuites] = useState(true);
  const hostHydratedRef = useRef(false);
  const syncTimerRef = useRef(null);
  const lastLambToastRef = useRef(null);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('spinscrobble_dark_mode');
      return saved !== null ? JSON.parse(saved) : true;
    }
    return true;
  });

  const [widgets, setWidgets] = useState(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const saved = window.localStorage.getItem('spinscrobble_widgets');
        if (saved) {
          return { ...DEFAULT_WIDGETS, ...JSON.parse(saved) };
        }
      } catch {
        // Ignore malformed localStorage value
      }
    }
    return DEFAULT_WIDGETS;
  });

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.localStorage.setItem('spinscrobble_dark_mode', JSON.stringify(isDarkMode));
    }
  }, [isDarkMode]);

  const [appearance, setAppearance] = useState(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const saved = window.localStorage.getItem('spinscrobble_appearance');
        if (saved) {
          return { ...DEFAULT_APPEARANCE, ...JSON.parse(saved) };
        }
      } catch {
        // Ignore malformed localStorage value
      }
    }
    return DEFAULT_APPEARANCE;
  });

  const [visualizerConfig, setVisualizerConfig] = useState(DEFAULT_VISUALIZER);

  // Hydrate all settings from the host so PC, phone, and tablet stay synced
  useEffect(() => {
    let active = true;
    const loadHostSettings = async () => {
      try {
        const response = await fetch(`${API_URL}/api/app-state`);
        if (!response.ok) return;
        const data = await response.json();
        const s = data?.settings;
        if (!active || !s || typeof s !== 'object') return;

        if (typeof s.isDarkMode === 'boolean') setIsDarkMode(s.isDarkMode);
        if (s.widgets && typeof s.widgets === 'object') {
          setWidgets({ ...DEFAULT_WIDGETS, ...s.widgets });
        }
        if (s.appearance && typeof s.appearance === 'object') {
          setAppearance({ ...DEFAULT_APPEARANCE, ...s.appearance });
        }
        if (s.visualizer && typeof s.visualizer === 'object') {
          setVisualizerConfig({ ...DEFAULT_VISUALIZER, ...s.visualizer });
        }
        if (s.lyricsMode === 'plain' || s.lyricsMode === 'synced') {
          setLyricsMode(s.lyricsMode);
        }
        if (typeof s.collapseSuites === 'boolean') {
          setCollapseSuites(s.collapseSuites);
        }
      } catch {
        // Backend offline; keep defaults in memory
      } finally {
        if (active) hostHydratedRef.current = true;
      }
    };

    loadHostSettings();
    return () => {
      active = false;
    };
  }, []);

  // Persist setting changes back to the host (debounced slightly for smooth sliders)
  useEffect(() => {
    if (!hostHydratedRef.current) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);

    syncTimerRef.current = setTimeout(() => {
      fetch(`${API_URL}/api/app-state/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isDarkMode,
          widgets,
          appearance,
          visualizer: visualizerConfig,
          lyricsMode,
          collapseSuites,
        }),
      }).catch(() => {});
    }, 180);

    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [isDarkMode, widgets, appearance, visualizerConfig, lyricsMode, collapseSuites]);

  useEffect(() => {
    const isLamb = /the lamb lies down on broadway/i.test(track?.album || '');
    const trackKey = track ? `${track.artist}|${track.title}` : null;
    if (isLamb && trackKey && lastLambToastRef.current !== trackKey) {
      lastLambToastRef.current = trackKey;
      setSnackbarMessage('It is Rael. It is real. 🐑');
    } else if (!track) {
      lastLambToastRef.current = null;
    }
  }, [track, setSnackbarMessage]);

  // Subtle easter egg: type "sheep" or "baa" anywhere (outside inputs) for 12s of sheep visualizer
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    let typed = '';
    let sheepTimer = null;

    const onKeyDown = (e) => {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
      if (!e.key || e.key.length !== 1) return;

      typed = (typed + e.key.toLowerCase()).slice(-8);
      if (typed.endsWith('sheep') || typed.endsWith('baa')) {
        typed = '';
        setSheepMode(true);
        setSnackbarMessage('Baa! 🐑');
        if (sheepTimer) clearTimeout(sheepTimer);
        sheepTimer = setTimeout(() => setSheepMode(false), 12000);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (sheepTimer) clearTimeout(sheepTimer);
    };
  }, [setSnackbarMessage]);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.localStorage.setItem('spinscrobble_widgets', JSON.stringify(widgets));
    }
  }, [widgets]);

  const [albumAccent, setAlbumAccent] = useState(null);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.localStorage.setItem('spinscrobble_appearance', JSON.stringify(appearance));
    }
  }, [appearance]);

  useEffect(() => {
    let active = true;
    if (!track?.artworkUrl) {
      setAlbumAccent(null);
      return;
    }
    extractDominantAccent(track.artworkUrl).then((palette) => {
      if (active) setAlbumAccent(palette);
    });
    return () => {
      active = false;
    };
  }, [track?.artworkUrl]);

  const activeAccent =
    appearance.accent === 'auto' && albumAccent
      ? albumAccent
      : appearance.accent === 'custom' && appearance.customHex
      ? buildAccentFromHex(appearance.customHex)
      : ACCENT_OPTIONS.find((opt) => opt.key === appearance.accent) || ACCENT_OPTIONS[0];
  const baseTheme = isDarkMode ? MD3DarkTheme : MD3LightTheme;
  const customTheme = buildMaterialYouTheme(
    baseTheme,
    activeAccent,
    isDarkMode,
    appearance.surfaceStyle || 'solid'
  );
  const bgOpacityValue =
    (BG_OPACITY_MAP[appearance.bgOpacity] || BG_OPACITY_MAP.medium)[isDarkMode ? 'dark' : 'light'];
  const bgBlurRadius = BG_BLUR_MAP[appearance.bgBlur] ?? BG_BLUR_MAP.medium;

  const openLastFmTrack = (targetTrack) => {
    if (!targetTrack) return;
    const url = `https://www.last.fm/music/${encodeURIComponent(
      targetTrack.artist
    )}/_/${encodeURIComponent(targetTrack.title)}`;
    Linking.openURL(url);
  };

  const openDiscogsRelease = (targetTrack) => {
    if (!targetTrack) return;
    if (targetTrack.discogsPressing?.url) {
      Linking.openURL(targetTrack.discogsPressing.url);
      return;
    }
    const artistName = String(targetTrack.artist || '').trim();
    const rawAlbum = String(targetTrack.album || '').trim();
    // Collapse numbered/subtitled self-titled names like "Peter Gabriel 1: Car" to
    // "Peter Gabriel" for Discogs search without changing displayed/scrobbled titles.
    const escapedArtist = artistName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isSelfTitledVariant =
      artistName &&
      rawAlbum &&
      (new RegExp(`^${escapedArtist}\\s*(?:(?:[1-9]|i{1,3}|iv|vi{0,3})\\s*)?[:\\-–—(]`, 'i').test(rawAlbum) ||
        new RegExp(`^${escapedArtist}\\s+(?:[1-9]|i{1,3}|iv|vi{0,3})$`, 'i').test(rawAlbum));
    const searchAlbum = isSelfTitledVariant ? artistName : rawAlbum;
    const yearHint = isSelfTitledVariant && targetTrack.releaseDate
      ? ` ${String(targetTrack.releaseDate).slice(0, 4)}`
      : '';
    const query = searchAlbum
      ? isSelfTitledVariant
        ? `${artistName}${yearHint}`
        : `${artistName} ${searchAlbum}`
      : `${artistName} ${targetTrack.title}`;
    const url = `https://www.discogs.com/search/?q=${encodeURIComponent(
      query.trim()
    )}&type=release`;
    Linking.openURL(url);
  };

  const isWaitingScreen = !track || statusPhase === 'waiting';
  const showBottomVisualizer = Boolean(
    widgets.showVisualizer && (visualizerConfig.placement || 'bottom') === 'bottom'
  );
  const bottomVisHeight = Math.max(
    32,
    Math.min(180, Number(visualizerConfig.bottomHeight) || 62)
  );
  const showCardVisualizer = Boolean(widgets.showVisualizer && !showBottomVisualizer);
  const hasRightSidebar = Boolean(widgets.showRecommendations || widgets.showEvents);
  const showLyricsWidget = Boolean(widgets.showLyrics && !isWaitingScreen);
  const showLeftLyricsSlot = showLyricsWidget && width >= 1200;
  const showLeftLyricsPanel = showLeftLyricsSlot && !lyricsCollapsed;
  const maxAllowedLyricsWidth = Math.max(280, Math.min(520, Math.round(width * 0.4)));
  const desiredLyricsWidth = Math.max(260, Math.min(520, Number(appearance.lyricsWidth) || 340));
  const leftPanelWidth = showLeftLyricsPanel
    ? Math.min(desiredLyricsWidth, maxAllowedLyricsWidth)
    : 0;
  const showDesktopRow = isDesktop && !isWaitingScreen && hasRightSidebar;
  const onlyRecommendations = widgets.showRecommendations && !widgets.showEvents;
  const onlyEvents = widgets.showEvents && !widgets.showRecommendations;
  const containerMaxWidth = showDesktopRow && hasRightSidebar ? 884 : 560;
  const leftClearance = showLeftLyricsPanel ? leftPanelWidth + 48 : 20;
  const centeredLeftEdge = (width - containerMaxWidth) / 2;
  const dynamicPaddingLeft = showLeftLyricsPanel
    ? centeredLeftEdge >= leftClearance
      ? 20
      : leftClearance
    : 20;

  return (
    <PaperProvider
      theme={customTheme}
      settings={{ icon: () => null }}
    >
      <Surface style={{ flex: 1 }}>
        {/* Dynamic Blurred Album Cover Background (isolated GPU layer so visualizer never re-blurs it) */}
        {track?.artworkUrl && !isWaitingScreen && bgOpacityValue > 0 ? (
          <View
            pointerEvents="none"
            style={{
              position: Platform.OS === 'web' ? 'fixed' : 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              overflow: 'hidden',
              zIndex: 0,
              opacity: bgOpacityValue,
              transform: [{ translateZ: 0 }],
            }}
          >
            <ImageBackground
              source={{ uri: track.artworkUrl }}
              blurRadius={bgBlurRadius}
              style={{
                width: '100%',
                height: '100%',
              }}
            />
          </View>
        ) : null}

        <SafeAreaView style={{ flex: 1 }}>
          <StatusBar style={isDarkMode ? 'light' : 'dark'} />

          {/* Floating Left Lyrics Bubble + Collapse Handle on Wide Screens */}
          {showLeftLyricsSlot ? (
            showLeftLyricsPanel ? (
              <View
                style={{
                  position: Platform.OS === 'web' ? 'fixed' : 'absolute',
                  top: 24,
                  left: 24,
                  bottom: showBottomVisualizer ? bottomVisHeight + 22 : 24,
                  width: leftPanelWidth,
                  zIndex: 15,
                }}
              >
                <LyricsCard
                  track={track}
                  fullHeight
                  textSize={appearance.lyricsSize}
                  animate={appearance.lyricsAnimations !== false}
                  lyricsMode={lyricsMode}
                  onChangeLyricsMode={setLyricsMode}
                />
                <Pressable
                  accessibilityLabel="Collapse lyrics"
                  onPress={() => setLyricsCollapsed(true)}
                  style={({ pressed, hovered }) => ({
                    position: 'absolute',
                    right: -18,
                    top: '50%',
                    marginTop: -28,
                    width: 22,
                    height: 56,
                    borderTopRightRadius: 12,
                    borderBottomRightRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: 1,
                    borderLeftWidth: 0,
                    borderColor: customTheme.colors.outlineVariant,
                    backgroundColor: hovered
                      ? customTheme.colors.secondaryContainer
                      : customTheme.colors.elevation.level3,
                    opacity: pressed ? 0.72 : 1,
                    zIndex: 16,
                  })}
                >
                  <Text variant="labelLarge" style={{ fontWeight: 'bold' }}>
                    ‹
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityLabel="Show lyrics"
                onPress={() => setLyricsCollapsed(false)}
                style={({ pressed, hovered }) => ({
                  position: Platform.OS === 'web' ? 'fixed' : 'absolute',
                  left: 0,
                  top: '50%',
                  marginTop: -36,
                  paddingVertical: 14,
                  paddingHorizontal: 10,
                  borderTopRightRadius: 14,
                  borderBottomRightRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderLeftWidth: 0,
                  borderColor: customTheme.colors.outlineVariant,
                  backgroundColor: hovered
                    ? customTheme.colors.secondaryContainer
                    : customTheme.colors.elevation.level2,
                  opacity: pressed ? 0.75 : 1,
                  zIndex: 16,
                })}
              >
                <Text variant="labelMedium" style={{ fontWeight: 'bold' }}>
                  Lyrics ›
                </Text>
              </Pressable>
            )
          ) : null}

          <ScrollView
            style={{ zIndex: 5 }}
            contentContainerStyle={{
              position: 'relative',
              flexGrow: 1,
              justifyContent: 'center',
              paddingVertical: 24,
              paddingBottom: showBottomVisualizer ? bottomVisHeight + 34 : 24,
              paddingHorizontal: 20,
              paddingLeft: dynamicPaddingLeft,
            }}
          >
            {/* Top-Right Controls: Last.fm Account + History + Settings Gear */}
            <View
              style={
                isDesktop
                  ? {
                      position: 'absolute',
                      top: 16,
                      right: 24,
                      zIndex: 20,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                    }
                  : {
                      width: '100%',
                      maxWidth: 560,
                      alignSelf: 'center',
                      flexDirection: 'row',
                      justifyContent: 'flex-end',
                      alignItems: 'center',
                      gap: 10,
                      marginBottom: 8,
                    }
              }
            >
              <LastFmAuthBar
                loggedIn={loggedIn}
                username={username}
                configured={configured}
                authLoading={authLoading}
                waitingForApproval={waitingForApproval}
                controlHeight={topControlSize}
                fontSize={topFontSize}
                onLogin={login}
                onOpenSettings={() => {
                  setHistoryOpen(false);
                  setSettingsOpen(true);
                }}
              />
              <Pressable
                accessibilityLabel={historyOpen ? 'Close history' : 'Open history'}
                onPress={() => {
                  setSettingsOpen(false);
                  setHistoryOpen((prev) => !prev);
                }}
                style={({ pressed, hovered }) => ({
                  height: topControlSize,
                  paddingHorizontal: isDesktop ? 16 : 12,
                  borderRadius: topControlSize / 2,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: historyOpen
                    ? customTheme.colors.primary
                    : isDarkMode
                    ? 'rgba(255,255,255,0.22)'
                    : 'rgba(0,0,0,0.18)',
                  backgroundColor: historyOpen
                    ? customTheme.colors.secondaryContainer
                    : hovered
                    ? isDarkMode
                      ? 'rgba(255,255,255,0.1)'
                      : 'rgba(0,0,0,0.06)'
                    : isDarkMode
                    ? 'rgba(255,255,255,0.05)'
                    : 'rgba(255,255,255,0.6)',
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontSize: topFontSize, fontWeight: '500' }}>
                  {history.length > 0 ? `History · ${history.length}` : 'History'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityLabel={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                onPress={() => setIsDarkMode((prev) => !prev)}
                style={({ pressed, hovered }) => ({
                  width: topControlSize,
                  height: topControlSize,
                  borderRadius: topControlSize / 2,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: isDarkMode
                    ? 'rgba(255,255,255,0.22)'
                    : 'rgba(0,0,0,0.18)',
                  backgroundColor: hovered
                    ? isDarkMode
                      ? 'rgba(255,255,255,0.1)'
                      : 'rgba(0,0,0,0.06)'
                    : isDarkMode
                    ? 'rgba(255,255,255,0.05)'
                    : 'rgba(255,255,255,0.6)',
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontSize: topIconSize, lineHeight: topIconSize + 2 }}>
                  {isDarkMode ? '☀' : '☾'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityLabel={settingsOpen ? 'Close settings' : 'Open settings'}
                onPress={() => {
                  setHistoryOpen(false);
                  setSettingsOpen((prev) => !prev);
                }}
                style={({ pressed, hovered }) => ({
                  width: topControlSize,
                  height: topControlSize,
                  borderRadius: topControlSize / 2,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: settingsOpen
                    ? customTheme.colors.primary
                    : isDarkMode
                    ? 'rgba(255,255,255,0.22)'
                    : 'rgba(0,0,0,0.18)',
                  backgroundColor: settingsOpen
                    ? customTheme.colors.secondaryContainer
                    : hovered
                    ? isDarkMode
                      ? 'rgba(255,255,255,0.1)'
                      : 'rgba(0,0,0,0.06)'
                    : 'transparent',
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontSize: topIconSize + 1, lineHeight: topIconSize + 3 }}>⚙</Text>
              </Pressable>
            </View>

            <View
              style={{
                width: '100%',
                maxWidth: containerMaxWidth,
                alignSelf: 'center',
              }}
            >
              <HeaderControls
                isPolling={isPolling}
                onResumePolling={togglePolling}
              />

              {!isWaitingScreen ? (
                <View
                  style={{
                    flexDirection: showDesktopRow ? 'row' : 'column',
                    alignItems: showDesktopRow ? 'flex-start' : 'stretch',
                    gap: 24,
                  }}
                >
                  {/* Main Column: Now Playing Card */}
                  <View style={{ width: showDesktopRow ? 440 : '100%' }}>
                    <NowPlayingCard
                      track={track}
                      isNewSongBannerVisible={statusPhase === 'detected'}
                      showVisualizer={showCardVisualizer}
                      visualizerConfig={visualizerConfig}
                      sheepMode={sheepMode}
                      onOpenDiscogs={openDiscogsRelease}
                      onOpenLastFm={openLastFmTrack}
                      onSelectAlbum={selectAlbumPreference}
                      onResetAlbum={resetAlbumPreference}
                      onSelectArtist={selectArtistPreference}
                      onResetArtist={resetArtistPreference}
                      onSelectTitle={selectTitlePreference}
                      onResetTitle={resetTitlePreference}
                      onSelectArtwork={selectArtworkPreference}
                      onResetArtwork={resetArtworkPreference}
                      onSelectDiscogsPressing={selectDiscogsPressing}
                    />
                  </View>

                  {/* Right Column on Desktop (or Stacked Below on Mobile) */}
                  {hasRightSidebar ? (
                    <View
                      style={{
                        flex: showDesktopRow ? 1 : 0,
                        minWidth: showDesktopRow ? 0 : undefined,
                        maxWidth: showDesktopRow ? 420 : undefined,
                        width: showDesktopRow ? undefined : '100%',
                        justifyContent: onlyEvents ? 'center' : 'flex-start',
                        gap: 20,
                      }}
                    >
                      {widgets.showRecommendations ? (
                        <RecommendationsBar
                          track={track}
                          expanded={onlyRecommendations}
                        />
                      ) : null}
                      {widgets.showEvents ? (
                        <EventsBox track={track} expanded={onlyEvents} />
                      ) : null}
                    </View>
                  ) : null}

                  {/* Mobile / narrower-screen stacked Lyrics fallback */}
                  {showLyricsWidget && !showLeftLyricsSlot ? (
                    <View style={{ width: '100%' }}>
                      <LyricsCard
                        track={track}
                        textSize={appearance.lyricsSize}
                        animate={appearance.lyricsAnimations !== false}
                        lyricsMode={lyricsMode}
                        onChangeLyricsMode={setLyricsMode}
                      />
                    </View>
                  ) : null}
                </View>
              ) : (
                <WaitingCard
                  loading={loading}
                  isPolling={isPolling}
                  connectionError={connectionError}
                  showVisualizer={showCardVisualizer}
                  visualizerConfig={visualizerConfig}
                  sheepMode={sheepMode}
                  lastFmLoggedIn={loggedIn}
                  lastFmUsername={username}
                  lastFmConfigured={configured}
                  lastFmAuthLoading={authLoading}
                  lastFmWaiting={waitingForApproval}
                  onLastFmLogin={login}
                  onRetry={refreshTrack}
                />
              )}
            </View>
          </ScrollView>

          <HistoryCard
            visible={historyOpen}
            history={history}
            onClear={clearHistory}
            onSelectTrack={openLastFmTrack}
            onClose={() => setHistoryOpen(false)}
          />

          <SettingsCard
            visible={settingsOpen}
            showLyrics={widgets.showLyrics}
            onToggleLyrics={() =>
              setWidgets((prev) => ({
                ...prev,
                showLyrics: !prev.showLyrics,
              }))
            }
            showVisualizer={widgets.showVisualizer}
            onToggleVisualizer={() =>
              setWidgets((prev) => ({
                ...prev,
                showVisualizer: !prev.showVisualizer,
              }))
            }
            visualizerConfig={visualizerConfig}
            onUpdateVisualizer={(patch) =>
              setVisualizerConfig((prev) => ({ ...prev, ...patch }))
            }
            showRecommendations={widgets.showRecommendations}
            onToggleRecommendations={() =>
              setWidgets((prev) => ({
                ...prev,
                showRecommendations: !prev.showRecommendations,
              }))
            }
            showEvents={widgets.showEvents}
            onToggleEvents={() =>
              setWidgets((prev) => ({
                ...prev,
                showEvents: !prev.showEvents,
              }))
            }
            isDarkMode={isDarkMode}
            onToggleTheme={() => setIsDarkMode((prev) => !prev)}
            isPolling={isPolling}
            onTogglePolling={togglePolling}
            collapseSuites={collapseSuites}
            onToggleCollapseSuites={() => setCollapseSuites((prev) => !prev)}
            lastFmLoggedIn={loggedIn}
            lastFmUsername={username}
            lastFmConfigured={configured}
            lastFmAuthLoading={authLoading}
            lastFmWaiting={waitingForApproval}
            onLastFmLogin={login}
            onLastFmLogout={logout}
            appearance={appearance}
            onUpdateAppearance={(patch) =>
              setAppearance((prev) => ({ ...prev, ...patch }))
            }
            accentOptions={ACCENT_OPTIONS}
            activeAccentPreview={albumAccent || ACCENT_OPTIONS[0]}
            discogsStatus={discogsStatus}
            onSyncDiscogs={syncDiscogsCollection}
            onResetWidgets={() => {
              setWidgets(DEFAULT_WIDGETS);
              setAppearance(DEFAULT_APPEARANCE);
              setVisualizerConfig(DEFAULT_VISUALIZER);
              setSnackbarMessage('Settings reset to defaults');
            }}
            onClose={() => setSettingsOpen(false)}
          />

          {showBottomVisualizer && Platform.OS === 'web' ? (
            <View
              pointerEvents="none"
              style={{
                position: 'fixed',
                left: 0,
                right: 0,
                bottom: 0,
                height: bottomVisHeight + 6,
                paddingHorizontal: 8,
                zIndex: 1,
                opacity: 0.9,
              }}
            >
              <AudioVisualizer
                height={bottomVisHeight}
                styleMode={visualizerConfig.style}
                sensitivity={visualizerConfig.sensitivity}
                colorOverride={visualizerConfig.color}
                barCount={visualizerConfig.barCount}
                delaySeconds={visualizerConfig.delaySeconds}
                sheepMode={sheepMode}
                showDb={false}
                fullWidthBottom
              />
            </View>
          ) : null}

          <Snackbar
            visible={Boolean(snackbarMessage)}
            onDismiss={() => setSnackbarMessage('')}
            duration={3500}
            wrapperStyle={{
              position: Platform.OS === 'web' ? 'fixed' : 'absolute',
              top: 16,
              bottom: undefined,
              left: 0,
              right: 0,
              alignItems: 'center',
              zIndex: 200,
              pointerEvents: 'box-none',
            }}
            style={{
              maxWidth: 480,
              width: '92%',
            }}
            action={{
              label: 'Dismiss',
              onPress: () => setSnackbarMessage(''),
            }}
          >
            {snackbarMessage}
          </Snackbar>
        </SafeAreaView>
      </Surface>
    </PaperProvider>
  );
}