require('dotenv').config();
const express = require('express');
const axios = require('axios');

const lastfmAuth = require('./last-fm/auth');
const { getSession, setSession, clearSession } = require('./last-fm/session-store');
const { buildPublicLastFmRequest, isLastFmConfigured } = require('./last-fm/client-config');
const lastfmArtwork = require('./last-fm/fetchLastFmArtwork');
const lastfm = require('./last-fm');
const { fetchCoverArtArchiveUrl, fetchItunesMetadata } = require('./metadata-enricher');
const { setPreferredAlbum, clearPreferredField } = require('./album-preferences');
const {
  getAppState,
  updateSettings,
  updateLatestHistoryTrack,
  clearHistory,
} = require('./state-store');
const {
  getDiscogsStatus,
  syncCollection,
  findMatchingPressings,
  enrichPressingDetails,
} = require('./discogs-client');
const { processSample, getCurrentTrack, updateCurrentTrackAlbum } = require('./sample-processor');

const app = express();
const port = 3000;
const DASHBOARD_URL = process.env.DASHBOARD_URL || null;

function resolveDashboardUrl(req) {
  if (DASHBOARD_URL) return DASHBOARD_URL;
  const host = req.hostname || 'localhost';
  return `http://${host}:8081`;
}

function resolveCallbackUrl(req) {
  if (process.env.LASTFM_CALLBACK_URL) return process.env.LASTFM_CALLBACK_URL;
  const host = req.get('host') || `localhost:${port}`;
  return `${req.protocol}://${host}/callback`;
}

// Track hardware state so lifting the needle clears the dashboard
let turntableState = 'NEEDLE_LIFTED';
let isTrackClearedByLift = false;

// Lightweight SSE fan-out for optional real-time audio visualizer
const audioStreamClients = new Set();
let latestAudioLevel = { dbfs: -100, bands: Array(16).fill(0) };

app.use(express.json());
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  next();
});

// Helper that uses ONLY the Last.fm API (track.getInfo) to get the album cover
// async function fetchLastFmArtwork(artist, track, apiKey) {
//   try {
//     const infoRes = await axios.get('https://ws.audioscrobbler.com/2.0/', {
//       params: {
//         method: 'track.getInfo',
//         artist,
//         track,
//         api_key: apiKey,
//         autocorrect: 1,
//         format: 'json',
//       },
//       timeout: 4000,
//     });

//     const images = infoRes.data?.track?.album?.image || [];
//     const coverUrl =
//       images.find((img) => img.size === 'extralarge')?.['#text'] ||
//       images.find((img) => img.size === 'large')?.['#text'] ||
//       images.find((img) => img.size === 'medium')?.['#text'] ||
//       null;

//     // Filter out Last.fm's default grey star placeholder image
//     if (coverUrl && !coverUrl.includes('2a96cbd8b46e442fc41c2b86b821562f')) {
//       return coverUrl;
//     }
//   } catch {
//     // Ignore failed lookups for individual tracks
//   }

//   return null;
// }

// Track pending desktop/token auth session (Strawberry-style flow)
let pendingAuthToken = null;
let pendingAuthStartedAt = 0;

// Helper to call Last.fm track.getSimilar
async function querySimilarTracks(artist, track, apiKey) {
  const req = buildPublicLastFmRequest({
    method: 'track.getSimilar',
    artist,
    track,
    api_key: apiKey,
    autocorrect: 1,
    limit: 8,
  });
  const res = await axios.get(req.url, {
    params: req.params,
  });

  if (res.data?.error) {
    console.error(`[LAST.FM ERROR ${res.data.error}]: ${res.data.message}`);
    return [];
  }

  const list = res.data?.similartracks?.track;
  return Array.isArray(list) ? list : [];
}

// Route to get the current track and hardware state for the dashboard
app.get('/api/current-track', (req, res) => {
  const activeTrack = isTrackClearedByLift ? null : getCurrentTrack();
  res.json({
    track: activeTrack,
    turntableState,
  });
});

