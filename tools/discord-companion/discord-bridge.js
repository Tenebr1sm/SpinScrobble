const { Client } = require('@xhayper/discord-rpc');
require('dotenv').config();

const CLIENT_ID = '1562650239486402630';
const PI_URL = process.env.PI_URL;
const POLL_INTERVAL_MS = 3000;
const FETCH_TIMEOUT_MS = 4000;
const MAX_CONSECUTIVE_FETCH_ERRORS = 3;
const INITIAL_RECONNECT_DELAY_MS = 5000;
const MAX_RECONNECT_DELAY_MS = 30000;

if (!PI_URL) {
    console.error('Missing PI_URL in .env (e.g. PI_URL=http://192.168.1.20:3000/api/current-track).');
    process.exit(1);
}

let rpcClient = null;
let pollTimer = null;
let reconnectTimer = null;
let reconnectDelayMs = INITIAL_RECONNECT_DELAY_MS;
let isConnected = false;
let isConnecting = false;
let isChecking = false;
let consecutiveFetchErrors = 0;
let lastTrackKey = null;

function stopPolling() {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
}

function resetState() {
    stopPolling();
    isConnected = false;
    isChecking = false;
    consecutiveFetchErrors = 0;
    lastTrackKey = null;
}

async function teardownClient() {
    const client = rpcClient;
    rpcClient = null;
    resetState();

    if (client) {
        try {
            client.removeAllListeners();
            await client.destroy();
        } catch {
            // Stale IPC socket may already be closed
        }
    }
}

function scheduleReconnect(reason) {
    if (reconnectTimer || isConnecting) return;

    const delay = reconnectDelayMs;
    reconnectDelayMs = Math.min(reconnectDelayMs * 2, MAX_RECONNECT_DELAY_MS);
    console.warn(`Discord IPC unavailable (${reason}). Reconnecting in ${delay / 1000}s...`);

    reconnectTimer = setTimeout(async () => {
        reconnectTimer = null;
        await teardownClient();
        await connectDiscord();
    }, delay);
}

function buildTrackKey(track) {
    if (!track) return '__NONE__';
    return [
        track.artist || '',
        track.title || '',
        track.album || '',
        track.artworkUrl || '',
        track.duration || '',
        track.offsetSeconds || '',
        track.discogsPressing?.id || '',
        track.discogsPressing?.pressingLabel || '',
        track.discogsPressing?.url || '',
        track.confirmedAt || '',
        track.updatedAt || '',
    ].join('|');
}

function getDiscogsButtonUrl(track) {
    const directUrl = typeof track?.discogsPressing?.url === 'string'
        ? track.discogsPressing.url.trim()
        : '';
    if (/^https?:\/\//i.test(directUrl) && directUrl.length <= 512) {
        return directUrl;
    }

    const artistName = String(track?.artist || '').trim();
    const rawAlbum = String(track?.album || '').trim();
    if (!artistName && !rawAlbum && !track?.title) return null;

    // Match numbered/subtitled self-titled albums (e.g. "Peter Gabriel 1: Car") on Discogs
    const escapedArtist = artistName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isSelfTitledVariant =
        artistName &&
        rawAlbum &&
        (new RegExp(`^${escapedArtist}\\s*(?:(?:[1-9]|i{1,3}|iv|vi{0,3})\\s*)?[:\\-–—(]`, 'i').test(rawAlbum) ||
            new RegExp(`^${escapedArtist}\\s+(?:[1-9]|i{1,3}|iv|vi{0,3})$`, 'i').test(rawAlbum));

    const yearHint = isSelfTitledVariant && track?.releaseDate
        ? ` ${String(track.releaseDate).slice(0, 4)}`
        : '';
    const query = rawAlbum
        ? isSelfTitledVariant
            ? `${artistName}${yearHint}`
            : `${artistName} ${rawAlbum}`
        : `${artistName} ${track.title || ''}`;

    const searchUrl = `https://www.discogs.com/search/?q=${encodeURIComponent(query.trim())}&type=release`;
    return searchUrl.length <= 512 ? searchUrl : null;
}

