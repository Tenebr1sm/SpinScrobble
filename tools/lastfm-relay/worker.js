// Minimal Cloudflare Worker relay for SpinScrobbler's Last.fm OAuth & scrobbling.
// Keeps LASTFM_API_KEY and LASTFM_API_SECRET off client machines and out of Git.

const LASTFM_API_URL = 'https://ws.audioscrobbler.com/2.0/';

const ALLOWED_PUBLIC_METHODS = new Set([
  'track.getInfo',
  'track.getSimilar',
  'track.search',
  'artist.getSimilar',
  'artist.getTopTracks',
  'album.getInfo',
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

// Pure-JS UTF-8 MD5 (matches Node crypto.createHash('md5').update(s, 'utf8').digest('hex'))
// so the Worker needs zero dependencies or Node compatibility flags.
function md5(input) {
  const bytes = new TextEncoder().encode(input);
  const words = [];
  for (let i = 0; i < bytes.length; i += 1) {
    words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << ((i % 4) * 8));
  }
  const bitLen = bytes.length * 8;
  words[bitLen >> 5] = (words[bitLen >> 5] || 0) | (0x80 << (bitLen % 32));
  words[(((bitLen + 64) >>> 9) << 4) + 14] = bitLen;

  const add = (x, y) => {
    const lsw = (x & 0xffff) + (y & 0xffff);
    return ((((x >> 16) + (y >> 16) + (lsw >> 16)) << 16) | (lsw & 0xffff)) | 0;
  };
  const rol = (num, cnt) => (num << cnt) | (num >>> (32 - cnt));
  const cmn = (q, a, b, x, s, t) => add(rol(add(add(a, q), add(x, t)), s), b);
  const ff = (a, b, c, d, x, s, t) => cmn((b & c) | (~b & d), a, b, x, s, t);
  const gg = (a, b, c, d, x, s, t) => cmn((b & d) | (c & ~d), a, b, x, s, t);
  const hh = (a, b, c, d, x, s, t) => cmn(b ^ c ^ d, a, b, x, s, t);
  const ii = (a, b, c, d, x, s, t) => cmn(c ^ (b | ~d), a, b, x, s, t);

  let a = 1732584193;
  let b = -271733879;
  let c = -1732584194;
  let d = 271733878;

  for (let i = 0; i < words.length; i += 16) {
    const oa = a;
    const ob = b;
    const oc = c;
    const od = d;
    const w = (k) => words[i + k] | 0;

    a = ff(a, b, c, d, w(0), 7, -680876936);
    d = ff(d, a, b, c, w(1), 12, -389564586);
    c = ff(c, d, a, b, w(2), 17, 606105819);
    b = ff(b, c, d, a, w(3), 22, -1044525330);
    a = ff(a, b, c, d, w(4), 7, -176418897);
    d = ff(d, a, b, c, w(5), 12, 1200080426);
    c = ff(c, d, a, b, w(6), 17, -1473231341);
    b = ff(b, c, d, a, w(7), 22, -45705983);
    a = ff(a, b, c, d, w(8), 7, 1770035416);
    d = ff(d, a, b, c, w(9), 12, -1958414417);
    c = ff(c, d, a, b, w(10), 17, -42063);
    b = ff(b, c, d, a, w(11), 22, -1990404162);
    a = ff(a, b, c, d, w(12), 7, 1804603682);
    d = ff(d, a, b, c, w(13), 12, -40341101);
    c = ff(c, d, a, b, w(14), 17, -1502002290);
    b = ff(b, c, d, a, w(15), 22, 1236535329);

    a = gg(a, b, c, d, w(1), 5, -165796510);
    d = gg(d, a, b, c, w(6), 9, -1069501632);
    c = gg(c, d, a, b, w(11), 14, 643717713);
    b = gg(b, c, d, a, w(0), 20, -373897302);
    a = gg(a, b, c, d, w(5), 5, -701558691);
    d = gg(d, a, b, c, w(10), 9, 38016083);
    c = gg(c, d, a, b, w(15), 14, -660478335);
    b = gg(b, c, d, a, w(4), 20, -405537848);
    a = gg(a, b, c, d, w(9), 5, 568446438);
    d = gg(d, a, b, c, w(14), 9, -1019803690);
    c = gg(c, d, a, b, w(3), 14, -187363961);
    b = gg(b, c, d, a, w(8), 20, 1163531501);
    a = gg(a, b, c, d, w(13), 5, -1444681467);
    d = gg(d, a, b, c, w(2), 9, -51403784);
    c = gg(c, d, a, b, w(7), 14, 1735328473);
    b = gg(b, c, d, a, w(12), 20, -1926607734);

    a = hh(a, b, c, d, w(5), 4, -378558);
    d = hh(d, a, b, c, w(8), 11, -2022574463);
    c = hh(c, d, a, b, w(11), 16, 1839030562);
    b = hh(b, c, d, a, w(14), 23, -35309556);
    a = hh(a, b, c, d, w(1), 4, -1530992060);
    d = hh(d, a, b, c, w(4), 11, 1272893353);
    c = hh(c, d, a, b, w(7), 16, -155497632);
    b = hh(b, c, d, a, w(10), 23, -1094730640);
    a = hh(a, b, c, d, w(13), 4, 681279174);
    d = hh(d, a, b, c, w(0), 11, -358537222);
    c = hh(c, d, a, b, w(3), 16, -722521979);
    b = hh(b, c, d, a, w(6), 23, 76029189);
    a = hh(a, b, c, d, w(9), 4, -640364487);
    d = hh(d, a, b, c, w(12), 11, -421815835);
    c = hh(c, d, a, b, w(15), 16, 530742520);
    b = hh(b, c, d, a, w(2), 23, -995338651);

    a = ii(a, b, c, d, w(0), 6, -198630844);
    d = ii(d, a, b, c, w(7), 10, 1126891415);
    c = ii(c, d, a, b, w(14), 15, -1416354905);
    b = ii(b, c, d, a, w(5), 21, -57434055);
    a = ii(a, b, c, d, w(12), 6, 1700485571);
    d = ii(d, a, b, c, w(3), 10, -1894986606);
    c = ii(c, d, a, b, w(10), 15, -1051523);
    b = ii(b, c, d, a, w(1), 21, -2054922799);
    a = ii(a, b, c, d, w(8), 6, 1873313359);
    d = ii(d, a, b, c, w(15), 10, -30611744);
    c = ii(c, d, a, b, w(6), 15, -1560198380);
    b = ii(b, c, d, a, w(13), 21, 1309151649);
    a = ii(a, b, c, d, w(4), 6, -145523070);
    d = ii(d, a, b, c, w(11), 10, -1120210379);
    c = ii(c, d, a, b, w(2), 15, 718787259);
    b = ii(b, c, d, a, w(9), 21, -343485551);

    a = add(a, oa);
    b = add(b, ob);
    c = add(c, oc);
    d = add(d, od);
  }

  return [a, b, c, d]
    .map((word) => {
      let hex = '';
      for (let j = 0; j < 4; j += 1) {
        hex += ((word >>> (j * 8)) & 0xff).toString(16).padStart(2, '0');
      }
      return hex;
    })
    .join('');
}

function signParams(params, apiSecret) {
  const sigBase = Object.keys(params)
    .sort()
    .filter((key) => key !== 'format' && key !== 'callback')
    .map((key) => `${key}${params[key]}`)
    .join('');
  return md5(`${sigBase}${apiSecret}`);
}

async function callLastFmGet(params) {
  const url = new URL(LASTFM_API_URL);
  for (const [k, v] of Object.entries({ ...params, format: 'json' })) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString());
  const data = await res.json();
  return { status: res.status, data };
}