// SSE stream for the live dashboard audio visualizer
app.get('/api/audio-stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  audioStreamClients.add(res);
  res.write(`data: ${JSON.stringify(latestAudioLevel)}\n\n`);

  req.on('close', () => {
    audioStreamClients.delete(res);
  });
});

// Receives compact 16-band FFT snapshots from main_capture.py
app.post('/api/audio-level', (req, res) => {
  const { dbfs, bands } = req.body || {};
  if (typeof dbfs === 'number' && Array.isArray(bands)) {
    latestAudioLevel = { dbfs, bands };
    if (audioStreamClients.size > 0) {
      const payload = `data: ${JSON.stringify(latestAudioLevel)}\n\n`;
      for (const client of audioStreamClients) {
        try {
          client.write(payload);
        } catch {
          audioStreamClients.delete(client);
        }
      }
    }
  }
  res.json({ active: audioStreamClients.size > 0 });
});

// Hardware state bridge route (called when needle is lifted/dropped/playing)
app.post('/api/state', (req, res) => {
  const { state } = req.body;
  if (state) {
    turntableState = state;
    if (state === 'NEEDLE_LIFTED') {
      isTrackClearedByLift = true;
    }
  }
  res.json({ status: 'ok', turntableState });
});

// Last.fm autocorrect occasionally returns Turkish dotless "ı" (e.g. "The Mothers of ınvention"),
// which breaks both display labels and follow-up artwork lookups.
function sanitizeLastFmText(str) {
  if (!str || typeof str !== 'string') return str;
  return str.replace(/\u0131/g, 'i').replace(/\u0130/g, 'I');
}

// Cache LRCLIB lookups in memory so repeat dashboard refreshes don't re-hit LRCLIB
const lyricsCache = new Map();
const LYRICS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const LYRICS_CACHE_MAX = 100;
const LRCLIB_USER_AGENT = 'SpinScrobble/1.0.0 ( https://github.com/Tenebr1sm/SpinScrobble )';

