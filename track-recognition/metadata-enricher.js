const axios = require('axios');
const { normalizeText } = require('./track-utils.js');

const MB_USER_AGENT = 'SpinScrobbler/1.0.0 ( https://github.com/Tenebr1sm/SpinScrobbler )';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

const COMPILATION_REGEX =
  /\b(collection|greatest\s+hits|best\s+of|very\s+best|anthology|essentials?|ultimate|box\s*set|retrospective|compilation|sampler|definitive|sony\s+jazz|jazz\s+trios?|music\s+trios?|number\s+ones?|#1\s*'?s|gold\s+collection|platinum\s+collection|singles\s+collection|now\s+that'?s\s+what\s+i\s+call|classic\s+hits|greatest\s+songs|complete\s+recordings?|various\s+artists)\b/i;

// Twofer / double-album reissue bundles like "Fandangos in Space / Dancing on a Cold Wind"
const TWOFER_REGEX = /\s+\/\s+/;

const mbCache = new Map();
const itunesCache = new Map();
const coverArtCache = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function isLikelyTwofer(albumName) {
  if (!albumName || typeof albumName !== 'string') return false;
  return TWOFER_REGEX.test(albumName);
}

function isDeprioritizedAlbum(albumName) {
  return isLikelyCompilation(albumName) || isLikelyTwofer(albumName);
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

function normalizeArtistKey(name) {
  return normalizeText(name, false)
    .replace(/,/g, ' ')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSameArtist(artistA, artistB) {
  const normA = normalizeArtistKey(artistA);
  const normB = normalizeArtistKey(artistB);
  if (!normA || !normB) return false;
  return normA === normB || normA.includes(normB) || normB.includes(normA);
}

function isSameTitle(titleA, titleB) {
  const normA = normalizeText(titleA, true);
  const normB = normalizeText(titleB, true);
  if (!normA || !normB) return false;
  return normA === normB;
}

function sortReleaseCandidates(candidates) {
  return [...candidates].sort((a, b) => {
    if (a.isCompilation !== b.isCompilation) return a.isCompilation ? 1 : -1;
    if (a.isTwofer !== b.isTwofer) return a.isTwofer ? 1 : -1;
    if (a.isLive !== b.isLive) return a.isLive ? 1 : -1;
    if (a.isAlbum !== b.isAlbum) return a.isAlbum ? -1 : 1;
    return compareDatesAsc(a.releaseDate, b.releaseDate);
  });
}

function deduplicateReleaseCandidates(candidates) {
  const byKey = new Map();

  for (const cand of candidates) {
    if (!cand?.album) continue;
    const key = normalizeText(cand.album, false);
    if (!key) continue;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...cand });
      continue;
    }

    // Merge richer fields while keeping the earliest date and best artwork
    if (!existing.artworkUrl && cand.artworkUrl) existing.artworkUrl = cand.artworkUrl;
    if (!existing.releaseGroupId && cand.releaseGroupId) existing.releaseGroupId = cand.releaseGroupId;
    if (cand.releaseDate && compareDatesAsc(cand.releaseDate, existing.releaseDate) < 0) {
      existing.releaseDate = cand.releaseDate;
    }
    if (!cand.isCompilation) existing.isCompilation = false;
    if (!cand.isTwofer) existing.isTwofer = false;
    if (!cand.isLive) existing.isLive = false;
    if (cand.isAlbum) existing.isAlbum = true;
    if (!existing.duration && cand.duration) existing.duration = cand.duration;
  }

  return sortReleaseCandidates(Array.from(byKey.values()));
}

function extractMusicBrainzCandidates(recordings, targetArtist, targetTitle) {
  if (!Array.isArray(recordings) || recordings.length === 0) return [];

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
      const isTwofer = isLikelyTwofer(albumTitle);
      const isLive = secondaryTypes.some((t) => /^live$/i.test(t));
      const isAlbum = !primaryType || /^album$/i.test(primaryType);
      const releaseDate = normalizeYearDate(
        rel.date || rg['first-release-date'] || rec['first-release-date']
      );

      candidates.push({
        recordingId: rec.id,
        releaseGroupId: rg.id || null,
        album: albumTitle,
        releaseDate,
        duration,
        artworkUrl: null,
        isCompilation,
        isTwofer,
        isLive,
        isAlbum,
        source: 'musicbrainz',
      });
    }
  }

  return deduplicateReleaseCandidates(candidates);
}

