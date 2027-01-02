const axios = require('axios');
const { generateSignature } = require('./signature');
const { getSession } = require('./session-store');
const { getRelayUrl, isRelayMode } = require('./client-config');
require('dotenv').config();

const API_URL = 'https://ws.audioscrobbler.com/2.0/';

/**
 * Triggers the "Listening Now" status on the user's Last.fm profile.
 */
async function setNowPlaying(artist, track, album = '', durationSec = null) {
  const { sessionKey } = getSession();
  if (!sessionKey) {
    console.log('[Last.fm] Skipping Now Playing (no account logged in).');
    return;
  }

  const validDurationSec =
    Number.isFinite(Number(durationSec)) && Number(durationSec) > 0
      ? Math.round(Number(durationSec))
      : null;

  if (isRelayMode()) {
    try {
      await axios.post(
        `${getRelayUrl()}/now-playing`,
        {
          sk: sessionKey,
          artist,
          track,
          album: album || undefined,
          duration: validDurationSec || undefined,
        },
        { timeout: 8000 }
      );
      console.log(`[Last.fm] Now Playing: ${track} by ${artist}`);
    } catch (err) {
      console.error(
        '[Last.fm] Now Playing Error:',
        err.response?.data?.message || err.response?.data?.error || err.message
      );
    }
    return;
  }

  const params = {
    method: 'track.updateNowPlaying',
    api_key: process.env.LASTFM_API_KEY,
    sk: sessionKey,
    artist,
    track,
  };

  if (album) params.album = album;
  if (validDurationSec) params.duration = validDurationSec;

  params.api_sig = generateSignature(params);
  const formData = new URLSearchParams(params);

  try {
    await axios.post(API_URL, formData.toString());
    console.log(`[Last.fm] Now Playing: ${track} by ${artist}`);
  } catch (err) {
    console.error(
      '[Last.fm] Now Playing Error:',
      err.response ? err.response.data.message : err.message
    );
  }
}

/**
 * Logs a track scrobble to the user's Last.fm history.
 * @param {number} startTimestamp - UTC UNIX timestamp (seconds) when the song started.
 */
async function scrobbleTrack(artist, track, startTimestamp, album = '') {
  const { sessionKey } = getSession();
  if (!sessionKey) {
    console.log('[Last.fm] Skipping Scrobble (no account logged in).');
    return;
  }

  if (isRelayMode()) {
    try {
      await axios.post(
        `${getRelayUrl()}/scrobble`,
        {
          sk: sessionKey,
          artist,
          track,
          timestamp: startTimestamp,
          album: album || undefined,
        },
        { timeout: 8000 }
      );
      console.log(`[Last.fm] Successfully scrobbled: ${track} by ${artist}`);
    } catch (err) {
      console.error(
        '[Last.fm] Scrobble Error:',
        err.response?.data?.message || err.response?.data?.error || err.message
      );
    }
    return;
  }

  const params = {
    method: 'track.scrobble',
    api_key: process.env.LASTFM_API_KEY,
    sk: sessionKey,
    artist,
    track,
    timestamp: startTimestamp,
  };

  if (album) params.album = album;

  params.api_sig = generateSignature(params);
  const formData = new URLSearchParams(params);

  try {
    await axios.post(API_URL, formData.toString());
    console.log(`[Last.fm] Successfully scrobbled: ${track} by ${artist}`);
  } catch (err) {
    console.error(
      '[Last.fm] Scrobble Error:',
      err.response ? err.response.data.message : err.message
    );
  }
}

module.exports = {
  setNowPlaying,
  scrobbleTrack,
};
