const path = require('path');
const { recognizeWithShazam } = require('./shazam-client.js');
const { SongValidator } = require('./song-validator.js');
const lastfm = require('./last-fm');
const {
    fetchMusicBrainzMetadata,
    fetchItunesMetadata,
    fetchCoverArtArchiveUrl,
    chooseAlbumAndArtwork,
    normalizeYearDate
} = require('./metadata-enricher.js');
const { getPreferredAlbum } = require('./album-preferences.js');
const { addHistoryEntry, getAppState } = require('./state-store.js');
const { findMatchingPressings, enrichPressingDetails } = require('./discogs-client.js');
const lastfmArtwork = require('./last-fm/fetchLastFmArtwork');

const validator = new SongValidator({
        requiredMatches: 2,
        timecodeTolerance: 12
});

const NOW_PLAYING_REFRESH_MS = 4 * 60 * 1000;
// Wait past one 45s re-check + 15s confirmation cycle before submitting to Last.fm
// so brief Shazam mis-identifications (like a live version blip) never get scrobbled.
const SCROBBLE_DELAY_MS = 65 * 1000;
const MIN_SCROBBLE_DELAY_MS = 20 * 1000;
const DIFFERENT_TRACK_GRACE_MS = 25 * 1000;

let currentTrack = null;
let activeSuiteKey = null;
let activeSuiteStartedAt = 0;
let lastNowPlayingSentAt = 0;
let pendingScrobble = null;
let lastDifferentTrackAt = 0;

function resetSuiteTracking() {
    activeSuiteKey = null;
    activeSuiteStartedAt = 0;
    lastNowPlayingSentAt = 0;
}

function cancelPendingScrobble(reason = 'replaced') {
    if (!pendingScrobble) return;
    clearTimeout(pendingScrobble.timer);
    console.log(
        `[Last.fm] Cancelled pending scrobble (${reason}): ${pendingScrobble.title} by ${pendingScrobble.artist}`
    );
    pendingScrobble = null;
}

function computeScrobbleDelayMs(durationMs) {
    const dur = Number(durationMs);
    if (Number.isFinite(dur) && dur > 0 && dur < SCROBBLE_DELAY_MS * 2) {
        return Math.max(MIN_SCROBBLE_DELAY_MS, Math.round(dur * 0.5));
    }
    return SCROBBLE_DELAY_MS;
}

async function flushPendingScrobble() {
    if (!pendingScrobble) return;

    // If Shazam just flagged a possible different track (match 1/2), hold off briefly
    // so the next confirmation check can cancel this scrobble if it really changed.
    const msSinceDifferent = Date.now() - lastDifferentTrackAt;
    if (msSinceDifferent < DIFFERENT_TRACK_GRACE_MS) {
        const deferMs = DIFFERENT_TRACK_GRACE_MS - msSinceDifferent + 2000;
        pendingScrobble.timer = setTimeout(flushPendingScrobble, deferMs);
        return;
    }

    const entry = pendingScrobble;
    pendingScrobble = null;
    try {
        await lastfm.scrobbleTrack(
            entry.artist,
            entry.title,
            entry.startedAtSec,
            entry.album ?? ''
        );
    } catch (e) {
        console.error('Last.fm scrobble failed:', e);
    }
}

function scheduleScrobble(trackObj, capturedAt) {
    cancelPendingScrobble('new track confirmed');
    const delayMs = computeScrobbleDelayMs(trackObj.duration);
    const delaySec = Math.round(delayMs / 1000);
    console.log(
        `[Last.fm] Holding scrobble for ${delaySec}s to verify match: ${trackObj.title} by ${trackObj.artist}`
    );
    pendingScrobble = {
        artist: trackObj.artist,
        title: trackObj.title,
        album: trackObj.album ?? '',
        startedAtSec: Math.floor((Number(capturedAt) || Date.now()) / 1000),
        timer: setTimeout(flushPendingScrobble, delayMs),
    };
}

function maybeRefreshNowPlaying(trackObj) {
    if (!trackObj?.artist || !trackObj?.title) return;
    const now = Date.now();
    if (now - lastNowPlayingSentAt < NOW_PLAYING_REFRESH_MS) return;
    lastNowPlayingSentAt = now;
    const durationSec = Number(trackObj.duration) > 0 ? Math.round(Number(trackObj.duration) / 1000) : null;
    lastfm.setNowPlaying(trackObj.artist, trackObj.title, trackObj.album ?? '', durationSec);
}

