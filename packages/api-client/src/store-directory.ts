import type { DirectoryStore } from "@agestyles/domain/store-directory";
import type { StoreClient } from "./transport";

export * from "@agestyles/domain/store-directory";

/**
 * The public directory of open stores (AG-80): name, municipality, map point and services.
 * Empty when it cannot be read, so the screens show their own error or empty state.
 */
export async function listStoreDirectory(client: StoreClient): Promise<DirectoryStore[]> {
  const { stores } = await client.fetch<{ stores: DirectoryStore[] }>(
    "/store/agestyles/store-directory",
  );
  return stores;
}
