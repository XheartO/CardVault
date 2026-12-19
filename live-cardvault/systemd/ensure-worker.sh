#!/bin/bash
# CardVault scan-worker ensure script — idempotent.
# Reinstalls + starts the systemd unit if it is missing or stopped.
# /etc/systemd/system is EPHEMERAL on this VM (wiped on reboot/VM replacement),
# so this script is the durable half of the install: the canonical unit file
# lives in ~/workspace/cardvault/systemd/ (persists), and a scheduler-side
# watchdog calls this script so the worker comes back after a reboot.
# Safe to run any time; does nothing when the worker is already active.
set -u
UNIT_SRC="/home/hatch/workspace/cardvault/systemd/cardvault-scan-worker.service"
UNIT_DST="/etc/systemd/system/cardvault-scan-worker.service"

if systemctl is-active --quiet cardvault-scan-worker 2>/dev/null; then
  echo "cardvault-scan-worker already active"
  exit 0
fi

if [ ! -f "$UNIT_DST" ] || ! cmp -s "$UNIT_SRC" "$UNIT_DST"; then
  echo "installing unit file"
  sudo cp "$UNIT_SRC" "$UNIT_DST"
  sudo systemctl daemon-reload
fi
sudo systemctl enable --now cardvault-scan-worker
sleep 3
if systemctl is-active --quiet cardvault-scan-worker; then
  echo "cardvault-scan-worker active"
  exit 0
else
  echo "FAILED to start cardvault-scan-worker" >&2
  systemctl status cardvault-scan-worker --no-pager 2>&1 | head -20 >&2
  exit 1
fi
