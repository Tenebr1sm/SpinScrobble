#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "========================================"
echo "       Setting up SpinScrobbler...      "
echo "========================================"
echo ""

# Check prerequisites with friendly guidance
MISSING=0

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "Error: Node.js (and npm) are required but not installed."
    echo "  Install the LTS version from https://nodejs.org/"
    MISSING=1
fi

PYTHON_BIN=""
if command -v python3 >/dev/null 2>&1; then
    PYTHON_BIN="python3"
elif command -v python >/dev/null 2>&1; then
    PYTHON_BIN="python"
else
    echo "Error: Python 3 is required but not installed."
    echo "  Install Python 3.10+ from https://www.python.org/downloads/"
    MISSING=1
fi

if [ "$MISSING" -eq 1 ]; then
    exit 1
fi

detect_local_ip() {
    if command -v hostname >/dev/null 2>&1; then
        IP=$(hostname -I 2>/dev/null | awk '{print $1}')
        if [ -n "$IP" ]; then
            echo "$IP"
            return
        fi
    fi

    if command -v ipconfig >/dev/null 2>&1; then
        for iface in en0 en1; do
            IP=$(ipconfig getifaddr "$iface" 2>/dev/null || true)
            if [ -n "$IP" ]; then
                echo "$IP"
                return
            fi
        done
    fi

    echo "localhost"
}

# Backend Node.js dependencies
if [ -d "track-recognition" ] && [ -f "track-recognition/package.json" ]; then
    echo "Installing backend dependencies..."
    (cd track-recognition && npm install)
else
    echo "Warning: track-recognition/package.json not found, skipping backend install."
fi

# Dashboard React/Expo dependencies
if [ -d "track-recognition/dashboard" ] && [ -f "track-recognition/dashboard/package.json" ]; then
    echo ""
    echo "Installing dashboard dependencies..."
    (cd track-recognition/dashboard && npm install)
else
    echo "Warning: track-recognition/dashboard/package.json not found, skipping dashboard install."
fi

# Python virtual environment for audio capture + Shazam recognition
echo ""
echo "Setting up Python audio & recognition environment..."
if [ -d "hardware" ]; then
    cd hardware
    if [ ! -d "venv" ]; then
        "$PYTHON_BIN" -m venv venv
        echo "Created virtual environment in $(pwd)/venv"
    else
        echo "Virtual environment already exists."
    fi

    if [ -f "venv/Scripts/activate" ]; then
        source venv/Scripts/activate
    elif [ -f "venv/bin/activate" ]; then
        source venv/bin/activate
    fi

    if [ -f "requirements.txt" ]; then
        pip install -r requirements.txt
    else
        echo "Warning: hardware/requirements.txt not found, skipping Python install."
    fi
    deactivate
    cd "$SCRIPT_DIR"
else
    echo "Error: hardware directory not found."
    exit 1
fi

# Backend .env template (one-click Last.fm auth works out of the box via the built-in relay!)
echo ""
echo "Checking configuration files..."
if [ ! -f "track-recognition/.env" ]; then
    cat <<EOT > track-recognition/.env
# One-click Last.fm login & scrobbling works out of the box via the built-in relay.
# You only need to edit this file if you want to self-host your own relay or use
# your own Last.fm API credentials directly:
#
# LASTFM_RELAY_URL=https://your-worker.workers.dev
LASTFM_API_KEY=
LASTFM_API_SECRET=
LASTFM_SESSION_KEY=
EOT
    echo "Created track-recognition/.env (no API keys needed — click Connect Last.fm in the dashboard!)."
else
    echo "track-recognition/.env already exists (left untouched)."
fi

# Dashboard .env (auto-detects IP on web; this helps Expo Go on a phone)
LOCAL_IP="$(detect_local_ip)"
if [ ! -f "track-recognition/dashboard/.env" ]; then
    cat <<EOT > track-recognition/dashboard/.env
# Web automatically detects the backend URL from the browser hostname.
# Set this only if you need to override it (for example, Expo Go on a phone).
EXPO_PUBLIC_API_URL=http://${LOCAL_IP}:3000
EOT
    echo "Created track-recognition/dashboard/.env (EXPO_PUBLIC_API_URL=http://${LOCAL_IP}:3000)."
else
    echo "track-recognition/dashboard/.env already exists (left untouched)."
fi

echo ""
echo "========================================"
echo "           Setup complete!              "
echo "========================================"
echo "Track recognition works right away with no API keys required."
echo "Run ./start.sh (or double-click a launcher) to start SpinScrobbler."