function getCachedLyrics(key) {
  const entry = lyricsCache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.storedAt > LYRICS_CACHE_TTL_MS) {
    lyricsCache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCachedLyrics(key, value) {
  if (lyricsCache.size >= LYRICS_CACHE_MAX) {
    const oldestKey = lyricsCache.keys().next().value;
    if (oldestKey !== undefined) lyricsCache.delete(oldestKey);
  }
  lyricsCache.set(key, { value, storedAt: Date.now() });
}

function formatLyricsPayload(item) {
  if (!item) {
    return {
      found: false,
      instrumental: false,
      plainLyrics: null,
      syncedLyrics: null,
    };
  }
  return {
    found: Boolean(item.instrumental || item.plainLyrics || item.syncedLyrics),
    instrumental: Boolean(item.instrumental),
    plainLyrics: item.plainLyrics || null,
    syncedLyrics: item.syncedLyrics || null,
    trackName: item.trackName || null,
    artistName: item.artistName || null,
    albumName: item.albumName || null,
  };
}

// Route to fetch optional plain + synced lyrics via LRCLIB (free, no API key)
app.get('/api/lyrics', async (req, res) => {
  const { artist, title, album = '', duration = '' } = req.query;
  if (!artist || !title) {
    return res.json(formatLyricsPayload(null));
  }

  const cacheKey = `${String(artist).trim().toLowerCase()}|${String(title).trim().toLowerCase()}|${String(album).trim().toLowerCase()}`;
  const cached = getCachedLyrics(cacheKey);
  if (cached !== undefined) {
    return res.json(cached);
  }

  const parsedDuration = Number(duration);
  // Accept ms (> 10000) or seconds
  const durationSec =
    Number.isFinite(parsedDuration) && parsedDuration > 0
      ? Math.round(parsedDuration > 10000 ? parsedDuration / 1000 : parsedDuration)
      : null;

  try {
    // 1. Exact lookup using artist, track, optional album & duration
    const params = {
      artist_name: String(artist).trim(),
      track_name: String(title).trim(),
    };
    if (album && String(album).trim()) params.album_name = String(album).trim();
    if (durationSec) params.duration = durationSec;

    const exactRes = await axios.get('https://lrclib.net/api/get', {
      params,
      headers: { 'User-Agent': LRCLIB_USER_AGENT },
      timeout: 5000,
      validateStatus: (status) => status === 200 || status === 404,
    });

    if (exactRes.status === 200 && exactRes.data) {
      const payload = formatLyricsPayload(exactRes.data);
      setCachedLyrics(cacheKey, payload);
      return res.json(payload);
    }

    // 2. Fallback search when album/duration differ on vinyl pressings
    const searchRes = await axios.get('https://lrclib.net/api/search', {
      params: {
        artist_name: String(artist).trim(),
        track_name: String(title).trim(),
      },
      headers: { 'User-Agent': LRCLIB_USER_AGENT },
      timeout: 5000,
    });

    const candidates = Array.isArray(searchRes.data) ? searchRes.data : [];
    let best = null;
    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        const score = (item) => {
          let s = 0;
          if (item.syncedLyrics) s += 4;
          else if (item.plainLyrics) s += 2;
          else if (item.instrumental) s += 1;
          if (durationSec && Number(item.duration) > 0) {
            const diff = Math.abs(Number(item.duration) - durationSec);
            if (diff <= 10) s += 3;
            else if (diff <= 25) s += 1;
          }
          return s;
        };
        return score(b) - score(a);
      });
      best = candidates[0];
    }

    const payload = formatLyricsPayload(best);
    setCachedLyrics(cacheKey, payload);
    return res.json(payload);
  } catch (err) {
    console.warn(`[LRCLIB] Lyrics lookup unavailable: ${err.message}`);
    return res.json(formatLyricsPayload(null));
  }
});

