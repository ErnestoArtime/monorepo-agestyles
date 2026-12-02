import { listStoreDirectory, type DirectoryStore } from "@agestyles/api-client/store-directory";
import { useEffect, useState } from "react";
import { sdk } from "../config";

let cached: Promise<Map<string, DirectoryStore>> | undefined;

const load = () =>
  (cached ??= listStoreDirectory(sdk.client)
    .then((stores) => new Map(stores.map((store) => [store.id, store])))
    .catch(() => {
      cached = undefined; // try again next time instead of caching the failure
      return new Map<string, DirectoryStore>();
    }));

/** The public store directory by store id, fetched once per session (empty if it fails). */
export function useStoreDirectory(): Map<string, DirectoryStore> {
  const [stores, setStores] = useState<Map<string, DirectoryStore>>(new Map());
  useEffect(() => {
    let active = true;
    void load().then((value) => {
      if (active) setStores(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return stores;
}
