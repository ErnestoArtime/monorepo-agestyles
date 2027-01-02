#!/usr/bin/env bash
# AG343 private synthetic API. No service exposes a host port; the one relay is loopback.
set -euo pipefail
[[ "$RUNNER_ENVIRONMENT" == github-hosted && "$GITHUB_ACTIONS" == true &&
   "$GITHUB_REPOSITORY" == ErnestoArtime/monorepo-agestyles &&
   "$GITHUB_REF" == refs/heads/main && "$AGESTYLES_CI_DISPOSABLE" == true &&
   "$AG330_ROOT" =~ ^/tmp/ag330\.[A-Za-z0-9]+$ ]]
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]]
[[ -z "$(sudo pgrep -u ag330 || true)" ]]
umask 077
free_kb="$(df -Pk "$PWD" | awk 'END{print $4}')"
[[ "$free_kb" =~ ^[0-9]+$ ]] && (( free_kb >= 12582912 ))
for name in ag343-db ag343-redis ag343-api; do
  if docker container inspect "$name" >/dev/null 2>&1; then echo "Existing lab container; stop"; exit 1; fi
done
if docker network inspect ag343-private >/dev/null 2>&1; then exit 1; fi
for port in 19081 19183 19184 19188 18084; do
  if ss -ltn | awk '{print $4}' | grep -E ":$port$"; then exit 1; fi
done
touch "$AG330_ROOT/api-owned"
dbpass="$(openssl rand -hex 20)"
jwt="$(openssl rand -hex 32)"
cookie="$(openssl rand -hex 32)"
password="$(openssl rand -hex 20)"
for value in "$dbpass" "$jwt" "$cookie" "$password"; do echo "::add-mask::$value"; done
export DATABASE_URL="postgres://agestyles_lab:$dbpass@127.0.0.1:15472/agestyles_mercur_lab"
export REDIS_URL=redis://127.0.0.1:16392 JWT_SECRET="$jwt" COOKIE_SECRET="$cookie"
export AGESTYLES_LAB_SEEDED_PASSWORD="$password"
cat > "$AG330_ROOT/build.env" <<ENV
DATABASE_URL=$DATABASE_URL
REDIS_URL=$REDIS_URL
JWT_SECRET=$JWT_SECRET
COOKIE_SECRET=$COOKIE_SECRET
ENV
# Public build/download only while the emulator is stopped.
python3 tools/performance/android-business/registry_images.py \
  --output "$AG330_ROOT/evidence/registry-images.json"
# Only exact verified refs produced by the guard can enter Docker invocations.
PG_IMAGE="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["postgres"]["ref"])' "$AG330_ROOT/evidence/registry-images.json")"
REDIS_IMAGE="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["redis"]["ref"])' "$AG330_ROOT/evidence/registry-images.json")"
NODE_IMAGE="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["node"]["ref"])' "$AG330_ROOT/evidence/registry-images.json")"
python3 - "$NODE_IMAGE" "$AG330_ROOT/Dockerfile.public.ag343" <<'PY'
from pathlib import Path
import sys
original = Path("apps/commerce-api/Dockerfile.public").read_text()
old = "FROM public.ecr.aws/docker/library/node@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8"
assert original.count(old)==1
assert sys.argv[1] in (
    old[5:],
    "docker.io/library/node@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8",
)
Path(sys.argv[2]).write_text(original.replace(old,"FROM "+sys.argv[1],1))
PY
docker buildx build --load --secret "id=lab_env,src=$AG330_ROOT/build.env" \
  -t agestyles/commerce-api:ag343 -f "$AG330_ROOT/Dockerfile.public.ag343" .
