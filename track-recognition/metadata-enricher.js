const axios = require('axios');
const { normalizeText } = require('./track-utils.js');

const MB_USER_AGENT = 'SpinScrobble/1.0.0 ( https://github.com/Tenebr1sm/SpinScrobble )';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

const COMPILATION_REGEX =
  /\b(collection|greatest\s+hits|best\s+of|very\s+best|anthology|essentials?|ultimate|box\s*set|retrospective|compilation|sampler|definitive|sony\s+jazz|jazz\s+trios?|music\s+trios?|number\s+ones?|#1\s*'?s|gold\s+collection|platinum\s+collection|singles\s+collection|now\s+that'?s\s+what\s+i\s+call|classic\s+hits|greatest\s+songs|complete\s+recordings?|various\s+artists)\b/i;

const mbCache = new Map();
const itunesCache = new Map();

function getCached(cache, key) {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.storedAt > CACHE_TTL_MS) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCached(cache, key, value) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { value, storedAt: Date.now() });
}

function isLikelyCompilation(albumName) {
  if (!albumName || typeof albumName !== 'string') return false;
  return COMPILATION_REGEX.test(albumName);
}

function normalizeYearDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (/^\d{4}(-\d{2}-\d{2})?/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  return null;
}

function compareDatesAsc(a, b) {
  const dateA = a || '9999-12-31';
  const dateB = b || '9999-12-31';
  return dateA.localeCompare(dateB);
}

function isSameArtist(artistA, artistB) {
  const normA = normalizeText(artistA, false);
  const normB = normalizeText(artistB, false);
  if (!normA || !normB) return false;
  return normA === normB || normA.includes(normB) || normB.includes(normA);
}

function isSameTitle(titleA, titleB) {
  const normA = normalizeText(titleA, true);
  const normB = normalizeText(titleB, true);
  if (!normA || !normB) return false;
  return normA === normB;
}

function pickBestMusicBrainzRelease(recordings, targetArtist, targetTitle) {
  if (!Array.isArray(recordings) || recordings.length === 0) return null;

  const candidates = [];

  for (const rec of recordings) {
    const recArtist = rec['artist-credit']?.[0]?.name || rec['artist-credit']?.[0]?.artist?.name;
    if (recArtist && targetArtist && !isSameArtist(recArtist, targetArtist)) {
      continue;
    }
    if (rec.title && targetTitle && !isSameTitle(rec.title, targetTitle)) {
      continue;
    }

    const duration = Number(rec.length) > 0 ? Number(rec.length) : null;
    const releases = Array.isArray(rec.releases) ? rec.releases : [];

    for (const rel of releases) {
      const status = rel.status || 'Official';
      if (status !== 'Official') continue;

      const rg = rel['release-group'] || {};
      const primaryType = rg['primary-type'] || null;
      const secondaryTypes = Array.isArray(rg['secondary-types']) ? rg['secondary-types'] : [];
      const albumTitle = (rg.title || rel.title || '').trim() || null;
      if (!albumTitle) continue;

      const isCompilation =
        secondaryTypes.some((t) => /compilation|dj-mix|mixtape|soundtrack/i.test(t)) ||
        isLikelyCompilation(albumTitle);

      const isLive = secondaryTypes.some((t) => /^live$/i.test(t));
      const isAlbum = !primaryType || /^album$/i.test(primaryType);
      const releaseDate = normalizeYearDate(rel.date || rg['first-release-date'] || rec['first-release-date']);

      candidates.push({
        recordingId: rec.id,
        album: albumTitle,
        releaseDate,
        duration,
        isCompilation,
        isLive,
        isAlbum,
      });
    }
  }

  if (candidates.length === 0) {
    const fallbackRec = recordings[0];
    return {
      recordingId: fallbackRec.id || null,
      album: null,
      releaseDate: normalizeYearDate(fallbackRec['first-release-date']),
      duration: Number(fallbackRec.length) > 0 ? Number(fallbackRec.length) : null,
      isCompilation: false,
    };
  }

  candidates.sort((a, b) => {
    if (a.isCompilation !== b.isCompilation) return a.isCompilation ? 1 : -1;
    if (a.isLive !== b.isLive) return a.isLive ? 1 : -1;
    if (a.isAlbum !== b.isAlbum) return a.isAlbum ? -1 : 1;
    return compareDatesAsc(a.releaseDate, b.releaseDate);
  });

  return candidates[0];
}

