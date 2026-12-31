const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { normalizeText } = require('./track-utils.js');

const DISCOGS_USER_AGENT = 'SpinScrobble/1.0.0 (+https://github.com/Tenebr1sm/SpinScrobble)';
const COLLECTION_FILE = path.join(__dirname, 'discogs-collection.json');
const CONFIG_FILE = path.join(__dirname, 'discogs-config.json');

function loadJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (err) {
    console.warn(`[Discogs] Failed to read ${path.basename(filePath)}:`, err.message);
  }
  return fallback;
}

function saveJson(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error(`[Discogs] Failed to save ${path.basename(filePath)}:`, err.message);
  }
}

let config = loadJson(CONFIG_FILE, { username: '', token: '' });
let collectionCache = loadJson(COLLECTION_FILE, { username: '', syncedAt: null, releases: [] });
const releaseDetailsCache = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Strip Discogs disambiguation suffixes like "Genesis (3)" or "Frank Zappa (2)"
function cleanDiscogsArtist(name) {
  if (!name || typeof name !== 'string') return '';
  return name.replace(/\s*\(\d+\)\s*$/, '').trim();
}

function buildFormatSummary(formats) {
  if (!Array.isArray(formats) || formats.length === 0) return null;
  const parts = [];
  for (const fmt of formats) {
    if (fmt.text && fmt.text.trim()) parts.push(fmt.text.trim());
    if (Array.isArray(fmt.descriptions)) {
      for (const desc of fmt.descriptions) {
        if (desc && !/^(album|lp|reissue)$/i.test(desc.trim()) && parts.length < 4) {
          parts.push(desc.trim());
        }
      }
    }
    if (parts.length === 0 && fmt.name) {
      parts.push(fmt.name);
    }
  }
  return parts.length > 0 ? [...new Set(parts)].slice(0, 3).join(', ') : null;
}

function buildPressingLabel({ year, labelName, country, formatSummary, catno }) {
  const bits = [];
  if (year && Number(year) > 0) bits.push(String(year));
  if (country && country.trim()) bits.push(country.trim());
  if (labelName && labelName.trim()) bits.push(labelName.trim());
  if (formatSummary && formatSummary.trim()) bits.push(formatSummary.trim());
  if (bits.length === 0 && catno) bits.push(catno);
  return bits.join(' · ') || 'Owned Pressing';
}

function getEffectiveToken(explicitToken) {
  if (explicitToken && explicitToken.trim()) return explicitToken.trim();
  if (config.token && config.token.trim()) return config.token.trim();
  if (process.env.DISCOGS_TOKEN && process.env.DISCOGS_TOKEN.trim()) {
    return process.env.DISCOGS_TOKEN.trim();
  }
  return '';
}

function getHeaders(token) {
  const headers = { 'User-Agent': DISCOGS_USER_AGENT };
  if (token) {
    headers.Authorization = `Discogs token=${token}`;
  }
  return headers;
}

function getDiscogsStatus() {
  return {
    username: config.username || collectionCache.username || '',
    hasToken: Boolean(getEffectiveToken()),
    count: Array.isArray(collectionCache.releases) ? collectionCache.releases.length : 0,
    syncedAt: collectionCache.syncedAt || null,
  };
}

function normalizeCollectionItem(item) {
  const info = item?.basic_information || {};
  const artistNames = Array.isArray(info.artists)
    ? info.artists.map((a) => cleanDiscogsArtist(a.name)).filter(Boolean).join(', ')
    : '';
  const primaryLabel = info.labels?.[0] || {};
  const formatSummary = buildFormatSummary(info.formats);
  const year = Number(info.year) > 0 ? Number(info.year) : null;
  const labelName = (primaryLabel.name || '').trim() || null;
  const catno = (primaryLabel.catno || '').trim() || null;

  return {
    id: item.id,
    instanceId: item.instance_id || item.id,
    title: (info.title || '').trim(),
    artist: artistNames,
    year,
    labelName,
    catno,
    country: null,
    formatSummary,
    pressingLabel: buildPressingLabel({ year, labelName, formatSummary, catno }),
    url: `https://www.discogs.com/release/${item.id}`,
    thumb: info.thumb || null,
    coverImage: info.cover_image || null,
  };
}

