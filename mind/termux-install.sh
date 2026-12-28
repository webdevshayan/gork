#!/usr/bin/env bash
# gork-mind installer — Termux / VPS / any Linux box (no root needed).
# Installs Node, clones/updates the source, registers the best service backend
# (termux-services or a pidfile ctl), wires boot autostart + wake-lock, starts
# the mind and only prints success after /health actually answers.
#
#   curl -fsSL https://raw.githubusercontent.com/webdevshayan/gork/main/mind/termux-install.sh | bash
#
# Non-interactive: GORK_API_KEY=sk-... GORK_MODEL=... NTFY_TOPIC=... bash <(...) \
#   GORK_PORT=8787 GORK_BACKEND=auto GORK_NO_START=0

set -u

SRC_DIR_DEFAULT="$HOME/.gork-mind"
HOME_DIR_DEFAULT="$HOME/.gork-mind-state"
REPO_URL="${GORK_REPO_URL:-https://github.com/webdevshayan/gork.git}"
BRANCH="${GORK_BRANCH:-main}"

log() { echo "   $*"; }
fail() { echo "error: $*" >&2; exit 1; }

IS_TERMUX=0; [ -n "${TERMUX_VERSION:-}" ] && IS_TERMUX=1
STATE_DIR="${GORK_HOME:-$HOME_DIR_DEFAULT}"
SRC_DIR="${GORK_SRC_DIR:-$SRC_DIR_DEFAULT}"
PORT="${GORK_PORT:-8787}"
BACKEND="${GORK_BACKEND:-auto}"

log "gork-mind installer ($( [ "$IS_TERMUX" = 1 ] && echo 'native Termux' || echo "$(uname -s)"))"

# ---- dependencies -----------------------------------------------------------
if [ "$IS_TERMUX" = 1 ]; then
  log "Termux: installing nodejs-lts git curl via pkg..."
  pkg install -y nodejs-lts git curl 2>&1 | tail -n 1 || pkg install -y nodejs git curl || true
else
  command -v node >/dev/null 2>&1 || fail "node is not installed (apt install nodejs / pkg install nodejs-lts)"
fi
command -v node >/dev/null 2>&1 || fail "node missing after install"
command -v curl >/dev/null 2>&1 || fail "curl missing"

# ---- source -----------------------------------------------------------------
if [ -f "$SRC_DIR/mind/server.js" ]; then
  log "updating source at $SRC_DIR (fetch + reset — managed tree)..."
  git -C "$SRC_DIR" fetch origin "$BRANCH" >/dev/null 2>&1 && git -C "$SRC_DIR" reset --hard "origin/$BRANCH" >/dev/null 2>&1 || fail "source sync failed at $SRC_DIR"
else
  log "cloning gork to $SRC_DIR..."
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$SRC_DIR" >/dev/null 2>&1 || fail "clone failed"
fi
[ -f "$SRC_DIR/mind/server.js" ] || fail "mind/server.js missing after install — re-run the installer"

# ---- deps + state ------------------------------------------------------------
mkdir -p "$STATE_DIR"
log "installing node deps (small: @vercel/blob is optional at runtime)..."
( cd "$SRC_DIR/mind" && npm install --omit=dev --no-audit --no-fund >/dev/null 2>&1 ) || log "npm install failed — continuing (file store needs no deps)"

# ---- config.env --------------------------------------------------------------
CONFIG_FILE="$STATE_DIR/config.env"
if [ ! -f "$CONFIG_FILE" ]; then
  SECRET="${GORK_SECRET:-$(openssl rand -hex 24 2>/dev/null || head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')}"
  cat > "$CONFIG_FILE" <<EOF
GORK_PORT="$PORT"
GORK_SECRET="$SECRET"
GORK_HOME="$STATE_DIR"
GORK_STORE="file"
GORK_API_KEY="${GORK_API_KEY:-}"
GORK_BASE_URL="${GORK_BASE_URL:-https://api.openai.com/v1}"
GORK_MODEL="${GORK_MODEL:-gpt-4o-mini}"
NTFY_TOPIC="${NTFY_TOPIC:-}"
GORK_PROACTIVE_MINUTES="${GORK_PROACTIVE_MINUTES:-180}"
GORK_QUIET_HOURS="${GORK_QUIET_HOURS:-23:00-08:00}"
EOF
  chmod 600 "$CONFIG_FILE"
  log "wrote $CONFIG_FILE (0600)"