async function queryMusicBrainzRecordings(query, attempt = 0) {
  try {
    const res = await axios.get('https://musicbrainz.org/ws/2/recording/', {
      params: {
        query,
        fmt: 'json',
        limit: 10,
      },
      headers: { 'User-Agent': MB_USER_AGENT },
      timeout: 4500,
    });

    return Array.isArray(res.data?.recordings) ? res.data.recordings : [];
  } catch (err) {
    const status = err.response?.status;
    if (status === 503 && attempt === 0) {
      await sleep(1200);
      return queryMusicBrainzRecordings(query, 1);
    }
    console.warn(`[MusicBrainz] Lookup unavailable (${status || err.message})`);
    return null;
  }
}

async function fetchMusicBrainzMetadata({ isrc, artist, title }) {
  const cacheKey = isrc ? `isrc:${isrc}` : `text:${normalizeText(artist)}|${normalizeText(title, true)}`;
  const cached = getCached(mbCache, cacheKey);
  if (cached !== undefined) return cached;

  let recordings = null;
  let candidates = [];

  if (isrc) {
    recordings = await queryMusicBrainzRecordings(`isrc:${isrc}`);
    if (recordings) {
      candidates = extractMusicBrainzCandidates(recordings, artist, title);
    }
  }

  // Fallback to artist + title search if ISRC returned no clean studio album
  const hasCleanStudioAlbum = candidates.some((c) => !c.isCompilation && !c.isTwofer && !c.isLive && c.isAlbum);
  if (artist && title && (!recordings || !hasCleanStudioAlbum)) {
    if (isrc) {
      // Respect MusicBrainz 1 req/sec rate limit between back-to-back calls
      await sleep(1100);
    }
    const safeTitle = title.replace(/"/g, '');
    const safeArtist = artist.replace(/"/g, '');
    const textRecordings = await queryMusicBrainzRecordings(
      `recording:"${safeTitle}" AND artist:"${safeArtist}"`
    );
    if (textRecordings && textRecordings.length > 0) {
      recordings = [...(recordings || []), ...textRecordings];
      candidates = deduplicateReleaseCandidates([
        ...candidates,
        ...extractMusicBrainzCandidates(textRecordings, artist, title),
      ]);
    }
  }

  if (!recordings || recordings.length === 0) {
    // Only cache negative results when MusicBrainz actually responded
    if (recordings !== null) {
      setCached(mbCache, cacheKey, null);
    }
    return null;
  }

  const best = candidates[0] || null;
  const fallbackRec = recordings[0];
  const musicbrainz = recordings.map((rec) => ({
    id: rec.id,
    releases: Array.isArray(rec.releases) ? rec.releases : [],
  }));

  const result = {
    musicbrainz,
    album: best?.album || null,
    releaseDate: best?.releaseDate || normalizeYearDate(fallbackRec['first-release-date']),
    releaseGroupId: best?.releaseGroupId || null,
    duration: best?.duration || (Number(fallbackRec.length) > 0 ? Number(fallbackRec.length) : null),
    isCompilation: Boolean(best?.isCompilation),
    isTwofer: Boolean(best?.isTwofer),
    releases: candidates.slice(0, 8),
  };

  setCached(mbCache, cacheKey, result);
  return result;
}

async function fetchCoverArtArchiveUrl(releaseGroupId) {
  if (!releaseGroupId) return null;

  const cached = getCached(coverArtCache, releaseGroupId);
  if (cached !== undefined) return cached;

  const url = `https://coverartarchive.org/release-group/${encodeURIComponent(releaseGroupId)}/front-500`;
  try {
    const res = await axios.head(url, {
      timeout: 4000,
      maxRedirects: 5,
      validateStatus: (status) => status >= 200 && status < 400,
    });
    const finalUrl = res.request?.res?.responseUrl || url;
    setCached(coverArtCache, releaseGroupId, finalUrl);
    return finalUrl;
  } catch {
    setCached(coverArtCache, releaseGroupId, null);
    return null;
  }
}

function findParentSuiteInResults(results, artist, title) {
  const targetTitle = normalizeText(title, true);
  if (!targetTitle || targetTitle.length < 3) return null;

  const matches = [];
  for (const item of results) {
    if (!isSameArtist(item.artistName, artist)) continue;
    const rawName = (item.trackName || '').trim();
    const duration = Number(item.trackTimeMillis) || 0;
    // Suites are long multi-part pieces (>= 7 min)
    if (duration < 420000) continue;

    const parenMatch = rawName.match(/^([^([]+?)\s*[\(\[]([^)\]]+)[\)\]]/);
    if (!parenMatch) continue;

    const baseSuiteTitle = parenMatch[1].trim();
    const inner = parenMatch[2];
    if (!baseSuiteTitle || normalizeText(baseSuiteTitle, true) === targetTitle) continue;

    // Require genuine multi-part list (at least 2 roman numeral markers or >= 3 delimited parts)
    const romanMatches = inner.match(/(?:^|[,;/\s])(?:i{1,3}|iv|vi{0,3}|ix|x)\.\s/gi) || [];
    const parts = inner.split(/[,;/]/).map((p) => p.trim()).filter(Boolean);
    if (romanMatches.length < 2 && parts.length < 3) continue;

    const containsMovement = parts.some((part) => {
      const cleanedPart = part
        .replace(/^(?:i{1,3}|iv|vi{0,3}|ix|x|pt\.?\s*\d+|part\s*\d+)[.):\s]+/i, '')
        .replace(/\s*[\(\[].*?[\)\]]\s*/g, '')
        .trim();
      const normPart = normalizeText(cleanedPart, true);
      return normPart === targetTitle;
    });

    if (!containsMovement) continue;

    const album = (item.collectionName || '').trim() || null;
    const artwork100 = item.artworkUrl100 || null;
    const artworkUrl = artwork100
      ? artwork100.replace(/\/\d+x\d+bb\.(jpg|png)$/i, '/600x600bb.$1')
      : null;

    matches.push({
      suiteTitle: baseSuiteTitle,
      album,
      releaseDate: normalizeYearDate(item.releaseDate),
      duration,
      artworkUrl,
      isCompilation: isLikelyCompilation(album),
      isTwofer: isLikelyTwofer(album),
      isLive: /\blive\b/i.test(`${rawName} ${album || ''}`),
      isAlbum: true,
      source: 'itunes-suite',
    });
  }

  if (matches.length === 0) return null;
  return sortReleaseCandidates(matches)[0];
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
        limit: 12,
      },
      timeout: 4000,
    });

    const results = Array.isArray(res.data?.results) ? res.data.results : [];
    const parentSuite = findParentSuiteInResults(results, artist, title);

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
          isTwofer: isLikelyTwofer(album),
          isLive: /\blive\b/i.test(album || ''),
          isAlbum: true,
          source: 'itunes',
        };
      });

    if (matching.length === 0 && !parentSuite) {
      setCached(itunesCache, cacheKey, null);
      return null;
    }

    const sorted = deduplicateReleaseCandidates(matching);
    const best = sorted[0]
      ? { ...sorted[0], releases: sorted.slice(0, 6), parentSuite }
      : { album: null, releaseDate: null, duration: null, artworkUrl: null, releases: [], parentSuite };
    setCached(itunesCache, cacheKey, best);
    return best;
  } catch (err) {
    console.warn(`[iTunes] Metadata lookup failed: ${err.message}`);
    return null;
  }
}

