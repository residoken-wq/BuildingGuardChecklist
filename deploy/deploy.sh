#!/usr/bin/env bash
# deploy.sh — run BY THE OWNER on the VPS. Pulls the app image from ghcr.io and restarts the stack.
#
# Usage (on the VPS, as a user allowed to run docker):
#   curl -fsSL https://raw.githubusercontent.com/residoken-wq/BuildingGuardChecklist/main/deploy/deploy.sh | bash
#   curl -fsSL .../deploy.sh | bash -s -- sha-<commit>     # deploy a specific build
#   curl -fsSL .../deploy.sh | bash -s -- --rollback       # go back to the previous release
#
# What it does:
#   1. Downloads the latest compose.yaml + app.env.example from GitHub into $DEPLOY_DIR.
#   2. First run only: creates app.env from the example and stops — fill it in, then run again.
#   3. Pulls the image, pins it by digest, backs up data/app.db, restarts, checks /api/health.
#   4. Health check fails -> automatic rollback to the previous release.
# It never prints or parses app.env (secrets); docker compose reads it directly.
#
# Env: DEPLOY_DIR (default /opt/guard-checklist), BRANCH (default main),
#      APP_PORT (host port; default = the port of the running release, else 8080 — set it once, it is remembered)
set -euo pipefail
umask 077

REPO_RAW="https://raw.githubusercontent.com/residoken-wq/BuildingGuardChecklist/${BRANCH:-main}/deploy"
IMAGE="ghcr.io/residoken-wq/building-guard-checklist"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/guard-checklist}"
SAVED_PORT="$(sed -n 's/^APP_PORT=//p' "$DEPLOY_DIR/release.env" 2>/dev/null || true)"
APP_PORT="${APP_PORT:-${SAVED_PORT:-8080}}"
[[ "$APP_PORT" =~ ^[0-9]{2,5}$ ]] || { echo "ERROR: invalid APP_PORT: $APP_PORT" >&2; exit 1; }
HEALTH_URL="http://127.0.0.1:${APP_PORT}/api/health"
KEEP_BACKUPS=14

die() { echo "ERROR: $*" >&2; exit 1; }
log() { echo "$(date '+%F %T') $*" | tee -a "$DEPLOY_DIR/deploy.log"; }

TAG="latest"; ROLLBACK=0
case "${1:-}" in
  --rollback) ROLLBACK=1 ;;
  "") ;;
  *) [[ "$1" =~ ^[A-Za-z0-9._-]{1,128}$ ]] || die "invalid tag: $1"; TAG="$1" ;;
esac

command -v docker >/dev/null || die "docker is not installed"
docker compose version >/dev/null 2>&1 || die "docker compose plugin is missing"
command -v curl >/dev/null || die "curl is not installed"

mkdir -p "$DEPLOY_DIR/data" "$DEPLOY_DIR/backup"
cd "$DEPLOY_DIR"

curl -fsSL "$REPO_RAW/compose.yaml" -o compose.yaml.new && mv compose.yaml.new compose.yaml
curl -fsSL "$REPO_RAW/app.env.example" -o app.env.example

if [ ! -f app.env ]; then
  cp app.env.example app.env
  chmod 600 app.env
  echo "Created $DEPLOY_DIR/app.env from the example."
  echo "Fill in APP_URL, SESSION_SECRET, ADMIN_EMAIL, SMTP_* then run this script again."
  exit 0
fi

# The container runs as user "node" (uid 1000): the bind-mounted data dir must be writable by it.
fix_data_owner() {
  [ "$(stat -c %u data)" = "1000" ] && return 0
  docker run --rm -v "$DEPLOY_DIR/data:/d" alpine:3 chown -R 1000:1000 /d
}

compose() { docker compose --env-file release.env -f compose.yaml -p guard-checklist "$@"; }

health() {
  for _ in $(seq 1 30); do
    curl -fsS "$HEALTH_URL" >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

start_release() { # $1 = image@digest
  printf 'APP_IMAGE=%s\nAPP_PORT=%s\n' "$1" "$APP_PORT" > release.env
  compose up -d --remove-orphans
}

backup_db() {
  [ -f data/app.db ] || return 0
  local f="backup/app-$(date +%Y%m%d-%H%M%S).db"
  # Stop briefly so the SQLite file (and WAL) is consistent; restarted right after.
  compose stop app >/dev/null 2>&1 || true
  cp data/app.db "$f"
  [ -f data/app.db-wal ] && cp data/app.db-wal "$f-wal" || true
  log "backup -> $f"
  ls -1t backup/app-*.db 2>/dev/null | tail -n +$((KEEP_BACKUPS + 1)) | while read -r old; do rm -f "$old" "$old-wal"; done
}

CURRENT="$(sed -n 's/^APP_IMAGE=//p' release.env 2>/dev/null || true)"
PREVIOUS="$(cat release.prev 2>/dev/null || true)"

if [ "$ROLLBACK" -eq 1 ]; then
  [ -n "$PREVIOUS" ] || die "no previous release recorded"
  log "rollback $CURRENT -> $PREVIOUS"
  start_release "$PREVIOUS"
  health || die "rollback is up but health check fails — check: docker logs guard-checklist"
  echo "$CURRENT" > release.prev
  log "rollback OK"
  exit 0
fi

log "pull $IMAGE:$TAG"
docker pull "$IMAGE:$TAG" >/dev/null || die "cannot pull $IMAGE:$TAG (private package? run: docker login ghcr.io)"
NEW="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$IMAGE:$TAG" | grep "^$IMAGE@" | head -n1)"
[ -n "$NEW" ] || die "cannot resolve digest for $IMAGE:$TAG"

if [ "$NEW" = "$CURRENT" ] && [ "$APP_PORT" = "${SAVED_PORT:-}" ] && compose ps --status running -q app | grep -q .; then
  log "already running $NEW on port $APP_PORT — nothing to do"
  exit 0
fi

backup_db
fix_data_owner
log "deploy $NEW"
start_release "$NEW"

if health; then
  [ -n "$CURRENT" ] && echo "$CURRENT" > release.prev
  log "deploy OK ($NEW)"
  docker image prune -f >/dev/null 2>&1 || true
  echo "App: $HEALTH_URL  (public via NPM)"
else
  log "health check FAILED for $NEW"
  docker logs --tail 50 guard-checklist 2>&1 || true
  if [ -n "$CURRENT" ]; then
    log "auto rollback -> $CURRENT"
    start_release "$CURRENT"
    health && log "rollback OK" || log "rollback also unhealthy"
  fi
  exit 1
fi
