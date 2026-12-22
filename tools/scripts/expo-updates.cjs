const { X509Certificate } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { resolve, relative } = require("node:path");

module.exports = function configureUpdates(config, app, appDir) {
  const origin = process.env.AG95_UPDATES_ORIGIN;
  if (!origin) return config;
  const channel = process.env.AG95_CHANNEL;
  const certificate = process.env["AG95_" + app.toUpperCase() + "_CERTIFICATE"];
  if (
    new URL(origin).origin !== origin ||
    !origin.startsWith("https://") ||
    !["preview", "pilot", "production"].includes(channel) ||
    !certificate
  ) {
    throw Error("AG-95 requiere origen HTTPS, canal conocido y certificado de la aplicación");
  }
  const access = process.env.AG95_PILOT_ACCESS;
  if (channel === "pilot" && !/^[a-f0-9]{64}$/.test(access ?? "")) {
    throw Error("Falta el acceso de lectura del piloto");
  }
  const base = channel === "pilot" ? origin + "/pilot/" + access : origin;
  const path = resolve(certificate);
  const cert = new X509Certificate(readFileSync(path));
  if (
    cert.publicKey.asymmetricKeyType !== "rsa" ||
    Date.now() >= Date.parse(cert.validTo) ||
    Date.now() < Date.parse(cert.validFrom)
  )
    throw Error("Certificado OTA inválido");
  return {
    ...config,
    runtimeVersion: { policy: "fingerprint" },
    updates: {
      enabled: true,
      url: base + "/" + app + "/manifest",
      checkAutomatically: "ON_ERROR_RECOVERY",
      fallbackToCacheTimeout: 0,
      requestHeaders: { "expo-channel-name": channel },
      codeSigningCertificate: relative(appDir, path),
      codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" },
    },
  };
};