function chooseAlbumAndArtwork({ shazamAlbum, shazamArtwork, lastFm, musicBrainz, itunes, preferred }) {
  const rawCandidates = [];

  if (Array.isArray(musicBrainz?.releases)) {
    rawCandidates.push(...musicBrainz.releases);
  } else if (musicBrainz?.album) {
    rawCandidates.push({
      album: musicBrainz.album,
      releaseDate: musicBrainz.releaseDate || null,
      releaseGroupId: musicBrainz.releaseGroupId || null,
      artworkUrl: null,
      isCompilation: Boolean(musicBrainz.isCompilation),
      isTwofer: Boolean(musicBrainz.isTwofer),
      isLive: false,
      isAlbum: true,
      source: 'musicbrainz',
    });
  }

  if (Array.isArray(itunes?.releases)) {
    rawCandidates.push(...itunes.releases);
  } else if (itunes?.album) {
    rawCandidates.push({
      album: itunes.album,
      releaseDate: itunes.releaseDate || null,
      artworkUrl: itunes.artworkUrl || null,
      isCompilation: Boolean(itunes.isCompilation),
      isTwofer: Boolean(itunes.isTwofer),
      isLive: false,
      isAlbum: true,
      source: 'itunes',
    });
  }

  if (lastFm?.albumName) {
    rawCandidates.push({
      album: lastFm.albumName,
      releaseDate: null,
      artworkUrl: lastFm.artworkUrl || null,
      isCompilation: isLikelyCompilation(lastFm.albumName),
      isTwofer: isLikelyTwofer(lastFm.albumName),
      isLive: /\blive\b/i.test(lastFm.albumName),
      isAlbum: true,
      source: 'lastfm',
    });
  }

  if (shazamAlbum) {
    rawCandidates.push({
      album: shazamAlbum,
      releaseDate: null,
      artworkUrl: shazamArtwork || null,
      isCompilation: isLikelyCompilation(shazamAlbum),
      isTwofer: isLikelyTwofer(shazamAlbum),
      isLive: /\blive\b/i.test(shazamAlbum),
      isAlbum: true,
      source: 'shazam',
    });
  }

  const albumOptions = deduplicateReleaseCandidates(rawCandidates).slice(0, 8);

  if (preferred?.album) {
    const matchedOpt = albumOptions.find(
      (opt) => normalizeText(opt.album, false) === normalizeText(preferred.album, false)
    );
    return {
      album: preferred.album,
      releaseDate: preferred.releaseDate || matchedOpt?.releaseDate || null,
      releaseGroupId: matchedOpt?.releaseGroupId || null,
      artworkUrl: preferred.preferredArtworkUrl || preferred.artworkUrl || matchedOpt?.artworkUrl || null,
      duration: preferred.duration || matchedOpt?.duration || null,
      source: 'preferred',
      isCustomPreference: true,
      albumOptions,
    };
  }

  const winning = albumOptions[0] || null;
  let artworkUrl = preferred?.preferredArtworkUrl || winning?.artworkUrl || null;

  // If the winning album doesn't have matching artwork yet, only borrow from
  // non-compilation, non-twofer fallbacks (leave null so caller can query
  // Last.fm album.getInfo / Cover Art Archive for the winning original album!).
  const winningIsClean = winning && !winning.isCompilation && !winning.isTwofer;
  if (!artworkUrl && !winningIsClean) {
    artworkUrl =
      albumOptions.find((opt) => opt.artworkUrl)?.artworkUrl ||
      shazamArtwork ||
      lastFm?.artworkUrl ||
      null;
  }

  return {
    album: winning?.album || null,
    releaseDate: winning?.releaseDate || null,
    releaseGroupId: winning?.releaseGroupId || null,
    artworkUrl,
    duration: winning?.duration || null,
    source: winning?.source || null,
    isCustomPreference: Boolean(preferred?.preferredArtworkUrl),
    albumOptions,
  };
}

