// test-scrobble.js
const lastfm = require('./last-fm');


function scrobbleToFm(artistName, trackName, albumName, durationMs = null){
  // current UNIX timestamp in seconds
  const startTime = Math.floor(Date.now() / 1000);
  const durationSec = Number(durationMs) > 0 ? Math.round(Number(durationMs) / 1000) : null;

  // Artist, Song, Album, Duration
  lastfm.setNowPlaying(`${artistName}`, `${trackName}`, `${albumName}`, durationSec);

  return lastfm.scrobbleTrack(`${artistName}`, `${trackName}`, startTime, `${albumName}`);

};


module.exports = { scrobbleToFm };
