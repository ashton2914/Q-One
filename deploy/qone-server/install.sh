#!/usr/bin/env bash
set -euo pipefail

# Q-One Server source-build installer for Linux and macOS.
# Clones and compiles q-one-server from the selected release channel branch:
#   stable (default) -> main
#   dev              -> dev
#
# Usage:
#   Stable (main): curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
#   Dev (dev):     curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev

REPO="ashton2914/Q-One"
HOST="0.0.0.0"
PORT="8742"
DATA_DIR=""
CHANNEL="${QONE_SERVER_CHANNEL:-stable}"
BRANCH=""
NO_SERVICE="0"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --data-dir) DATA_DIR="$2"; shift 2 ;;
    --channel) CHANNEL="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --no-service) NO_SERVICE="1"; shift ;;
    -h|--help)
      cat <<'EOF'
Q-One Server Source Installer (Linux / macOS)

Requires: git, rustc/cargo, node/npm

Options:
  --channel <stable|dev>  Release channel: stable -> main (default), dev -> dev
  --branch <name>         Override git branch directly
  --host <ip>             Listen host (default: 0.0.0.0)
  --port <port>           Listen port (default: 8742)
  --data-dir <path>       Server data directory (default: OS app data dir)
  --no-service            Install binary and init config without registering systemd/launchd service

Examples:
  # Stable (main):
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash

  # Dev (dev):
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
EOF
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

if [[ -z "$BRANCH" ]]; then
  case "$CHANNEL" in
    stable) BRANCH="main" ;;
    dev) BRANCH="dev" ;;
    *) echo "Invalid --channel '$CHANNEL' (expected 'stable' or 'dev')." >&2; exit 1 ;;
  esac
fi

OS="$(uname -s)"
case "$OS" in
  Linux)
    DATA_DIR="${DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/qone-server}"
    ;;
  Darwin)
    DATA_DIR="${DATA_DIR:-$HOME/Library/Application Support/Q-One-Server}"
    ;;
  *)
    echo "Unsupported OS: $OS (use install.ps1 on Windows)" >&2
    exit 1
    ;;
esac

INSTALL_DIR="/usr/local/bin"
if [[ ! -w "$INSTALL_DIR" ]]; then
  INSTALL_DIR="$HOME/.local/bin"
  mkdir -p "$INSTALL_DIR"
fi
BIN_PATH="$INSTALL_DIR/q-one-server"

build_from_source() {
  for cmd in git cargo npm; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
      echo "Missing required tool for source build: $cmd" >&2
      exit 1
    fi
  done
  local src_dir
  src_dir="$(mktemp -d)"
  trap 'rm -rf "$src_dir"' RETURN
  echo "Cloning ${REPO} (branch: ${BRANCH}) and building q-one-server..."
  git clone --depth 1 --branch "$BRANCH" "https://github.com/${REPO}.git" "$src_dir/Q-One"
  (
    cd "$src_dir/Q-One"
    npm --prefix webui ci
    npm --prefix webui run build
    cargo build --release --bin q-one-server
  )
  install -m 0755 "$src_dir/Q-One/target/release/q-one-server" "$BIN_PATH"
}

build_from_source

mkdir -p "$DATA_DIR"
"$BIN_PATH" init --data-dir "$DATA_DIR" --host "$HOST" --port "$PORT"

if [[ "$NO_SERVICE" == "0" ]]; then
  if [[ "$OS" == "Linux" ]] && command -v systemctl >/dev/null 2>&1; then
    if [[ "$(id -u)" -eq 0 ]]; then
      cat >/etc/systemd/system/q-one-server.service <<EOF
[Unit]
Description=Q-One Quality Management Server
After=network.target

[Service]
Type=simple
ExecStart=${BIN_PATH} serve --data-dir "${DATA_DIR}" --host ${HOST} --port ${PORT}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
      systemctl daemon-reload
      systemctl enable --now q-one-server
      echo "Systemd service 'q-one-server' started."
    else
      mkdir -p "$HOME/.config/systemd/user"
      cat >"$HOME/.config/systemd/user/q-one-server.service" <<EOF
[Unit]
Description=Q-One Quality Management Server
After=network.target

[Service]
Type=simple
ExecStart=${BIN_PATH} serve --data-dir "${DATA_DIR}" --host ${HOST} --port ${PORT}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
      systemctl --user daemon-reload
      systemctl --user enable --now q-one-server
      echo "User systemd service 'q-one-server' started."
    fi
  elif [[ "$OS" == "Darwin" ]]; then
    PLIST_PATH="$HOME/Library/LaunchAgents/com.qone.server.plist"
    mkdir -p "$HOME/Library/LaunchAgents" "$DATA_DIR/logs"
    cat >"$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.qone.server</string>
  <key>ProgramArguments</key>
  <array>
    <string>${BIN_PATH}</string>
    <string>serve</string>
    <string>--data-dir</string><string>${DATA_DIR}</string>
    <string>--host</string><string>${HOST}</string>
    <string>--port</string><string>${PORT}</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${DATA_DIR}/logs/stdout.log</string>
  <key>StandardErrorPath</key><string>${DATA_DIR}/logs/stderr.log</string>
</dict>
</plist>
EOF
    launchctl unload "$PLIST_PATH" >/dev/null 2>&1 || true
    launchctl load -w "$PLIST_PATH"
    echo "macOS LaunchAgent 'com.qone.server' started."
  fi
fi

DISPLAY_HOST="$HOST"
if [[ "$DISPLAY_HOST" == "0.0.0.0" ]]; then
  DISPLAY_HOST="127.0.0.1"
fi

echo ""
echo "Q-One Server installed: ${BIN_PATH} (branch: ${BRANCH})"
echo "Data directory:         ${DATA_DIR}"
echo "Web UI:                 http://${DISPLAY_HOST}:${PORT}/web/"
echo "Manual start command:   ${BIN_PATH} serve --data-dir \"${DATA_DIR}\" --host ${HOST} --port ${PORT}"
