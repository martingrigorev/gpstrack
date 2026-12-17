#!/bin/sh
set -e

mkdir -p /data /data/backups
chown -R node:node /data 2>/dev/null || true

if su-exec node sh -c 'test -w /data'; then
  exec su-exec node "$@"
fi

exec "$@"
