import sys
import os
import numpy as np
import sounddevice as sd
import collections
import wave
import requests
import time
import threading
from datetime import datetime

#--verbose flag to specify whether to show logging during script or not
VERBOSE = "--verbose" in sys.argv

# 24 chunks * 0.5 seconds = 12 second rolling window (matches shazamio's WINDOW_SECONDS = 12)
# Used to store in memory
audio_buffer = collections.deque(maxlen=24)

# Import functions from rms_detector.py
from rms_detector import calculate_rms, rms_to_dbfs, get_raw_state

# Hardware & Signal Settings
SAMPLE_RATE = 44100
CHUNK_DURATION = 0.5                # 0.5s logical chunks matching rms_detector
STREAM_CHUNK_DURATION = 0.05        # 0.05s hardware chunks for ultra-low-latency visualizer (~20 fps)
STREAM_CHUNKS_PER_LOGIC = int(round(CHUNK_DURATION / STREAM_CHUNK_DURATION))
STREAM_CHUNK_FRAMES = int(SAMPLE_RATE * STREAM_CHUNK_DURATION)
_logic_subchunks = []


PLAY_THRESHOLD = -48.0              # dBFS
NOISE_FLOOR = -68.0                 # dBFS
MIN_SUSTAIN_CHUNKS = 7              # Wait 3.5 seconds

# Rate limit protection
SEEK_INTERVAL = 15.0                # seconds between Shazam requests
CONFIRMED_COOLDOWN = 45.0           # if track found by Shazam, wait 45s before next request
UNRECOGNIZED_COOLDOWN = 20.0        # if no track found by Shazam
ERROR_COOLDOWN = 30.0               # if recognition errors (non-429)
RATE_LIMIT_COOLDOWN = 60.0          # initial backoff on Shazam 429 rate limit
MAX_RATE_LIMIT_COOLDOWN = 180.0     # max backoff on repeated Shazam 429s
END_OF_TRACK_GRACE = 0.0            # resume seeking right at expected track end
MIN_END_CHECK_WAIT = 5.0            # don't wait a full 15s when a track ends in a few seconds

# Optional real-time audio visualizer telemetry settings
VISUALIZER_BANDS = 16
VISUALIZER_MIN_DB = -62.0
VISUALIZER_MAX_DB = -10.0
latest_mono_chunk = None
latest_chunk_id = 0
latest_dbfs = -100.0
_fft_band_edges = np.geomspace(45.0, 14000.0, VISUALIZER_BANDS + 1)

def get_turntable_index():
    for idx, dev in enumerate(sd.query_devices()):
        name = dev['name'].lower()
        if ('usb audio' in name or 'turntable' in name or 'codec' in name) and dev['max_input_channels'] > 0:
            return idx
    return sd.default.device[0]

# State tracking variables
current_state = "NEEDLE_LIFTED"
consecutive_high = 0
consecutive_low = 0
last_sample_time = 0.0 

# Adaptive timer state
poll_interval = SEEK_INTERVAL
rate_limit_backoff = RATE_LIMIT_COOLDOWN
is_track_confirmed = False
expected_track_end_time = None
is_sending_sample = False


def notify_backend_state(state):
    """Notifies the Node.js backend whenever the turntable state changes."""
    try:
        requests.post(
            "http://localhost:3000/api/state",
            json={"state": state, "timestamp": int(time.time() * 1000)},
            timeout=2.0
        )
    except requests.RequestException:
        pass


def compute_fft_bands(samples: np.ndarray, sample_rate: int = SAMPLE_RATE) -> list[float]:
    """Compute 16 normalized logarithmic FFT magnitude bands (0.0 to 1.0)."""
    n = len(samples)
    if n < 64:
        return [0.0] * VISUALIZER_BANDS

    windowed = samples * np.hanning(n)
    spectrum = np.abs(np.fft.rfft(windowed)) / (n * 0.5)
    freqs = np.fft.rfftfreq(n, d=1.0 / sample_rate)

    bands = []
    span = VISUALIZER_MAX_DB - VISUALIZER_MIN_DB
    for i in range(VISUALIZER_BANDS):
        lo = _fft_band_edges[i]
        hi = _fft_band_edges[i + 1]
        mask = (freqs >= lo) & (freqs < hi)
        if not np.any(mask):
            idx = int(np.argmin(np.abs(freqs - lo)))
            mag = float(spectrum[idx])
        else:
            mag = float(np.sqrt(np.mean(np.square(spectrum[mask]))))

        # Slight treble boost so vinyl hi-hats/harmonics stay lively alongside bass
        boost_db = i * 0.55
        db = (20.0 * np.log10(mag) if mag > 1e-7 else -100.0) + boost_db
        norm = max(0.0, min(1.0, (db - VISUALIZER_MIN_DB) / span))
        bands.append(round(norm, 3))

    return bands


