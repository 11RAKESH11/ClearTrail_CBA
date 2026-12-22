#!/bin/sh
set -eu

npm run db:migrate -w @cleartrail/api
NODE_ENV=development npm run db:seed -w @cleartrail/api
node docker/demo/provision-role.mjs