// Route to fetch similar track recommendations + Last.fm / iTunes album artwork
app.get('/api/recommendations', async (req, res) => {
  const { artist, track } = req.query;
  const apiKey = process.env.LASTFM_API_KEY;

  if (!artist || !track || !isLastFmConfigured()) {
    return res.json({ recommendations: [] });
  }

  try {
    // 1. Try track.getSimilar with the exact artist & track from recognition
    let rawTracks = await querySimilarTracks(artist, track, apiKey);

    // 2. Strip "(feat. ...)" / "[...]" noise or resolve Last.fm's canonical title via track.search
    if (rawTracks.length === 0) {
      const strippedTrack = track
        .replace(/\s*[\(\[][^)\]]*[\)\]]/g, '')
        .trim();

      if (strippedTrack && strippedTrack.toLowerCase() !== track.toLowerCase()) {
        rawTracks = await querySimilarTracks(artist, strippedTrack, apiKey);
      }
    }

    if (rawTracks.length === 0) {
      const searchReq = buildPublicLastFmRequest({
        method: 'track.search',
        artist,
        track,
        api_key: apiKey,
        limit: 5,
      });
      const searchRes = await axios.get(searchReq.url, {
        params: searchReq.params,
      });

      const candidates = searchRes.data?.results?.trackmatches?.track || [];
      for (const candidate of candidates) {
        if (candidate?.name && candidate.name.toLowerCase() !== track.toLowerCase()) {
          rawTracks = await querySimilarTracks(
            candidate.artist || artist,
            candidate.name,
            apiKey
          );
          if (rawTracks.length > 0) break;
        }
      }
    }

    // 3. Fallback to artist.getSimilar and fetch the #1 top track from each similar artist
    if (rawTracks.length === 0) {
      const simReq = buildPublicLastFmRequest({
        method: 'artist.getSimilar',
        artist,
        api_key: apiKey,
        autocorrect: 1,
        limit: 8,
      });
      const simArtistsRes = await axios.get(simReq.url, {
        params: simReq.params,
      });

      const similarArtists = simArtistsRes.data?.similarartists?.artist || [];
      if (Array.isArray(similarArtists) && similarArtists.length > 0) {
        const artistTopTracks = await Promise.all(
          similarArtists.slice(0, 8).map(async (simArtist) => {
            try {
              const artistTopReq = buildPublicLastFmRequest({
                method: 'artist.getTopTracks',
                artist: simArtist.name,
                api_key: apiKey,
                autocorrect: 1,
                limit: 1,
              });
              const artistTopRes = await axios.get(artistTopReq.url, {
                params: artistTopReq.params,
                timeout: 4000,
              });
              const topTrack = artistTopRes.data?.toptracks?.track?.[0];
              if (!topTrack) return null;

              return {
                name: topTrack.name,
                artist: { name: simArtist.name },
                url: topTrack.url,
                match: simArtist.match,
              };
            } catch {
              return null;
            }
          })
        );

        rawTracks = artistTopTracks.filter(Boolean);
      }
    }

    // 4. Final fallback: same artist's top tracks
    if (rawTracks.length === 0) {
      const topReq = buildPublicLastFmRequest({
        method: 'artist.getTopTracks',
        artist,
        api_key: apiKey,
        autocorrect: 1,
        limit: 8,
      });
      const topRes = await axios.get(topReq.url, {
        params: topReq.params,
      });

      const topTracks = topRes.data?.toptracks?.track || [];
      rawTracks = topTracks.filter(
        (t) => t.name.toLowerCase() !== track.toLowerCase()
      );
    }

    // 5. Enrich the 8 recommended tracks with Last.fm album cover art (falling back to iTunes)
    const recommendations = await Promise.all(
      rawTracks.slice(0, 8).map(async (item) => {
        const recTitle = sanitizeLastFmText(item.name);
        const rawRecArtist = sanitizeLastFmText(item.artist?.name || artist);
        const recArtist =
          rawRecArtist && rawRecArtist.toLowerCase() === artist.toLowerCase()
            ? artist
            : rawRecArtist;

        let artworkUrl = null;
        try {
          const lfmRes = await lastfmArtwork.fetchLastFmArtwork(recArtist, recTitle, apiKey);
          artworkUrl = lfmRes?.artworkUrl || null;
        } catch {
          artworkUrl = null;
        }

        if (!artworkUrl) {
          const itunesRes = await fetchItunesMetadata({ artist: recArtist, title: recTitle });
          artworkUrl = itunesRes?.artworkUrl || null;
        }

        const hadMangledArtist = item.artist?.name && item.artist.name !== recArtist;
        const url = hadMangledArtist
          ? `https://www.last.fm/music/${encodeURIComponent(recArtist)}/_/${encodeURIComponent(recTitle)}`
          : item.url;

        return {
          title: recTitle,
          artist: recArtist,
          url,
          artworkUrl,
          match: item.match ? Math.round(Number(item.match) * 100) : null,
        };
      })
    );

    res.json({ recommendations });
  } catch (err) {
    console.error('[BACKEND] Error fetching recommendations:', err.message);
    res.json({ recommendations: [] });
  }
});

// Check active Last.fm login status for the dashboard
app.get('/api/auth/status', (req, res) => {
  const { loggedIn, username } = getSession();
  res.json({
    loggedIn,
    username,
    configured: lastfmAuth.isConfigured(),
  });
});

// Disconnect the active Last.fm account
app.post('/api/auth/logout', (req, res) => {
  clearSession();
  console.log('[AUTH] Logged out of Last.fm.');
  res.json({ loggedIn: false, username: null, configured: lastfmAuth.isConfigured() });
});

