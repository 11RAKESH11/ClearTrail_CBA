#!/bin/sh
set -eu

DATABASE_URL="$(node docker/demo/db-url.mjs)"
export DATABASE_URL
unset DATABASE_PASSWORD DATABASE_USER
exec "$@"
