export type Requirements = {
  apk?: { minBuild: number; url: string };
  ota?: { runtime: string; createdAt: string };
};

export function validRequirements(value: unknown, enabled: boolean): value is Requirements {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { apk, ota } = value as Requirements;
  return (
    (apk === undefined ||
      (!!apk &&
        Number.isSafeInteger(apk.minBuild) &&
        apk.minBuild > 0 &&
        typeof apk.url === "string" &&
        /^https:\/\/descargas\.eav-labs\.com\/releases\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.apk$/.test(
          apk.url,
        ))) &&
    (ota === undefined ||
      (!!ota &&
        enabled &&
        typeof ota.runtime === "string" &&
        /^[a-f0-9]{40,64}$/.test(ota.runtime) &&
        typeof ota.createdAt === "string" &&
        Number.isFinite(Date.parse(ota.createdAt)) &&
        new Date(ota.createdAt).toISOString() === ota.createdAt))
  );
}

export function requirement(
  rules: Requirements | undefined,
  build: string | null,
  running: {
    runtime: string | null;
    date: Date | null;
    embedded: boolean;
  } | null,
) {
  if (rules?.apk && !(Number(build) >= rules.apk.minBuild))
    return { kind: "apk" as const, ...rules.apk };
  if (
    rules?.ota &&
    running?.runtime === rules.ota.runtime &&
    (running.embedded || !running.date || running.date.getTime() < Date.parse(rules.ota.createdAt))
  ) {
    return { kind: "ota" as const, ...rules.ota };
  }
  return null;
}