function cleanAlbumForArtworkSearch(album) {
  if (!album || typeof album !== 'string') return '';
  return album
    .replace(/\s*[\(\[].*?(deluxe|remaster|edition|version|expanded|anniversary|bonus|reissue|mono|stereo|mix|super).*?[\)\]]\s*/gi, ' ')
    .replace(/\s*-\s*.*?(deluxe|remaster|edition|version|expanded|anniversary|bonus|reissue).*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchItunesAlbumCovers({ artist, album, limit = 12 }) {
  const cleanAlbum = cleanAlbumForArtworkSearch(album);
  const query = [artist, cleanAlbum || album].filter(Boolean).join(' ').trim();
  if (!query) return [];

  const cacheKey = `covers:${normalizeText(query, false)}`;
  const cached = getCached(itunesCache, cacheKey);
  if (cached !== undefined) return cached;

  try {
    const res = await axios.get('https://itunes.apple.com/search', {
      params: {
        term: query,
        entity: 'album',
        limit,
      },
      timeout: 4500,
    });

    const results = Array.isArray(res.data?.results) ? res.data.results : [];
    const seen = new Set();
    const covers = [];

    for (const item of results) {
      if (artist && item.artistName && !isSameArtist(item.artistName, artist)) continue;
      const artwork100 = item.artworkUrl100 || null;
      if (!artwork100) continue;
      const url = artwork100.replace(/\/\d+x\d+bb\.(jpg|png)$/i, '/600x600bb.$1');
      if (seen.has(url)) continue;
      seen.add(url);

      covers.push({
        url,
        label: (item.collectionName || album || 'Album').trim(),
        year: normalizeYearDate(item.releaseDate)?.slice(0, 4) || null,
        source: 'itunes',
      });
    }

    setCached(itunesCache, cacheKey, covers);
    return covers;
  } catch (err) {
    console.warn(`[iTunes] Album cover search failed: ${err.message}`);
    return [];
  }
}

module.exports = {
  isLikelyCompilation,
  isLikelyTwofer,
  isDeprioritizedAlbum,
  fetchMusicBrainzMetadata,
  fetchItunesMetadata,
  fetchItunesAlbumCovers,
  fetchCoverArtArchiveUrl,
  chooseAlbumAndArtwork,
  normalizeYearDate,
};
