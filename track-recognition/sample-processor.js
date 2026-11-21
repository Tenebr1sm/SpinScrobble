const path = require('path');
const { uploadToAud } = require('./audd-client.js');
const { SongValidator } = require('./song-validator.js');
const { scrobbleToFm } = require('./lastfm-client.js');

const lastfmArtwork = require('./last-fm/fetchLastFmArtwork');

const validator = new SongValidator({
        requiredMatches: 3,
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

async function processSample(filePath, capturedAt) {
    console.log('\n================================');
    console.log('File:', path.basename(filePath));

    console.log('Capture timestamp:', capturedAt);

    let track;

    try {
        track = await uploadToAud(filePath);
    } catch (error) {
        console.log('Skipping validation. AudD request failed');
        return null;
    }

    if (!track) {
        console.log('AudD did not recognize a track.');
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
        //safely destructure with empty object fallback and extract duration
        let { artworkUrl, albumName, duration } = (await lastfmArtwork.fetchLastFmArtwork(track.artist, track.title)) || {};

        //convert last.fm's duration to a number. set to null if 0 or NaN as fallback
        let parsedDuration = parseInt(duration, 10);
        let validDuration = (parsedDuration > 0) ? parsedDuration : null;

        currentTrack = {
            artist: track.artist,
            title: track.title,
            album: cleanMetadata(albumName) ?? track.album ?? track.spotify?.album?.name ?? track.apple_music?.album ?? null,
            artworkUrl: getArtworkUrl(track, artworkUrl),
            duration: validDuration ?? track.spotify?.duration_ms ?? track.apple_music?.durationInMillis ?? null, //add duration with fallbacks
            confirmedAt: capturedAt
        }; // update the current track for the dashboard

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

    return validation;
}

function getCurrentTrack() {
    return currentTrack;
} // keeps track of the last confirmed track
// so that the dashboard can display it.

module.exports = { processSample, getCurrentTrack };