def audio_telemetry_loop():
    """Streams each fresh 0.1s FFT snapshot immediately while a dashboard client is watching."""
    session = requests.Session()
    last_seen_id = -1
    visualizer_active = False
    smooth_bands = [0.0] * VISUALIZER_BANDS

    while True:
        if not visualizer_active:
            try:
                res = session.post(
                    "http://localhost:3000/api/audio-level",
                    json={"dbfs": round(float(latest_dbfs), 1), "bands": [0.0] * VISUALIZER_BANDS},
                    timeout=1.0,
                )
                visualizer_active = bool(res.json().get("active", False))
            except requests.RequestException:
                visualizer_active = False
            if not visualizer_active:
                time.sleep(1.5)
                continue

        chunk = latest_mono_chunk
        chunk_id = latest_chunk_id
        if chunk is None or chunk_id == last_seen_id:
            time.sleep(0.008)
            continue

        last_seen_id = chunk_id
        raw_bands = compute_fft_bands(chunk)
        for b in range(VISUALIZER_BANDS):
            # Near-instant attack, smooth release
            if raw_bands[b] >= smooth_bands[b]:
                smooth_bands[b] = round(0.9 * raw_bands[b] + 0.1 * smooth_bands[b], 3)
            else:
                smooth_bands[b] = round(0.5 * raw_bands[b] + 0.5 * smooth_bands[b], 3)

        sub_rms = calculate_rms(chunk * 32768.0)
        sub_dbfs = round(rms_to_dbfs(sub_rms, max_val=32768.0), 1)

        try:
            res = session.post(
                "http://localhost:3000/api/audio-level",
                json={"dbfs": sub_dbfs, "bands": smooth_bands},
                timeout=0.5,
            )
            visualizer_active = bool(res.json().get("active", False))
        except requests.RequestException:
            visualizer_active = False


