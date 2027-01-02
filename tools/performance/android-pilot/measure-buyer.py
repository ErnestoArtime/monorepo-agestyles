"""AG330 native measurement: isolated disposable AVD and synthetic fixture only."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import unicodedata
from urllib.request import urlopen
import xml.etree.ElementTree as ET
from metrics import startup, total_pss_kib, frames, frame_shape

ROOT = Path(os.environ["AG330_ROOT"])
PKG = "com.eavlabs.agestyles.buyerlab"
SERIAL = "emulator-5554"
ADB = ROOT / "sdk" / "platform-tools" / "adb"
RESULT = ROOT / "evidence" / "buyer"
assert os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
assert os.environ.get("GITHUB_REPOSITORY") == "ErnestoArtime/monorepo-agestyles"
assert re.fullmatch(r"/tmp/ag330\.[A-Za-z0-9]+", str(ROOT))
RESULT.mkdir(exist_ok=False)
report = {"scope": "synthetic-buyer-only", "git_sha": os.environ["GITHUB_SHA"], "samples": [], "stages": []}

def run(*args, raw=False, check=True, timeout=30):
    p = subprocess.run([str(ADB), "-s", SERIAL, *map(str, args)], check=check,
                       capture_output=True, timeout=timeout)
    return p.stdout if raw else p.stdout.decode().strip()

def sh(*args, **kwargs):
    return run("shell", *args, **kwargs)

def guard():
    assert sh("getprop", "ro.kernel.qemu") == "1"
    assert sh("settings", "get", "global", "airplane_mode_on") == "1"
    subprocess.run(["bash", "-c", "source tools/performance/android-pilot/preflight.sh && isolated"],
                   check=True, timeout=45)
    assert sh("pm", "path", PKG).startswith("package:")

def save():
    (RESULT / "report.json").write_text(json.dumps(report, indent=2))

def stage(name, f):
    try:
        value = f()
    except Exception as e:
        report["stages"].append({"name": name, "status": "failed", "kind": type(e).__name__})
        save()
        raise
    report["stages"].append({"name": name, "status": "pass"})
    save()
    return value

def labels():
    sh("uiautomator", "dump", "/data/local/tmp/ag330.xml")
    data = run("exec-out", "cat", "/data/local/tmp/ag330.xml", raw=True)
    return [
        n for n in ET.fromstring(data).iter("node")
        if n.get("package") == PKG
        and len(re.findall(r"\d+", n.get("bounds", ""))) == 4
    ]

def text(n):
    return "".join(c for c in unicodedata.normalize("NFKD", n.get("text", "") + " " + n.get("content-desc", ""))
                   if not unicodedata.combining(c)).casefold()

def visible_products(nodes):
    # A card may put a title in an accessibility description rather than a text node.
    return {m.group() for n in nodes for m in re.finditer(r"\bmeridian\b|\bproducto qa \d{3}\b", text(n))}

def wait_catalog(max_wait=45):
    end = time.monotonic() + max_wait
    while time.monotonic() < end:
        ns = labels()
        if visible_products(ns):
            return ns
        time.sleep(0.25)
    raise AssertionError("fixture catalog title absent")

def foreground():
    pid = sh("pidof", PKG, check=False)
    assert pid.isdecimal()
    assert any("mCurrentFocus=" in l and PKG + "/" in l
               for l in sh("dumpsys", "window").splitlines())

def screenshot(name):
    foreground()
    png = run("exec-out", "screencap", "-p", raw=True)
    assert png.startswith(b"\x89PNG") and len(png) > 10000
    (RESULT / (name + ".png")).write_bytes(png)

def traffic():
    with urlopen("http://127.0.0.1:19081/__ag330", timeout=3) as r:
        v = json.load(r)
    assert v["fixture_products"] == 48
    assert v["catalog"]["rejected_writes"] == 0
    return v

def cold(label):
    guard()
    sh("am", "force-stop", PKG)
    assert not sh("pidof", PKG, check=False)
    t = time.monotonic()
    stats = startup(sh("am", "start", "-W", "-n", PKG + "/.MainActivity"))
    if stats["launch_state"] not in (None, "COLD"):
        raise AssertionError("not a cold launch")
    wait_catalog()
    readiness = round((time.monotonic() - t) * 1000)
    foreground()
    time.sleep(2)
    stats.update({"label": label, "ui_visible_upper_bound_ms": readiness,
                  "pss_kib": total_pss_kib(sh("dumpsys", "meminfo", PKG))})
    report["samples"].append(stats)
    save()

def motion(profile, scale):
    for key in ("window_animation_scale", "transition_animation_scale", "animator_duration_scale"):
        sh("settings", "put", "global", key, scale)
        assert float(sh("settings", "get", "global", key)) == float(scale)
    stage(profile + "-cold", lambda: cold(profile))
    stage(profile + "-catalog-capture", lambda: screenshot(profile + "-catalog"))
    before = stage(profile + "-visible-before", lambda: visible_products(labels()))
    before_net = stage(profile + "-fixture-before", traffic)
    report[profile] = {"fixture_before": before_net, "animation_scale": float(scale)}
    save()

    def scroll():
        sh("dumpsys", "gfxinfo", PKG, "reset")
        for _ in range(12):
            sh("input", "swipe", 520, 1820, 520, 680, 430)
            time.sleep(0.17)
        time.sleep(1)
        # Read immediately after the gesture, before UIAutomator/capture adds overhead.
        dump = sh("dumpsys", "gfxinfo", PKG, "framestats")
        report[profile]["frame_shape"] = frame_shape(dump)
        save()
        after = visible_products(labels())
        assert after and after != before, "catalog scroll did not expose different cards"
        foreground()
        report[profile]["visible_product_changed"] = True
        save()
        return dump

    dump = stage(profile + "-scroll-visible", scroll)
    # Capture after proving real scrolling, even if metric parsing later rejects a dump.
    stage(profile + "-scroll-capture", lambda: screenshot(profile + "-scrolled"))
    after_net = stage(profile + "-fixture-after", traffic)
    assert after_net["media"]["requests"] > 0, "fixture images not fetched"
    report[profile]["fixture_after"] = after_net
    save()

    def read_frames():
        rendered = frames(dump)
        assert rendered["total_rendered"] > 0 and rendered["profile_count"] > 0
        report[profile]["frame_stats"] = rendered
        save()

    stage(profile + "-frame-parse", read_frames)

def main():
    guard()
    report["android_api"] = int(sh("getprop", "ro.build.version.sdk"))
    report["abi"] = sh("getprop", "ro.product.cpu.abilist")
    assert report["android_api"] == 36 and "x86_64" in report["abi"]
    original = {k: sh("settings", "get", "global", k) for k in (
        "window_animation_scale", "transition_animation_scale", "animator_duration_scale")}
    orig_font = sh("settings", "get", "system", "font_scale")
    try:
        sh("cmd", "uimode", "night", "no")
        sh("settings", "put", "system", "font_scale", "1.0")
        for key in original:
            sh("settings", "put", "global", key, "1.0")
        assert sh("pm", "clear", PKG) == "Success"
        stage("first-clean-start", lambda: cold("clean"))
        screenshot("first-clean")
        for i in range(3):
            stage("repeat-cold-" + str(i), lambda: cold("repeat"))
        stage("scroll-normal", lambda: motion("normal", "1.0"))
        stage("scroll-reduced", lambda: motion("reduced", "0.0"))
        sh("cmd", "uimode", "night", "yes")
        sh("settings", "put", "system", "font_scale", "1.3")
        stage("dark-scaled-cold", lambda: cold("dark-font-1.3"))
        screenshot("dark-font-1.3")
        assert traffic()["catalog"]["catalog"] >= 1
        guard()
    finally:
        for key, value in original.items():
            if value == "null":
                sh("settings", "delete", "global", key, check=False)
            else:
                sh("settings", "put", "global", key, value, check=False)
        if orig_font == "null":
            sh("settings", "delete", "system", "font_scale", check=False)
        else:
            sh("settings", "put", "system", "font_scale", orig_font, check=False)
        sh("cmd", "uimode", "night", "no", check=False)
        sh("rm", "-f", "/data/local/tmp/ag330.xml", check=False)
        sh("am", "force-stop", PKG, check=False)
        save()

if __name__ == "__main__":
    try:
        main()
    except Exception as cause:
        # Only error type, never raw Android/UI logs or credentials.
        report["status"] = "failed"
        report["error_kind"] = type(cause).__name__
        save()
        print("Android measurement failed:", report["error_kind"])
        raise SystemExit(1)
    else:
        report["status"] = "passed"
        save()
        print("Android measurement passed; no production data")