async function callLastFmPost(params) {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) form.set(k, String(v));
  }
  const res = await fetch(LASTFM_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const text = await res.text();
  try {
    return { status: res.status, data: JSON.parse(text) };
  } catch {
    return { status: res.status, data: { raw: text } };
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const apiKey = env.LASTFM_API_KEY;
    const apiSecret = env.LASTFM_API_SECRET;
    if (!apiKey || !apiSecret) {
      return jsonResponse({ error: 'Relay missing LASTFM_API_KEY or LASTFM_API_SECRET' }, 500);
    }

    const url = new URL(request.url);
    const { pathname, searchParams } = url;

    if (request.method === 'GET' && pathname === '/health') {
      return jsonResponse({ ok: true });
    }

    // Step 1: Request an unauthorized token and return the Last.fm approval URL
    if (request.method === 'GET' && pathname === '/auth/token') {
      const params = { method: 'auth.getToken', api_key: apiKey };
      params.api_sig = signParams(params, apiSecret);
      const { status, data } = await callLastFmGet(params);
      if (!data?.token) {
        return jsonResponse({ error: data?.message || 'Failed to get Last.fm token' }, status || 502);
      }
      const authUrl = `https://www.last.fm/api/auth/?api_key=${encodeURIComponent(apiKey)}&token=${encodeURIComponent(data.token)}`;
      return jsonResponse({ token: data.token, authUrl });
    }

    // Step 2: Poll/exchange the token for the user's personal session key once approved
    if (request.method === 'POST' && pathname === '/auth/session') {
      const body = await request.json().catch(() => ({}));
      if (!body?.token) {
        return jsonResponse({ error: 'Missing token' }, 400);
      }
      const params = { method: 'auth.getSession', api_key: apiKey, token: body.token };
      params.api_sig = signParams(params, apiSecret);
      const { status, data } = await callLastFmGet(params);

      // Error 14 = "This token has not been authorized" (user hasn't clicked Allow yet)
      if (data?.error === 14) {
        return jsonResponse({ pending: true });
      }
      if (data?.error) {
        return jsonResponse({ error: data.message, code: data.error }, status || 400);
      }
      if (!data?.session?.key) {
        return jsonResponse({ error: 'No session returned by Last.fm' }, 502);
      }
      return jsonResponse({
        pending: false,
        sessionKey: data.session.key,
        username: data.session.name,
      });
    }

    // Signed Now Playing update
    if (request.method === 'POST' && pathname === '/now-playing') {
      const body = await request.json().catch(() => ({}));
      if (!body?.sk || !body?.artist || !body?.track) {
        return jsonResponse({ error: 'Missing sk, artist, or track' }, 400);
      }
      const params = {
        method: 'track.updateNowPlaying',
        api_key: apiKey,
        sk: body.sk,
        artist: body.artist,
        track: body.track,
      };
      if (body.album) params.album = body.album;
      if (Number(body.duration) > 0) params.duration = Math.round(Number(body.duration));
      params.api_sig = signParams(params, apiSecret);
      const { status, data } = await callLastFmPost({ ...params, format: 'json' });
      return jsonResponse(data, status);
    }

    // Signed scrobble submission
    if (request.method === 'POST' && pathname === '/scrobble') {
      const body = await request.json().catch(() => ({}));
      if (!body?.sk || !body?.artist || !body?.track || !body?.timestamp) {
        return jsonResponse({ error: 'Missing sk, artist, track, or timestamp' }, 400);
      }
      const params = {
        method: 'track.scrobble',
        api_key: apiKey,
        sk: body.sk,
        artist: body.artist,
        track: body.track,
        timestamp: body.timestamp,
      };
      if (body.album) params.album = body.album;
      if (Number(body.duration) > 0) params.duration = Math.round(Number(body.duration));
      params.api_sig = signParams(params, apiSecret);
      const { status, data } = await callLastFmPost({ ...params, format: 'json' });
      return jsonResponse(data, status);
    }

    // Read-only allowlisted public lookups (artwork, recommendations, search)
    if (request.method === 'GET' && pathname === '/public') {
      const method = searchParams.get('method');
      if (!method || !ALLOWED_PUBLIC_METHODS.has(method)) {
        return jsonResponse({ error: 'Disallowed or missing Last.fm method' }, 400);
      }
      const params = { method, api_key: apiKey };
      for (const [k, v] of searchParams.entries()) {
        if (k !== 'method' && k !== 'api_key' && k !== 'api_sig' && k !== 'sk') {
          params[k] = v;
        }
      }
      const { status, data } = await callLastFmGet(params);
      return jsonResponse(data, status);
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },
};