function getArtworkUrl(track, lastFmArtworkUrl = null) {
    const appleArtwork = track.apple_music?.artwork?.url;
    const artworkUrl = lastFmArtworkUrl
        ?? track.spotify?.album?.images?.[0]?.url
        ?? (appleArtwork
            ? appleArtwork.replace('{w}', '600').replace('{h}', '600')
            : null)
        ?? track.deezer?.album?.cover_big
        ?? track.artwork;

    return typeof artworkUrl === 'string' ? artworkUrl : null;
} // returns atwork for track, first spotify, then apple music, ect. returns nothing if theres no valid artwork url. 

function cleanMetadata(str) {
    if (!str) return str;
    //strips out extra data like "(2007 Stereo Mix)", "[Remaster]", or "- 2015 Remaster"
    return str.replace(/\s*[\(\[].*?(remaster|mix|live|stereo|edition|deluxe|version).*?[\)\]]\s*/gi, '')
              //uses \s+ to require actual spaces around the hyphen, protecting words like "Cul-de-sac"
              .replace(/\s+-\s+.*?(remaster|mix|live|edition|deluxe|version).*/gi, '')
              .trim();
}

function computeLiveOffsetSeconds(rawOffset, sampleDurationSec, durationMs = null) {
    const base = Number(rawOffset);
    if (!Number.isFinite(base)) return null;
    const sampleLead =
        Number.isFinite(Number(sampleDurationSec)) && Number(sampleDurationSec) > 0
            ? Number(sampleDurationSec)
            : 0;
    // Shazam's match offset points to the start of the clip while capturedAt is the end.
    let live = Math.max(0, base) + sampleLead;
    if (Number.isFinite(Number(durationMs)) && Number(durationMs) > 0) {
        live = Math.min(live, Number(durationMs) / 1000);
    }
    return Math.round(live * 10) / 10;
}

