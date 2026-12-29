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
CHUNK_DURATION = 0.5                # 0.5s chunks matching rms_detector
CHUNK_FRAMES = int(SAMPLE_RATE * CHUNK_DURATION)


PLAY_THRESHOLD = -48.0              # dBFS
NOISE_FLOOR = -68.0                 # dBFS
MIN_SUSTAIN_CHUNKS = 7              # Wait 3.5 seconds

# Rate limit protection
SEEK_INTERVAL = 15.0                # seconds between Shazam requests
CONFIRMED_COOLDOWN = 60.0           # if track found by Shazam, wait 60s before next request
UNRECOGNIZED_COOLDOWN = 20.0        # if no track found by Shazam
ERROR_COOLDOWN = 30.0               # if recognition errors (non-429)
RATE_LIMIT_COOLDOWN = 60.0          # initial backoff on Shazam 429 rate limit
MAX_RATE_LIMIT_COOLDOWN = 180.0     # max backoff on repeated Shazam 429s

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


def audio_callback(indata, frames, time_info, status):
    global current_state, consecutive_high, consecutive_low, last_sample_time
    global poll_interval, is_track_confirmed, is_sending_sample
    
    if status:
        print(f"[ALSA Status] {status}", file=sys.stderr)

    # Convert incoming stereo to mono average
    mono_data = indata.mean(axis=1)

    # Convert to 16-bit integer scale to match rms_to_dbfs
    int16_samples = mono_data * 32768.0

    # Format the raw stereo data for the WAV file and save to buffer
    # np.clip prevents static/distortion if the volume spikes.. wow technology!!
    stereo_int16 = np.clip(indata * 32767.0, -32768, 32767).astype(np.int16)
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
        poll_interval = SEEK_INTERVAL

    elif current_state == "NEEDLE_LIFTED":
        current_state = "NEEDLE_DROPPED"
        consecutive_high = 0
        consecutive_low = 0
        is_track_confirmed = False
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

    # If the state just officially flipped to playing, ship the buffer!
    # Fire if music is playing, buffer has at least 8s (grows up to 12s), and cooldown elapsed
    if current_state == "TRACK_PLAYING" and len(audio_buffer) >= 16:
        current_time = time.time()
        if current_time - last_sample_time >= poll_interval and not is_sending_sample:
            last_sample_time = current_time
            is_sending_sample = True
            buffer_copy = list(audio_buffer)
            threading.Thread(target=process_and_send_sample, args=(buffer_copy,)).start()

def process_and_send_sample(buffer_snapshot, sample_rate=44100):
    global poll_interval, rate_limit_backoff, is_track_confirmed, is_sending_sample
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
    payload = {
        "filepath": filepath,
        "timestamp": int(time.time() * 1000)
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
                is_track_confirmed = True
                poll_interval = CONFIRMED_COOLDOWN
                print(f"[{now_str}] [API Timer] Track confirmed. Next request in {CONFIRMED_COOLDOWN}s.")
            elif reason == "No track":
                rate_limit_backoff = RATE_LIMIT_COOLDOWN
                poll_interval = UNRECOGNIZED_COOLDOWN
                print(f"[{now_str}] [API Timer] No track recognized. Next request in {UNRECOGNIZED_COOLDOWN}s.")
            else:
                rate_limit_backoff = RATE_LIMIT_COOLDOWN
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
    print(f"SpinScrobble Live Capture Engine")
    print(f"Device: #{device_idx} - {dev_name}")
    print(f"Chunk: {CHUNK_DURATION}s | Threshold: {PLAY_THRESHOLD} dBFS")
    print("=" * 60)
    print("Listening to turntable... (Press Ctrl+C to stop)\n")

    try:
        with sd.InputStream(
            device=device_idx,
            channels=2,
            samplerate=SAMPLE_RATE,
            blocksize=CHUNK_FRAMES,
            callback=audio_callback
        ):
            while True:
                sd.sleep(1000)
    except KeyboardInterrupt:
        print("\nStopping audio stream...")