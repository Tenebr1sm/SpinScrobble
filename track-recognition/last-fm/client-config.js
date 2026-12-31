// Shared Last.fm mode helper.
// Set DEFAULT_RELAY_URL once you deploy tools/lastfm-relay so every user gets
// one-click Last.fm login with zero .env configuration.
const DEFAULT_RELAY_URL = 'https://spinscrobble-lastfm-relay.shadowlord058.workers.dev';

function getRelayUrl() {
  let configured = (process.env.LASTFM_RELAY_URL || DEFAULT_RELAY_URL || '').trim();
  if (!configured) return null;
  if (!/^https?:\/\//i.test(configured)) {
    configured = `https://${configured}`;
  }
  return configured.replace(/\/+$/, '');
}

function isDirectConfigured() {
  return Boolean(process.env.LASTFM_API_KEY && process.env.LASTFM_API_SECRET);
}

function isRelayMode() {
  return !isDirectConfigured() && Boolean(getRelayUrl());
}

function isLastFmConfigured() {
  return isDirectConfigured() || Boolean(getRelayUrl());
}

function buildPublicLastFmRequest(params) {
  if (isRelayMode()) {
    return {
      url: `${getRelayUrl()}/public`,
      params,
    };
  }

  return {
    url: 'https://ws.audioscrobbler.com/2.0/',
    params: {
      ...params,
      api_key: params.api_key || process.env.LASTFM_API_KEY,
      format: 'json',
    },
  };
}

module.exports = {
  getRelayUrl,
  isDirectConfigured,
  isRelayMode,
  isLastFmConfigured,
  buildPublicLastFmRequest,
};
