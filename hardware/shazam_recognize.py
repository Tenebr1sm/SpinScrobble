import asyncio
import json
import sys
from pathlib import Path
from typing import Any

from aiohttp_retry import ExponentialRetry
from shazamio import HTTPClient, Shazam
from shazamio.exceptions import RateLimited

RECOGNIZE_TIMEOUT_SECONDS = 15.0


def format_timecode(offset_seconds: Any) -> str | None:
    """Convert Shazam match offset (seconds) to MM:SS or HH:MM:SS for SongValidator."""
    if offset_seconds is None:
        return None
    try:
        total = max(0, int(round(float(offset_seconds))))
    except (TypeError, ValueError):
        return None

    hours, remainder = divmod(total, 3600)
    minutes, seconds = divmod(remainder, 60)
    if hours > 0:
        return f"{hours:02d}:{minutes:02d}:{seconds:02d}"
    return f"{minutes:02d}:{seconds:02d}"


def extract_song_metadata(track: dict[str, Any]) -> dict[str, str | None]:
    """Extract Album, Label, and Released fields from Shazam's SONG section."""
    metadata: dict[str, str | None] = {
        "album": None,
        "label": None,
        "release_date": None,
    }
    for section in track.get("sections") or []:
        if section.get("type") != "SONG":
            continue
        for item in section.get("metadata") or []:
            title = (item.get("title") or "").strip().lower()
            text = (item.get("text") or "").strip() or None
            if not text:
                continue
            if title == "album" and not metadata["album"]:
                metadata["album"] = text
            elif title == "label" and not metadata["label"]:
                metadata["label"] = text
            elif title == "released" and not metadata["release_date"]:
                metadata["release_date"] = text
    return metadata


def extract_apple_track_id(track: dict[str, Any]) -> str | None:
    for action in (track.get("hub") or {}).get("actions") or []:
        if action.get("type") == "applemusicplay" and action.get("id"):
            return str(action["id"])
    return None


def normalize_shazam_response(raw: dict[str, Any]) -> dict[str, Any] | None:
    """Map ShazamIO output into the AudD-compatible payload expected by Node."""
    track = raw.get("track")
    if not isinstance(track, dict):
        return None

    artist = (track.get("subtitle") or "").strip()
    title = (track.get("title") or "").strip()
    if not artist or not title:
        return None

    matches = raw.get("matches") or []
    offset_seconds = matches[0].get("offset") if matches and isinstance(matches[0], dict) else None
    timecode = format_timecode(offset_seconds)

    song_meta = extract_song_metadata(track)
    images = track.get("images") or {}
    share = track.get("share") or {}
    artwork_url = (
        images.get("coverarthq")
        or images.get("coverart")
        or share.get("image")
        or None
    )

    apple_track_id = extract_apple_track_id(track)
    album_adam_id = track.get("albumadamid")

    result: dict[str, Any] = {
        "artist": artist,
        "title": title,
        "album": song_meta["album"],
        "release_date": song_meta["release_date"],
        "label": song_meta["label"],
        "timecode": timecode,
        "offset_seconds": round(float(offset_seconds), 3) if offset_seconds is not None else None,
        "artwork": artwork_url,
        "isrc": track.get("isrc") or None,
        "shazam_key": str(track["key"]) if track.get("key") else None,
        "shazam_url": track.get("url") or None,
        "apple_music_id": apple_track_id,
        "album_adam_id": str(album_adam_id) if album_adam_id else None,
        "source": "shazam",
    }

    if artwork_url or song_meta["album"] or song_meta["release_date"]:
        result["apple_music"] = {
            "albumName": song_meta["album"],
            "releaseDate": song_meta["release_date"],
            "artwork": {"url": artwork_url} if artwork_url else None,
        }

    return result


async def recognize_file(file_path: str) -> dict[str, Any]:
    path = Path(file_path)
    if not path.is_file():
        return {"status": "error", "error": f"Audio file not found: {file_path}"}

    retry_options = ExponentialRetry(attempts=2, start_timeout=0.5, max_timeout=2.0)
    # Use an async context manager on HTTPClient so the aiohttp session always closes
    # cleanly (Shazam.close() alone does not close an externally injected client).
    async with HTTPClient(retry_options=retry_options) as client:
        shazam = Shazam(http_client=client)
        raw = await asyncio.wait_for(
            shazam.recognize(str(path)),
            timeout=RECOGNIZE_TIMEOUT_SECONDS,
        )

    return {
        "status": "success",
        "result": normalize_shazam_response(raw),
    }


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({"status": "error", "error": "Missing audio file path"}))
        return 1

    try:
        payload = asyncio.run(recognize_file(sys.argv[1]))
    except RateLimited as exc:
        payload = {"status": "error", "error_type": "rate_limited", "error": str(exc)}
        print(json.dumps(payload))
        return 1
    except asyncio.TimeoutError:
        payload = {"status": "error", "error_type": "timeout", "error": "Shazam recognition timed out"}
        print(json.dumps(payload))
        return 1
    except Exception as exc:  # noqa: BLE001
        payload = {"status": "error", "error_type": "error", "error": str(exc)}
        print(json.dumps(payload))
        return 1

    print(json.dumps(payload))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
