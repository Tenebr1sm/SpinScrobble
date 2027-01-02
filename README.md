# SpinScrobbler
Automatic **Last.fm vinyl scrobbler** with a live web & mobile dashboard. SpinScrobbler listens to your record player via USB, identifies tracks with **Shazam (`shazamio`)**, retrieves original studio album metadata via **iTunes** and **MusicBrainz**, scrobbles your spins straight to **Last.fm**, displays **synced multi-source lyrics** (`LRCLIB`, `NetEase`, `lyrics.ovh`), matches your **Discogs** collection, and updates **Discord Rich Presence**.

**No API keys are required.** One-click Last.fm login, track recognition, original LP metadata, cover art, lyrics, history, and Discord status all work right out of the box.

## Last.fm Scrobbling
Last.fm scrobbling is the main focus of SpinScrobbler (it's in the name).

1. Start SpinScrobbler and open the dashboard (`http://localhost:8081` or your LAN URL).
2. Click **Connect Last.fm** right on the dashboard and approve access on Last.fm.
3. Every confirmed spin updates your **Now Playing** status immediately (with duration and periodic refresh for long epics) and scrobbles automatically once the match holds steady for ~65 seconds.

*Scrobbling is actually purely optional. Lyrics, artwork, history, Discogs matching, and Discord Rich Presence still work without a Last.fm account.*

*Self-hosters can run their own relay from `tools/lastfm-relay/worker.js` via `LASTFM_RELAY_URL`, or supply direct `LASTFM_API_KEY` and `LASTFM_API_SECRET` credentials in `track-recognition/.env`.*

## Quick Start
1. Plug in your USB turntable (or audio input device).
   - Since most turntables don't have built-in USB support, you can get an RCA-to-USB adapter to plug into a USB port on the computer (make sure your turntable has a built-in phono preamp or use an external phono preamp first so the signal is at line level with RIAA EQ).
   - While pricey, USB turntables like the Audio-Technica AT-LP120XUSB or Pioneer DJ PLX-500 are perfect for the job and can be very much worth it.
2. Double-click the launcher for your OS — or run `./start.sh` in a terminal (Git Bash on Windows):
   - **macOS:** `Start SpinScrobbler.command`
   - **Windows:** `Start SpinScrobbler.bat`
   - **Linux / Raspberry Pi:** `./start.sh` (or copy `SpinScrobbler.desktop` to your Desktop)

On first launch, `start.sh` automatically runs `setup.sh`, installs dependencies, creates the Python environment in `hardware/venv`, and starts the backend and dashboard (printing both your `localhost` and LAN network URLs).
For the ideal setup, I recommend using a lightweight device such as a Raspberry Pi that is always on and connected to your turntable so you set it up once and can open the dashboard on a desktop computer or phone at any time.

Useful flags:
- `./start.sh --verbose` — print backend, dashboard, and RMS audio logs directly in the terminal
- `./start.sh --open` — automatically open `http://localhost:8081` in the local browser

Logs (when not using `--verbose`):
- Backend & Shazam recognition: `/tmp/spinscrobbler-backend.log`
- Dashboard / Expo: `/tmp/spinscrobbler-dashboard.log`

## Live Dashboard
The dashboard polls `/api/current-track` and displays the latest confirmed track, studio album artwork (avoiding compilation/greatest-hits hijacking when possible), release year, session history, and Last.fm recommendations.

On web, the dashboard automatically detects the backend URL from your browser's hostname (e.g. `http://192.168.1.20:3000`). For **Expo Go on a phone**, `setup.sh` pre-fills `EXPO_PUBLIC_API_URL` in `track-recognition/dashboard/.env` with your computer's local IP address. The phone and computer must be on the same network, and the firewall must allow ports `3000` and `8081`.

## Discord Rich Presence Desktop Companion

There is an included Discord RPC tool in the `tools/discord-companion` folder that polls the SpinScrobbler API and displays what vinyl you are currently listening to on your desktop Discord profile.

For this to work, the SpinScrobbler backend server must be running either locally on your machine or on another device on the same local network (like a Raspberry Pi).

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

## Special Thanks

SpinScrobbler wouldn't be possible without these projects, APIs, and sources of inspiration:

- **[shazamio](https://github.com/shazamio/ShazamIO)** — Powers real-time audio recognition without needing paid API keys.
- **[AudD](https://audd.io/)** — The original starting-point audio recognition API that got this project off the ground before migrating to `shazamio`.
- **[Last.fm](https://www.last.fm/api)** — Automatic scrobbling, Now Playing status, and similar-track recommendations.
- **[MusicBrainz](https://musicbrainz.org/)** & **[Cover Art Archive](https://coverartarchive.org/)** — Original release metadata and album artwork.
- **[LRCLIB](https://lrclib.net/)**, **NetEase Cloud Music**, & **[lyrics.ovh](https://lyrics.ovh/)** — Multi-source plain and synced lyrics.
- **[Discogs](https://www.discogs.com/developers)** — Collection syncing and pressing-level matching.
- **[@xhayper/discord-rpc](https://github.com/xhayper/discord-rpc)** — Discord Rich Presence integration.
- **[Feishin](https://github.com/jeffvli/feishin)** — Inspiration for synced lyrics interaction, visualizer controls, and multi-source lyrics matching.
- **[Expo](https://expo.dev/)** & **[React Native Paper](https://reactnativepaper.com/)** — Cross-platform dashboard UI.

Big thanks to my project teammates who helped immensely and were interested in developing this little project into making it what it is now. Shoutout Rick /) for the idea and thank you to all testers who have helped.

## License
SpinScrobbler is licensed under the [GNU General Public License v3.0](LICENSE) (`GPL-3.0-only`). You are free to use, modify, and redistribute it under the terms of the GPL-3.0, and any distributed modified versions must also be released under the GPL-3.0 with source code included.
