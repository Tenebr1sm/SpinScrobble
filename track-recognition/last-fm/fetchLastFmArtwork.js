//use commonJS to prevent crashes
require('dotenv').config();
const axios = require('axios');
const { isDeprioritizedAlbum } = require('../metadata-enricher');
const { normalizeText } = require('../track-utils');

const DEFAULT_PLACEHOLDER_HASH = '2a96cbd8b46e442fc41c2b86b821562f';

function extractBestCover(images) {
  let artworkUrl =
    images.find((img) => img.size === 'extralarge')?.['#text'] ||
    images.find((img) => img.size === 'large')?.['#text'] ||
    images.find((img) => img.size === 'medium')?.['#text'] ||
    null;

  if (artworkUrl && artworkUrl.includes(DEFAULT_PLACEHOLDER_HASH)) {
    artworkUrl = null;
  }
  return artworkUrl;
}

async function fetchLastFmAlbumArtwork(artist, album, apiKey = process.env.LASTFM_API_KEY) {
  if (!artist || !album || !apiKey) return null;

  try {
    const res = await axios.get('https://ws.audioscrobbler.com/2.0/', {
      params: {
        method: 'album.getInfo',
        artist,
        album,
        api_key: apiKey,
        autocorrect: 1,
        format: 'json',
      },
      timeout: 4500,
    });

    const images = res.data?.album?.image || [];
    return extractBestCover(images);
  } catch (error) {
    console.warn(`[Last.fm API] Album cover lookup failed for ${artist} - ${album}: ${error.message}`);
    return null;
  }
}

async function fetchLastFmArtwork(artist, track, apiKey = process.env.LASTFM_API_KEY) {
  try {
    const infoRes = await axios.get('https://ws.audioscrobbler.com/2.0/', {
      params: {
        method: 'track.getInfo',
        artist,
        track,
        api_key: apiKey,
        autocorrect: 1,
        format: 'json',
      },
      timeout: 8000,
    });
    
    let albumName = infoRes.data?.track?.album?.title || null;
    const duration = infoRes.data?.track?.duration || null; 
    let images = infoRes.data?.track?.album?.image || [];

    //check if the returned album is a compilation or twofer bundle ("Album A / Album B")
    const isCompilation = isDeprioritizedAlbum(albumName);
    const targetArtist = normalizeText(artist, false);

    //if compilation/twofer, try to fetch the original album using track.search
    if (isCompilation) {
        try {
            const searchRes = await axios.get('https://ws.audioscrobbler.com/2.0/', {
                params: {
                    method: 'track.search',
                    track: track,
                    artist: artist,
                    api_key: apiKey,
                    format: 'json',
                    limit: 5 //fetch a few results to find the non-compilation one
                },
                timeout: 4000,
            });

            const searchResults = searchRes.data?.results?.trackmatches?.track || [];
            
             for (const result of searchResults.slice(0, 3)) {
                const candidateArtist = normalizeText(result.artist, false);
                if (!candidateArtist || (candidateArtist !== targetArtist && !candidateArtist.includes(targetArtist))) {
                    continue;
                }

                //fetch info for this specific search result
                 const specificInfoRes = await axios.get('https://ws.audioscrobbler.com/2.0/', {
                    params: {
                        method: 'track.getInfo',
                        artist: result.artist,
                        track: result.name,
                        api_key: apiKey,
                        format: 'json'
                    },
                    timeout: 4000,
                 });
                 
                 const potentialAlbum = specificInfoRes.data?.track?.album?.title;
                 if (potentialAlbum && !isDeprioritizedAlbum(potentialAlbum)) {
                     albumName = potentialAlbum;
                     images = specificInfoRes.data?.track?.album?.image || [];
                     break; //found a non-compilation album!
                 }
             }

        } catch (searchError) {
             console.error(`[Last.fm API] Search failed for original album fallback: ${searchError.message}`);
             //proceed with the compilation cover if the search fails
        }
    }

    const artworkUrl = extractBestCover(images);
    
    //always return object to prevent crashes
    return { artworkUrl, albumName, duration };

  //error logging in case of rate limiting and timeouts
  } catch (error) {
    if (error.response) {
      console.error(`[Last.fm API] Error ${error.response.status} fetching cover for: ${artist} - ${track}`);
      if (error.response.status === 429) {
          console.error(' RATE LIMIT HIT: Too many requests sent at once.');
      }
    } else {
      console.error(`[Last.fm API] Request failed: ${error.message}`);
    }
    return {};
  }
}

module.exports = { fetchLastFmArtwork, fetchLastFmAlbumArtwork };