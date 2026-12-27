import type { MedusaContainer } from "@medusajs/framework/types";
import { Modules } from "@medusajs/framework/utils";

// A proof, a fulfillment and a cancellation must not pass their checks concurrently.
// Use a different key from the inventory item locks held by the native workflows.
export function withOrderLock<T>(scope: MedusaContainer, orderId: string, run: () => Promise<T>) {
  return scope.resolve(Modules.LOCKING).execute("agestyles-order:" + orderId, run, { timeout: 15 });
}