async function fetchMusicBrainzMetadata({ isrc, artist, title }) {
  const cacheKey = isrc ? `isrc:${isrc}` : `text:${normalizeText(artist)}|${normalizeText(title, true)}`;
  const cached = getCached(mbCache, cacheKey);
  if (cached !== undefined) return cached;

  const query = isrc
    ? `isrc:${isrc}`
    : `recording:"${(title || '').replace(/"/g, '')}" AND artist:"${(artist || '').replace(/"/g, '')}"`;

  try {
    const res = await axios.get('https://musicbrainz.org/ws/2/recording/', {
      params: {
        query,
        fmt: 'json',
        limit: 5,
      },
      headers: { 'User-Agent': MB_USER_AGENT },
      timeout: 4000,
    });

    const recordings = Array.isArray(res.data?.recordings) ? res.data.recordings : [];
    if (recordings.length === 0) {
      setCached(mbCache, cacheKey, null);
      return null;
    }

    const best = pickBestMusicBrainzRelease(recordings, artist, title);
    // Preserve AudD-shaped musicbrainz array so track-utils.js can match Recording ID / Release Group
    const musicbrainz = recordings.map((rec) => ({
      id: rec.id,
      releases: Array.isArray(rec.releases) ? rec.releases : [],
    }));

    const result = {
      musicbrainz,
      album: best?.album || null,
      releaseDate: best?.releaseDate || null,
      duration: best?.duration || null,
      isCompilation: Boolean(best?.isCompilation),
    };

    setCached(mbCache, cacheKey, result);
    return result;
  } catch (err) {
    // MusicBrainz can return 503 when busy; do not cache transient errors for long
    const status = err.response?.status;
    console.warn(`[MusicBrainz] Lookup unavailable (${status || err.message})`);
    return null;
  }
}

async function fetchItunesMetadata({ artist, title }) {
  if (!artist || !title) return null;

  const cacheKey = `${normalizeText(artist)}|${normalizeText(title, true)}`;
  const cached = getCached(itunesCache, cacheKey);
  if (cached !== undefined) return cached;

  try {
    const res = await axios.get('https://itunes.apple.com/search', {
      params: {
        term: `${artist} ${title}`,
        entity: 'song',
        limit: 10,
      },
      timeout: 4000,
    });

    const results = Array.isArray(res.data?.results) ? res.data.results : [];
    const matching = results
      .filter((item) => isSameArtist(item.artistName, artist) && isSameTitle(item.trackName, title))
      .map((item) => {
        const album = (item.collectionName || '').trim() || null;
        const artwork100 = item.artworkUrl100 || null;
        const artworkUrl = artwork100
          ? artwork100.replace(/\/\d+x\d+bb\.(jpg|png)$/i, '/600x600bb.$1')
          : null;
        return {
          album,
          releaseDate: normalizeYearDate(item.releaseDate),
          duration: Number(item.trackTimeMillis) > 0 ? Number(item.trackTimeMillis) : null,
          artworkUrl,
          isCompilation: isLikelyCompilation(album),
        };
      });

    if (matching.length === 0) {
      setCached(itunesCache, cacheKey, null);
      return null;
    }

    matching.sort((a, b) => {
      if (a.isCompilation !== b.isCompilation) return a.isCompilation ? 1 : -1;
      return compareDatesAsc(a.releaseDate, b.releaseDate);
    });

    const best = matching[0];
    setCached(itunesCache, cacheKey, best);
    return best;
  } catch (err) {
    console.warn(`[iTunes] Metadata lookup failed: ${err.message}`);
    return null;
  }
}

function chooseAlbumAndArtwork({ shazamAlbum, shazamArtwork, lastFm, musicBrainz, itunes }) {
  const candidates = [
    { source: 'musicbrainz', album: musicBrainz?.album, artwork: null, isComp: Boolean(musicBrainz?.isCompilation) },
    { source: 'itunes', album: itunes?.album, artwork: itunes?.artworkUrl, isComp: Boolean(itunes?.isCompilation) },
    { source: 'lastfm', album: lastFm?.albumName, artwork: lastFm?.artworkUrl, isComp: isLikelyCompilation(lastFm?.albumName) },
    { source: 'shazam', album: shazamAlbum, artwork: shazamArtwork, isComp: isLikelyCompilation(shazamAlbum) },
  ].filter((c) => Boolean(c.album));

  const studioCandidate = candidates.find((c) => !c.isComp);
  const winning = studioCandidate || candidates[0] || null;

  let artworkUrl = winning?.artwork || null;
  if (!artworkUrl) {
    const cleanArtCandidates = [
      itunes && !itunes.isCompilation ? itunes.artworkUrl : null,
      lastFm && !isLikelyCompilation(lastFm.albumName) ? lastFm.artworkUrl : null,
      !isLikelyCompilation(shazamAlbum) ? shazamArtwork : null,
      itunes?.artworkUrl,
      lastFm?.artworkUrl,
      shazamArtwork,
    ];
    artworkUrl = cleanArtCandidates.find((url) => typeof url === 'string' && url.length > 0) || null;
  }

  return {
    album: winning?.album || null,
    artworkUrl,
  };
}

module.exports = {
  isLikelyCompilation,
  fetchMusicBrainzMetadata,
  fetchItunesMetadata,
  chooseAlbumAndArtwork,
  normalizeYearDate,
};
