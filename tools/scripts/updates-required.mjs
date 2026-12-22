import { readFileSync } from "node:fs";
import { join } from "node:path";
import { atomic, loadRelease } from "../../apps/update-server/releases.mjs";
import { validRequirements } from "../../packages/app-updates/src/requirements.ts";

const [app, mode, ...args] = process.argv.slice(2);
const root = process.env.UPDATES_ROOT;
if (!root || !["buyer", "business"].includes(app))
  throw Error("Falta UPDATES_ROOT o aplicación válida");
const file = join(root, app, "config.json");
const raw = readFileSync(file, "utf8");
const policy = JSON.parse(raw);
const apply = args.at(-1) === "--apply";
if (apply) args.pop();
if (!Number.isSafeInteger(policy.revision + 1) || policy.revision < 1)
  throw Error("Revisión inválida");
const required = { ...policy.required };
if (mode === "ota" && args.length === 2) {
  const [runtime, id] = args;
  const release = loadRelease(root, app, runtime, process.env.AG95_CHANNEL ?? "pilot", true);
  if (!release || release.manifest.id !== id)
    throw Error("La actualización solicitada no es la publicada");
  required.ota = { runtime, createdAt: release.manifest.createdAt };
} else if (mode === "apk" && args.length === 2) {
  const [build, url] = args;
  required.apk = { minBuild: Number(build), url };
} else if (mode === "clear" && args.length === 1 && ["apk", "ota"].includes(args[0])) {
  delete required[args[0]];
} else throw Error("Usa ota RUNTIME ID, apk VERSION_CODE URL o clear apk|ota");
if (!validRequirements(required, policy.otaEnabled === true)) throw Error("Regla incompatible");
policy.revision++;
if (Object.keys(required).length) policy.required = required;
else delete policy.required;
console.log(app, apply ? "Aplicar" : "Simulación", policy.revision, required);
if (apply) {
  if (readFileSync(file, "utf8") !== raw)
    throw Error("La configuración cambió. Vuelve a comprobarla.");
  atomic(file, JSON.stringify(policy));
}
