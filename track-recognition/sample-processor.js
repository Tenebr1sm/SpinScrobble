const path = require('path');
const { recognizeWithShazam } = require('./shazam-client.js');
const { SongValidator } = require('./song-validator.js');
const { scrobbleToFm } = require('./lastfm-client.js');
const {
    fetchMusicBrainzMetadata,
    fetchItunesMetadata,
    fetchCoverArtArchiveUrl,
    chooseAlbumAndArtwork,
    normalizeYearDate
} = require('./metadata-enricher.js');
const { getPreferredAlbum } = require('./album-preferences.js');
const { addHistoryEntry } = require('./state-store.js');
const { findMatchingPressings, enrichPressingDetails } = require('./discogs-client.js');
const lastfmArtwork = require('./last-fm/fetchLastFmArtwork');

const validator = new SongValidator({
        requiredMatches: 2,
        timecodeTolerance: 12
});

let currentTrack = null;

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

    if (validation.accepted && validation.newTrack) {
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

        const preferred = getPreferredAlbum(track.artist, track.title);
        const chosen = chooseAlbumAndArtwork({
            shazamAlbum: track.album ?? track.apple_music?.albumName ?? track.apple_music?.album ?? null,
            shazamArtwork: getArtworkUrl(track, null),
            lastFm: { artworkUrl, albumName },
            musicBrainz,
            itunes,
            preferred
        });

        let finalArtworkUrl = chosen.artworkUrl;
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
            discogsPressings,
            discogsPressing,
            offsetSeconds: computeLiveOffsetSeconds(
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

        try {
            await scrobbleToFm(
                currentTrack.artist,
                currentTrack.title,
                currentTrack.album ?? ''
            );
        } catch (e) {
            console.error('Last.fm submission failed: ', e);
        }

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
            offsetSeconds:
                computeLiveOffsetSeconds(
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
        discogsPressings: discogsPressings !== undefined ? discogsPressings : currentTrack.discogsPressings,
        discogsPressing: discogsPressing !== undefined ? discogsPressing : currentTrack.discogsPressing,
        updatedAt: Date.now(),
    };
    return currentTrack;
}

module.exports = { processSample, getCurrentTrack, updateCurrentTrackAlbum };
