"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const PAGES_CACHE_PREFIX = "agestyles-pages-";

/** The stores saved in this device, read from the offline cache; empty when there are none. */
export function SavedStores() {
  const [handles, setHandles] = useState<string[] | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const found = new Set<string>();
        for (const name of await caches.keys()) {
          if (!name.startsWith(PAGES_CACHE_PREFIX)) continue;
          for (const request of await (await caches.open(name)).keys()) {
            const match = /^\/tiendas\/([a-z0-9][a-z0-9-]*)$/.exec(new URL(request.url).pathname);
            if (match?.[1]) found.add(match[1]);
          }
        }
        if (active) setHandles([...found].sort());
      } catch {
        if (active) setHandles([]);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (!handles?.length) return null;
  return (
    <nav aria-label="Tiendas guardadas">
      <h2>Tiendas guardadas</h2>
      <ul>
        {handles.map((handle) => (
          <li key={handle}>
            <Link href={`/tiendas/${handle}`}>{handle.replace(/-/g, " ")}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
