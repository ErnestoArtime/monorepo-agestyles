import { NextResponse, type NextRequest } from "next/server";
import { subdomainFromHost } from "@agestyles/api-client/store-subdomain";

/**
 * AG-125: a store's own address (lacasita.<dominio>) shows its page. Off unless
 * `AGESTYLES_STORE_DOMAIN` is set, so production keeps serving catalogo.eav-labs.com as before
 * until the wildcard DNS and this setting are switched on (with Ernesto's go-ahead).
 *
 * Only the root of the store's host is rewritten to `/tiendas/<handle>`; every other path
 * (product pages, assets, legal pages) is served as on the main site. Unknown, pending or
 * rejected names get the normal home page, never another store.
 */
const domain = process.env.AGESTYLES_STORE_DOMAIN?.trim() || "";
const backend = process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_URL || "";
const publishableKey =
  process.env.MEDUSA_PUBLISHABLE_API_KEY ||
  process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY ||
  "";

const cache = new Map<string, { handle: string | null; at: number }>();
const TTL_MS = 60_000;

async function handleFor(name: string): Promise<string | null> {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.handle;
  let handle: string | null = null;
  try {
    const response = await fetch(
      `${backend}/store/agestyles/store-address?name=${encodeURIComponent(name)}`,
      { headers: { "x-publishable-api-key": publishableKey }, cache: "no-store" },
    );
    if (response.ok) {
      const body = (await response.json()) as { handle?: unknown };
      handle = typeof body.handle === "string" && body.handle ? body.handle : null;
    }
  } catch {
    // API unreachable: serve the normal page rather than an error.
  }
  cache.set(name, { handle, at: Date.now() });
  return handle;
}

export async function proxy(request: NextRequest) {
  if (!domain || !backend || request.nextUrl.pathname !== "/") return NextResponse.next();
  const name = subdomainFromHost(request.headers.get("host"), domain);
  if (!name) return NextResponse.next();
  const handle = await handleFor(name);
  if (!handle) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = `/tiendas/${encodeURIComponent(handle)}`;
  return NextResponse.rewrite(url);
}

// Only the home path can be a store's address; everything else skips the proxy entirely.
export const config = { matcher: ["/"] };