async function syncCollection({ username, token }) {
  const trimmedUser = String(username || config.username || '').trim();
  if (!trimmedUser) {
    throw new Error('Discogs username is required.');
  }

  const activeToken = getEffectiveToken(token);
  const headers = getHeaders(activeToken);
  const allReleases = [];
  let page = 1;
  let totalPages = 1;

  try {
    do {
      const res = await axios.get(
        `https://api.discogs.com/users/${encodeURIComponent(trimmedUser)}/collection/folders/0/releases`,
        {
          params: { per_page: 100, page },
          headers,
          timeout: 12000,
        }
      );

      const items = Array.isArray(res.data?.releases) ? res.data.releases : [];
      for (const item of items) {
        allReleases.push(normalizeCollectionItem(item));
      }

      totalPages = Math.min(res.data?.pagination?.pages || 1, 20);
      page += 1;
      if (page <= totalPages) {
        await sleep(1100);
      }
    } while (page <= totalPages);
  } catch (err) {
    if (err.response?.status === 401 || err.response?.status === 403) {
      throw new Error(
        'Discogs requires a free Personal Access Token to read collections. Generate one at discogs.com/settings/developers and paste it into Settings.'
      );
    }
    if (err.response?.status === 404) {
      throw new Error(`Discogs user "${trimmedUser}" was not found.`);
    }
    throw new Error(err.response?.data?.message || err.message || 'Discogs sync failed.');
  }

  config = {
    username: trimmedUser,
    token: token !== undefined && String(token).trim() ? String(token).trim() : config.token || '',
  };
  saveJson(CONFIG_FILE, config);

  collectionCache = {
    username: trimmedUser,
    syncedAt: Date.now(),
    releases: allReleases,
  };
  saveJson(COLLECTION_FILE, collectionCache);
  releaseDetailsCache.clear();

  return getDiscogsStatus();
}

function cleanAlbumForMatch(album) {
  if (!album) return '';
  return normalizeText(
    String(album)
      .replace(/\s*[\(\[].*?(remaster|mix|live|stereo|edition|deluxe|version|expanded|anniversary).*?[\)\]]\s*/gi, '')
      .replace(/\s+-\s+.*?(remaster|mix|live|edition|deluxe|version).*/gi, '')
      .trim(),
    false
  );
}

function artistsRoughlyMatch(a, b) {
  const normA = normalizeText(a, false);
  const normB = normalizeText(b, false);
  if (!normA || !normB) return false;
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) return true;

  // Handle "The Mothers of Invention" vs "Frank Zappa" style credits loosely via shared token
  const tokensA = normA.split(' ').filter((t) => t.length > 3);
  const tokensB = new Set(normB.split(' ').filter((t) => t.length > 3));
  return tokensA.some((t) => tokensB.has(t));
}

function findMatchingPressings({ artist, originalArtist, album }) {
  if (!album || !Array.isArray(collectionCache.releases) || collectionCache.releases.length === 0) {
    return [];
  }

  const targetAlbum = cleanAlbumForMatch(album);
  if (!targetAlbum) return [];

  const artistCandidates = [artist, originalArtist].filter(Boolean);

  return collectionCache.releases.filter((rel) => {
    const relAlbum = cleanAlbumForMatch(rel.title);
    if (!relAlbum) return false;

    const albumMatches =
      relAlbum === targetAlbum ||
      (targetAlbum.includes(' / ') && targetAlbum.split(/\s+\/\s+/).includes(relAlbum));

    if (!albumMatches) return false;

    // Require artist match unless release is Various
    if (normalizeText(rel.artist, false) === 'various') return true;
    return artistCandidates.some((cand) => artistsRoughlyMatch(cand, rel.artist));
  });
}

async function enrichPressingDetails(pressing) {
  if (!pressing?.id) return pressing;
  if (releaseDetailsCache.has(pressing.id)) {
    return releaseDetailsCache.get(pressing.id);
  }

  const token = getEffectiveToken();
  try {
    const res = await axios.get(`https://api.discogs.com/releases/${pressing.id}`, {
      headers: getHeaders(token),
      timeout: 4500,
    });
    const d = res.data || {};
    const country = (d.country || '').trim() || pressing.country || null;
    const year = Number(d.year) > 0 ? Number(d.year) : pressing.year || null;
    const formatSummary = buildFormatSummary(d.formats) || pressing.formatSummary || null;
    const labelName = (d.labels?.[0]?.name || '').trim() || pressing.labelName || null;
    const catno = (d.labels?.[0]?.catno || '').trim() || pressing.catno || null;

    const enriched = {
      ...pressing,
      country,
      year,
      labelName,
      catno,
      formatSummary,
      pressingLabel: buildPressingLabel({ year, labelName, country, formatSummary, catno }),
      url: d.uri || pressing.url,
    };

    releaseDetailsCache.set(pressing.id, enriched);
    return enriched;
  } catch {
    return pressing;
  }
}

module.exports = {
  getDiscogsStatus,
  syncCollection,
  findMatchingPressings,
  enrichPressingDetails,
};
