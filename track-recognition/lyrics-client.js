const axios = require('axios');
const { normalizeText } = require('./track-utils.js');

const LYRICS_USER_AGENT = 'SpinScrobbler/1.0.0 ( https://github.com/Tenebr1sm/SpinScrobbler )';
const NETEASE_HEADERS = {
  'User-Agent': 'Mozilla/5.0',
  Referer: 'https://music.163.com/',
};
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 100;

const cache = new Map();

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.storedAt > CACHE_TTL_MS) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCached(key, value) {
  if (cache.size >= CACHE_MAX) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { value, storedAt: Date.now() });
}

function cleanStr(str) {
  if (!str || typeof str !== 'string') return '';
  return str.replace(/^\uFEFF/, '').trim();
}

function tokenOverlapScore(a, b) {
  const tokensA = new Set(normalizeText(a, false).split(' ').filter((t) => t.length > 1));
  const tokensB = new Set(normalizeText(b, false).split(' ').filter((t) => t.length > 1));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let shared = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) shared += 1;
  }
  return shared / Math.max(tokensA.size, tokensB.size);
}

function computeMatchScore({ candidate, artist, title, album, durationSec }) {
  let score = 0;

  const targetTitle = normalizeText(title, true);
  const candTitle = normalizeText(candidate.trackName, true);
  if (targetTitle && candTitle) {
    if (candTitle === targetTitle) {
      score += 40;
    } else if (candTitle.includes(targetTitle) || targetTitle.includes(candTitle)) {
      score += 28;
    } else {
      score += Math.round(tokenOverlapScore(title, candidate.trackName) * 24);
    }
  }

  const targetArtist = normalizeText(artist, false);
  const candArtist = normalizeText(candidate.artistName, false);
  if (targetArtist && candArtist) {
    if (candArtist === targetArtist) {
      score += 30;
    } else if (candArtist.includes(targetArtist) || targetArtist.includes(candArtist)) {
      score += 20;
    } else {
      score += Math.round(tokenOverlapScore(artist, candidate.artistName) * 16);
    }
  }

  const candDur = Number(candidate.duration);
  let durationDiffSec = null;
  if (durationSec && Number.isFinite(candDur) && candDur > 0) {
    durationDiffSec = Math.round(Math.abs(candDur - durationSec));
    if (durationDiffSec <= 2) score += 20;
    else if (durationDiffSec <= 5) score += 16;
    else if (durationDiffSec <= 10) score += 12;
    else if (durationDiffSec <= 20) score += 6;
  } else if (!durationSec) {
    score += 10;
  }

  if (album && candidate.albumName) {
    const targetAlbum = normalizeText(album, false);
    const candAlbum = normalizeText(candidate.albumName, false);
    if (targetAlbum && candAlbum) {
      if (candAlbum === targetAlbum) score += 10;
      else if (candAlbum.includes(targetAlbum) || targetAlbum.includes(candAlbum)) score += 7;
      else score += Math.round(tokenOverlapScore(album, candidate.albumName) * 5);
    }
  } else if (!album) {
    score += 5;
  }

  return {
    accuracy: Math.max(0, Math.min(100, Math.round(score))),
    durationDiffSec,
  };
}

function lrcToPlain(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return null;
  const lines = lrcText
    .split('\n')
    .map((line) => line.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim())
    .filter((line) => line.length > 0 && !/^\[[a-z]{2}:.*\]$/i.test(line));
  return lines.length > 0 ? lines.join('\n') : null;
}

function stripNetEaseMetadata(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return null;
  const creditRegex = /(作词|作曲|编曲|制作人|监制|混音|母带|录音|歌词|制作|吉他|贝斯|鼓|键盘)\s*[:：]/;
  const rawLines = lrcText.split('\n');
  const kept = rawLines.filter((line, idx) => {
    // Only strip credit metadata near the top of the file
    if (idx < 8 && creditRegex.test(line)) return false;
    return true;
  });
  const cleaned = kept.join('\n').trim();
  return cleaned || null;
}

