#!/bin/sh
# Assembles HAWWA_Production_Pack from the build folder. Usage: sh make_pack.sh <prototypes dir> <out dir>
set -eu
SRC="$1"; OUT="$2"; B="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$OUT" && mkdir -p "$OUT"
python3 -I "$B/build.py" "$SRC" /tmp/hawwa-build "$B/assets" > /tmp/hawwa-build.log
# app/ — the deployable server with the built pages
mkdir -p "$OUT/app"
for f in package.json package-lock.json Dockerfile .dockerignore docker-compose.yml Caddyfile .env.example; do cp "$B/server/$f" "$OUT/app/"; done
cp -r "$B/server/src" "$B/server/scripts" "$B/server/migrations" "$OUT/app/"
mkdir -p "$OUT/app/shared" "$OUT/app/data" "$OUT/app/test/rules"
cp "$B/shared/hawwa-domain.js" "$OUT/app/shared/"; cp "$B/world/seed.json" "$OUT/app/data/"
cp "$B/server/test/"*.test.js "$OUT/app/test/"; cp "$B/qa/integrity.js" "$OUT/app/test/rules/"
sed "s#'../../qa/integrity.js'#'integrity.js'#" "$B/shared/test/run-rules.js" > "$OUT/app/test/rules/run-rules.js"
cp -r /tmp/hawwa-build/public "$OUT/app/public"
# source/ — everything needed to rebuild and re-test
mkdir -p "$OUT/source/build" "$OUT/source/prototypes"
cp -r "$SRC/." "$OUT/source/prototypes/"
for d in world shared assets web deploy qa; do cp -r "$B/$d" "$OUT/source/build/"; done
cp "$B/build.py" "$B/patches.py" "$B/make_pack.sh" "$B/audit2.py" "$B/audit3.py" "$B/smoke2.py" "$B/dump.py" "$OUT/source/build/"
# docs/
cp -r "$B/docs" "$OUT/docs"; cp "$B/README_PACK.md" "$OUT/README.md"
find "$OUT" -name '__pycache__' -prune -exec rm -rf {} + ; find "$OUT" -name '.DS_Store' -delete
echo "pack ready: $OUT"
