import { MedusaError } from "@medusajs/framework/utils";
import { storeFilter } from "./order-list-rules";

/** Pure rules of the administration's product list (AG-254); `admin-products` applies them. */
export const PRODUCT_STATES = [
  "published",
  "draft",
  "proposed",
  "rejected",
  "withdrawn",
  "archived",
  "plan_hidden",
] as const;
export type ProductState = (typeof PRODUCT_STATES)[number];
export const PRODUCT_PAGE = 20;

const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};

export function parseProductQuery(raw: Record<string, unknown>) {
  const state = raw.estado === undefined || raw.estado === "all" ? "" : String(raw.estado);
  if (state && !PRODUCT_STATES.includes(state as ProductState)) invalid("Ese estado no existe.");
  const category = typeof raw.categoria === "string" ? raw.categoria : "";
  if (category && category !== "none" && !/^pcat_[A-Za-z0-9]+$/.test(category))
    invalid("Esa categoría no existe.");
  const offset = Math.trunc(Number(raw.offset)) || 0;
  const typed = typeof raw.q === "string" ? raw.q.trim().slice(0, 80) : "";
  return {
    q: typed.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(),
    id: typed,
    seller: storeFilter(raw.tienda),
    category,
    state,
    offset: Math.min(Math.max(offset, 0), 1_000_000),
  };
}

/** What taking a product off sale, or putting it back, does to it. */
export function visibilityStep(
  action: "withdraw" | "publish",
  product: { status: string; withdrawn: { was: string } | null; hiddenByPlan: boolean },
):
  | { problem: string }
  | { changes: false }
  | { changes: true; to: "draft" | "published" | "sale"; was?: string } {
  const { status, withdrawn, hiddenByPlan } = product;
  if (action === "withdraw") {
    if (withdrawn) return { changes: false };
    if (status !== "published" && status !== "draft")
      return { problem: "Está en revisión: decide sobre él en «Productos en revisión»." };
    // What the plan hid was on sale: it can go back when the administration lifts the mark.
    return { changes: true, to: "draft", was: hiddenByPlan ? "published" : status };
  }
  if (withdrawn)
    return { changes: true, to: withdrawn.was === "published" ? "published" : "draft" };
  if (status === "published") return { changes: false };
  if (status !== "draft")
    return { problem: "Está en revisión: decide sobre él en «Productos en revisión»." };
  if (hiddenByPlan)
    return { problem: "Está oculto por el plan de la tienda: vuelve al renovarlo o cambiarlo." };
  // It needs a price and a store, as when the store publishes it.
  return { changes: true, to: "sale" };
}
