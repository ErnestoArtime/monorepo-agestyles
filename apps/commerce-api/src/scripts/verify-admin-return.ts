import assert from "node:assert/strict";
import type { ExecArgs } from "@medusajs/framework/types";
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { GET, POST } from "../api/admin/agestyles/orders/[id]/returns/route";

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
  console.log("PASS AG-20: devolución parcial, permisos y repetición");
}
