type Storage = {
  getAllKeys(): Promise<readonly string[]>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

const prefix = (scope: string) =>
  "agestyles:admin-return-attempt:" + encodeURIComponent(scope) + ":";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function key(scope: string, reference: string) {
  if (!uuid.test(reference)) throw new Error("Referencia de devolución inválida.");
  return prefix(scope) + reference;
}

// Each reference has its own key so overlapping tabs cannot overwrite or clear another attempt.
export function createPendingReturnStore(storage: Storage) {
  return {
    async loadPendingReturns(scope: string) {
      const p = prefix(scope);
      return (await storage.getAllKeys())
        .filter((k) => k.startsWith(p))
        .map((k) => k.slice(p.length))
        .filter((reference) => uuid.test(reference))
        .sort();
    },
    async savePendingReturn(scope: string, reference: string) {
      await storage.setItem(key(scope, reference), "1");
    },
    async clearPendingReturn(scope: string, reference: string) {
      await storage.removeItem(key(scope, reference));
    },
  };
}
