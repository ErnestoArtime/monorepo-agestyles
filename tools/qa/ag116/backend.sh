#!/bin/bash
set -euo pipefail
[[ "$RUNNER_ENVIRONMENT" == github-hosted && "$GITHUB_REPOSITORY" == ErnestoArtime/monorepo-agestyles && "$GITHUB_REF" == refs/heads/main ]]
if [[ "$1" == build ]]; then
  mkdir "$RUNNER_TEMP/commerce"
  git archive HEAD | tar -x -C "$RUNNER_TEMP/commerce"
  cd "$RUNNER_TEMP/commerce"
  bash tools/qa/ag116/profile.sh
set -euo pipefail
umask 077
cfg=$(mktemp)
trap 'rm -f -- "$cfg"' EXIT
printf 'DATABASE_URL=postgres://agestyles_lab:%s@127.0.0.1:15472/agestyles_mercur_lab\nREDIS_URL=redis://127.0.0.1:16392\nJWT_SECRET=%s\nCOOKIE_SECRET=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > "$cfg"
docker pull postgres:17-alpine
docker pull redis:7-alpine
docker build --quiet --secret id=lab_env,src="$cfg" -f apps/commerce-api/Dockerfile.public -t ag118-cu:ci .
  exit 0
fi
[[ "$1" == test ]]
source "$RUNNER_TEMP/qa-network.sh"
isolated
set -euo pipefail
[[ "$RUNNER_ENVIRONMENT" == github-hosted ]]
trap 'docker rm -fv cu-api cu-cache cu-pg >/dev/null 2>&1 || true' EXIT
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
export DATABASE_URL="postgres://agestyles_lab:$POSTGRES_PASSWORD@127.0.0.1:15472/agestyles_mercur_lab"
export REDIS_URL=redis://127.0.0.1:16392
export JWT_SECRET="$(openssl rand -hex 32)" COOKIE_SECRET="$(openssl rand -hex 32)"
export AGESTYLES_LAB_SEEDED_PASSWORD="$(openssl rand -hex 24)Aa1!"
export CU_ADMIN_PASSWORD="$(openssl rand -hex 24)Aa1!"
for v in "$POSTGRES_PASSWORD" "$JWT_SECRET" "$COOKIE_SECRET" "$AGESTYLES_LAB_SEEDED_PASSWORD" "$CU_ADMIN_PASSWORD"; do echo "::add-mask::$v"; done
docker run -d --name cu-pg --network none -e POSTGRES_USER=agestyles_lab -e POSTGRES_PASSWORD -e POSTGRES_DB=agestyles_mercur_lab postgres:17-alpine -p 15472
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' cu-pg)" = none
network=(--network container:cu-pg)
docker run -d --name cu-cache "${network[@]}" redis:7-alpine redis-server --port 16392 --bind 127.0.0.1
envs=(-e DATABASE_URL -e REDIS_URL -e JWT_SECRET -e COOKIE_SECRET -e AGESTYLES_LAB_SEEDED_PASSWORD -e MEDUSA_DISABLE_TELEMETRY=true -e AGESTYLES_EXPO_API_URL=http://127.0.0.1:19290/--/api/v2 -e AGESTYLES_NOTIFICATIONS_QUIET_HOURS=off)
api() { docker run --rm "${network[@]}" "${envs[@]}" ag118-cu:ci "$@"; }
sql() { docker exec cu-pg psql -XAt -v ON_ERROR_STOP=1 -p 15472 -U agestyles_lab -d agestyles_mercur_lab -c "$1"; }
for i in {1..60}; do if docker exec cu-pg pg_isready -h 127.0.0.1 -p 15472 -U agestyles_lab -d agestyles_mercur_lab >/dev/null; then break; fi; sleep 1; done
[[ "$(sql 'SELECT current_database()')" == agestyles_mercur_lab ]]
[[ "$(sql "SELECT count(*) FROM pg_tables WHERE schemaname='public'")" == 0 ]]
[[ "$(docker exec cu-cache redis-cli -p 16392 dbsize)" == 0 ]]
api node -e 'if(Object.keys(require("node:os").networkInterfaces()).some(n=>n!=="lo")) process.exit(1)'
echo "PASS: fresh PostgreSQL 17/Redis, nothing but loopback"
api pnpm migrate > /dev/null
[[ "$(sql "SELECT count(*) FROM region")" == 0 ]]
api pnpm seed > /dev/null
api pnpm exec medusa user -e qa-cu@agestyles.example -p "$CU_ADMIN_PASSWORD" > /dev/null
export EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY
EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY=$(sql "SELECT token FROM api_key WHERE type='publishable' AND revoked_at IS NULL ORDER BY created_at LIMIT 1")
[[ "$EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY" =~ ^pk_[a-zA-Z0-9]+$ ]]
echo "::add-mask::$EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY"
docker run -d --name cu-api "${network[@]}" "${envs[@]}" ag118-cu:ci
docker exec cu-api node -e 'const wait=async()=>{for(let i=0;i<90;i++){if(await fetch("http://127.0.0.1:19081/health").then(r=>r.ok).catch(()=>false))return;await new Promise(r=>setTimeout(r,2000))}process.exit(1)};wait()'
check() { docker exec -e EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY -e EXPO_PUBLIC_MEDUSA_URL=http://127.0.0.1:19081 -e EXPO_NO_DOTENV=1 -e AGESTYLES_CI_DISPOSABLE=true -e CU_ADMIN_PASSWORD cu-api node "$1"; }
check /workspace/tools/scripts/verify-multistore-memberships.mjs
api pnpm exec medusa exec ./src/scripts/approve-lab-sellers.ts > /dev/null
api pnpm exec medusa exec ./src/scripts/seed-lab-multistore-offers.ts > /dev/null

# Reuse AG-118 through address entry only. The Android UI performs both shipments and checkout.
docker exec -i cu-api node - <<'JS'
const fs=require('node:fs');
const src=fs.readFileSync('scripts/verify-mixed-checkout-buyer-ownership.mjs','utf8');
const parts=src.split('const { shipping_options: shippingBySeller }');
if(parts.length!==2) throw Error('Checkout script changed');
const setup=parts[0].replace('Calle de prueba 1','Calle QA 116').replace('city: "Playa"', 'phone: "00000000", city: "Playa"');
fs.writeFileSync('/tmp/seed.mjs',setup+'\nimport fs from "node:fs";fs.writeFileSync("/tmp/qa-session", JSON.stringify({ownerToken,cartId:cart.id}),{mode:0o600});');
JS
before=$(sql 'SELECT count(*) FROM "order" WHERE deleted_at IS NULL AND is_draft_order=false')
check /tmp/seed.mjs
adb install "$RUNNER_TEMP/control.apk"
adb reverse tcp:19081 tcp:19081
python3 -u tools/qa/ag116/medusa.py &
pid=$!
trap 'kill "$pid" || true; adb reverse --remove tcp:19081 || true; adb uninstall com.eavlabs.agestyles.buyerlab || true; docker rm -fv cu-api cu-cache cu-pg >/dev/null 2>&1 || true' EXIT
sleep 1
isolated
python3 -u tools/qa/ag116/verify.py backend
[[ "$(sql 'SELECT count(*) FROM "order" WHERE deleted_at IS NULL AND is_draft_order=false')" == "$((before+2))" ]]
