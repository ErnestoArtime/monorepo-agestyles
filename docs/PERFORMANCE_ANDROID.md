# AG-330 · Android performance pilot (isolated)

## Goal and safety

Measure native startup, PSS (KiB), frame timing and interaction on the same x86_64 API 36 emulator with a deterministic synthetic fixture. The Android ARM64 device acceptance still requires a physical phone; emulator results cannot establish ARM64 performance. No APK or OTA is published. No production URL, credential, database, payment provider, or photo is used. Only the disposable GitHub-hosted runner is permitted.

Existing monorepo workflows AG-116 and AG-117 already implement isolated Android 16, x86_64 ephemeral builds and a synthetic checkout. Their runtime proof is separate from this pilot. Do not reuse the older published x86_64 APKs (they don't correspond to this reform), or the old parallel public tester workflow (it retrieves production catalog photos and does not deny all egress).

## Gate 0 — before building APKs

The first workflow intentionally does **not** build or install the apps. It fixes Ubuntu 24.04 and checks /dev/kvm, installs the AG-116 command-line distribution with its recorded checksum, creates a fresh Android 36 AVD and restricts the runtime emulator and ADB server to a dedicated unprivileged UID denied non-loopback IPv4 and IPv6. It requires qemu, boot and Android services; then two observations with airplane mode enabled, Wi-Fi/data disabled, and no external default route. The only allowed Android route for AG-116 compatibility is Android's exact dummy sink. Test the private adb reverse with a loopback-only synthetic HTTP sentinel. No credentials exist. Stop if either firewall, network state or sentinel fails.

The artifact contains only a no-app screenshot and sanitized metadata (Git SHA, ABI, OS API, gate status); it is not a product screenshot or benchmark.

## Gates 1 and 2 — after the preflight is proven

- Coordinate one app/build at a time with the web pilot. Use clean checked-out source at an exact SHA, Expo local config without env files, fixture-only endpoints for all buyer/seller/admin/maintenance/media/update services; inspect generated manifest and bundle for lab endpoints and disabled production OTA/push. Generate a disposable signing key with no release key, assert package name and x86_64 ABI via aapt and apksigner, record digest. Do not persist APKs in Git/Descargas or publish an Actions artifact containing APKs. Only reports and synthetic captures.
- Use identical pinned source versions, fixture, AVD, startup/profile settings and sample count for A/B; record base and candidate SHA, native build identity and supplied fixture identity. If baseline cannot be rebuilt, label it unmeasured rather than compare to an old published binary. Neither initial AVD boot nor build time measures app startup.
- Startup: reset app state for first start; capture Android am start -W TotalTime/WaitTime, confirm package foreground and UI-ready fixture title separately (uiautomator polling gives an upper bound). For repeated cold starts force-stop, verify PID absent, and distinguish first clean start from warmed application data.
- Memory: read `dumpsys meminfo <pkg>` total PSS after the same named idle stage. PSS is not peak heap, and JavaScript/Android allocations should not be conflated.
- Motion: reset gfxinfo before a fixed sequence of taps/swipes, capture native frame data and Android janky frame count (not FPS claim). Record scale/refresh rate and profile normal vs reduced animation. Preserve font 1.0/1.3, light and dark, Android Back and scroll semantics. Verify actual labels/actions, not merely package foreground.
- Buyer: reuse AG-116 fixture's Meridian A2/B2 products and checkout sequence; never use real payment. Capture synthetic catalog/cart/delivery/payment confirmation only when all stages pass; keep fake checkout sequence and counts. Negocio: require actual synthetic login, own store and products/inventory only once explicit fixture supports them; until then no authenticated-screen claims.
- Report separately: pass/failed/not tested per scenario, exact runner and artifacts, raw sanitized numeric samples; p50/p95 only from adequate repeated samples, screenshot comparisons same screen/state/device. A preflight success is not an app performance gain.

## Local assessment

Dot cloud: x86_64, Java available, no /dev/kvm, no installed Android SDK, emulator or adb. User Windows offline at initial assessment. GitHub Actions KVM is the suitable execution path. No test has yet run under this pilot. Bash syntax and YAML syntax checked locally before preflight integration.

### Initial preflight result

Exact commit `50016fa3f72553cd524141f19b26e74668fe4e3c`, [run 53267650913](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267650913): SDK download/archive checksum and fresh AVD creation succeeded. The runtime gate rejected a dedicated-UID exec before emulator startup: permission denied for the SDK emulator binary (exit 126). No app was installed, no screenshot or measurement artifact exists. The follow-up grants read/execute access only to the newly downloaded public SDK, checks exact executability from the restricted UID before startup, and keeps HOME private. No change to the runtime firewall or network gate. Retest the lightweight preflight only.
