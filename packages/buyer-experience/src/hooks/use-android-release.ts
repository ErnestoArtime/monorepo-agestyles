import { useEffect, useState } from "react";
import {
  androidReleaseInfoUrl,
  parseAndroidRelease,
  versionFromApkUrl,
} from "../lib/android-release";

/**
 * Current Android download and its version. The link points at a fixed "latest" file, and the
 * version comes from the JSON published beside it, so the web never needs a rebuild per release.
 */
export function useAndroidRelease(url: string | undefined): {
  url: string | undefined;
  version: string | undefined;
} {
  const [version, setVersion] = useState<string | undefined>(() =>
    url ? versionFromApkUrl(url) : undefined,
  );

  useEffect(() => {
    if (!url) return;
    let active = true;
    fetch(androidReleaseInfoUrl(url), { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const found = parseAndroidRelease(data).version;
        if (active && found) setVersion(found);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [url]);

  return { url, version };
}
