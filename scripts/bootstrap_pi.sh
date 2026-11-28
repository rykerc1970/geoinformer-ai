#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${GEOPI_DATA_ROOT:-/var/lib/geopi}"

echo "=== 1. Installing Raspberry Pi OS system dependencies ==="
sudo apt-get update
sudo apt-get install -y \
  git python3-venv python3-pip python3-dev \
  python3-picamera2 python3-libcamera python3-lgpio \
  sqlite3 nodejs npm

echo "=== 2. Creating Python venv (with system site-packages for picamera2/lgpio) ==="
cd "$REPO_DIR"
python3 -m venv --system-site-packages .venv
source .venv/bin/activate
pip install --upgrade pip
if [ -f "runtime/phase2_pi_packages.lock.txt" ]; then
  pip install -r runtime/phase2_pi_packages.lock.txt
fi

echo "=== 3. Creating persistent data directories in $DATA_DIR ==="
sudo mkdir -p "$DATA_DIR"/{media/scans,media/thumbnails,backups,quarantine,logs}
sudo chown -R "$USER:$USER" "$DATA_DIR"

echo "=== 4. Building frontend ==="
if [ -f "frontend/package.json" ]; then
  cd "$REPO_DIR/frontend"
  npm ci
  npm run build
  cd "$REPO_DIR"
fi

echo "=== 5. Creating .env if missing ==="
if [ ! -f "$REPO_DIR/.env" ] && [ -f "$REPO_DIR/.env.example" ]; then
  cp "$REPO_DIR/.env.example" "$REPO_DIR/.env"
fi

echo "=== 6. Running verification tests ==="
PYTHONPATH="$REPO_DIR" pytest -q

echo "=== 7. Installing & starting systemd services ==="
sudo cp "$REPO_DIR/deploy/geopi.service" /etc/systemd/system/geopi.service
if [ -f "$REPO_DIR/deploy/geopi-sync.service" ]; then
  sudo cp "$REPO_DIR/deploy/geopi-sync.service" /etc/systemd/system/geopi-sync.service
fi
sudo systemctl daemon-reload
sudo systemctl enable geopi.service
sudo systemctl restart geopi.service
if [ -f "/etc/systemd/system/geopi-sync.service" ]; then
  sudo systemctl enable geopi-sync.service
  sudo systemctl restart geopi-sync.service
fi
sudo systemctl status geopi.service --no-pager

echo "=== Done! GeoPi Bench is live on http://$(hostname -I | awk '{print $1}'):8000 ==="