async function processSample(filePath, capturedAt, sampleDurationSec = null) {
    console.log('\n================================');
    console.log('File:', path.basename(filePath));

    console.log('Capture timestamp:', capturedAt);

    let track;

    try {
        track = await recognizeWithShazam(filePath);
    } catch (error) {
        const errorType = error?.errorType || 'error';
        if (errorType === 'rate_limited') {
            console.warn('Skipping validation. Shazam rate limited (429).');
            return {
                accepted: false,
                reason: 'Rate limited',
                errorType: 'rate_limited',
                error: error.message
            };
        }
        console.log('Skipping validation. Shazam request failed');
        return {
            accepted: false,
            reason: 'Recognition error',
            errorType,
            error: error?.message || 'Unknown error'
        };
    }

    if (!track) {
        console.log('Shazam did not recognize a track.');
        const validation = validator.process(null, capturedAt);
        console.log('Validation:', validation);

        return validation;
    }

    //clean metadata before last.fm
    track.title = cleanMetadata(track.title);
    track.album = cleanMetadata(track.album);

    console.log('Recognized:',`${track.artist} - ${track.title}`);
    console.log('Timecode:', track.timecode);

    const validation = validator.process(track, capturedAt);

    if (!validation.accepted && validation.reason === 'Different track detected') {
        lastDifferentTrackAt = Date.now();
    }

    if (validation.accepted && validation.newTrack) {
        lastDifferentTrackAt = 0;
        // Fetch Last.fm, MusicBrainz, and iTunes metadata in parallel on confirmation
        const [lastFmData, musicBrainz, itunes] = await Promise.all([
            lastfmArtwork.fetchLastFmArtwork(track.artist, track.title),
            fetchMusicBrainzMetadata({
                isrc: track.isrc,
                artist: track.artist,
                title: track.title
            }),
            fetchItunesMetadata({
                artist: track.artist,
                title: track.title
            })
        ]);

        const { artworkUrl, albumName, duration } = lastFmData || {};

        //convert last.fm's duration to a number. set to null if 0 or NaN as fallback
        const parsedDuration = parseInt(duration, 10);
        const validDuration = (parsedDuration > 0) ? parsedDuration : null;

        const shouldCollapseSuites = getAppState()?.settings?.collapseSuites !== false;
        const parentSuite = shouldCollapseSuites ? itunes?.parentSuite || null : null;

        if (parentSuite) {
            const suiteKey = `${track.artist.toLowerCase()}|${parentSuite.suiteTitle.toLowerCase()}`;
            const withinSameSuite =
                activeSuiteKey === suiteKey &&
                capturedAt - activeSuiteStartedAt < (parentSuite.duration || 1800000) + 60000;

            if (withinSameSuite && currentTrack) {
                console.log(`Continuing multi-part suite: ${currentTrack.artist} - ${currentTrack.title} (${track.title})`);
                maybeRefreshNowPlaying(currentTrack);
                return {
                    ...validation,
                    newTrack: false,
                    reason: 'Track still confirmed',
                    trackDurationMs: currentTrack.duration ?? null,
                    offsetSeconds: null,
                };
            }

            activeSuiteKey = suiteKey;
            activeSuiteStartedAt = capturedAt;
            track = {
                ...track,
                title: parentSuite.suiteTitle,
                album: cleanMetadata(parentSuite.album) ?? parentSuite.album ?? track.album,
            };
        } else {
            resetSuiteTracking();
        }

        const preferred = getPreferredAlbum(track.artist, track.title);
        const chosen = chooseAlbumAndArtwork({
            shazamAlbum: track.album ?? track.apple_music?.albumName ?? track.apple_music?.album ?? null,
            shazamArtwork: getArtworkUrl(track, null),
            lastFm: { artworkUrl, albumName },
            musicBrainz,
            itunes: parentSuite
                ? {
                    album: parentSuite.album,
                    releaseDate: parentSuite.releaseDate,
                    duration: parentSuite.duration,
                    artworkUrl: parentSuite.artworkUrl,
                    isCompilation: parentSuite.isCompilation,
                    isTwofer: parentSuite.isTwofer,
                    releases: [parentSuite, ...(itunes?.releases || [])],
                }
                : itunes,
            preferred
        });

        let finalArtworkUrl = preferred?.preferredArtworkUrl || chosen.artworkUrl;
        if (!finalArtworkUrl && chosen.album) {
            // Try matching artwork specifically for the chosen original album
            // before falling back to a compilation/twofer cover.
            const [lfmAlbumArt, caaArt] = await Promise.all([
                lastfmArtwork.fetchLastFmAlbumArtwork(track.artist, chosen.album),
                fetchCoverArtArchiveUrl(chosen.releaseGroupId)
            ]);
            finalArtworkUrl = lfmAlbumArt || caaArt || getArtworkUrl(track, artworkUrl);
        }

        const resolvedDuration =
            parentSuite?.duration ??
            chosen.duration ??
            musicBrainz?.duration ??
            itunes?.duration ??
            track.spotify?.duration_ms ??
            track.apple_music?.durationInMillis ??
            validDuration ??
            null;

        const resolvedAlbum = cleanMetadata(chosen.album) ?? null;
        const resolvedArtist = preferred?.preferredArtist || track.artist;
        const discogsPressings = findMatchingPressings({
            artist: resolvedArtist,
            originalArtist: track.artist,
            album: resolvedAlbum,
        });
        let discogsPressing = null;
        if (discogsPressings.length > 0) {
            const preferredMatch = preferred?.preferredDiscogsId
                ? discogsPressings.find((p) => Number(p.id) === Number(preferred.preferredDiscogsId))
                : null;
            const picked = preferredMatch || (discogsPressings.length === 1 ? discogsPressings[0] : null);
            if (picked) {
                discogsPressing = await enrichPressingDetails(picked);
            }
        }

        currentTrack = {
            artist: resolvedArtist,
            originalArtist: track.artist,
            title: preferred?.preferredTitle || track.title,
            originalTitle: track.title,
            album: resolvedAlbum,
            artworkUrl: finalArtworkUrl ?? null,
            duration: resolvedDuration,
            releaseDate:
                chosen.releaseDate ??
                musicBrainz?.releaseDate ??
                itunes?.releaseDate ??
                normalizeYearDate(track.release_date) ??
                null,
            albumOptions: (chosen.albumOptions || []).map((opt) => ({
                album: cleanMetadata(opt.album) || opt.album,
                releaseDate: opt.releaseDate || null,
                releaseGroupId: opt.releaseGroupId || null,
                artworkUrl: opt.artworkUrl || null,
                duration: opt.duration || null,
                isCompilation: Boolean(opt.isCompilation),
                isTwofer: Boolean(opt.isTwofer),
                source: opt.source || null
            })),
            isCustomAlbum: Boolean(preferred?.album),
            isCustomArtist: Boolean(preferred?.preferredArtist),
            isCustomTitle: Boolean(preferred?.preferredTitle),
            isCustomArtwork: Boolean(preferred?.preferredArtworkUrl),
            discogsPressings,
            discogsPressing,
            offsetSeconds: parentSuite
                ? 0
                : computeLiveOffsetSeconds(
                    track.offset_seconds,
                    sampleDurationSec,
                    resolvedDuration
                ),
            confirmedAt: capturedAt
        }; // update the current track for the dashboard

        // Record history on the host so every device sees it (even if no browser was open)
        addHistoryEntry(currentTrack);

        console.log('\n*** NEW CONFIRMED TRACK ***');
        console.log(`${currentTrack.artist} - ${currentTrack.title}`);

        lastNowPlayingSentAt = Date.now();
        const durationSec =
            Number(currentTrack.duration) > 0
                ? Math.round(Number(currentTrack.duration) / 1000)
                : null;
        try {
            await lastfm.setNowPlaying(
                currentTrack.artist,
                currentTrack.title,
                currentTrack.album ?? '',
                durationSec
            );
        } catch (e) {
            console.error('Last.fm Now Playing failed: ', e);
        }
        scheduleScrobble(currentTrack, capturedAt);

    } else if (validation.accepted && !validation.newTrack && currentTrack) {
        lastDifferentTrackAt = 0;
        // Keep Last.fm's "Now Playing" alive during long tracks/epics (expires after ~10 min)
        maybeRefreshNowPlaying(currentTrack);
    }

    console.log('Validation result:');

    console.log({
        accepted:validation.accepted,
        newTrack:validation.newTrack,
        reason: validation.reason,
        matches: validation.matches,
        elapsedReal: validation.elapsedReal,
        elapsedTrack: validation.elapsedTrack,
        difference: validation.difference
    });

    if (validation.accepted && currentTrack) {
        return {
            ...validation,
            trackDurationMs: currentTrack.duration ?? null,
            offsetSeconds: activeSuiteKey
                ? null
                : computeLiveOffsetSeconds(
                    track.offset_seconds,
                    sampleDurationSec,
                    currentTrack.duration
                ) ?? currentTrack.offsetSeconds ?? null
        };
    }

    return validation;
}

