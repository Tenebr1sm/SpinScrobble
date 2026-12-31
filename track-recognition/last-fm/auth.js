const axios = require('axios');
const { generateSignature } = require('./signature');
const { getRelayUrl, isDirectConfigured, isRelayMode, isLastFmConfigured } = require('./client-config');

const LASTFM_API_URL = 'https://ws.audioscrobbler.com/2.0/';
const CALLBACK_URL = 'http://localhost:3000/callback';

function isConfigured() {
  return isLastFmConfigured();
}

/**
 * Legacy callback-based login URL (used by GET /login fallback in direct mode)
 */
function getLoginUrl(callbackUrl = CALLBACK_URL) {
  const apiKey = process.env.LASTFM_API_KEY;
  return `https://www.last.fm/api/auth/?api_key=${apiKey}&cb=${encodeURIComponent(callbackUrl)}`;
}

/**
 * Desktop/Strawberry-style Step 1: obtain a short-lived token + Last.fm approval URL.
 * Works via either the Cloudflare Worker relay or direct local .env credentials.
 */
async function startTokenAuth() {
  if (isRelayMode()) {
    const res = await axios.get(`${getRelayUrl()}/auth/token`, { timeout: 8000 });
    if (!res.data?.token || !res.data?.authUrl) {
      throw new Error(res.data?.error || 'Relay did not return a Last.fm token');
    }
    return { token: res.data.token, authUrl: res.data.authUrl };
  }

  if (!isDirectConfigured()) {
    throw new Error('Last.fm is not configured (set LASTFM_RELAY_URL or local Last.fm API keys)');
  }

  const apiKey = process.env.LASTFM_API_KEY;
  const params = {
    method: 'auth.getToken',
    api_key: apiKey,
  };
  params.api_sig = generateSignature(params);

  const response = await axios.get(LASTFM_API_URL, {
    params: { ...params, format: 'json' },
    timeout: 8000,
  });

  const token = response.data?.token;
  if (!token) {
    throw new Error(response.data?.message || 'Failed to request Last.fm token');
  }

  const authUrl = `https://www.last.fm/api/auth/?api_key=${encodeURIComponent(apiKey)}&token=${encodeURIComponent(token)}`;
  return { token, authUrl };
}

/**
 * Desktop/Strawberry-style Step 2: exchange the token once the user clicks Allow.
 * Returns { pending: true } while waiting for approval.
 */
async function pollTokenAuth(token) {
  if (!token) {
    throw new Error('Missing Last.fm auth token');
  }

  if (isRelayMode()) {
    const res = await axios.post(
      `${getRelayUrl()}/auth/session`,
      { token },
      { timeout: 8000, validateStatus: (status) => status < 500 }
    );
    if (res.data?.pending) {
      return { pending: true };
    }
    if (!res.data?.sessionKey) {
      throw new Error(res.data?.error || 'Relay did not return a session key');
    }
    return {
      pending: false,
      sessionKey: res.data.sessionKey,
      username: res.data.username,
    };
  }

  const params = {
    method: 'auth.getSession',
    api_key: process.env.LASTFM_API_KEY,
    token,
  };
  params.api_sig = generateSignature(params);

  const response = await axios.get(LASTFM_API_URL, {
    params: { ...params, format: 'json' },
    timeout: 8000,
    // Last.fm returns HTTP 403 with JSON { error: 14 } while waiting for user approval
    validateStatus: (status) => status < 500,
  });

  // Error 14 = "This token has not been authorized"
  if (response.data?.error === 14) {
    return { pending: true };
  }
  if (response.data?.error) {
    throw new Error(response.data.message || `Last.fm error ${response.data.error}`);
  }
  if (!response.data?.session?.key) {
    throw new Error('No session returned by Last.fm');
  }

  return {
    pending: false,
    sessionKey: response.data.session.key,
    username: response.data.session.name,
  };
}

/**
 * Legacy callback token exchange
 */
async function getSessionKey(token) {
  const result = await pollTokenAuth(token);
  if (result.pending) {
    throw new Error('Last.fm token has not been authorized yet');
  }
  return {
    sessionKey: result.sessionKey,
    username: result.username,
  };
}

module.exports = {
  isConfigured,
  getLoginUrl,
  startTokenAuth,
  pollTokenAuth,
  getSessionKey,
};
