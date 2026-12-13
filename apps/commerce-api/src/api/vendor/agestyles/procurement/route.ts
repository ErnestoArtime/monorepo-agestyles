import { purchaseOwner } from "../../../../lib/purchase-owner";
import type { MedusaResponse } from "@medusajs/framework/http";
import { Modules } from "@medusajs/framework/utils";
import { z } from "zod";
import {
  AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  PurchaseError,
  type InventoryMovementsService,
} from "@agestyles/inventory-movements";
import { queryGraph, type SellerRequest } from "../../../../lib/vendor-inventory-movements";

const id = z.string().trim().min(1).max(120);
const action = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("supplier"),
      reference: id.max(48),
      name: id,
      contact: z.string().trim().max(160).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("draft"),
      id: z.string().regex(/^[A-Za-z0-9_-]{12,80}$/),
      supplier_id: id,
      currency: z.enum(["CUP", "USD"]),
      lines: z
        .array(
          z
            .object({
              inventory_item_id: id,
              location_id: id,
              ordered: z.number().int().positive(),
              unitMinor: z.string().regex(/^[1-9][0-9]{0,17}$/),
            })
            .strict(),
        )
        .min(1)
        .max(100),
    })
    .strict(),
  z.object({ action: z.literal("confirm"), id }).strict(),
  z.object({ action: z.literal("cancel"), id }).strict(),
]);

async function catalog(req: SellerRequest, seller_id: string) {
  const query = queryGraph(req);
  const [items, locations] = await Promise.all([
    query.graph({
      entity: "inventory_item_seller",
      fields: ["inventory_item_id"],
      filters: { seller_id },
    }),
    query.graph({
      entity: "stock_location_seller",
      fields: ["stock_location_id"],
      filters: { seller_id },
    }),
  ]);
  const ids = items.data.map((r) => String(r.inventory_item_id)),
    sites = locations.data.map((r) => String(r.stock_location_id));
  if (!ids.length || !sites.length) return [];
  const [products, stores, levels] = await Promise.all([
    query.graph({ entity: "inventory_item", fields: ["id", "sku", "title"], filters: { id: ids } }),
    query.graph({ entity: "stock_location", fields: ["id", "name"], filters: { id: sites } }),
    req.scope
      .resolve(Modules.INVENTORY)
      .listInventoryLevels({ inventory_item_id: ids, location_id: sites }, { take: null }),
  ]);
  const byId = new Map(products.data.map((p) => [p.id, p]));
  const names = new Map(stores.data.map((s) => [s.id, s.name]));
  return levels.flatMap(({ inventory_item_id, location_id }) => {
    const item = byId.get(inventory_item_id),
      name = names.get(location_id);
    if (!item || !name) return [];
    return [
      {
        inventory_item_id,
        location_id,
        label:
          [item.sku, item.title === "Default" ? null : item.title].filter(Boolean).join(" · ") ||
          inventory_item_id,
        location: String(name),
      },
    ];
  });
}

async function handle(req: SellerRequest, res: MedusaResponse, write: boolean) {
  res.setHeader("Cache-Control", "private, no-store");
  const session = await purchaseOwner(req, process.env.AGESTYLES_PURCHASE_SELLERS);
  if (!session) return res.status(404).json({ code: "unavailable" });
  if (!write && req.query.access === "1") return res.json({ enabled: true });
  const parsed = write ? action.safeParse(req.body) : undefined;
  if (parsed && !parsed.success) return res.status(422).json({ code: "invalid" });
  const command = parsed?.data;
  const levels =
    command && ["supplier", "cancel"].includes(command.action)
      ? []
      : await catalog(req, session.seller);
  const allowed = new Set(levels.map((l) => JSON.stringify([l.inventory_item_id, l.location_id])));
  const service = req.scope.resolve<InventoryMovementsService>(
    AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  );
  try {
    const result = await service.procurement(
      {
        seller_id: session.seller,
        managePurchases: true,
        viewCosts: true,
        editInventory: false,
        ownsLevel: (item, site) => allowed.has(JSON.stringify([item, site])),
      },
      session.actor,
      command,
    );
    return res.json(write ? result : { ...result, levels });
  } catch (error) {
    if (!(error instanceof PurchaseError)) throw error;
    const status =
      error.message === "not found"
        ? 404
        : ["conflict", "duplicate supplier"].includes(error.message)
          ? 409
          : 422;
    return res.status(status).json({ code: status === 409 ? "conflict" : "invalid" });
  }
}
export async function GET(req: SellerRequest, res: MedusaResponse) {
  await handle(req, res, false);
}
export async function POST(req: SellerRequest, res: MedusaResponse) {
  await handle(req, res, true);
}
