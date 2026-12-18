#!/usr/bin/env bash
set -euo pipefail

# Build and deploy Ski Friend to your VPS
# Usage: VPS_HOST=root@5.101.113.61 ./deploy.sh

VPS_HOST="${VPS_HOST:-root@5.101.113.61}"
APP_DIR="/opt/ski-friend"

echo "1) Building production PWA bundle..."
npm run build

echo "2) Packing runtime archive..."
tar -czf /tmp/ski-friend-deploy.tar.gz dist server package.json package-lock.json

echo "3) Uploading to ${VPS_HOST}..."
scp /tmp/ski-friend-deploy.tar.gz "${VPS_HOST}:/tmp/ski-friend-deploy.tar.gz"
rm -f /tmp/ski-friend-deploy.tar.gz

echo "4) Restarting ski-friend systemd service..."
ssh "${VPS_HOST}" "mkdir -p ${APP_DIR} && tar -xzf /tmp/ski-friend-deploy.tar.gz -C ${APP_DIR} && rm -f /tmp/ski-friend-deploy.tar.gz && cd ${APP_DIR} && PATH=/opt/node22/bin:\$PATH /opt/node22/bin/npm ci --omit=dev && systemctl restart ski-friend && curl -fsS http://127.0.0.1:3845/api/health"
echo ""
echo "Done!"
