#!/usr/bin/env bash
# AG-116: only on a fresh disposable emulator with synthetic data. No login,
# checkout, install, logcat dump, or change to the server's update policy.
# bash tools/scripts/verify-android-stability.sh emulator-5554 NEW_PRIVATE_DIR
set -euo pipefail
umask 077
[[ $# == 2 && $1 =~ ^emulator-[0-9]+$ ]] || exit 2
out=$2
serial=$1
device() { adb -s "$serial" "$@"; }
shell() { device shell "$@" | tr -d '\r'; }
[[ $(shell getprop ro.kernel.qemu) == 1 ]] || exit 2
mkdir -- "$out"
initial=$(shell settings get system font_scale)
[[ $initial == null || $initial =~ ^[0-9]+([.][0-9]+)?$ ]] || exit 2
restore() {
  if [[ $initial == null ]]; then
    shell settings delete system font_scale
  else
    shell settings put system font_scale "$initial"
  fi
}
trap restore EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
scale() {
  shell settings put system font_scale "$1"
  sleep 3
  [[ $(shell settings get system font_scale) == "$1" ]]
}
check() {
  [[ $(shell pidof "$pkg") == "$pid" && -n $pid ]] || return 1
  shell dumpsys window | grep -F 'mCurrentFocus=' | grep -F "$pkg/" >/dev/null
}
cold() {
  shell am force-stop "$pkg"
  shell am start -W -n "$pkg/.MainActivity" >/dev/null
  pid=$(shell pidof "$pkg")
  sleep 6
  check
}
capture() {
  check
  device exec-out screencap -p > "$out/$app-$1.png"
  [[ -s $out/$app-$1.png ]]
  check
  echo "$app $1: proceso $pid en primer plano"
}
for app in businesslab buyerlab; do
  pkg=com.eavlabs.agestyles.$app
  shell dumpsys package "$pkg" | grep -E '^ +version(Name|Code)=' > "$out/$app-version.txt"
  scale 1.0
  for attempt in 1 2 3; do
    cold
    capture "cold-100-$attempt"
  done
  scale 1.3
  capture warm-130
  scale 1.0
  capture warm-100
  scale 1.3
  cold
  capture cold-130
  shell am force-stop "$pkg"
done
echo 'Revisar manualmente las capturas: primer plano no acredita texto completo ni fluidez.'
