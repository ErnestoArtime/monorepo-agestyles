import { randomUUID } from "node:crypto";
import { confirmPurchase, draftPurchase, saveSupplier } from "./procurement";

type Access = Parameters<typeof draftPurchase>[0];
type Supplier = ReturnType<typeof saveSupplier>;
export type PurchaseLine = {
  inventory_item_id: string;
  location_id: string;
  ordered: number;
  unitMinor: string;
};
export type PurchaseAction =
  | { action: "supplier"; name: string; reference: string; contact?: string }
  | {
      action: "draft";
      id: string;
      supplier_id: string;
      currency: "USD" | "CUP";
      lines: PurchaseLine[];
    }
  | { action: "confirm" | "cancel"; id: string };
type Stored = {
  id: string;
  supplier_id: string;
  currency: "USD" | "CUP";
  lines: PurchaseLine[];
  status: "draft" | "confirmed" | "cancelled";
  supplier_name: string;
  total_minor: string | null;
  created_at: Date;
};
type Transaction = { execute<T>(sql: string, args: string[]): Promise<T[]> };
export class PurchaseError extends Error {}

function validate<T>(fn: () => T) {
  try {
    return fn();
  } catch (error) {
    throw new PurchaseError(error instanceof Error ? error.message : "invalid");
  }
}

// Called only with the module's current transaction. No writes to Medusa inventory.
export async function procurementStore(
  db: Transaction,
  access: Access,
  actor: string,
  command?: PurchaseAction,
) {
  const seller = access.seller_id;
  if (!actor || !seller || !access.managePurchases || !access.viewCosts)
    throw new PurchaseError("forbidden");
  const suppliers = await db.execute<Supplier>(
    "select seller_id,id,name,reference,contact,archived from agestyles_supplier where seller_id=? order by name,id",
    [seller],
  );
  if (!command) {
    const orders = await db.execute<Stored>(
      `select p.id,p.supplier_id,p.currency,p.status,p.lines,p.created_at,
      coalesce(p.supplier_name,s.name) as supplier_name,p.total_minor::text as total_minor
      from agestyles_purchase p join agestyles_supplier s using(seller_id)
      where p.seller_id=? and s.id=p.supplier_id order by p.created_at desc,p.id desc limit 100`,
      [seller],
    );
    return { suppliers, orders };
  }
  if (command.action === "supplier") {
    const { name, reference, contact } = command;
    const s = validate(() =>
      saveSupplier(access, randomUUID(), suppliers, { name, reference, contact }),
    );
    const added = await db.execute(
      "insert into agestyles_supplier(seller_id,id,name,reference,contact,created_by) values (?,?,?,?,?,?) on conflict do nothing returning id",
      [seller, s.id, s.name, s.reference, s.contact ?? "", actor],
    );
    if (!added.length) throw new PurchaseError("duplicate supplier");
    return { id: s.id };
  }
  if (command.action === "draft") {
    const supplier = suppliers.find((s) => s.id === command.supplier_id);
    if (!supplier) throw new PurchaseError("not found");
    const { id, lines, currency } = command;
    const draft = validate(() => draftPurchase(access, id, supplier, { currency, lines }));
    const normalized = draft.items.map((item) => ({
      ...item,
      unitMinor: item.unitMinor.toString(),
    }));
    const inserted = await db.execute(
      `insert into agestyles_purchase(seller_id,id,supplier_id,currency,lines,created_by)
     values (?,?,?,?,?::jsonb,?) on conflict do nothing returning id`,
      [seller, id, supplier.id, currency, JSON.stringify(normalized), actor],
    );
    if (!inserted.length) {
      const same = await db.execute(
        "select id from agestyles_purchase where seller_id=? and id=? and supplier_id=? and currency=? and lines=?::jsonb and created_by=?",
        [seller, id, supplier.id, currency, JSON.stringify(normalized), actor],
      );
      if (!same.length) throw new PurchaseError("conflict");
    }
    return { id };
  }
  const [order] = await db.execute<Stored>(
    "select id,supplier_id,currency,status,lines from agestyles_purchase where seller_id=? and id=? for update",
    [seller, command.id],
  );
  if (!order) throw new PurchaseError("not found");
  if (command.action === "cancel") {
    if (order.status !== "cancelled")
      await db.execute(
        "update agestyles_purchase set status='cancelled',cancelled_by=?,cancelled_at=now() where seller_id=? and id=?",
        [actor, seller, order.id],
      );
  } else if (command.action === "confirm" && order.status !== "confirmed") {
    if (order.status !== "draft") throw new PurchaseError("conflict");
    const supplier = suppliers.find((s) => s.id === order.supplier_id);
    if (!supplier) throw new PurchaseError("not found");
    const purchase = validate(() =>
      confirmPurchase(
        access,
        draftPurchase(access, order.id, supplier, { lines: order.lines, currency: order.currency }),
        supplier,
      ),
    );
    await db.execute(
      "update agestyles_purchase set status='confirmed',supplier_name=?,total_minor=?,confirmed_by=?,confirmed_at=now() where seller_id=? and id=?",
      [purchase.supplier.name, purchase.totalMinor.toString(), actor, seller, order.id],
    );
  }
  return { id: order.id };
}