function normalizeCandidate(raw, { artist, title, album, durationSec }) {
  const syncedLyrics = raw.syncedLyrics ? String(raw.syncedLyrics).trim() : null;
  const hasSyncedTimestamps = Boolean(syncedLyrics && /\[\d{1,2}:\d{2}/.test(syncedLyrics));
  const validSynced = hasSyncedTimestamps ? syncedLyrics : null;
  const plainLyrics = raw.plainLyrics
    ? String(raw.plainLyrics).trim()
    : validSynced
    ? lrcToPlain(validSynced)
    : null;
  const instrumental = Boolean(raw.instrumental);

  if (!instrumental && !validSynced && !plainLyrics) return null;

  const duration =
    Number.isFinite(Number(raw.duration)) && Number(raw.duration) > 0
      ? Math.round(Number(raw.duration))
      : null;

  const trackName = cleanStr(raw.trackName) || title;
  const artistName = cleanStr(raw.artistName) || artist;
  const albumName = cleanStr(raw.albumName) || null;

  const { accuracy, durationDiffSec } = computeMatchScore({
    candidate: { trackName, artistName, albumName, duration },
    artist,
    title,
    album,
    durationSec,
  });

  return {
    id: raw.id,
    source: raw.source,
    sourceLabel: raw.sourceLabel,
    trackName,
    artistName,
    albumName,
    duration,
    durationDiffSec,
    accuracy,
    synced: Boolean(validSynced),
    instrumental,
    syncedLyrics: validSynced,
    plainLyrics,
  };
}

async function fetchLrclibCandidates({ artist, title, album, durationSec }) {
  const results = [];
  const exactParams = { artist_name: artist, track_name: title };
  if (album) exactParams.album_name = album;
  if (durationSec) exactParams.duration = durationSec;

  const [exactRes, searchRes] = await Promise.allSettled([
    axios.get('https://lrclib.net/api/get', {
      params: exactParams,
      headers: { 'User-Agent': LYRICS_USER_AGENT },
      timeout: 5000,
      validateStatus: (status) => status === 200 || status === 404,
    }),
    axios.get('https://lrclib.net/api/search', {
      params: { artist_name: artist, track_name: title },
      headers: { 'User-Agent': LYRICS_USER_AGENT },
      timeout: 5000,
    }),
  ]);

  const seenIds = new Set();
  const pushItem = (item) => {
    if (!item || typeof item !== 'object') return;
    const id = item.id ? `lrclib:${item.id}` : null;
    if (id && seenIds.has(id)) return;
    if (id) seenIds.add(id);
    results.push({
      id: id || `lrclib:${item.trackName}|${item.albumName}|${item.duration}`,
      source: 'lrclib',
      sourceLabel: 'LRCLIB',
      trackName: item.trackName,
      artistName: item.artistName,
      albumName: item.albumName,
      duration: item.duration,
      instrumental: item.instrumental,
      syncedLyrics: item.syncedLyrics,
      plainLyrics: item.plainLyrics,
    });
  };

  if (exactRes.status === 'fulfilled' && exactRes.value.status === 200 && exactRes.value.data) {
    pushItem(exactRes.value.data);
  }
  if (searchRes.status === 'fulfilled' && Array.isArray(searchRes.value.data)) {
    for (const item of searchRes.value.data.slice(0, 10)) {
      pushItem(item);
    }
  }
  return results;
}

async function fetchNetEaseCandidates({ artist, title, album, durationSec }) {
  try {
    const query = [artist, title].filter(Boolean).join(' ').trim();
    const searchRes = await axios.post(
      'https://music.163.com/api/cloudsearch/pc',
      new URLSearchParams({ s: query, type: '1', limit: '6' }).toString(),
      {
        headers: {
          ...NETEASE_HEADERS,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 5000,
      }
    );

    const songs = Array.isArray(searchRes.data?.result?.songs)
      ? searchRes.data.result.songs
      : [];
    if (songs.length === 0) return [];

    // Rank search hits first so we only fetch full lyrics for the top 3
    const ranked = songs
      .map((song) => {
        const artistName = Array.isArray(song.ar)
          ? song.ar.map((a) => a.name).filter(Boolean).join(', ')
          : '';
        const albumName = song.al?.name || null;
        const duration = Number(song.dt) > 0 ? Math.round(Number(song.dt) / 1000) : null;
        const { accuracy } = computeMatchScore({
          candidate: { trackName: song.name, artistName, albumName, duration },
          artist,
          title,
          album,
          durationSec,
        });
        return { song, artistName, albumName, duration, accuracy };
      })
      .filter((entry) => entry.accuracy >= 45)
      .sort((a, b) => b.accuracy - a.accuracy)
      .slice(0, 3);

    const lyricResults = await Promise.allSettled(
      ranked.map((entry) =>
        axios.get('https://music.163.com/api/song/lyric', {
          params: { id: entry.song.id, lv: 1 },
          headers: NETEASE_HEADERS,
          timeout: 4500,
        })
      )
    );

    const out = [];
    for (let i = 0; i < ranked.length; i += 1) {
      const lRes = lyricResults[i];
      if (lRes.status !== 'fulfilled') continue;
      const rawLrc = lRes.value.data?.lrc?.lyric || null;
      const cleanedLrc = stripNetEaseMetadata(rawLrc);
      if (!cleanedLrc) continue;
      if (/纯音乐|no lyrics/i.test(cleanedLrc) && cleanedLrc.length < 80) continue;

      const { song, artistName, albumName, duration } = ranked[i];
      out.push({
        id: `netease:${song.id}`,
        source: 'netease',
        sourceLabel: 'NetEase',
        trackName: song.name,
        artistName,
        albumName,
        duration,
        instrumental: false,
        syncedLyrics: cleanedLrc,
        plainLyrics: null,
      });
    }
    return out;
  } catch (err) {
    console.warn(`[Lyrics] NetEase lookup unavailable: ${err.message}`);
    return [];
  }
}

async function fetchLyricsOvhCandidate({ artist, title }) {
  if (!artist || !title) return [];
  try {
    const res = await axios.get(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
      {
        timeout: 4000,
        validateStatus: (status) => status === 200 || status === 404,
      }
    );
    const text = res.status === 200 ? cleanStr(res.data?.lyrics) : '';
    if (!text) return [];
    return [
      {
        id: `lyricsovh:${normalizeText(artist, false)}|${normalizeText(title, true)}`,
        source: 'lyricsovh',
        sourceLabel: 'lyrics.ovh',
        trackName: title,
        artistName: artist,
        albumName: null,
        duration: null,
        instrumental: false,
        syncedLyrics: null,
        plainLyrics: text,
      },
    ];
  } catch (err) {
    console.warn(`[Lyrics] lyrics.ovh lookup unavailable: ${err.message}`);
    return [];
  }
}

function emptyPayload() {
  return {
    found: false,
    instrumental: false,
    plainLyrics: null,
    syncedLyrics: null,
    source: null,
    sourceLabel: null,
    accuracy: null,
    id: null,
    candidates: [],
  };
}

async function searchLyricsCandidates({ artist, title, album = '', duration = null }) {
  const cleanArtist = cleanStr(artist);
  const cleanTitle = cleanStr(title);
  const cleanAlbum = cleanStr(album);
  if (!cleanArtist && !cleanTitle) return emptyPayload();

  const parsedDuration = Number(duration);
  const durationSec =
    Number.isFinite(parsedDuration) && parsedDuration > 0
      ? Math.round(parsedDuration > 10000 ? parsedDuration / 1000 : parsedDuration)
      : null;

  const cacheKey = `${cleanArtist.toLowerCase()}|${cleanTitle.toLowerCase()}|${cleanAlbum.toLowerCase()}|${durationSec || ''}`;
  const cached = getCached(cacheKey);
  if (cached !== undefined) return cached;

  const [lrclibRaw, neteaseRaw, ovhRaw] = await Promise.all([
    fetchLrclibCandidates({
      artist: cleanArtist,
      title: cleanTitle,
      album: cleanAlbum,
      durationSec,
    }),
    fetchNetEaseCandidates({
      artist: cleanArtist,
      title: cleanTitle,
      album: cleanAlbum,
      durationSec,
    }),
    fetchLyricsOvhCandidate({
      artist: cleanArtist,
      title: cleanTitle,
    }),
  ]);

  const ctx = {
    artist: cleanArtist,
    title: cleanTitle,
    album: cleanAlbum,
    durationSec,
  };

  const normalized = [];
  const seenKeys = new Set();
  for (const raw of [...lrclibRaw, ...neteaseRaw, ...ovhRaw]) {
    const item = normalizeCandidate(raw, ctx);
    if (!item) continue;
    const dedupeKey = `${item.source}|${item.trackName.toLowerCase()}|${(item.albumName || '').toLowerCase()}|${item.duration || ''}|${item.synced ? 's' : 'p'}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    normalized.push(item);
  }

  // Rank by accuracy first, with a modest preference for synced lyrics on close scores
  normalized.sort((a, b) => {
    const rankA = a.accuracy + (a.synced ? 6 : 0) + (a.instrumental ? -2 : 0);
    const rankB = b.accuracy + (b.synced ? 6 : 0) + (b.instrumental ? -2 : 0);
    if (rankB !== rankA) return rankB - rankA;
    return b.accuracy - a.accuracy;
  });

  const candidates = normalized.slice(0, 12);
  const best = candidates[0] || null;

  const payload = best
    ? {
        found: true,
        id: best.id,
        source: best.source,
        sourceLabel: best.sourceLabel,
        accuracy: best.accuracy,
        synced: best.synced,
        instrumental: best.instrumental,
        plainLyrics: best.plainLyrics,
        syncedLyrics: best.syncedLyrics,
        trackName: best.trackName,
        artistName: best.artistName,
        albumName: best.albumName,
        duration: best.duration,
        candidates,
      }
    : emptyPayload();

  setCached(cacheKey, payload);
  return payload;
}

module.exports = { searchLyricsCandidates };
