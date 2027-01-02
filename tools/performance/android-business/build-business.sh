#!/usr/bin/env bash
# AG-343: exact source Negocio APK for a disposable x86_64 emulator only.
set -euo pipefail
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${GITHUB_ACTIONS:-}" == true &&
   "${GITHUB_REPOSITORY:-}" == ErnestoArtime/monorepo-agestyles &&
   "${GITHUB_REF:-}" == refs/heads/main ]]
: "${AG330_ROOT:?}"
[[ "$AG330_ROOT" =~ ^/tmp/ag330\.[A-Za-z0-9]+$ ]]
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]]
# Never source environment files or accept release/push keys.
if compgen -v | grep -E '^AG95_|^AGESTYLES_.*(EAS_PROJECT_ID|GOOGLE_SERVICES_FILE)$' >/dev/null; then
  echo "Unexpected release or push environment" >&2
  exit 1
fi
export EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 CI=1 NODE_ENV=production
export EXPO_PUBLIC_MEDUSA_URL=http://127.0.0.1:19184/negocio
export EXPO_PUBLIC_BUYER_MEDUSA_URL=http://127.0.0.1:19184/buyer
export EXPO_PUBLIC_ADMIN_MEDUSA_URL=http://127.0.0.1:19184/admin-app
export EXPO_PUBLIC_STORE_WEB_URL=http://127.0.0.1:19184
export EXPO_PUBLIC_BUSINESS_WEB_URL=http://127.0.0.1:19184
export EXPO_PUBLIC_BUYER_CHAT_ENABLED=false
[[ "${EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY:-}" =~ ^pk_[a-zA-Z0-9]+$ ]]
unset EXPO_PUBLIC_MOBILE_CONFIG_URL EXPO_PUBLIC_ANDROID_APK_URL
export ANDROID_HOME="$AG330_ROOT/sdk" ANDROID_SDK_ROOT="$AG330_ROOT/sdk"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
# Public build SDK/dependencies, never test network. The emulator is stopped while building.
uid=$(id -u ag330)
sudo iptables --wait -C OUTPUT -m owner --uid-owner "$uid" ! -o lo -j REJECT
sudo ip6tables --wait -C OUTPUT -m owner --uid-owner "$uid" ! -o lo -j REJECT
[[ -z "$(sudo pgrep -u ag330 || true)" ]] || { echo "Emulator UID still running before build"; exit 1; }
disk_guard() {
  local free
  free=$(df -Pk "$PWD" | awk 'END{print $4}')
  [[ "$free" =~ ^[0-9]+$ ]] && ((free >= 4194304))
}
disk_guard
sdkmanager --install 'build-tools;36.0.0' 'platforms;android-36' 'build-tools;35.0.0' 'ndk;27.1.12297006' 'cmake;3.22.1'
disk_guard
pnpm install --frozen-lockfile --prod=false --filter @agestyles/business-app... --filter monorepo-agestyles
disk_guard
cd apps/business-app
test ! -e android
version=$(node -p 'require("./app.json").expo.version')
code=$(node -p 'require("./app.json").expo.android.versionCode')
[[ "$(node -p 'require("./app.json").expo.android.package')" == com.eavlabs.agestyles.businesslab ]]
node --require ../../tools/scripts/qa-expo54-tar8.cjs ./node_modules/expo/bin/cli prebuild --platform android --no-install
cd android
# This generated manifest is never committed or used for a shipping build.
python3 - <<'PY'
from pathlib import Path
manifest = Path("app/src/main/AndroidManifest.xml")
source = manifest.read_text()
assert source.count("<application ") == 1 and "android:networkSecurityConfig" not in source
assert "updates.eav-labs.com" not in source
manifest.write_text(source.replace("<application ", '<application android:networkSecurityConfig="@xml/ag330_loopback" '))
config = Path("app/src/main/res/xml/ag330_loopback.xml")
config.parent.mkdir(parents=True, exist_ok=True)
config.write_text('<network-security-config><base-config cleartextTrafficPermitted="false"/><domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">127.0.0.1</domain></domain-config></network-security-config>')
PY
umask 077
keytool -genkeypair -keystore app/fixture.keystore -storepass android -keypass android -alias androiddebugkey \
  -keyalg RSA -keysize 2048 -validity 2 -dname "CN=Disposable AG343 Negocio Laboratory"
mv app/fixture.keystore app/debug.keystore
# Cap workers/heap and stop gracefully if the ephemeral runner runs out of space.
setsid bash gradlew :app:assembleRelease --no-daemon -PreactNativeArchitectures=x86_64 \
  --max-workers=2 -Dorg.gradle.jvmargs="-Xmx3072m -XX:MaxMetaspaceSize=768m" &
gradle_pid=$!
trap 'kill -TERM -- "-$gradle_pid" 2>/dev/null || true' INT TERM
while kill -0 "$gradle_pid" 2>/dev/null; do
  if ! disk_guard; then
    kill -TERM -- "-$gradle_pid" 2>/dev/null || true
    wait "$gradle_pid" || true
    echo "Lab build stopped: under 4 GiB free disk" >&2
    exit 1
  fi
  sleep 2
done
wait "$gradle_pid"
BT="$ANDROID_HOME/build-tools/36.0.0"
apk=app/build/outputs/apk/release/app-release.apk
test -s "$apk"
expected=$(keytool -exportcert -alias androiddebugkey -keystore app/debug.keystore -storepass android | sha256sum | cut -d' ' -f1)
[[ "$expected" =~ ^[a-f0-9]{64}$ ]]
[[ "$expected" != a58cfbf45b1ab1eac67ebef02c3cfba31830870681f8bf0f81f81c04cd119cba ]]
"$BT/apksigner" verify --print-certs "$apk" | grep -Fi "certificate SHA-256 digest: $expected"
"$BT/aapt" dump badging "$apk" > "$AG330_ROOT/business-badging.txt"
grep -F "package: name='com.eavlabs.agestyles.businesslab' versionCode='$code' versionName='$version'" "$AG330_ROOT/business-badging.txt"
grep -E "^native-code: 'x86_64'[[:space:]]*$" "$AG330_ROOT/business-badging.txt"
"$BT/aapt" dump xmltree "$apk" AndroidManifest.xml > "$AG330_ROOT/business-manifest.txt"
if grep -F 'updates.eav-labs.com' "$AG330_ROOT/business-manifest.txt"; then exit 1; fi
python3 - "$apk" "$expected" "$version" "$code" <<'PY'
import hashlib,json,os,sys,zipfile
from pathlib import Path
apk,cert,version,code=sys.argv[1:]
with zipfile.ZipFile(apk) as z:
    bundle=z.read("assets/index.android.bundle")
    assert b"http://127.0.0.1:19184/negocio" in bundle
    assert b"http://127.0.0.1:19184/admin-app" in bundle
    assert b"http://127.0.0.1:19184/buyer" in bundle
    assert os.environ["EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY"].encode() in bundle
    assert not any(n.endswith((".keystore",".jks",".p12")) for n in z.namelist())
root=Path(os.environ["AG330_ROOT"])
data={"source_sha":os.environ["GITHUB_SHA"],"package":"com.eavlabs.agestyles.businesslab",
      "version":version,"version_code":int(code),"abi":"x86_64","ephemeral_cert_sha256":cert,
      "apk_sha256":hashlib.sha256(Path(apk).read_bytes()).hexdigest()}
(root/"evidence"/"business-build.json").write_text(json.dumps(data,indent=2))
PY
cp "$apk" "$AG330_ROOT/business-lab.apk"
echo "PASS: privately built exact commit, disposable certificate and x86_64; no APK publication"
