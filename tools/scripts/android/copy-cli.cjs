// Stand-in for `expo export:embed` inside Gradle: copies a bundle prebuilt with Node alone,
// because Metro and the Gradle JVM together exceed the VPS memory (APK 1.1.0, 18 nov 2026).
const fs = require("fs");
const path = require("path");
const src = __dirname;
const args = process.argv.slice(2);
const arg = (name) => args[args.indexOf(name) + 1];
const bundleOut = arg("--bundle-output");
const assetsDest = arg("--assets-dest");
fs.mkdirSync(path.dirname(bundleOut), { recursive: true });
fs.copyFileSync(path.join(src, "index.android.bundle"), bundleOut);
if (assetsDest) fs.cpSync(path.join(src, "assets"), assetsDest, { recursive: true });
if (args.includes("--sourcemap-output")) fs.copyFileSync(path.join(src, "index.android.bundle.map"), arg("--sourcemap-output"));
console.log("copied prebuilt bundle to", bundleOut);
