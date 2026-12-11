/** Release info published next to the Android APK (`<apk url>.json`). */
export type AndroidRelease = { version?: string };

const VERSION = /^\d+\.\d+\.\d+$/;

/** URL of the small JSON that the release script publishes beside the APK. */
export function androidReleaseInfoUrl(apkUrl: string): string {
  return `${apkUrl}.json`;
}

/** Version taken from a file name such as `AgeStyles-1.6.1-arm64-v8a.apk`, if it has one. */
export function versionFromApkUrl(apkUrl: string): string | undefined {
  return /-(\d+\.\d+\.\d+)-/.exec(apkUrl.split("?")[0] ?? "")?.[1];
}

/** Reads `{ "version": "1.6.1" }`; anything else is ignored so the page never shows junk. */
export function parseAndroidRelease(value: unknown): AndroidRelease {
  const version = (value as { version?: unknown } | null)?.version;
  return typeof version === "string" && VERSION.test(version) ? { version } : {};
}