rm "$AG330_ROOT/build.env"
docker network create --internal ag343-private >/dev/null
[[ "$(docker network inspect -f '{{.Internal}}/{{.EnableIPv6}}' ag343-private)" == true/false ]]
POSTGRES_USER=agestyles_lab POSTGRES_PASSWORD="$dbpass" POSTGRES_DB=agestyles_mercur_lab \
  docker run -d --pull never --name ag343-db --network ag343-private \
    --env POSTGRES_USER --env POSTGRES_PASSWORD --env POSTGRES_DB "$PG_IMAGE" \
    postgres -p 15472 >/dev/null
# Share the private network namespace to preserve the checked-in loopback database guard.
docker run -d --pull never --name ag343-redis --network container:ag343-db \
  "$REDIS_IMAGE" redis-server --port 16392 >/dev/null
for i in {1..60}; do
  if docker exec ag343-db pg_isready -h 127.0.0.1 -p 15472 -U agestyles_lab >/dev/null &&
     docker exec ag343-redis redis-cli -p 16392 ping | grep -Fxq PONG; then break; fi
  sleep 1
done
docker exec ag343-db pg_isready -h 127.0.0.1 -p 15472 -U agestyles_lab >/dev/null
docker exec ag343-redis redis-cli -p 16392 ping | grep -Fxq PONG
# Fail closed if the isolated network acquired an IPv4 default route.
docker exec ag343-db cat /proc/net/route | awk 'NR>1 && $2=="00000000"{exit 1}'
# No published ports; database is private in the shared namespace.
[[ -z "$(docker port ag343-db)" ]]
run_api() {
  docker run --rm --pull never --network container:ag343-db \
    --env DATABASE_URL --env REDIS_URL --env JWT_SECRET --env COOKIE_SECRET \
    --env AGESTYLES_CI_DISPOSABLE --env AGESTYLES_LAB_SEEDED_PASSWORD \
    agestyles/commerce-api:ag343 "$@"
}
# The DB/ACL writes below are fixture setup only; no real purchases, orders or external APIs.
run_api pnpm migrate > "$AG330_ROOT/migrate.log" 2>&1
run_api pnpm seed > "$AG330_ROOT/seed.log" 2>&1
python3 tools/performance/web-fixture.py --seed apps/commerce-api/src/scripts/seed.ts \
  --output "$AG330_ROOT/media-fixture" --synthetic
fixture_sha="$(sha256sum "$AG330_ROOT/media-fixture/manifest.json" | cut -d' ' -f1)"
[[ "$fixture_sha" = "01b66e99b11ed49e26a9f5f66fe9d49cdb134955bff1710768a05dd227134eed" ]]
docker exec -i ag343-db psql "$DATABASE_URL" --no-psqlrc -v ON_ERROR_STOP=1 \
  < "$AG330_ROOT/media-fixture/lab-only.sql" > "$AG330_ROOT/media-seed.log" 2>&1
key="$(docker exec ag343-db psql "$DATABASE_URL" --no-psqlrc --tuples-only --no-align \
  -c "SELECT token FROM api_key WHERE type = 'publishable' AND revoked_at IS NULL ORDER BY created_at LIMIT 1")"
[[ "$key" =~ ^pk_[a-zA-Z0-9]+$ ]]
echo "::add-mask::$key"
export EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY="$key" EXPO_PUBLIC_MEDUSA_URL=http://127.0.0.1:19081
# The application normally binds namespace loopback. The host relay must instead
# reach the one verified private interface; never wildcard or publish a port.
node -e 'if(require("./apps/commerce-api/package.json").scripts.start !== "medusa start --host 127.0.0.1 --port 19081") process.exit(1)'
ip="$(python3 tools/performance/android-business/network_health.py --print-ip)"
docker run -d --pull never --name ag343-api --network container:ag343-db \
  --env DATABASE_URL --env REDIS_URL --env JWT_SECRET --env COOKIE_SECRET \
  --env ELTOQUE_WEB_SYNC=false --env AGESTYLES_EXPO_API_URL=http://127.0.0.1:19290/--/api/v2 \
  --env AGESTYLES_NOTIFICATIONS_QUIET_HOURS=off --env AGESTYLES_STOCK_ALERTS=off \
  agestyles/commerce-api:ag343 pnpm exec medusa start --host "$ip" --port 19081 >/dev/null