async function checkTurntable() {
    if (!isConnected || !rpcClient?.user || isChecking) return;
    isChecking = true;

    let data;
    try {
        const response = await fetch(PI_URL, {
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        data = await response.json();
        consecutiveFetchErrors = 0;
    } catch (err) {
        consecutiveFetchErrors += 1;
        console.error(
            `Could not reach the host (${err.message}) [${consecutiveFetchErrors}/${MAX_CONSECUTIVE_FETCH_ERRORS}]. Make sure backend is running.`
        );

        if (consecutiveFetchErrors >= MAX_CONSECUTIVE_FETCH_ERRORS && lastTrackKey !== '__NONE__') {
            try {
                await rpcClient.user.clearActivity();
                lastTrackKey = '__NONE__';
                console.log('Host unreachable. Cleared Discord status.');
            } catch (ipcErr) {
                console.error(`Failed to clear Discord activity: ${ipcErr.message}`);
                await teardownClient();
                scheduleReconnect('stale IPC connection');
            }
        }

        isChecking = false;
        return;
    }

    const nextKey = buildTrackKey(data.track);
    if (nextKey === lastTrackKey) {
        isChecking = false;
        return;
    }

    try {
        // data.track will be null if the needle is lifted
        if (!data.track) {
            await rpcClient.user.clearActivity();
            lastTrackKey = nextKey;
            console.log('Needle lifted. Cleared Discord status.');
        } else {
            const parsedStart = Number(data.track.confirmedAt);
            const rawStart = Number.isFinite(parsedStart) && parsedStart > 0 ? parsedStart : Date.now();
            const parsedOffset = Number(data.track.offsetSeconds);
            const offsetMs =
                Number.isFinite(parsedOffset) && parsedOffset > 0 ? Math.round(parsedOffset * 1000) : 0;
            const startTime = Math.max(0, rawStart - offsetMs);

            const activityPayload = {
                type: 2,
                details: data.track.title,
                state: data.track.album ? `${data.track.artist}` : `by ${data.track.artist}`,
                largeImageKey: data.track.artworkUrl || 'vinyl_icon',
                startTimestamp: startTime,
            };

            if (data.track.album || data.track.discogsPressing?.pressingLabel) {
                const pressing = data.track.discogsPressing?.pressingLabel;
                const combined = pressing
                    ? data.track.album
                        ? `${data.track.album} — ${pressing}`
                        : pressing
                    : data.track.album;
                activityPayload.largeImageText = combined.slice(0, 128);
            }

            const durationMs = parseInt(data.track.duration, 10);
            if (Number.isFinite(durationMs) && durationMs > 0) {
                activityPayload.endTimestamp = startTime + durationMs;
            }

            const discogsUrl = getDiscogsButtonUrl(data.track);
            if (discogsUrl) {
                activityPayload.buttons = [{ label: 'View on Discogs', url: discogsUrl }];
            }

            await rpcClient.user.setActivity(activityPayload);
            lastTrackKey = nextKey;
            const pressingSuffix = data.track.discogsPressing?.pressingLabel
                ? ` [${data.track.discogsPressing.pressingLabel}]`
                : '';
            console.log(`Pushed to Discord: ${data.track.title} by ${data.track.artist}${data.track.album ? ` (${data.track.album})` : ''}${pressingSuffix}`);
        }
    } catch (err) {
        console.error(`Failed to update Discord activity: ${err.message}`);
        await teardownClient();
        scheduleReconnect('stale IPC connection');
    } finally {
        isChecking = false;
    }
}

async function connectDiscord() {
    if (isConnecting) return;
    isConnecting = true;

    const client = new Client({ clientId: CLIENT_ID });
    rpcClient = client;

    client.on('ready', () => {
        if (rpcClient !== client) return;
        isConnecting = false;
        isConnected = true;
        reconnectDelayMs = INITIAL_RECONNECT_DELAY_MS;
        consecutiveFetchErrors = 0;
        lastTrackKey = null;

        console.log(`Connected to Discord as ${client.user.username}`);
        console.log('Polling turntable status from the network...');

        stopPolling();
        checkTurntable();
        pollTimer = setInterval(checkTurntable, POLL_INTERVAL_MS);
    });

    const handleDisconnect = (label) => {
        if (rpcClient !== client) return;
        isConnecting = false;
        resetState();
        scheduleReconnect(label);
    };

    client.on('disconnected', () => handleDisconnect('disconnected'));
    client.on('close', () => handleDisconnect('connection closed'));
    client.on('error', (err) => {
        console.error(`Discord RPC error: ${err?.message || err}`);
        handleDisconnect('RPC error');
    });

    try {
        await client.login();
    } catch (err) {
        if (rpcClient === client) {
            isConnecting = false;
            console.error(`Discord login failed: ${err?.message || err}`);
            await teardownClient();
            scheduleReconnect('login failed');
        }
    }
}

process.on('SIGINT', async () => {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
    await teardownClient();
    process.exit(0);
});

connectDiscord();
