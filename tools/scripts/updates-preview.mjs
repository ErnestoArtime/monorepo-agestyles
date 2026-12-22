import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { publish } from "../../apps/update-server/releases.mjs";

const app = process.argv[2];
const channel = process.env.AG95_CHANNEL;
if (!["buyer", "business"].includes(app) || !["preview", "pilot", "production"].includes(channel))
  throw Error("Seleccione preview, pilot o production para buyer o business");
const root = realpathSync(process.env.UPDATES_ROOT);
const keyPath = realpathSync(process.env.AG95_PRIVATE_KEY);
if (keyPath.startsWith(root + "/")) throw Error("La clave debe estar fuera del volumen de lectura");
const cwd = fileURLToPath(new URL("../../apps/" + app + "-app/", import.meta.url));
function run(tool, args, inherit = false) {
  return execFileSync(resolve(cwd, "node_modules/.bin", tool), args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", inherit ? "inherit" : "pipe", "inherit"],
    maxBuffer: 5_000_000,
  });
}
function runtimeVersion() {
  return JSON.parse(
    run("expo-updates", [
      "runtimeversion:resolve",
      "--platform",
      "android",
      "--workflow",
      "managed",
    ]),
  ).runtimeVersion;
}
const origin = process.env.AG95_UPDATES_ORIGIN;
const pilotAccess = channel === "pilot" ? process.env.AG95_PILOT_ACCESS : undefined;
const base = channel === "pilot" ? origin + "/pilot/" + pilotAccess : origin;
const config = JSON.parse(run("expo", ["config", "--json"]));
if (
  config.android.package !== "com.eavlabs.agestyles." + app + "lab" ||
  config.updates?.url !== base + "/" + app + "/manifest" ||
  config.runtimeVersion?.policy !== "fingerprint"
)
  throw Error("Aplicación o configuración incorrecta");
const cert = readFileSync(process.env["AG95_" + app.toUpperCase() + "_CERTIFICATE"]);
if (
  !cert.equals(readFileSync(join(root, app, "certificate.pem"))) ||
  !cert.equals(readFileSync(join(cwd, config.updates.codeSigningCertificate)))
)
  throw Error("Certificado incorrecto");
const runtime = runtimeVersion();
if (
  process.env.AG95_APK_RUNTIME !== runtime &&
  (channel !== "preview" || origin !== "https://updates.invalid")
)
  throw Error("Se requiere la huella exacta de la APK instalada");
const dir = mkdtempSync(join(tmpdir(), "ag95-export-"));
try {
  run(
    "expo",
    ["export", "--clear", "--platform", "android", "--output-dir", dir, "--max-workers", "1"],
    true,
  );
  if (channel !== "preview") {
    const metadata = JSON.parse(readFileSync(join(dir, "metadata.json"), "utf8"));
    const bytes = readFileSync(join(dir, metadata.fileMetadata.android.bundle));
    // Metro must resolve preferences.android.tsx, not the empty web fallback.
    if (!bytes.includes("Solo Wi-Fi") && !bytes.includes(Buffer.from("Solo Wi-Fi", "utf16le")))
      throw Error("Falta el selector de red Android en la actualización");
    const required = [
      process.env.EXPO_PUBLIC_MEDUSA_URL,
      process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY,
      base + "/" + app + "/config",
    ];
    if (
      required.some((value) => !value || !bytes.includes(value)) ||
      bytes.includes("config.invalid")
    ) {
      throw Error("El paquete no contiene la configuración de red del canal");
    }
  }
  if (runtimeVersion() !== runtime) throw Error("Cambió la huella durante la exportación");
  const id = publish({
    app,
    channel: "preview",
    root,
    runtime,
    dir,
    origin,
    pilotAccess,
    expoClient: JSON.parse(run("expo", ["config", "--type", "public", "--json"])),
    key: readFileSync(keyPath),
  });
  console.log(JSON.stringify({ app, runtime, id }));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
