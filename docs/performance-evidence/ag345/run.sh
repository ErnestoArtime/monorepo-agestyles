#!/usr/bin/env bash
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
src="$root/docs/performance-evidence/ag345"
base=0eb5655037085f9fb1e541d977f611371266fc46
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cp -R "$src/prototype/." "$tmp/"
mkdir -p "$tmp/test/fixtures" "$tmp/node_modules/@medusajs/framework"
for file in src/lib/inventory-page-rules.ts src/lib/product-sale-rules.ts test/fixtures/relative-ts.mjs; do
  git -C "$root" show "$base:apps/commerce-api/$file" > "$tmp/$file"
done
printf '%s' '{"type":"module"}' > "$tmp/package.json"
printf '%s' '{"type":"module","exports":{"./utils":"./utils.mjs"}}' > "$tmp/node_modules/@medusajs/framework/package.json"
printf '%s' 'export class MedusaError extends Error {constructor(type,message){super(message);this.type=type}}' > "$tmp/node_modules/@medusajs/framework/utils.mjs"
cd "$tmp"
node --test test/inventory-offer-summary.test.mjs
for n in 300 1000 10000; do
  node benchmarks/inventory-offer-summary.mjs "$n"
done