def audio_callback(indata, frames, time_info, status):
    global current_state, consecutive_high, consecutive_low, last_sample_time
    global poll_interval, is_track_confirmed, expected_track_end_time, is_sending_sample
    global latest_mono_chunk, latest_chunk_id, latest_dbfs, _logic_subchunks
    
    if status:
        print(f"[ALSA Status] {status}", file=sys.stderr)

    # Push every fresh 0.1s mono slice immediately to the visualizer (~100ms latency)
    sub_mono = indata.mean(axis=1)
    latest_mono_chunk = sub_mono.copy()
    latest_dbfs = rms_to_dbfs(calculate_rms(sub_mono * 32768.0), max_val=32768.0)
    latest_chunk_id += 1

    # Accumulate 5 x 0.1s slices into a 0.5s logical chunk for RMS detection & Shazam buffer
    _logic_subchunks.append(indata.copy())
    if len(_logic_subchunks) < STREAM_CHUNKS_PER_LOGIC:
        return

    full_indata = np.concatenate(_logic_subchunks, axis=0)
    _logic_subchunks = []

    # Convert incoming stereo to mono average
    mono_data = full_indata.mean(axis=1)

    # Convert to 16-bit integer scale to match rms_to_dbfs
    int16_samples = mono_data * 32768.0

    # Format the raw stereo data for the WAV file and save to buffer
    # np.clip prevents static/distortion if the volume spikes.. wow technology!!
    stereo_int16 = np.clip(full_indata * 32767.0, -32768, 32767).astype(np.int16)
    audio_buffer.append(stereo_int16.copy())
    
    rms = calculate_rms(int16_samples)
    dbfs = rms_to_dbfs(rms, max_val=32768.0)
    raw_state = get_raw_state(dbfs, play_threshold=PLAY_THRESHOLD, noise_floor=NOISE_FLOOR)

    # Debouncing state machine
    previous_state = current_state

    if dbfs <= NOISE_FLOOR:
        current_state = "NEEDLE_LIFTED"
        consecutive_high = 0
        consecutive_low = 0
        last_sample_time = 0.0
        is_track_confirmed = False
        expected_track_end_time = None
        poll_interval = SEEK_INTERVAL

    elif current_state == "NEEDLE_LIFTED":
        current_state = "NEEDLE_DROPPED"
        consecutive_high = 0
        consecutive_low = 0
        is_track_confirmed = False
        expected_track_end_time = None
        poll_interval = SEEK_INTERVAL

    elif current_state == "NEEDLE_DROPPED":
        if raw_state == "TRACK_PLAYING":
            consecutive_high += 1
            if consecutive_high >= MIN_SUSTAIN_CHUNKS:
                current_state = "TRACK_PLAYING"
                consecutive_high = 0
        else:
            consecutive_low += 1

    elif current_state == "TRACK_PLAYING":
        if raw_state != "TRACK_PLAYING":
            consecutive_low += 1
            if consecutive_low >= MIN_SUSTAIN_CHUNKS:
                current_state = "NEEDLE_DROPPED"
                consecutive_low = 0
                is_track_confirmed = False
                expected_track_end_time = None
                poll_interval = SEEK_INTERVAL
        else:
            consecutive_high = 0

    # Notify Node.js backend whenever the hardware state changes (e.g., NEEDLE_LIFTED)
    if current_state != previous_state:
        threading.Thread(target=notify_backend_state, args=(current_state,), daemon=True).start()

    # Print updates whenever state changes or log current levels
    # Print and log only if verbose flag is used
    if VERBOSE:
        state_change = f"  <-- [EVENT: {previous_state} -> {current_state}]" if current_state != previous_state else ""
        print(f"RMS: {dbfs:6.2f} dBFS | State: {current_state:<15} (Raw: {raw_state}){state_change}")

    # If a confirmed track's expected duration has elapsed, resume seeking immediately
    if current_state == "TRACK_PLAYING" and len(audio_buffer) >= 16:
        current_time = time.time()
        if is_track_confirmed and expected_track_end_time is not None and current_time >= expected_track_end_time:
            is_track_confirmed = False
            expected_track_end_time = None
            poll_interval = SEEK_INTERVAL
            print(f"[{datetime.now().strftime('%H:%M:%S')}] [API Timer] Track duration elapsed. Resuming seek...")

        if (current_time - last_sample_time >= poll_interval or (not is_track_confirmed and last_sample_time == 0.0)) and not is_sending_sample:
            last_sample_time = current_time
            is_sending_sample = True
            buffer_copy = list(audio_buffer)
            threading.Thread(target=process_and_send_sample, args=(buffer_copy,)).start()

