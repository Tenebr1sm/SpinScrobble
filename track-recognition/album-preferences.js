const fs = require('fs');
const path = require('path');
const { normalizeText } = require('./track-utils.js');

const PREFERENCES_FILE = path.join(__dirname, 'preferred-albums.json');

function buildKey(artist, title) {
  return `${normalizeText(artist, false)}|${normalizeText(title, true)}`;
}

function loadPreferences() {
  try {
    if (fs.existsSync(PREFERENCES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PREFERENCES_FILE, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    }
  } catch (err) {
    console.warn('[AlbumPrefs] Failed to read preferred-albums.json:', err.message);
  }
  return {};
}

let preferences = loadPreferences();

function savePreferences() {
  try {
    fs.writeFileSync(PREFERENCES_FILE, JSON.stringify(preferences, null, 2), 'utf8');
  } catch (err) {
    console.error('[AlbumPrefs] Failed to save preferred-albums.json:', err.message);
  }
}

function getPreferredAlbum(artist, title) {
  if (!artist || !title) return null;
  return preferences[buildKey(artist, title)] || null;
}

function setPreferredAlbum(
  artist,
  title,
  {
    album = null,
    preferredArtist = null,
    preferredTitle = null,
    preferredArtworkUrl = null,
    preferredDiscogsId = null,
    releaseDate = null,
    artworkUrl = null,
    duration = null,
  }
) {
  if (!artist || !title) return null;

  const key = buildKey(artist, title);
  const existing = preferences[key] || {};
  const nextAlbum = album !== null && String(album).trim() ? String(album).trim() : existing.album || null;
  const nextArtist =
    preferredArtist !== null
      ? String(preferredArtist).trim() || null
      : existing.preferredArtist || null;
  const nextTitle =
    preferredTitle !== null
      ? String(preferredTitle).trim() || null
      : existing.preferredTitle || null;
  const nextPreferredArtwork =
    preferredArtworkUrl !== null
      ? String(preferredArtworkUrl).trim() || null
      : existing.preferredArtworkUrl || null;
  const nextDiscogsId =
    preferredDiscogsId !== null
      ? Number(preferredDiscogsId) || null
      : existing.preferredDiscogsId || null;

  if (!nextAlbum && !nextArtist && !nextTitle && !nextPreferredArtwork && !nextDiscogsId) return null;

  const entry = {
    artist: artist.trim(),
    title: title.trim(),
    album: nextAlbum,
    preferredArtist: nextArtist,
    preferredTitle: nextTitle,
    preferredArtworkUrl: nextPreferredArtwork,
    preferredDiscogsId: nextDiscogsId,
    releaseDate: releaseDate !== null ? releaseDate || null : existing.releaseDate || null,
    artworkUrl: artworkUrl !== null ? artworkUrl || null : existing.artworkUrl || null,
    duration: duration !== null ? Number(duration) || null : existing.duration || null,
    updatedAt: Date.now(),
  };

  preferences[key] = entry;
  savePreferences();
  return entry;
}

function clearPreferredField(artist, title, field) {
  if (!artist || !title) return null;
  const key = buildKey(artist, title);
  const existing = preferences[key];
  if (!existing) return null;

  if (field === 'artist') {
    existing.preferredArtist = null;
  } else if (field === 'title') {
    existing.preferredTitle = null;
  } else if (field === 'artwork') {
    existing.preferredArtworkUrl = null;
  } else if (field === 'discogs') {
    existing.preferredDiscogsId = null;
  } else if (field === 'album') {
    existing.album = null;
    existing.releaseDate = null;
    existing.artworkUrl = null;
    existing.duration = null;
  } else {
    delete preferences[key];
    savePreferences();
    return null;
  }

  if (
    !existing.album &&
    !existing.preferredArtist &&
    !existing.preferredTitle &&
    !existing.preferredArtworkUrl &&
    !existing.preferredDiscogsId
  ) {
    delete preferences[key];
    savePreferences();
    return null;
  }

  existing.updatedAt = Date.now();
  preferences[key] = existing;
  savePreferences();
  return existing;
}

function clearPreferredAlbum(artist, title) {
  if (!artist || !title) return false;
  const key = buildKey(artist, title);
  if (!(key in preferences)) return false;
  delete preferences[key];
  savePreferences();
  return true;
}

module.exports = {
  getPreferredAlbum,
  setPreferredAlbum,
  clearPreferredAlbum,
  clearPreferredField,
};
