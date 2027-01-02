import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { API_URL } from '../config';

function formatHistoryItem(entry) {
  if (!entry) return entry;
  if (entry.confirmedAt && typeof entry.confirmedAt === 'string') return entry;
  const ts = Number(entry.confirmedAtMs || entry.confirmedAt);
  return {
    ...entry,
    confirmedAt:
      Number.isFinite(ts) && ts > 0
        ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '',
  };
}

export function useTrackPoller() {
  const [track, setTrack] = useState(null);
  const [history, setHistory] = useState([]);
  const [connectionError, setConnectionError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusPhase, setStatusPhase] = useState('waiting'); // 'waiting' | 'detected' | 'playing'
  const [isPolling, setIsPolling] = useState(true);
  const [snackbarMessage, setSnackbarMessage] = useState('');

  const currentTrackKeyRef = useRef(null);
  const transitionTimeoutRef = useRef(null);
  const detectedTimeoutRef = useRef(null);

  const fetchHostHistory = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/app-state`);
      if (!response.ok) return;
      const data = await response.json();
      if (Array.isArray(data?.history)) {
        setHistory(data.history.map(formatHistoryItem));
      }
    } catch {
      // Backend offline; keep current history in memory
    }
  }, []);

  useEffect(() => {
    fetchHostHistory();
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('focus', fetchHostHistory);
      return () => window.removeEventListener('focus', fetchHostHistory);
    }
  }, [fetchHostHistory]);

  const showDetectedThenClean = useCallback((confirmedTrack) => {
    setTrack(confirmedTrack);
    setStatusPhase('detected');
    setSnackbarMessage(
      `New song detected: ${confirmedTrack.title} by ${confirmedTrack.artist}`
    );

    if (detectedTimeoutRef.current) {
      clearTimeout(detectedTimeoutRef.current);
    }
    detectedTimeoutRef.current = setTimeout(() => {
      setStatusPhase('playing');
    }, 5000);
  }, []);

  const refreshTrack = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/current-track`);
      if (!response.ok) {
        throw new Error(`Dashboard API returned ${response.status}`);
      }

      const data = await response.json();
      const incoming = data.track;

      if (!incoming) {
        currentTrackKeyRef.current = null;
        setTrack(null);
        setStatusPhase('waiting');
      } else {
        const keyArtist = incoming.originalArtist || incoming.artist;
        const keyTitle = incoming.originalTitle || incoming.title;
        const incomingKey = `${keyArtist}-${keyTitle}`;
        const previousKey = currentTrackKeyRef.current;

        if (incomingKey !== previousKey) {
          const hadPreviousTrack = previousKey !== null;
          currentTrackKeyRef.current = incomingKey;

          const parsedStart = Number(incoming.confirmedAt);
          const startedAt =
            Number.isFinite(parsedStart) && parsedStart > 0 ? parsedStart : Date.now();
          const confirmedAt = new Date(startedAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          const confirmedTrack = { ...incoming, confirmedAt, startedAt };

          // Pull authoritative history from the host so PC & phone always match
          fetchHostHistory();

          if (transitionTimeoutRef.current) {
            clearTimeout(transitionTimeoutRef.current);
          }

          if (hadPreviousTrack) {
            setStatusPhase('waiting');
            transitionTimeoutRef.current = setTimeout(() => {
              showDetectedThenClean(confirmedTrack);
            }, 2500);
          } else {
            showDetectedThenClean(confirmedTrack);
          }
        } else {
          // Keep metadata in sync when the user overrides the album live
          setTrack((prev) => {
            if (!prev) return prev;
            const parsedStart = Number(incoming.confirmedAt);
            const nextStartedAt =
              Number.isFinite(parsedStart) && parsedStart > 0 ? parsedStart : prev.startedAt;
            if (
              prev.artist === incoming.artist &&
              prev.title === incoming.title &&
              prev.album === incoming.album &&
              prev.artworkUrl === incoming.artworkUrl &&
              prev.duration === incoming.duration &&
              prev.offsetSeconds === incoming.offsetSeconds &&
              prev.releaseDate === incoming.releaseDate &&
              prev.isCustomAlbum === incoming.isCustomAlbum &&
              prev.isCustomArtist === incoming.isCustomArtist &&
              prev.isCustomTitle === incoming.isCustomTitle &&
              prev.isCustomArtwork === incoming.isCustomArtwork &&
              prev.discogsPressing?.id === incoming.discogsPressing?.id &&
              prev.discogsPressing?.pressingLabel === incoming.discogsPressing?.pressingLabel &&
              (prev.discogsPressings?.length || 0) === (incoming.discogsPressings?.length || 0) &&
              prev.startedAt === nextStartedAt
            ) {
              return prev;
            }
            return {
              ...prev,
              artist: incoming.artist,
              originalArtist: incoming.originalArtist ?? prev.originalArtist,
              title: incoming.title,
              originalTitle: incoming.originalTitle ?? prev.originalTitle,
              album: incoming.album,
              artworkUrl: incoming.artworkUrl,
              duration: incoming.duration,
              offsetSeconds: incoming.offsetSeconds,
              releaseDate: incoming.releaseDate,
              albumOptions: incoming.albumOptions ?? prev.albumOptions,
              isCustomAlbum: incoming.isCustomAlbum,
              isCustomArtist: incoming.isCustomArtist,
              isCustomTitle: incoming.isCustomTitle,
              isCustomArtwork: incoming.isCustomArtwork,
              discogsPressings: incoming.discogsPressings ?? prev.discogsPressings,
              discogsPressing: incoming.discogsPressing ?? null,
              startedAt: nextStartedAt,
            };
          });
        }
      }

      setConnectionError(false);
      setLoading(false);
    } catch {
      setConnectionError(true);
      setLoading(false);
    }
  }, [showDetectedThenClean]);

  useEffect(() => {
    refreshTrack();
    if (!isPolling) return;

    const interval = setInterval(refreshTrack, 2000);
    return () => clearInterval(interval);
  }, [isPolling, refreshTrack]);

  useEffect(() => {
    return () => {
      if (transitionTimeoutRef.current) clearTimeout(transitionTimeoutRef.current);
      if (detectedTimeoutRef.current) clearTimeout(detectedTimeoutRef.current);
    };
  }, []);

  const togglePolling = () => {
    setIsPolling((prev) => {
      const next = !prev;
      setSnackbarMessage(next ? 'Live polling resumed' : 'Live polling paused');
      return next;
    });
  };

  const clearHistory = useCallback(async () => {
    setHistory([]);
    try {
      await fetch(`${API_URL}/api/app-state/history`, { method: 'DELETE' });
    } catch {
      setSnackbarMessage('Could not clear host history');
    }
  }, []);

  const selectAlbumPreference = useCallback(async (targetTrack, option) => {
    if (!targetTrack || !option?.album) return false;
    try {
      const response = await fetch(`${API_URL}/api/album-preference`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: targetTrack.artist,
          originalArtist: targetTrack.originalArtist || targetTrack.artist,
          title: targetTrack.title,
          originalTitle: targetTrack.originalTitle || targetTrack.title,
          album: option.album,
          releaseDate: option.releaseDate || null,
          releaseGroupId: option.releaseGroupId || null,
          artworkUrl: option.artworkUrl || null,
          duration: option.duration || null,
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (data.track) {
        setTrack((prev) => (prev ? { ...prev, ...data.track, confirmedAt: prev.confirmedAt } : prev));
        setHistory((prev) =>
          prev.map((entry, idx) =>
            idx === 0 && entry.title === targetTrack.title
              ? { ...entry, artist: data.track.artist, album: data.track.album, artworkUrl: data.track.artworkUrl }
              : entry
          )
        );
      }
      setSnackbarMessage(`Saved preferred album: ${option.album}`);
      return true;
    } catch {
      setSnackbarMessage('Could not save album preference');
      return false;
    }
  }, []);

  const resetAlbumPreference = useCallback(async (targetTrack) => {
    if (!targetTrack) return false;
    try {
      const response = await fetch(`${API_URL}/api/album-preference`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: targetTrack.artist,
          originalArtist: targetTrack.originalArtist || targetTrack.artist,
          title: targetTrack.title,
          originalTitle: targetTrack.originalTitle || targetTrack.title,
          field: 'album',
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setTrack((prev) => (prev ? { ...prev, isCustomAlbum: false } : prev));
      setSnackbarMessage('Cleared album override (will apply on next spin)');
      return true;
    } catch {
      setSnackbarMessage('Could not clear album preference');
      return false;
    }
  }, []);

  const selectArtistPreference = useCallback(async (targetTrack, preferredArtist) => {
    const trimmed = (preferredArtist || '').trim();
    if (!targetTrack || !trimmed) return false;
    try {
      const response = await fetch(`${API_URL}/api/album-preference`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: targetTrack.artist,
          originalArtist: targetTrack.originalArtist || targetTrack.artist,
          title: targetTrack.title,
          originalTitle: targetTrack.originalTitle || targetTrack.title,
          preferredArtist: trimmed,
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (data.track) {
        setTrack((prev) => (prev ? { ...prev, ...data.track, confirmedAt: prev.confirmedAt } : prev));
        setHistory((prev) =>
          prev.map((entry, idx) =>
            idx === 0 && entry.title === targetTrack.title
              ? { ...entry, artist: data.track.artist }
              : entry
          )
        );
      }
      setSnackbarMessage(`Saved preferred artist: ${trimmed}`);
      return true;
    } catch {
      setSnackbarMessage('Could not save artist preference');
      return false;
    }
  }, []);

  const resetArtistPreference = useCallback(async (targetTrack) => {
    if (!targetTrack) return false;
    try {
      const response = await fetch(`${API_URL}/api/album-preference`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: targetTrack.artist,
          originalArtist: targetTrack.originalArtist || targetTrack.artist,
          title: targetTrack.title,
          originalTitle: targetTrack.originalTitle || targetTrack.title,
          field: 'artist',
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (data.track) {
        setTrack((prev) => (prev ? { ...prev, ...data.track, confirmedAt: prev.confirmedAt } : prev));
        setHistory((prev) =>
          prev.map((entry, idx) =>
            idx === 0 && entry.title === targetTrack.title
              ? { ...entry, artist: data.track.artist }
              : entry
          )
        );
      }
      setSnackbarMessage(`Reset artist to ${targetTrack.originalArtist || data.track?.artist}`);
      return true;
    } catch {
      setSnackbarMessage('Could not reset artist preference');
      return false;
    }
  }, []);

  const selectTitlePreference = useCallback(async (targetTrack, preferredTitle) => {
    const trimmed = (preferredTitle || '').trim();
    if (!targetTrack || !trimmed) return false;
    try {
      const response = await fetch(`${API_URL}/api/album-preference`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: targetTrack.artist,
          originalArtist: targetTrack.originalArtist || targetTrack.artist,
          title: targetTrack.title,
          originalTitle: targetTrack.originalTitle || targetTrack.title,
          preferredTitle: trimmed,
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (data.track) {
        setTrack((prev) => (prev ? { ...prev, ...data.track, confirmedAt: prev.confirmedAt } : prev));
        setHistory((prev) =>
          prev.map((entry, idx) =>
            idx === 0 ? { ...entry, title: data.track.title } : entry
          )
        );
      }
      setSnackbarMessage(`Saved preferred title: ${trimmed}`);
      return true;
    } catch {
      setSnackbarMessage('Could not save title preference');
      return false;
    }
  }, []);

  const resetTitlePreference = useCallback(async (targetTrack) => {
    if (!targetTrack) return false;
    try {
      const response = await fetch(`${API_URL}/api/album-preference`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: targetTrack.artist,
          originalArtist: targetTrack.originalArtist || targetTrack.artist,
          title: targetTrack.title,
          originalTitle: targetTrack.originalTitle || targetTrack.title,
          field: 'title',
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (data.track) {
        setTrack((prev) => (prev ? { ...prev, ...data.track, confirmedAt: prev.confirmedAt } : prev));
        setHistory((prev) =>
          prev.map((entry, idx) =>
            idx === 0 ? { ...entry, title: data.track.title } : entry
          )
        );
      }
      setSnackbarMessage(`Reset title to ${targetTrack.originalTitle || data.track?.title}`);
      return true;
    } catch {
      setSnackbarMessage('Could not reset title preference');
      return false;
    }
  }, []);

  const selectArtworkPreference = useCallback(async (targetTrack, artworkUrl) => {
    const trimmed = (artworkUrl || '').trim();
    if (!targetTrack || !trimmed) return false;
    try {
      const response = await fetch(`${API_URL}/api/album-preference`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: targetTrack.artist,
          originalArtist: targetTrack.originalArtist || targetTrack.artist,
          title: targetTrack.title,
          originalTitle: targetTrack.originalTitle || targetTrack.title,
          preferredArtworkUrl: trimmed,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setSnackbarMessage(data?.error || 'Could not save album cover');
        return false;
      }
      if (data.track) {
        setTrack((prev) => (prev ? { ...prev, ...data.track, confirmedAt: prev.confirmedAt } : prev));
        setHistory((prev) =>
          prev.map((entry, idx) =>
            idx === 0 ? { ...entry, artworkUrl: data.track.artworkUrl } : entry
          )
        );
      }
      setSnackbarMessage('Saved preferred album cover');
      return true;
    } catch {
      setSnackbarMessage('Could not save album cover');
      return false;
    }
  }, []);

  const resetArtworkPreference = useCallback(async (targetTrack) => {
    if (!targetTrack) return false;
    try {
      const response = await fetch(`${API_URL}/api/album-preference`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: targetTrack.artist,
          originalArtist: targetTrack.originalArtist || targetTrack.artist,
          title: targetTrack.title,
          originalTitle: targetTrack.originalTitle || targetTrack.title,
          field: 'artwork',
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json().catch(() => ({}));
      if (data.track) {
        setTrack((prev) => (prev ? { ...prev, ...data.track, confirmedAt: prev.confirmedAt } : prev));
        setHistory((prev) =>
          prev.map((entry, idx) =>
            idx === 0 ? { ...entry, artworkUrl: data.track.artworkUrl } : entry
          )
        );
      } else {
        setTrack((prev) => (prev ? { ...prev, isCustomArtwork: false } : prev));
      }
      setSnackbarMessage('Reset album cover to default');
      return true;
    } catch {
      setSnackbarMessage('Could not reset album cover');
      return false;
    }
  }, []);

  const selectDiscogsPressing = useCallback(async (targetTrack, pressing) => {
    if (!targetTrack || !pressing?.id) return false;
    try {
      const response = await fetch(`${API_URL}/api/discogs/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: targetTrack.artist,
          originalArtist: targetTrack.originalArtist || targetTrack.artist,
          title: targetTrack.title,
          originalTitle: targetTrack.originalTitle || targetTrack.title,
          releaseId: pressing.id,
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (data.track) {
        setTrack((prev) => (prev ? { ...prev, ...data.track, confirmedAt: prev.confirmedAt } : prev));
      }
      setSnackbarMessage(`Pressing set: ${data.track?.discogsPressing?.pressingLabel || pressing.pressingLabel}`);
      return true;
    } catch {
      setSnackbarMessage('Could not select Discogs pressing');
      return false;
    }
  }, []);

  return {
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
  };
}