python3 tools/performance/android-business/network_health.py --phase container \
  --output "$AG330_ROOT/evidence/api-health-private.json"
python3 -u tools/performance/android-business/relay.py "$ip" > "$AG330_ROOT/relay.log" 2>&1 &
echo "$!" > "$AG330_ROOT/relay.pid"
python3 tools/performance/android-business/network_health.py --phase both \
  --output "$AG330_ROOT/evidence/api-health-relay.json"
node tools/scripts/verify-multistore-memberships.mjs > "$AG330_ROOT/multistore.log" 2>&1
run_api pnpm exec medusa exec ./src/scripts/approve-lab-sellers.ts > "$AG330_ROOT/approve.log" 2>&1
run_api pnpm exec medusa exec ./src/scripts/seed-lab-multistore-offers.ts > "$AG330_ROOT/offers.log" 2>&1
export AG343_ROLE_ID="$(run_api node --input-type=module -e 'import { SellerRole } from "@mercurjs/types"; process.stdout.write(SellerRole.INVENTORY_MANAGEMENT)')"
[[ "$AG343_ROLE_ID" =~ ^role_seller_[a-z_]+$ ]]
python3 -m http.server 18084 --bind 127.0.0.1 \
  --directory "$AG330_ROOT/media-fixture/media" > "$AG330_ROOT/media.log" 2>&1 &
echo "$!" > "$AG330_ROOT/media.pid"
GATEWAY_PREFIX=/negocio GATEWAY_PORT=19183 UPSTREAM_PORT=19081 ALLOWED_ORIGINS=http://127.0.0.1:19184 \
  node tools/scripts/seller-lab-gateway.mjs > "$AG330_ROOT/seller.log" 2>&1 &
echo "$!" > "$AG330_ROOT/seller.pid"
GATEWAY_PREFIX=/admin-app GATEWAY_PORT=19188 UPSTREAM_PORT=19081 ALLOWED_ORIGINS=http://127.0.0.1:19184 \
  node tools/scripts/admin-gateway.mjs > "$AG330_ROOT/admin.log" 2>&1 &
echo "$!" > "$AG330_ROOT/admin.pid"
python3 -u tools/performance/android-business/read_only_gateway.py > "$AG330_ROOT/gate.log" 2>&1 &
echo "$!" > "$AG330_ROOT/gate.pid"
for i in {1..20}; do
  if curl -fsS http://127.0.0.1:19183/healthz >/dev/null &&
     curl -fsS http://127.0.0.1:19188/healthz >/dev/null &&
     curl -fsS http://127.0.0.1:19184/health >/dev/null; then break; fi
  sleep 1
done
curl -fsS http://127.0.0.1:19184/health >/dev/null
python3 tools/performance/android-business/role_fixture.py prepare
# Runtime policy real loopback denial test before installing an app.
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -X POST -d '{}' http://127.0.0.1:19184/negocio/vendor/products)" == 405 ]]
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -X POST -d '{}' http://127.0.0.1:19184/negocio/vendor/agestyles/inventory-movements)" == 405 ]]
curl -fsS http://127.0.0.1:19184/__proof > "$AG330_ROOT/evidence/gate-before.json"
cp "$AG330_ROOT/media-fixture/manifest.json" "$AG330_ROOT/evidence/fixture-manifest.json"
# Keep DB + Redis idle but free API process RAM for Gradle; no network or state reset.
docker stop ag343-api >/dev/null
{
  printf 'AGESTYLES_LAB_SEEDED_PASSWORD=%s\n' "$password"
  printf 'EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY=%s\n' "$key"
} >> "$GITHUB_ENV"
echo "PASS: synthetic API schema/fixture, own scope, restricted-role proof, 405 write guard."
