#!/usr/bin/env bash
# 抓最新來源並重建 data/。需要 node、npm、python3、git、unzip。
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir "$T/zip6" "$T/atlas"
P=@t1ckbase/tw-zipcode-data
(cd "$T" && npm pack -s $P taiwan-atlas@2021.9.20)
tar xzf "$T"/t1ckbase-*.tgz -C "$T/zip6"; tar xzf "$T"/taiwan-atlas-*.tgz -C "$T/atlas"
git clone -q --depth 1 https://github.com/henryleeworld/js-taiwan-mailboxes-map "$T/mailbox"
git clone -q --depth 1 https://github.com/recca0120/twzipcode "$T/zip5"
unzip -oq "$T/zip5/resources/Zip32_11208.json.zip" -d "$T/zip5out"
VER=$(node -p "require('$T/zip6/package/package.json').version")
python3 -I scripts/build_data.py --out data \
  --zip6 "$T/zip6/package/dist/data.json" --zip6-date "$(npm view $P time --json | node -p "JSON.parse(require('fs').readFileSync(0))['$VER'].slice(0,10)")" \
  --zip5 "$T"/zip5out/*.json \
  --mailbox "$T/mailbox/js/mailbox-locations.js" --mailbox-date "$(git -C "$T/mailbox" log -1 --format=%cs)" \
  --towns "$T/atlas/package/towns-10t.json"
node scripts/build_codes.mjs
node test/test.js
