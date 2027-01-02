#!/usr/bin/env bash
# AG-330: GitHub-hosted emulator only. Never run against a phone or production.
set -euo pipefail
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${GITHUB_ACTIONS:-}" == true &&
   "${GITHUB_REPOSITORY:-}" == ErnestoArtime/monorepo-agestyles &&
   "${GITHUB_REF:-}" == refs/heads/main ]]
: "${AG330_ROOT:?Set isolated disposable root}"
[[ "$AG330_ROOT" =~ ^/tmp/ag330\.[A-Za-z0-9]+$ && -d "$AG330_ROOT" ]]
export ANDROID_HOME="$AG330_ROOT/sdk" ANDROID_SDK_ROOT="$AG330_ROOT/sdk"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
serial=emulator-5554
uid=$(id -u ag330)
adb() { command adb -s "$serial" "$@"; }
# Use an external timeout command with adb directly, not the shell builtin.
avd() { timeout 18 "$ANDROID_HOME/platform-tools/adb" -s "$serial" shell "$@" | tr -d '\r'; }
ready() {
  [[ "$(avd getprop ro.kernel.qemu)" == 1 && "$(avd getprop sys.boot_completed)" == 1 ]] || return 1
  for svc in package phone connectivity wifi; do
    avd service check "$svc" | grep -Fxq "Service $svc: found" || return 1
  done
}
isolated() {
  ready || return 1
  sudo iptables --wait -C OUTPUT -m owner --uid-owner "$uid" ! -o lo -j REJECT || return 1
  sudo ip6tables --wait -C OUTPUT -m owner --uid-owner "$uid" ! -o lo -j REJECT || return 1
  [[ "$(avd settings get global airplane_mode_on)" == 1 ]] || return 1
  avd cmd wifi status | grep -Ei '^[[:space:]]*Wi-?Fi is disabled' >/dev/null || return 1
  local mobile routes4 routes6
  mobile=$(avd settings list global | grep -E '^mobile_data[0-9]*=') || return 1
  grep -Fxq 'mobile_data=0' <<< "$mobile" || return 1
  if grep -Evq '=0$' <<< "$mobile"; then return 1; fi
  routes4=$(avd ip -4 route show table all) || return 1
  routes6=$(avd ip -6 route show table all) || return 1
  awk '$1 == "default" && !($2 == "dev" && $3 == "dummy0" && $4 == "table" && $5 == "1002" && $6 == "proto" && $7 == "static") { exit 1 }' <<< "$routes4"$'\n'"$routes6"
}
if [[ "${BASH_SOURCE[0]}" != "$0" ]]; then return 0; fi
# All SDK installation occurs before runtime firewall setup.
[[ -c /dev/kvm && -x "$ANDROID_HOME/emulator/emulator" && -x "$ANDROID_HOME/platform-tools/adb" ]]
sudo setfacl -m "u:ag330:rw" /dev/kvm
sudo -u ag330 test -r /dev/kvm
sudo -u ag330 test -w /dev/kvm
sudo -u ag330 env HOME="$AG330_ROOT/home" "$ANDROID_HOME/emulator/emulator" -accel-check
sudo iptables --wait -C OUTPUT -m owner --uid-owner "$uid" ! -o lo -j REJECT 2>/dev/null || sudo iptables --wait -I OUTPUT 1 -m owner --uid-owner "$uid" ! -o lo -j REJECT
sudo ip6tables --wait -C OUTPUT -m owner --uid-owner "$uid" ! -o lo -j REJECT 2>/dev/null || sudo ip6tables --wait -I OUTPUT 1 -m owner --uid-owner "$uid" ! -o lo -j REJECT
cd "$AG330_ROOT"
# Start ADB server under the restricted UID, including private loopback forwarding.
sudo -u ag330 env HOME="$AG330_ROOT/home" "$ANDROID_HOME/platform-tools/adb" start-server
# The emulator and its QEMU children run as an isolated unprivileged UID.
sudo -u ag330 env HOME="$AG330_ROOT/home" ANDROID_HOME="$ANDROID_HOME" ANDROID_SDK_ROOT="$ANDROID_HOME" \
  nohup "$ANDROID_HOME/emulator/emulator" -avd ag330 -port 5554 -accel on -gpu swiftshader \
  -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics > "$AG330_ROOT/emulator.log" 2>&1 < /dev/null &
timeout 300 "$ANDROID_HOME/platform-tools/adb" -s "$serial" wait-for-device
deadline=$((SECONDS+330))
while (( SECONDS < deadline )); do
  if ! ready; then sleep 3; continue; fi
  avd wm size 1080x2340 || continue
  avd wm density 420 || continue
  avd input keyevent 82 || continue
  avd svc wifi disable || continue
  avd svc data disable || continue
  avd settings put global mobile_data 0 || continue
  for key in $(avd settings list global | sed -n 's/^\(mobile_data[0-9][0-9]*\)=.*/\1/p'); do
    avd settings put global "$key" 0
  done
  avd cmd connectivity airplane-mode enable || continue
  sleep 4
  if isolated && sleep 2 && isolated; then
    echo "PASS: AVD x86_64 KVM, services ready, UID firewall v4/v6 and no outside route."
    exit 0
  fi
  sleep 3
done
echo "FAIL: Android preflight did not reach verified isolation; no APK installed" >&2
exit 1