// Strawberry-style Step 1: start token auth and return the Last.fm approval URL
app.get('/api/auth/start', async (req, res) => {
  if (!lastfmAuth.isConfigured()) {
    return res.status(503).json({
      error: 'Last.fm is not configured (set LASTFM_RELAY_URL or local Last.fm API keys).',
    });
  }

  try {
    const { token, authUrl } = await lastfmAuth.startTokenAuth();
    pendingAuthToken = token;
    pendingAuthStartedAt = Date.now();
    res.json({ authUrl });
  } catch (err) {
    console.error('[AUTH] Failed to start token auth:', err.message);
    res.status(502).json({ error: err.message || 'Could not start Last.fm login' });
  }
});

// Strawberry-style Step 2: poll until the user clicks Allow on Last.fm
app.get('/api/auth/poll', async (req, res) => {
  if (!pendingAuthToken) {
    const { loggedIn, username } = getSession();
    return res.json({ pending: false, loggedIn, username });
  }

  // Expire unused tokens after 10 minutes
  if (Date.now() - pendingAuthStartedAt > 10 * 60 * 1000) {
    pendingAuthToken = null;
    return res.json({ pending: false, expired: true, loggedIn: false, username: null });
  }

  try {
    const result = await lastfmAuth.pollTokenAuth(pendingAuthToken);
    if (result.pending) {
      return res.json({ pending: true, loggedIn: false, username: null });
    }

    pendingAuthToken = null;
    setSession({ sessionKey: result.sessionKey, username: result.username });
    console.log(`[AUTH] Logged in to Last.fm as ${result.username}`);
    res.json({ pending: false, loggedIn: true, username: result.username });
  } catch (err) {
    pendingAuthToken = null;
    console.error('[AUTH] Token exchange failed:', err.message);
    res.status(400).json({ pending: false, error: err.message });
  }
});

// Route 1: Legacy callback-based login redirect (direct local .env mode)
app.get('/login', (req, res) => {
  if (!lastfmAuth.isConfigured()) {
    return res
      .status(503)
      .send(
        'Last.fm is optional and not configured yet. Set LASTFM_RELAY_URL or add LASTFM_API_KEY and LASTFM_API_SECRET to track-recognition/.env.'
      );
  }
  res.redirect(lastfmAuth.getLoginUrl(resolveCallbackUrl(req)));
});

// Route 2: Catch the redirect and token from Last.fm, save session, and return to dashboard
app.get('/callback', async (req, res) => {
  const token = req.query.token;

  if (!token) {
    return res.status(400).send('Authentication failed: No token provided.');
  }

  try {
    const { sessionKey, username } = await lastfmAuth.getSessionKey(token);
    setSession({ sessionKey, username });
    console.log(`[AUTH] Logged in to Last.fm as ${username}`);

    res.redirect(`${resolveDashboardUrl(req)}/?auth=success`);
  } catch (err) {
    console.error(err);
    res.status(500).send('Failed to exchange token for session key.');
  }
});

// Discogs collection sync & pressing selection
app.get('/api/discogs/status', (req, res) => {
  res.json(getDiscogsStatus());
});

app.post('/api/discogs/sync', async (req, res) => {
  const { username, token } = req.body || {};
  try {
    const status = await syncCollection({ username, token });

    // Re-match the currently spinning track right away if one is active
    let updatedTrack = getCurrentTrack();
    if (updatedTrack) {
      const matches = findMatchingPressings({
        artist: updatedTrack.artist,
        originalArtist: updatedTrack.originalArtist,
        album: updatedTrack.album,
      });
      const picked = matches.length === 1 ? await enrichPressingDetails(matches[0]) : null;
      updatedTrack = updateCurrentTrackAlbum({
        artist: updatedTrack.originalArtist || updatedTrack.artist,
        title: updatedTrack.originalTitle || updatedTrack.title,
        discogsPressings: matches,
        discogsPressing: picked,
      });
    }

    res.json({ status: 'ok', ...status, track: updatedTrack });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Failed to sync Discogs collection' });
  }
});

