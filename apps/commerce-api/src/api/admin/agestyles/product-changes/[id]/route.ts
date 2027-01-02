import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  cancelProductChangeWorkflow,
  confirmProductChangeWorkflow,
  confirmProductsWorkflow,
  rejectProductWorkflow,
} from "@mercurjs/core/workflows";
import { MercurModules } from "@mercurjs/types";
import { notifySafely, notifySellerMembers } from "../../../../../lib/notifications";
import { changeSummary, type StagedAction } from "../../../../../lib/product-change-summary";
import type { CurrentProduct } from "../../../../../lib/product-changes";
import { dropVacatedValues } from "../../../../../lib/product-option-values";
import { offersOf, stockActor, withRetiredStock } from "../../../../../lib/retired-stock";
import { retiredMovements } from "../../../../../lib/retired-stock-rules";
import { readSale } from "../../../../../lib/product-sale";
import { clearCatalogCache } from "../../../../../lib/storefront-catalog";
import { confirmRetiringVariantsWorkflow } from "../../../../../workflows/retire-variants";

type Change = {
  id: string;
  product_id: string;
  status: string;
  created_by?: string | null;
  actions?: (StagedAction & { ordering?: number })[] | null;
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

async function findChange(req: AuthenticatedMedusaRequest) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const {
    data: [change],
  } = await query.graph({
    entity: "product_change",
    fields: ["id", "product_id", "status", "created_by", "actions.*"],
    filters: { id: req.params.id },
  });
  if (!change) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Esta solicitud ya no existe.");
  return { query, change: change as unknown as Change };
}

/** What a request would change, before deciding on it (AG-201). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { query, change } = await findChange(req);
  const {
    data: [product],
  } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "description",
      "thumbnail",
      "images.url",
      "categories.name",
      "variants.id",
      "variants.title",
    ],
    filters: { id: change.product_id },
  });
  const current = product as
    | {
        title?: string;
        description?: string | null;
        thumbnail?: string | null;
        images?: { url: string }[];
        categories?: { name: string }[];
        variants?: { id: string; title?: string }[];
      }
    | undefined;
  const sellerId = change.created_by?.startsWith("sel_") ? change.created_by : null;
  const prices = new Map(
    (sellerId ? await readSale(req.scope, sellerId, change.product_id) : []).map((row) => [
      row.variant_id,
      row.price,
    ]),
  );
  const actions = [...(change.actions ?? [])].sort((a, b) => (a.ordering ?? 0) - (b.ordering ?? 0));
  res.json({
    id: change.id,
    status: change.status,
    changes: changeSummary(
      actions,
      new Map((current?.variants ?? []).map(({ id, title }) => [id, title ?? "variante"])),
    ),
    product: current
      ? {
          title: current.title ?? null,
          description: current.description ?? null,
          photos: [...new Set([current.thumbnail, ...(current.images ?? []).map(({ url }) => url)])]
            .filter(Boolean)
            .slice(0, 12),
          category: (current.categories ?? []).map(({ name }) => name).join(", ") || null,
          variants: (current.variants ?? []).map(({ title }) => title).filter(Boolean),
          /** What its store asks for each variant; null while it has no price. */
          prices: (current.variants ?? []).map(({ id, title }) => ({
            title: title ?? "",
            price: prices.get(id) ?? null,
          })),
        }
      : null,
  });
}

