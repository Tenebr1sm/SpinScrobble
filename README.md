# SpinScrobble
Local web & mobile app that listens to a record player, identifies tracks with **Shazam (`shazamio`)**, enriches album metadata via **iTunes** and **MusicBrainz**, displays live artwork and recommendations, and optionally scrobbles to **Last.fm** or updates **Discord Rich Presence**.

**No API keys are required to try it.** Recognition, original studio album detection, cover art, history, and Discord status all work right out of the box.

## Quick Start
1. Plug in your USB turntable (or audio input device).
2. Double-click the launcher for your OS — or run `./start.sh` in a terminal (Git Bash on Windows):
   - **macOS:** `Start SpinScrobble.command`
   - **Windows:** `Start SpinScrobble.bat`
   - **Linux / Raspberry Pi:** `./start.sh` (or copy `SpinScrobble.desktop` to your Desktop)

On first launch, `start.sh` automatically runs `setup.sh`, installs dependencies, creates the Python environment in `hardware/venv`, and starts the backend and dashboard (printing both your `localhost` and LAN network URLs).

Useful flags:
- `./start.sh --verbose` — print backend, dashboard, and RMS audio logs directly in the terminal
- `./start.sh --open` — automatically open `http://localhost:8081` in the local browser

Logs (when not using `--verbose`):
- Backend & Shazam recognition: `/tmp/spinscrobble-backend.log`
- Dashboard / Expo: `/tmp/spinscrobble-dashboard.log`

## Optional: Last.fm Scrobbling & Recommendations
If you want automatic scrobbling and similar-track recommendations, add your Last.fm app credentials to `track-recognition/.env`:

```env
LASTFM_API_KEY=your_api_key
LASTFM_API_SECRET=your_api_secret
```

Then restart SpinScrobble and click **Login with Last.fm** in the top-right corner of the dashboard.

## Live Dashboard
The dashboard polls `/api/current-track` and displays the latest confirmed track, studio album artwork (avoiding compilation/greatest-hits hijacking when possible), release year, session history, and Last.fm recommendations.

On web, the dashboard automatically detects the backend URL from your browser's hostname (e.g. `http://192.168.1.20:3000`). For **Expo Go on a phone**, `setup.sh` pre-fills `EXPO_PUBLIC_API_URL` in `track-recognition/dashboard/.env` with your computer's local IP address. The phone and computer must be on the same network, and the firewall must allow ports `3000` and `8081`.

## Discord Rich Presence Desktop Companion

There is an included Discord RPC tool in the `tools/discord-companion` folder that polls the SpinScrobble API and displays what vinyl you are currently listening to on your desktop Discord profile.

For this to work, the SpinScrobble backend server must be running either locally on your machine or on another device on the same local network (like a Raspberry Pi).

### Prerequisites
* You must have Node.js installed on your desktop machine to run the bridge.
* The Discord desktop client must be open and running.

### Setup Instructions

1. On the Discord client machine, clone this repository or download it as a ZIP file and extract it.
2. Navigate to the `tools/discord-companion` folder, create an `.env` file, and add a `PI_URL` variable to point to your backend server's local IP address, port, and API endpoint:

   ```env
   PI_URL=http://192.168.1.20:3000/api/current-track
   ```
   *(Note: Use `PI_URL=http://localhost:3000/api/current-track` if running on the same machine)*

3. Open a terminal in that directory, install the dependencies, and start the node server:

   ```bash
   cd tools/discord-companion
   npm install
   node discord-bridge.js
   ```
