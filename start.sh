#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "========================================"
echo "       Starting SpinScrobbler...        "
echo "========================================"

VERBOSE=0
OPEN_BROWSER=0
PYTHON_ARGS=()

for arg in "$@"; do
    case "$arg" in
        --verbose)
            VERBOSE=1
            PYTHON_ARGS+=("$arg")
            ;;
        --open)
            OPEN_BROWSER=1
            ;;
        --no-browser)
            OPEN_BROWSER=0
            ;;
        *)
            PYTHON_ARGS+=("$arg")
            ;;
    esac
done

# Auto-run first-time setup if dependencies are missing
if [ ! -d "track-recognition/node_modules" ] || \
   [ ! -d "track-recognition/dashboard/node_modules" ] || \
   [ ! -d "hardware/venv" ]; then
    echo "First-time setup needed. Running setup.sh automatically..."
    echo ""
    ./setup.sh || exit 1
    echo ""
fi

# Catch exit/ctrl+c to cleanly shut down all background processes at once
trap "echo -e '\nShutting down SpinScrobbler...'; kill 0; exit" EXIT

open_browser() {
    local url="$1"
    if command -v xdg-open >/dev/null 2>&1; then
        xdg-open "$url" >/dev/null 2>&1 &
    elif command -v open >/dev/null 2>&1; then
        open "$url" >/dev/null 2>&1 &
    elif command -v cmd.exe >/dev/null 2>&1; then
        cmd.exe /c start "" "$url" >/dev/null 2>&1 &
    fi
}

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

# Start Node.js backend in the background
if [ -d "track-recognition" ]; then
    echo "Starting Node.js backend..."
    cd track-recognition

    if [ $VERBOSE -eq 1 ]; then
        node server.js &
    else
        node server.js > /tmp/spinscrobbler-backend.log 2>&1 &
    fi
    cd "$SCRIPT_DIR"
else
    echo "Error: track-recognition directory not found."
    exit 1
fi

sleep 1

# Start Expo dashboard in background
if [ -d "track-recognition/dashboard" ]; then
    echo "Starting React Expo dashboard..."
    cd track-recognition/dashboard
    if [ $VERBOSE -eq 1 ]; then
        BROWSER=none npm run web &
    else
        BROWSER=none npm run web > /tmp/spinscrobbler-dashboard.log 2>&1 &
    fi
    cd "$SCRIPT_DIR"
else
    echo "Error: dashboard directory not found."
    exit 1
fi

sleep 3

# Start Python hardware capture in the foreground
if [ -d "hardware" ]; then
    echo -e "Starting Python hardware engine...\n"
    cd hardware
    if [ -f "venv/Scripts/activate" ]; then
        source venv/Scripts/activate
    elif [ -f "venv/bin/activate" ]; then
        source venv/bin/activate
    fi

    (
        sleep 2
        HOST_IP="$(detect_local_ip)"
        echo "Dashboard is ready: "
        echo "  > Local:          http://localhost:8081"
        echo "  > Network:        http://$HOST_IP:8081"
        if [ $VERBOSE -eq 0 ]; then
            echo "  > Backend logs:   /tmp/spinscrobbler-backend.log"
            echo "  > Dashboard logs: /tmp/spinscrobbler-dashboard.log"
        fi
        if [ $OPEN_BROWSER -eq 1 ]; then
            open_browser "http://localhost:8081"
        fi
    ) &

    python main_capture.py "${PYTHON_ARGS[@]}"
else
    echo "Error: hardware directory not found."
    kill 0
    exit 1
fi

wait
