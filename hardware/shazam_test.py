import asyncio
from pathlib import Path

from aiohttp_retry import ExponentialRetry
from shazamio import HTTPClient, Shazam

from shazam_recognize import extract_song_metadata, format_timecode


async def main():
    samples = sorted(Path("samples").glob("*.wav"))
    if not samples:
        print("No .wav files found in hardware/samples/")
        return

    retry_options = ExponentialRetry(attempts=2, start_timeout=0.5, max_timeout=2.0)
    async with HTTPClient(retry_options=retry_options) as client:
        shazam = Shazam(http_client=client)
        out = await shazam.recognize(str(samples[0]))

    track = out.get("track") or {}
    matches = out.get("matches") or []
    song_meta = extract_song_metadata(track)
    offset = matches[0].get("offset") if matches else None

    print("Sample:", samples[0].name)
    print("Title:", track.get("title"))
    print("Artist:", track.get("subtitle"))
    print("Album:", song_meta["album"])
    print("Released:", song_meta["release_date"])
    print("Timecode:", format_timecode(offset))
    print("ISRC:", track.get("isrc"))


if __name__ == "__main__":
    asyncio.run(main())
