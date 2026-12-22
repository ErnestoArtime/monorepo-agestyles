import assert from "node:assert/strict";
import type { ExecArgs } from "@medusajs/framework/types";
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { GET, POST } from "../api/admin/agestyles/orders/[id]/returns/route";

type Level = { location_id: string; stocked_quantity: number };
type OfferLine = {
  id: string;
  offer?: { id: string; inventory_items?: { id: string; location_levels?: Level[] }[] };
};

export default async function ({ container }: ExecArgs) {
  assert(
    /^postgres(?:ql)?:\/\/agestyles_lab:[a-f0-9]+@127\.0\.0\.1:15472\/agestyles_mercur_lab$/.test(
      process.env.DATABASE_URL ?? "",
    ),
  );
  const { data } = await container
    .resolve("query")
    .graph({ entity: "order", fields: ["id", "items.id", "items.detail.delivered_quantity"] });
  const order = data.find((o) => o.items?.some((i) => Number(i?.detail?.delivered_quantity) === 3));
  assert(order, "Falta entrega parcial 1+2");
  const req = {
    scope: container,
    params: { id: order.id },
    auth_context: { actor_type: "user", actor_id: "user_admin_test" },
  } as unknown as AuthenticatedMedusaRequest;
  let result;
  const res = {
    json: (v) => {
      result = v;
    },
  } as MedusaResponse;
  await GET(req, res);
  const line = result.lines[0];
  assert.equal(line.remaining, 3);
  // Units on the shelf of the store that sold them, by inventory item.
  const stock = async () => {
    const { data: orders } = await container.resolve("query").graph({
      entity: "order",
      fields: [
        "items.id",
        "items.offer.id",
        "items.offer.inventory_items.id",
        "items.offer.inventory_items.location_levels.location_id",
        "items.offer.inventory_items.location_levels.stocked_quantity",
      ],
      filters: { id: order.id },
    });
    const sold = (orders[0].items as unknown as OfferLine[]).find((i) => i.id === line.id);
    assert(sold?.offer?.inventory_items?.length, "La línea no tiene inventario de oferta");
    const { data: links } = await container.resolve("query").graph({
      entity: "offer_inventory_item",
      fields: ["inventory_item_id", "required_quantity"],
      filters: { offer_id: sold.offer.id },
    });
    return sold.offer.inventory_items.map(({ id, location_levels }) => {
      const level = location_levels?.find((l) => l.location_id === line.location_id);
      assert(level, "Falta el nivel del almacén de origen");
      const link = links.find((l) => l.inventory_item_id === id);
      return {
        id,
        stocked: Number(level.stocked_quantity),
        perUnit: Number(link?.required_quantity ?? 1),
      };
    });
  };
  const before = await stock();
  req.body = { item_id: line.id, remaining: 3, quantity: 1, reason: "Prueba de recepción parcial" };
  await assert.rejects(
    POST({ ...req, auth_context: { actor_type: "customer" } } as AuthenticatedMedusaRequest, res),
    /Administración/,
  );
  await POST(req, res);
  await assert.rejects(POST(req, res), /Cantidad no disponible/);
  await GET(req, res);
  assert.equal(result.lines[0].remaining, 2);
  assert.equal(result.history[0].status, "received");
  // One unit accepted, two attempts rejected: exactly one comes back.
  assert.deepEqual(
    await stock(),
    before.map((s) => ({ ...s, stocked: s.stocked + s.perUnit })),
  );
  console.log("PASS AG-20: devolución parcial, stock repuesto, permisos y repetición");
}
