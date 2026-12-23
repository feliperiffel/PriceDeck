#!/usr/bin/env bash
# Disposable Home Assistant on this computer, at http://localhost:7123, with the packaged
# app listed as a local app. New Home Assistant versions listen on port 80, not 8123. Usage: test-ha.sh up | run <command> | down
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; HA=pricedeck-test-ha
case "${1:-}" in
  up)
    docker run -d --name $HA --privileged -p 127.0.0.1:7123:80 \
      -e SUPERVISOR_CHANNEL=stable -e WORKSPACE_DIRECTORY=/mnt/supervisor/apps/local/pricedeck \
      -v $HA-docker:/var/lib/docker -v $HA-containerd:/var/lib/containerd -v $HA-data:/mnt/supervisor \
      -v "$ROOT/release/pricedeck:/mnt/supervisor/apps/local/pricedeck:ro" --tmpfs /tmp \
      ghcr.io/home-assistant/devcontainer:6-apps
    docker exec -u vscode $HA bash devcontainer_bootstrap
    docker exec -d -u vscode $HA bash -c 'supervisor_run > /tmp/supervisor.log 2>&1' ;;
  run) shift; docker exec -u vscode $HA "$@" ;;
  down) docker rm -f $HA; docker volume rm $HA-docker $HA-containerd $HA-data ;;
  *) echo "usage: $0 up | run <command> | down"; exit 1 ;;
esac
