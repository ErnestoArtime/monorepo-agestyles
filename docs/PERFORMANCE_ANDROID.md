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

### Preflight corrected and next bounded step

Exact `dacbfc19c9f6294521d6f7cde93e090a5a0b62f7`, [run 53267858302](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267858302): complete success; KVM usable, SDK/UID startup, Android 36 services, dedicated UID IPv4/IPv6 denial, airplane/Wi-Fi/data/routes and loopback ADB reverse sentinel verified. Artifact 18453566338 is the no-app control, not a product result. The normal monorepo checks at this head failed inherited AG326 lint; do not label this source CI green.

The next runner builds **one current Buyer APK only**, after preflight and after coordination with the web pilot. The native configuration and lockfile at baseline `4737eb9c6061fededfa200db65be4f7684453556` are byte-identical to the preflight fix snapshot; actual A/B measurements still await a second matched build. This step creates a disposable x86_64 binary on the same guarded runner, does not save it as artifact, and uses a private fake HTTP fixture (48 cards, two pages, 12 generated 400px PNGs and original AG116 cart). Product/checkout interaction results only establish synthetic behavior. A separate fake checkout process reuses the exact AG116 fixture on fresh app data, records sequence outcome; no real order, payment, data or endpoint. No Negocio binary or authenticated screen result yet. 

Local before activation: five pure metric parser tests and two fixture tests (real loopback pages/media and explicit write denial), Python AST, YAML and embedded Bash syntax validated. Pending actual build and native runner tests.

### First Buyer native result: partial evidence, not completed pilot

Exact `cd5dfad8db282acd856d4f4b03f50b1b094b9a31`: [normal CI 53268582774](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53268582774) green complete. The independent [native pilot 53268582683](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53268582683) failed only at the final measurement/checkout step after both isolation checks, 7 local/runner checks, private app compile and installation succeeded. Android API 36 x86_64 lab APK (package buyerlab 1.7.1/17, ephemeral cert and APK SHA in artifact). [Evidence artifact 18454471128](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53268582683/artifacts/18454471128), 1,978,275 bytes, SHA256 `92e668eebf45dcea025bcdedf18691579e9184977f9254ed40d468632bae9f4f`; only sanitized JSON/text and synthetic PNG, no APK, data dump or credentials. A private retained copy exists for the user.

| Native sample (current candidate only) | Android TotalTime ms | WaitTime ms | Catalog visible upper bound ms | PSS KiB |
| --- | ---: | ---: | ---: | ---: |
| First clean | 3296 | 3328 | 13331 | 161690 |
| Repeat cold 1 | 2460 | 2463 | 7149 | 187933 |
| Repeat cold 2 | 2052 | 2055 | 6836 | 188435 |
| Repeat cold 3 | 2684 | 2690 | 7307 | 161596 |
| Normal-motion cold before scroll | 2514 | 2515 | 7405 | 187555 |
| Repeat median (n=3, diagnostic) | 2460 | 2463 | 7149 | 187933 |

All five launches report COLD and real fixture catalog visible. First clean PSS 157.9 MiB, repeat median 183.5 MiB. The UI readiness upper bound includes slow uiautomator polling, not TTI. There is no before/after pair, no p95 for three repeats, no physical device claim. Native catalog PNGs show 48 synthetic products and image swipe indicators. Checkout PNGs show the Meridian 3+1 cart, subtotal 198 USD, two selected shipments of 7 USD each, total 212 USD, and the current payment option selected.

The measurement stopped during normal scroll with `ValueError` after the normal cold sample. Raw gfxinfo was not retained and the old stage grouped several operations; the exact predicate is not observed. A reproducible parser defect is confirmed against Android 16 source structure: [ThreadedRenderer.handleDumpGfxInfo](https://github.com/aosp-mirror/platform_frameworks_base/blob/android16-release/core/java/android/view/ThreadedRenderer.java) emits process-global profile info first, then [WindowManagerGlobal.dumpGfxInfo](https://github.com/aosp-mirror/platform_frameworks_base/blob/android16-release/core/java/android/view/WindowManagerGlobal.java) prints the profile section and iterates windows. [CanvasContext.dumpFrames](https://github.com/aosp-mirror/platform_frameworks_base/blob/android16-release/libs/hwui/renderthread/CanvasContext.cpp) emits each window's stats before its CSV; [JankTracker](https://github.com/aosp-mirror/platform_frameworks_base/blob/android16-release/libs/hwui/JankTracker.cpp) and [ProfileData](https://github.com/aosp-mirror/platform_frameworks_base/blob/android16-release/libs/hwui/ProfileData.cpp) repeat the same total/janky labels. The original parser raises missing-or-ambiguous-field on this source-shaped duplicate output. The revised parser scopes summary to process global before the profile marker, separates per-window CSV samples, rejects malformed/multiprocess output, records only sanitized section/table/field counts, and the runner writes verified scroll capture before parsing. No frame values were recovered from the prior artifact.

The old AG116 checkout oracle failed to find «pago manual». The current runtime screenshot and `getPaymentProviderInfo(pp_system_default)` show «Acordar el pago con la tienda» and the actual PaymentStep sets `accessibilityState.checked`. The screenshot confirms both shipments and total but no final order was attempted. A new AG330-only preparation helper derives a temporary exact AG116 copy with one inserted early-stop branch: requires selected radio, visible total 212,00 USD, and the fixture sequence address plus two shipments only; never invokes «Realizar pedido» or a payment session. Historical AG116 and runtime application logic untouched. The old test after the inserted branch is unreachable in this checkout mode. The workflow activation of this helper remains separate, after current web lab window.

Local diagnosis: 11/11 tests (7 metrics parser including source-shaped global/window duplication and malformed/multiprocess rejection; 2 fixture including real loopback HTTP; 2 checkout preparation with one exact insertion/drift rejection), current AG116 + provider actual source AST verified. No new Android runner, no business app, no native A/B yet.

### Targeted second Buyer pilot (activation)

After the web pilot released its runner window and the code-only diagnostic changes passed the key CI checks, activate one targeted repeat. The workflow checks the original AG116 source and current provider mapping before spending build resources. The new synthetic `ReadOnlyCheckout` backend allows only fixture cart creation, address and shipment selection; payment collection, payment sessions and completion are denied 405 at the server even if accidentally requested. Its real loopback test confirms 198+7+7=212 USD and unchanged sequence after all three denied attempts. The UI oracle also requires the selected radio and enabled final button without pressing it. Captures only synthetic data; receipt reports only counts, no payload. Frame dump is read immediately after the controlled gesture, before UIAutomator and screenshot; source-shaped parse and shape counts are recorded, scroll capture is preserved even if the numeric parse fails. 12/12 local tests; only one new build authorized. This is still candidate-only, not A/B and not Android order completion.