def process_and_send_sample(buffer_snapshot, sample_rate=44100):
    global poll_interval, rate_limit_backoff, is_track_confirmed, expected_track_end_time, is_sending_sample
    if len(buffer_snapshot) < 16:
        print("\n[API] Buffer not full yet (under 8s), skipping...")
        is_sending_sample = False
        return

    # Stitch the buffered chunks (8s-12s) into one continuous array
    full_audio = np.concatenate(buffer_snapshot)
    
    # Save it to a WAV file
    os.makedirs("samples", exist_ok=True) # Creates the folder if it's missing
    filepath = os.path.abspath("samples/live_sample.wav")
    
    with wave.open(filepath, 'wb') as wf:
        wf.setnchannels(2) 
        wf.setsampwidth(2) # 16-bit
        wf.setframerate(sample_rate)
        wf.writeframes(full_audio.tobytes())
        
    # Fire the HTTP POST to Node.js
    sample_captured_at = time.time()
    payload = {
        "filepath": filepath,
        "timestamp": int(sample_captured_at * 1000),
        "sampleDurationSec": round(len(buffer_snapshot) * CHUNK_DURATION, 2)
    }
    
    try:
        response = requests.post("http://localhost:3000/api/sample", json=payload, timeout=25.0)
        data = response.json()

        if VERBOSE:
            print(f"\n[API] Success! Node responded: {data}")

        # adjust cooldown based on whether track was recognized
        validation = data.get("validation")
        if validation:
            accepted = validation.get("accepted", False)
            reason = validation.get("reason", "")
            error_type = validation.get("errorType")
            matches = validation.get("matches", 0)
            now_str = datetime.now().strftime('%H:%M:%S')

            if error_type == "rate_limited" or reason == "Rate limited":
                poll_interval = rate_limit_backoff
                print(f"[{now_str}] [API Timer] Shazam rate limited (429). Backing off for {poll_interval:.0f}s.")
                rate_limit_backoff = min(rate_limit_backoff * 2, MAX_RATE_LIMIT_COOLDOWN)
            elif error_type or reason == "Recognition error":
                poll_interval = ERROR_COOLDOWN
                err_msg = validation.get("error", "unknown error")
                print(f"[{now_str}] [API Timer] Recognition error ({err_msg}). Retrying in {ERROR_COOLDOWN:.0f}s.")
            elif accepted:
                rate_limit_backoff = RATE_LIMIT_COOLDOWN
                duration_ms = validation.get("trackDurationMs")
                offset_sec = validation.get("offsetSeconds")
                if duration_ms and offset_sec is not None and duration_ms > 0:
                    remaining_sec = (duration_ms / 1000.0) - offset_sec
                    if remaining_sec <= 0:
                        expected_track_end_time = None
                        if reason == "Track still confirmed":
                            is_track_confirmed = True
                            poll_interval = CONFIRMED_COOLDOWN
                            print(f"[{now_str}] [API Timer] Track running past stored duration. Next request in {CONFIRMED_COOLDOWN}s.")
                        else:
                            is_track_confirmed = False
                            poll_interval = SEEK_INTERVAL
                            print(f"[{now_str}] [API Timer] Track past expected duration. Seeking next track in {SEEK_INTERVAL}s.")
                    else:
                        is_track_confirmed = True
                        expected_track_end_time = sample_captured_at + remaining_sec + END_OF_TRACK_GRACE
                        next_wait = min(CONFIRMED_COOLDOWN, max(MIN_END_CHECK_WAIT, remaining_sec + END_OF_TRACK_GRACE))
                        poll_interval = round(next_wait, 1)
                        print(f"[{now_str}] [API Timer] Track confirmed (~{remaining_sec:.0f}s left). Next request in {poll_interval}s.")
                else:
                    is_track_confirmed = True
                    expected_track_end_time = None
                    poll_interval = CONFIRMED_COOLDOWN
                    print(f"[{now_str}] [API Timer] Track confirmed. Next request in {CONFIRMED_COOLDOWN}s.")
            elif reason == "No track":
                rate_limit_backoff = RATE_LIMIT_COOLDOWN
                is_track_confirmed = False
                expected_track_end_time = None
                poll_interval = UNRECOGNIZED_COOLDOWN
                print(f"[{now_str}] [API Timer] No track recognized. Next request in {UNRECOGNIZED_COOLDOWN}s.")
            else:
                rate_limit_backoff = RATE_LIMIT_COOLDOWN
                is_track_confirmed = False
                expected_track_end_time = None
                poll_interval = SEEK_INTERVAL
                print(f"[{now_str}] [API Timer] Seeking match ({reason} | Match {matches}/2). Next request in {SEEK_INTERVAL}s.")
        else:
            poll_interval = ERROR_COOLDOWN
            print(f"[{datetime.now().strftime('%H:%M:%S')}] [API Timer] No validation result returned. Retrying in {ERROR_COOLDOWN:.0f}s.")
                
    except requests.RequestException as e:
        print(f"\n[API] Node backend unreachable. Error: {e}")
        poll_interval = UNRECOGNIZED_COOLDOWN
    finally:
        is_sending_sample = False

if __name__ == "__main__":
    device_idx = get_turntable_index()
    dev_name = sd.query_devices(device_idx)['name']
    print("=" * 60)
    print(f"SpinScrobbler Live Capture Engine")
    print(f"Device: #{device_idx} - {dev_name}")
    print(f"Chunk: {CHUNK_DURATION}s | Threshold: {PLAY_THRESHOLD} dBFS")
    print("=" * 60)
    print("Listening to turntable... (Press Ctrl+C to stop)\n")

    threading.Thread(target=audio_telemetry_loop, daemon=True).start()

    try:
        with sd.InputStream(
            device=device_idx,
            channels=2,
            samplerate=SAMPLE_RATE,
            blocksize=STREAM_CHUNK_FRAMES,
            callback=audio_callback
        ):
            while True:
                sd.sleep(1000)
    except KeyboardInterrupt:
        print("\nStopping audio stream...")