#!/usr/bin/env bash
set -euo pipefail

# Q-One Server one-click installer for Linux and macOS.
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
#   curl -fsSL ... | bash -s -- --host 0.0.0.0 --port 8742 --data-dir ~/.local/share/qone-server

REPO="ashton2914/Q-One"
HOST="0.0.0.0"
PORT="8742"
DATA_DIR=""
VERSION="latest"
FROM_SOURCE="0"
NO_SERVICE="0"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --data-dir) DATA_DIR="$2"; shift 2 ;;
    --version) VERSION="$2"; shift 2 ;;
    --from-source) FROM_SOURCE="1"; shift ;;
    --no-service) NO_SERVICE="1"; shift ;;
    -h|--help)
      cat <<'EOF'
Q-One Server Installer (Linux / macOS)

Options:
  --host <ip>        Listen host (default: 0.0.0.0)
  --port <port>      Listen port (default: 8742)
  --data-dir <path>  Server data directory (default: OS app data dir)
  --version <tag>    Release tag (default: latest)
  --from-source      Build q-one-server from source (requires rustc/cargo + node/npm)
  --no-service       Install binary and init config without registering systemd/launchd service
EOF
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  Linux)
    DATA_DIR="${DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/qone-server}"
    case "$ARCH" in
      x86_64|amd64) TARGET="x86_64-unknown-linux-gnu" ;;
      aarch64|arm64) TARGET="aarch64-unknown-linux-gnu" ;;
      *) echo "Unsupported Linux architecture: $ARCH" >&2; exit 1 ;;
    esac
    ;;
  Darwin)
    DATA_DIR="${DATA_DIR:-$HOME/Library/Application Support/Q-One-Server}"
    case "$ARCH" in
      arm64) TARGET="aarch64-apple-darwin" ;;
      x86_64) TARGET="x86_64-apple-darwin" ;;
      *) echo "Unsupported macOS architecture: $ARCH" >&2; exit 1 ;;
    esac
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

download_release_binary() {
  local asset="q-one-server-${TARGET}.tar.gz"
  local url
  if [[ "$VERSION" == "latest" ]]; then
    url="https://github.com/${REPO}/releases/latest/download/${asset}"
  else
    url="https://github.com/${REPO}/releases/download/${VERSION}/${asset}"
  fi
  local tmp_dir
  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' RETURN
  echo "Downloading ${url}..."
  if curl -fsSL "$url" -o "$tmp_dir/${asset}"; then
    tar -xzf "$tmp_dir/${asset}" -C "$tmp_dir"
    install -m 0755 "$tmp_dir/q-one-server" "$BIN_PATH"
    return 0
  fi
  return 1
}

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
  echo "Cloning ${REPO} and building q-one-server..."
  git clone --depth 1 "https://github.com/${REPO}.git" "$src_dir/Q-One"
  (
    cd "$src_dir/Q-One"
    npm --prefix webui ci
    npm --prefix webui run build
    cargo build --release --bin q-one-server
  )
  install -m 0755 "$src_dir/Q-One/target/release/q-one-server" "$BIN_PATH"
}

if [[ "$FROM_SOURCE" == "1" ]]; then
  build_from_source
else
  if ! download_release_binary; then
    echo "Prebuilt release asset not found for ${TARGET}; falling back to source build..."
    build_from_source
  fi
fi

mkdir -p "$DATA_DIR"
"$BIN_PATH" init --data-dir "$DATA_DIR" --host "$HOST" --port "$PORT" || true

if [[ "$NO_SERVICE" == "0" ]]; then
  if [[ "$OS" == "Linux" ]] && command -v systemctl >/dev/null 2>&1; then
    if [[ "$(id -u)" -eq 0 ]]; then
      cat >/etc/systemd/system/q-one-server.service <<EOF
[Unit]
Description=Q-One Quality Management Server
After=network.target

[Service]
Type=simple
ExecStart=${BIN_PATH} serve --data-dir ${DATA_DIR} --host ${HOST} --port ${PORT}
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
ExecStart=${BIN_PATH} serve --data-dir ${DATA_DIR} --host ${HOST} --port ${PORT}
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
echo "Q-One Server installed: ${BIN_PATH}"
echo "Data directory:         ${DATA_DIR}"
echo "Web UI:                 http://${DISPLAY_HOST}:${PORT}/web/"
echo "Manual start command:   ${BIN_PATH} serve --data-dir \"${DATA_DIR}\" --host ${HOST} --port ${PORT}"