/**
 * `{ decision: "approve" | "reject", reason? }`. Mercur's own route drops the reason and tells
 * nobody, so the store never knew why its change did not appear.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { decision?: unknown; reason?: unknown };
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (body.decision !== "approve" && body.decision !== "reject")
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Decisión no válida.");
  if (body.decision === "reject" && !reason)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Escribe por qué no se aprueba.");
  // Two administrators deciding at once: the second one finds it already decided (AG-203).
  const { query, change } = await req.scope
    .resolve(Modules.LOCKING)
    .execute(
      `agestyles-product-change:${req.params.id}`,
      () => decide(req, body.decision, reason),
      {
        timeout: 15,
      },
    );
  const {
    data: [product],
  } = await query.graph({
    entity: "product",
    fields: ["title"],
    filters: { id: change.product_id },
  });
  // The store that asked, when it was a store; the administration's own changes notify nobody.
  if (change.created_by?.startsWith("sel_")) {
    const sellerId = change.created_by;
    await notifySafely("seller_product_change_resolved", () =>
      notifySellerMembers(req.scope, {
        event_code: "seller_product_change_resolved",
        seller_id: sellerId,
        params: {
          product: (product as { title?: string } | undefined)?.title,
          outcome: body.decision === "approve" ? "approved" : "rejected",
          reason,
        },
        key: ["seller_product_change_resolved", change.id],
      }),
    );
  }
  res.json({ id: change.id, status: body.decision === "approve" ? "confirmed" : "canceled" });
}

/** Variants that go with their stock, and sizes nobody has any more, as in the store's own sheet. */
async function approve(req: AuthenticatedMedusaRequest, change: Change) {
  const actor = req.auth_context.actor_id;
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const {
    data: [product],
  } = await query.graph({
    entity: "product",
    fields: ["variants.id", "variants.options.value", "variants.options.option.title"],
    filters: { id: change.product_id },
  });
  const variants = (product?.variants ?? []) as NonNullable<CurrentProduct["variants"]>;
  const removed = (change.actions ?? []).flatMap(({ action, details }) =>
    action === "VARIANT_REMOVE" && details?.variant_id ? [String(details.variant_id)] : [],
  );
  if (removed.length) {
    const added = (change.actions ?? []).some(({ action }) => action === "VARIANT_ADD");
    if (!added && variants.every(({ id }) => removed.includes(id)))
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Esta solicitud retira la última variante del producto. Recházala y explica el motivo.",
      );
    const [by, offers] = await Promise.all([
      stockActor(req.scope, "user", actor),
      offersOf(req.scope, { variant_id: removed }),
    ]);
    await withRetiredStock(req.scope, removed, (items) =>
      confirmRetiringVariantsWorkflow(req.scope).run({
        input: {
          movements: retiredMovements(items, by, "Variante retirada"),
          offer_ids: offers.map(({ id }) => id),
          change_id: change.id,
          confirmed_by: actor,
        },
      }),
    );
  } else {
    await confirmProductChangeWorkflow(req.scope).run({
      input: { ids: [change.id], confirmed_by: actor },
    });
  }
  // The change is already applied: a size left in the list is not worth an error.
  await dropVacatedValues(req.scope, change.product_id, variants).catch((error) =>
    req.scope.resolve(ContainerRegistrationKeys.LOGGER).error("Unused option values", error),
  );
}

async function decide(req: AuthenticatedMedusaRequest, decision: unknown, reason: string) {
  const found = await findChange(req);
  const { query, change } = found;
  const actor = req.auth_context.actor_id;
  if (change.status !== "pending") {
    // A new product is not a staged change: Mercur records it as already confirmed and what waits
    // is the product itself, so approving the «change» failed and nobody could publish it (AG-203).
    const {
      data: [product],
    } = await query.graph({
      entity: "product",
      fields: ["status"],
      filters: { id: change.product_id },
    });
    if (
      product?.status !== "proposed" ||
      !change.actions?.some(({ action }) => action === "PRODUCT_ADD")
    )
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Otra persona ya decidió sobre esta solicitud. Actualiza la lista.",
      );
    if (decision === "approve") {
      await confirmProductsWorkflow(req.scope).run({
        input: { product_ids: [change.product_id], actor_id: actor },
      });
      clearCatalogCache();
    } else {
      await rejectProductWorkflow(req.scope).run({
        input: { product_id: change.product_id, message: reason, actor_id: actor },
      });
    }
    return found;
  }
  if (decision === "approve") {
    await approve(req, change);
  } else {
    await cancelProductChangeWorkflow(req.scope).run({
      input: { id: change.id, canceled_by: actor },
    });
    await (
      req.scope.resolve(MercurModules.PRODUCT_EDIT) as unknown as {
        updateProductChanges(input: { id: string; external_note: string }): Promise<unknown>;
      }
    ).updateProductChanges({ id: change.id, external_note: reason });
  }
  return found;
}