app.post('/api/discogs/select', async (req, res) => {
  const { artist, originalArtist = null, title, originalTitle = null, releaseId } = req.body || {};
  const lookupArtist = String(originalArtist || artist || '').trim();
  const lookupTitle = String(originalTitle || title || '').trim();
  const parsedId = Number(releaseId);

  if (!lookupArtist || !lookupTitle || !Number.isFinite(parsedId) || parsedId <= 0) {
    return res.status(400).json({ error: 'Missing track metadata or releaseId' });
  }

  const current = getCurrentTrack();
  const candidates = Array.isArray(current?.discogsPressings) ? current.discogsPressings : [];
  const chosenBase = candidates.find((p) => Number(p.id) === parsedId);
  if (!chosenBase) {
    return res.status(404).json({ error: 'Selected pressing not found in cached matches' });
  }

  const enriched = await enrichPressingDetails(chosenBase);
  setPreferredAlbum(lookupArtist, lookupTitle, { preferredDiscogsId: parsedId });

  const updatedTrack = updateCurrentTrackAlbum({
    artist: lookupArtist,
    title: lookupTitle,
    discogsPressing: enriched,
  });

  res.json({ status: 'ok', track: updatedTrack });
});

// Shared host-side state so history and settings sync across PC, phone, and tablet
app.get('/api/app-state', (req, res) => {
  res.json(getAppState());
});

app.post('/api/app-state/settings', (req, res) => {
  const settings = updateSettings(req.body || {});
  res.json({ status: 'ok', settings });
});

app.delete('/api/app-state/history', (req, res) => {
  clearHistory();
  res.json({ status: 'ok', history: [] });
});

// Save a preferred album, artist, and/or title override for a track so future spins & scrobbles use the user's choice
app.post('/api/album-preference', async (req, res) => {
  const {
    artist,
    originalArtist = null,
    title,
    originalTitle = null,
    album = null,
    preferredArtist = null,
    preferredTitle = null,
    releaseDate = null,
    releaseGroupId = null,
    artworkUrl = null,
    duration = null,
  } = req.body || {};

  const lookupArtist = String(originalArtist || artist || '').trim();
  const lookupTitle = String(originalTitle || title || '').trim();
  const trimmedAlbum = album !== null && album !== undefined ? String(album).trim() : '';
  const trimmedPreferredArtist =
    preferredArtist !== null && preferredArtist !== undefined ? String(preferredArtist).trim() : '';
  const trimmedPreferredTitle =
    preferredTitle !== null && preferredTitle !== undefined ? String(preferredTitle).trim() : '';

  if (
    !lookupArtist ||
    !lookupTitle ||
    (!trimmedAlbum && !trimmedPreferredArtist && !trimmedPreferredTitle)
  ) {
    return res.status(400).json({ error: 'Missing artist, title, or override value' });
  }

  let resolvedArtwork = artworkUrl || null;
  if (trimmedAlbum && !resolvedArtwork) {
    const artistForArt = trimmedPreferredArtist || lookupArtist;
    const [lfmArt, caaArt] = await Promise.all([
      lastfmArtwork.fetchLastFmAlbumArtwork(artistForArt, trimmedAlbum),
      fetchCoverArtArchiveUrl(releaseGroupId),
    ]);
    resolvedArtwork = lfmArt || caaArt || null;
  }

  const parsedDuration = Number(duration) > 0 ? Number(duration) : null;

  setPreferredAlbum(lookupArtist, lookupTitle, {
    album: trimmedAlbum || null,
    preferredArtist: trimmedPreferredArtist || null,
    preferredTitle: trimmedPreferredTitle || null,
    releaseDate: trimmedAlbum ? releaseDate : null,
    artworkUrl: trimmedAlbum ? resolvedArtwork : null,
    duration: trimmedAlbum ? parsedDuration : null,
  });

  const updatePayload = {
    artist: lookupArtist,
    title: lookupTitle,
  };
  if (trimmedAlbum) {
    updatePayload.album = trimmedAlbum;
    updatePayload.releaseDate = releaseDate;
    updatePayload.artworkUrl = resolvedArtwork || undefined;
    if (parsedDuration) updatePayload.duration = parsedDuration;
    updatePayload.isCustomAlbum = true;

    const matches = findMatchingPressings({
      artist: trimmedPreferredArtist || lookupArtist,
      originalArtist: lookupArtist,
      album: trimmedAlbum,
    });
    updatePayload.discogsPressings = matches;
    updatePayload.discogsPressing = matches.length === 1 ? await enrichPressingDetails(matches[0]) : null;
  }
  if (trimmedPreferredArtist) {
    updatePayload.preferredArtist = trimmedPreferredArtist;
    updatePayload.isCustomArtist = true;
  }
  if (trimmedPreferredTitle) {
    updatePayload.preferredTitle = trimmedPreferredTitle;
    updatePayload.isCustomTitle = true;
  }

  const updatedTrack = updateCurrentTrackAlbum(updatePayload);

  // Keep synced host history and Last.fm Now Playing updated with the chosen metadata
  if (updatedTrack) {
    updateLatestHistoryTrack(updatedTrack);
    lastfm.setNowPlaying(updatedTrack.artist, updatedTrack.title, updatedTrack.album ?? '');
  }

  res.json({ status: 'ok', track: updatedTrack });
});

