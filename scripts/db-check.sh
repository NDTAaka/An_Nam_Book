#!/bin/sh
set -eu
case "$1" in bookstore_test_*) ;; *) echo "Cần database thử riêng"; exit 2;; esac
export DATABASE_URL="${DATABASE_URL%/*}/$1"
npm --prefix api/prisma run migrate
node api/prisma/seed.js
node api/prisma/seed.js
node scripts/integration.mjs
