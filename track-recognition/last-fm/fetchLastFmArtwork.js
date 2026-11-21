//use commonJS to prevent crashes
require('dotenv').config();
const axios = require('axios');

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

    //check if the returned album is a compilation
    const isCompilation = albumName && /collection|hits|anthology|best of/i.test(albumName);

    //if compilation, try to fetch the original album using track.search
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
            
            // Find a result where the album doesn't look like a compilation
            // Note: track.search doesn't return album names directly, so this is a heuristic.
            // A more robust approach requires checking the albums of the search results.
             for (const result of searchResults) {
                //fetch info for this specific search result
                 const specificInfoRes = await axios.get('https://ws.audioscrobbler.com/2.0/', {
                    params: {
                        method: 'track.getInfo',
                        artist: result.artist,
                        track: result.name,
                        api_key: apiKey,
                        format: 'json'
                    }
                 });
                 
                 const potentialAlbum = specificInfoRes.data?.track?.album?.title;
                 if(potentialAlbum && !/collection|hits|anthology|best of/i.test(potentialAlbum)) {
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

    //change to let to allow reassignment
    let artworkUrl =
      images.find((img) => img.size === 'extralarge')?.['#text'] ||
      images.find((img) => img.size === 'large')?.['#text'] ||
      images.find((img) => img.size === 'medium')?.['#text'] ||
      null;

    // Filter out Last.fm's default grey star placeholder image
    //     having "&& !artworkUrl" always resulted in "No cover"
    if (artworkUrl && artworkUrl.includes('2a96cbd8b46e442fc41c2b86b821562f')) {
      artworkUrl = null;
    }
    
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

module.exports = { fetchLastFmArtwork };