// Clear a saved album, artist, and/or title override for a track
app.delete('/api/album-preference', (req, res) => {
  const {
    artist,
    originalArtist = null,
    title,
    originalTitle = null,
    field = 'all',
  } = req.body || req.query || {};
  const lookupArtist = String(originalArtist || artist || '').trim();
  const lookupTitle = String(originalTitle || title || '').trim();
  if (!lookupArtist || !lookupTitle) {
    return res.status(400).json({ error: 'Missing artist or title' });
  }

  clearPreferredField(lookupArtist, lookupTitle, field);
  const updatePayload = {
    artist: lookupArtist,
    title: lookupTitle,
  };
  if (field === 'artist' || field === 'all') {
    updatePayload.preferredArtist = lookupArtist;
    updatePayload.isCustomArtist = false;
  }
  if (field === 'title' || field === 'all') {
    updatePayload.preferredTitle = lookupTitle;
    updatePayload.isCustomTitle = false;
  }
  if (field === 'album' || field === 'all') {
    updatePayload.isCustomAlbum = false;
  }

  const updatedTrack = updateCurrentTrackAlbum(updatePayload);
  if (updatedTrack) {
    updateLatestHistoryTrack(updatedTrack);
  }
  res.json({ status: 'ok', track: updatedTrack });
});

// Python bridge route
app.post('/api/sample', async (req, res) => {
  const { filepath, timestamp, sampleDurationSec = null } = req.body;

  if (!filepath || !timestamp) {
    return res.status(400).json({ error: 'Missing filepath or timestamp' });
  }

  try {
    const validationResult = await processSample(filepath, timestamp, sampleDurationSec);
    if (validationResult && validationResult.accepted) {
      isTrackClearedByLift = false;
      turntableState = 'TRACK_PLAYING';
    }
    res.json({ status: 'processed', validation: validationResult });
  } catch (err) {
    console.error('[BACKEND] Error processing sample:', err);
    res.status(500).json({ error: 'Failed to process sample' });
  }
});

// Server initialization
app.listen(port, '0.0.0.0', () => {
  console.log(`SpinScrobble backend listening on port ${port} (all interfaces)`);
  console.log(
    `Auth server running. Open http://localhost:${port}/login in your browser to authenticate.`
  );
});

