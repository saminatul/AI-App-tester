#!/bin/bash
set -euo pipefail
cd /app
./node_modules/.bin/prisma migrate deploy --schema apps/api/prisma/schema.prisma
exec node apps/api/dist/index.js
