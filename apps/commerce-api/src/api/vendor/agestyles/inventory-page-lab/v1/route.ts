import type { MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { SellerRequest } from "../../../../../lib/vendor-inventory-movements";
import { InventoryProjectionError } from "../../../../../lib/inventory-page-rules";
import { readCompactInventory } from "../../../../../lib/inventory-compact-probe";
import type {
  StockContext,
  StockDatabase,
  StockMembershipPort,
} from "../../../../../lib/inventory-sql-stock";
import {
  InventoryLabError,
  inventoryLabEnabled,
  parseInventoryLabRequest,
  authorizeInventoryLab,
  inventoryRevisionKey,
  inventoryPriceProvenance,
} from "../../../../../lib/inventory-page-session";

/** Disabled outside the exact disposable lab. No client route is wired. */
export async function POST(req: SellerRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (!inventoryLabEnabled(process.env)) {
    res.status(404).json({ code: "not-found" });
    return;
  }
  let mode: "full" | "stock-only" | undefined;
  try {
    const actor = req.auth_context,
      sellerId = req.seller_context?.seller_id;
    if (actor?.actor_type !== "member" || !actor.actor_id || !sellerId)
      throw new InventoryLabError(401, "unauthorized");
    if (
      req.permissions_enforced !== true ||
      !["view", "edit", "manage"].includes(req.permissions?.inventory_items ?? "")
    )
      throw new InventoryLabError(403, "forbidden");
    const request = parseInventoryLabRequest(req.body);
    mode = request.mode;
    const seller = req.scope.resolve("seller") as unknown as {
      listSellerMembers(filters: Record<string, unknown>): ReturnType<StockMembershipPort>;
    };
    const links = await seller.listSellerMembers({
      seller_id: sellerId,
      member_id: actor.actor_id,
    });
    if (
      links.length !== 1 ||
      !links[0].id ||
      links[0].seller_id !== sellerId ||
      links[0].member_id !== actor.actor_id
    )
      throw new InventoryLabError(403, "forbidden");
    const ctx: StockContext = {
      actorType: "member",
      actorId: actor.actor_id,
      sellerId,
      sellerMemberId: links[0].id,
      permissionsEnforced: true,
      permissions: req.permissions,
    };
    const effective = authorizeInventoryLab(ctx, request);
    const db = req.scope.resolve(
      ContainerRegistrationKeys.PG_CONNECTION,
    ) as unknown as StockDatabase;
    const out = await readCompactInventory(
      effective,
      (filters) => seller.listSellerMembers(filters),
      db,
      request.query,
      request.asOf,
      request.operation === "export",
      { key: inventoryRevisionKey(ctx, request), expected: request.revision },
    );
    if (!out.page.complete || !out.revision) {
      res.status(503).json({
        code: "source-unavailable",
        complete: false,
        priceSource: inventoryPriceProvenance(ctx, mode, false),
        reason: out.page.partialReason ?? "inconsistent-source",
      });
      return;
    }
    const provenance = inventoryPriceProvenance(ctx, mode, true);
    const base = {
      version: 1,
      complete: true,
      revision: out.revision,
      asOf: request.asOf ?? null,
      priceSource: provenance,
    };
    // A null price is verified absence only in a complete full source. Numeric zero remains known.
    const priceState = <T extends { fact: object }>(row: T) =>
      mode === "full"
        ? {
            ...row,
            priceState:
              "price" in row.fact && row.fact.price !== null ? "known" : "verified-absence",
          }
        : row;
    if (request.operation === "export") {
      if (!out.exportRows) throw new InventoryLabError(503, "source-unavailable");
      res.json({
        ...base,
        export: {
          selection: "global",
          mode,
          pricesIncluded: mode === "full",
          rows: out.exportRows.map(priceState),
        },
      });
      return;
    }
    res.json({
      ...base,
      page: {
        ...out.page,
        groups: out.page.groups.map((group) => ({ ...group, rows: group.rows.map(priceState) })),
      },
    });
  } catch (error) {
    if (error instanceof InventoryLabError) {
      res.status(error.status).json({
        code: error.code,
        ...(error.status === 503
          ? { complete: false, priceSource: mode === "full" ? "unavailable" : "not-requested" }
          : {}),
      });
      return;
    }
    if (error instanceof InventoryProjectionError && error.code !== "invalid-source") {
      res
        .status(error.code === "unauthorized" ? 401 : error.code === "forbidden" ? 403 : 400)
        .json({ code: error.code });
      return;
    }
    // No partial data, price blanks, or SQL/private details on an unverified source.
    res.status(503).json({
      code: "source-unavailable",
      complete: false,
      priceSource: mode === "full" ? "unavailable" : "not-requested",
    });
  }
}