function getCurrentTrack() {
    return currentTrack;
} // keeps track of the last confirmed track
// so that the dashboard can display it.

function updateCurrentTrackAlbum({
    artist,
    title,
    album,
    preferredArtist,
    preferredTitle,
    releaseDate,
    artworkUrl,
    duration,
    isCustomAlbum,
    isCustomArtist,
    isCustomTitle,
    isCustomArtwork,
    discogsPressings,
    discogsPressing,
}) {
    if (!currentTrack) return null;
    const baseArtist = (currentTrack.originalArtist || currentTrack.artist).toLowerCase();
    const baseTitle = (currentTrack.originalTitle || currentTrack.title).toLowerCase();
    const targetArtist = (artist || '').toLowerCase();
    const targetTitle = (title || '').toLowerCase();
    const matchesCurrent =
        (baseArtist === targetArtist || currentTrack.artist.toLowerCase() === targetArtist) &&
        (baseTitle === targetTitle || currentTrack.title.toLowerCase() === targetTitle);

    if (!matchesCurrent) {
        return currentTrack;
    }

    currentTrack = {
        ...currentTrack,
        originalArtist: currentTrack.originalArtist || currentTrack.artist,
        originalTitle: currentTrack.originalTitle || currentTrack.title,
        artist: preferredArtist !== undefined ? preferredArtist : currentTrack.artist,
        title: preferredTitle !== undefined ? preferredTitle : currentTrack.title,
        album: album !== undefined ? (album ? cleanMetadata(album) ?? album : null) : currentTrack.album,
        releaseDate: releaseDate !== undefined && releaseDate !== null ? releaseDate : currentTrack.releaseDate ?? null,
        artworkUrl: artworkUrl !== undefined ? artworkUrl : currentTrack.artworkUrl,
        duration: duration !== undefined && duration !== null ? duration : currentTrack.duration ?? null,
        isCustomAlbum: isCustomAlbum !== undefined ? isCustomAlbum : currentTrack.isCustomAlbum,
        isCustomArtist: isCustomArtist !== undefined ? isCustomArtist : currentTrack.isCustomArtist,
        isCustomTitle: isCustomTitle !== undefined ? isCustomTitle : currentTrack.isCustomTitle,
        isCustomArtwork: isCustomArtwork !== undefined ? isCustomArtwork : currentTrack.isCustomArtwork,
        discogsPressings: discogsPressings !== undefined ? discogsPressings : currentTrack.discogsPressings,
        discogsPressing: discogsPressing !== undefined ? discogsPressing : currentTrack.discogsPressing,
        updatedAt: Date.now(),
    };

    // Keep any queued (not-yet-submitted) Last.fm scrobble aligned with user edits
    if (pendingScrobble) {
        pendingScrobble.artist = currentTrack.artist;
        pendingScrobble.title = currentTrack.title;
        pendingScrobble.album = currentTrack.album ?? '';
    }

    return currentTrack;
}

module.exports = {
    processSample,
    getCurrentTrack,
    updateCurrentTrackAlbum,
    resetSuiteTracking,
    cancelPendingScrobble,
};