else
  log "keeping existing $CONFIG_FILE"
fi

# ---- backend -----------------------------------------------------------------
detect_backend() {
  case "$BACKEND" in
    systemd|termux-services|ctl) echo "$BACKEND"; return ;;
  esac
  if [ "$IS_TERMUX" = 1 ] && command -v sv >/dev/null 2>&1 && [ -d "$PREFIX/var/service" ]; then echo termux-services; return; fi
  if command -v systemctl >/dev/null 2>&1 && systemctl is-system-running >/dev/null 2>&1; then echo systemd; return; fi
  echo ctl
}
BACKEND=$(detect_backend)
log "service backend: $BACKEND"

ENV_LINE="set -a; . '$CONFIG_FILE'; set +a; exec node '$SRC_DIR/mind/server.js'"

install_termux_services() {
  mkdir -p "$PREFIX/var/service/gork-mind/log"
  cat > "$PREFIX/var/service/gork-mind/run" <<EOF
#!/data/data/com.termux/files/usr/bin/sh
$ENV_LINE
EOF
  chmod +x "$PREFIX/var/service/gork-mind/run"
  sv down gork-mind >/dev/null 2>&1 || true
  sv up gork-mind >/dev/null 2>&1 || fail "termux-services registration failed"
}

install_systemd() {
  cat > /tmp/gork-mind.service <<EOF
[Unit]
Description=gork mind
After=network-online.target

[Service]
ExecStart=/bin/bash -lc '$ENV_LINE'
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  mv /tmp/gork-mind.service /etc/systemd/system/gork-mind.service
  systemctl daemon-reload && systemctl enable --now gork-mind || fail "systemd unit failed"
}

install_ctl() {
  mkdir -p "$STATE_DIR/run"
  pkill -f "node $SRC_DIR/mind/server.js" 2>/dev/null || true
  ( set -a; . "$CONFIG_FILE"; set +a; nohup node "$SRC_DIR/mind/server.js" >>"$STATE_DIR/mind.log" 2>&1 & echo $! > "$STATE_DIR/run/mind.pid" )
}

[ "${GORK_NO_START:-0}" = "1" ] || case "$BACKEND" in
  termux-services) install_termux_services ;;
  systemd) install_systemd ;;
  *) install_ctl ;;
esac

# ---- boot hooks (Termux + shell profiles) ------------------------------------
if [ "$IS_TERMUX" = 1 ]; then
  mkdir -p ~/.termux/boot
  cat > ~/.termux/boot/gork-mind.sh <<EOF
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock 2>/dev/null || true
( set -a; . '$CONFIG_FILE'; set +a; node '$SRC_DIR/mind/server.js' >>'$STATE_DIR/mind.log' 2>&1 & )
EOF
  chmod +x ~/.termux/boot/gork-mind.sh
  log "boot hook: ~/.termux/boot/gork-mind.sh"
fi

# ---- health gate — never lie -------------------------------------------------
wait_health() {
  for _ in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:$PORT/health" 2>/dev/null | grep -q '"ok"'; then return 0; fi
    sleep 1
  done
  return 1
}

echo
if wait_health; then
  SECRET=$(grep -oP '(?<=^GORK_SECRET=")[^"]*' "$CONFIG_FILE" 2>/dev/null || grep 'GORK_SECRET' "$CONFIG_FILE" | cut -d'"' -f2)
  echo "gork-mind is live on port $PORT (backend=$BACKEND, state=$STATE_DIR)"
  echo "  health:      curl http://127.0.0.1:$PORT/health"
  echo "  phone app:   Cloud Computer -> AgentVPS -> http://<this-box-ip>:$PORT, secret below"
  echo "  GORK_SECRET: $SECRET"
  echo "  logs:        $STATE_DIR/mind.log"
  exit 0
else
  echo "error: /health did not answer after 30s — the install failed honestly" >&2
  [ -f "$STATE_DIR/mind.log" ] && tail -n 25 "$STATE_DIR/mind.log" >&2
  sv status gork-mind 2>/dev/null >&2 || true
  exit 1
fi
